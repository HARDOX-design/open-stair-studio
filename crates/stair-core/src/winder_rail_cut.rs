use super::number;
use serde_json::{json, Value};

/// Intersect one tread plane with the local run of a faceted inner or outer
/// rail. The nearest chainage wins on a return stair with multiple crossings.
pub fn winder_rail_cut(data: &Value) -> Result<Value, String> {
    let rail = data["rail"].as_array().ok_or("Missing rail vertices")?;
    let stations = data["stations"].as_array().ok_or("Missing rail stations")?;
    let cut = &data["cut"];
    if rail.len() < 2 || stations.len() != rail.len() {
        return Err("Rail vertices and stations do not match".into());
    }
    let fx = number(&cut["forward"], "x");
    let fy = number(&cut["forward"], "y");
    let atx = number(&cut["at"], "x");
    let aty = number(&cut["at"], "y");
    let station = number(cut, "s");
    let mut best = Value::Null;
    let mut error = f64::INFINITY;
    for i in 0..rail.len() - 1 {
        let ex = number(&rail[i + 1], "x") - number(&rail[i], "x");
        let ey = number(&rail[i + 1], "y") - number(&rail[i], "y");
        let denominator = fx * ex + fy * ey;
        if denominator <= 1e-7 {
            continue;
        }
        let wx = atx - number(&rail[i], "x");
        let wy = aty - number(&rail[i], "y");
        let t = (fx * wx + fy * wy) / denominator;
        if !(-1e-7..=1.0 + 1e-7).contains(&t) {
            continue;
        }
        let fraction = t.clamp(0.0, 1.0);
        let start = stations[i].as_f64().ok_or("Invalid rail station")?;
        let end = stations[i + 1].as_f64().ok_or("Invalid rail station")?;
        let delta = (start + (end - start) * fraction - station).abs();
        if delta >= error {
            continue;
        }
        best = json!({
            "point":{"x":number(&rail[i],"x")+ex*fraction,
                     "y":number(&rail[i],"y")+ey*fraction},
            "index":i as f64+fraction
        });
        error = delta;
    }
    Ok(best)
}
