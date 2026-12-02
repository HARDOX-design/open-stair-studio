use super::number;
use serde_json::{json, Value};

fn xy(x: f64, y: f64) -> Value {
    json!({"x": x, "y": y})
}

/// Move a finished tread contour and its joint heads into its CNC board datum.
/// The returned stock axes follow the nosing, including mirrored winders.
pub fn winder_board(tread: &Value) -> Result<Value, String> {
    let points = tread["points"].as_array().ok_or("Missing tread contour")?;
    if points.len() < 3 {
        return Err("A tread needs at least three contour points".into());
    }
    let edge = tread["frontEdge"].as_array().ok_or("Missing tread nose")?;
    if edge.len() != 2 {
        return Err("A tread nose needs two endpoints".into());
    }
    let start = &edge[0];
    let end = &edge[1];
    let sx = number(start, "x");
    let sy = number(start, "y");
    let dx = number(end, "x") - sx;
    let dy = number(end, "y") - sy;
    // The host supplies its established hypot result for exact CNC path parity.
    // Native callers without that datum use the platform hypot implementation.
    let length = tread["_noseLength"]
        .as_f64()
        .unwrap_or_else(|| dx.hypot(dy));
    if length <= 0.0 || !length.is_finite() {
        return Err("Tread nose has zero length".into());
    }
    let average_cross = points.iter().fold(0.0, |sum, point| {
        sum + dx * (number(point, "y") - sy) - dy * (number(point, "x") - sx)
    });
    let sign = if average_cross >= 0.0 { 1.0 } else { -1.0 };
    let cosine = sign * dx / length;
    let sine = sign * dy / length;
    let project = |point: &Value| {
        let x = number(point, "x") - sx;
        let y = number(point, "y") - sy;
        (x * cosine + y * sine, -x * sine + y * cosine)
    };
    let projected = points.iter().map(project).collect::<Vec<_>>();
    let min_x = projected.iter().map(|p| p.0).fold(f64::INFINITY, f64::min);
    let min_y = projected.iter().map(|p| p.1).fold(f64::INFINITY, f64::min);
    let local = |point: &Value| {
        let (x, y) = project(point);
        xy(x - min_x, y - min_y)
    };
    let contour = points.iter().map(local).collect::<Vec<_>>();
    let max_x = contour
        .iter()
        .map(|p| number(p, "x"))
        .fold(f64::NEG_INFINITY, f64::max);
    let max_y = contour
        .iter()
        .map(|p| number(p, "y"))
        .fold(f64::NEG_INFINITY, f64::max);
    let nose = edge.iter().map(local).collect::<Vec<_>>();
    let elevation = number(tread, "elevation");
    let tongues = tread["tongues"].as_array();
    let tongue_points = tongues
        .into_iter()
        .flatten()
        .map(|tongue| {
            tongue["points"]
                .as_array()
                .map(|p| p.iter().map(local).collect::<Vec<_>>())
                .unwrap_or_default()
        })
        .collect::<Vec<_>>();
    let head_sections = tongues
        .into_iter()
        .flatten()
        .map(|tongue| {
            tongue["contactWorldContour"].as_array().map(|points| {
                points
                    .iter()
                    .map(|p| {
                        let mut local_point = local(p);
                        local_point["z"] = json!(number(p, "z") - elevation);
                        local_point
                    })
                    .collect::<Vec<_>>()
            })
        })
        .collect::<Vec<_>>();
    Ok(json!({
        "contour": contour,
        "nose": nose,
        "length": (max_x - 1e-8).ceil(),
        "width": (max_y - 1e-8).ceil(),
        "boardFrame": {
            "origin": {"x": sx + cosine * min_x - sine * min_y,
                       "y": sy + sine * min_x + cosine * min_y, "z": elevation},
            "xAxis": {"x": cosine, "y": sine, "z": 0},
            "yAxis": {"x": -sine, "y": cosine, "z": 0},
            "zAxis": {"x": 0, "y": 0, "z": 1}
        },
        "tonguePoints": tongue_points,
        "headSections": head_sections
    }))
}
