use crate::{contour_boolean::contour_boolean, number, point};
use serde_json::{json, Value};

type Loop = Vec<Value>;
fn list(v: &Value) -> Result<&Vec<Value>, String> {
    v.as_array()
        .ok_or_else(|| "Missing AA joint contour".into())
}
fn x(p: &Value) -> f64 {
    number(p, "x")
}
fn y(p: &Value) -> f64 {
    number(p, "y")
}
fn area(p: &[Value]) -> f64 {
    p.iter()
        .zip(p.iter().cycle().skip(1))
        .map(|(a, b)| x(a) * y(b) - y(a) * x(b))
        .sum::<f64>()
        / 2.0
}
fn integer(p: &[Value]) -> Loop {
    let mut path = p
        .iter()
        .map(|q| json!({"X":(x(q)*1e5+0.5).floor(),"Y":(y(q)*1e5+0.5).floor()}))
        .collect::<Loop>();
    if area(p) < 0.0 {
        path.reverse();
    }
    path
}
fn op(name: &str, paths: &[Loop], other: &[Loop]) -> Result<Vec<Loop>, String> {
    let out = contour_boolean(&json!({"op":name,"paths":paths,"other":other}))?;
    list(&out)?
        .iter()
        .map(|r| {
            Ok(list(r)?
                .iter()
                .map(|p| point(number(p, "X") / 1e5, number(p, "Y") / 1e5))
                .collect())
        })
        .collect()
}
fn intersection(a: &[Value], b: &[Value]) -> Result<Vec<Loop>, String> {
    op("intersection", &[integer(a)], &[integer(b)])
}

pub fn beam_joints(v: &Value) -> Result<Value, String> {
    let beam = &v["beam"];
    let thickness = number(beam, "thickness");
    let shape = list(&beam["points"])?;
    let normal = &v["normal"];
    let outline = list(&v["outline"])?;
    let origin = outline.first().ok_or("Missing AA cheek face")?;
    let (ax, ay) = (-y(normal), x(normal));
    let station = |p: &Value| (x(p) - x(origin)) * ax + (y(p) - y(origin)) * ay;
    let penetration = |p: &Value| (x(origin) - x(p)) * x(normal) + (y(origin) - y(p)) * y(normal);
    let net = outline
        .iter()
        .map(|p| point(station(p), number(p, "z")))
        .collect::<Loop>();
    let mut pockets = vec![];
    let mut grouped: Vec<(f64, Vec<Loop>)> = vec![];
    let mut posts = vec![];
    let axis = v["axis"].as_str().ok_or("Missing cheek axis")?;
    let cross = if axis == "x" { "y" } else { "x" };
    for p in list(&v["posts"])? {
        if intersection(list(&p["points"])?, shape)?
            .iter()
            .any(|r| area(r).abs() > 0.01)
        {
            posts.push(p["id"].clone());
        }
    }
    for part in list(&v["parts"])? {
        for seat in intersection(list(&part["points"])?, shape)? {
            if area(&seat).abs() < 0.01 {
                continue;
            }
            let depth = thickness.min(
                (seat
                    .iter()
                    .map(penetration)
                    .fold(f64::NEG_INFINITY, f64::max)
                    * 1e4
                    + 0.5)
                    .floor()
                    / 1e4,
            );
            if depth < 0.002 {
                continue;
            }
            let lo = seat.iter().map(station).fold(f64::INFINITY, f64::min);
            let hi = seat.iter().map(station).fold(f64::NEG_INFINITY, f64::max);
            let a = number(part, "lower");
            let b = number(part, "upper");
            let section = vec![point(lo, a), point(hi, a), point(hi, b), point(lo, b)];
            if !intersection(&section, &net)?
                .iter()
                .any(|r| area(r).abs() > 0.01)
            {
                continue;
            }
            let world = section
                .iter()
                .map(|p| json!({"x":x(origin)+ax*x(p),"y":y(origin)+ay*x(p),"z":y(p)}))
                .collect::<Loop>();
            let cutter = integer(
                &world
                    .iter()
                    .map(|p| point(number(p, axis), number(p, "z")))
                    .collect::<Loop>(),
            );
            if let Some((_, paths)) = grouped.iter_mut().find(|(d, _)| *d == depth) {
                paths.push(cutter);
            } else {
                grouped.push((depth, vec![cutter]));
            }
            pockets.push(json!({"id":format!("{}__{}",beam["id"].as_str().unwrap_or_default(),part["id"].as_str().unwrap_or_default()),"partId":part["id"],"kind":part["kind"],"depth":depth,"seatedPlan":seat,"worldContour":world}));
        }
    }
    let mut cutters = vec![];
    for (depth, paths) in grouped {
        for cut in op("union", &paths, &[])? {
            let world = cut
                .iter()
                .map(|p| json!({axis:x(p),cross:origin[cross],"z":y(p)}))
                .collect::<Loop>();
            cutters.push(json!({"inward":{"x":-x(normal),"y":-y(normal),"z":0},"pocket":{"depth":depth,"worldContour":world}}));
        }
    }
    Ok(json!({"pockets":pockets,"posts":posts,"cutters":cutters}))
}

pub fn post_beams(v: &Value) -> Result<Value, String> {
    let post = &v["post"];
    let mut cuts = vec![];
    for b in list(&v["beams"])? {
        let section = &b["section"];
        let axis = section["axis"].as_str().ok_or("Missing AA axis")?;
        let sign = number(section, "sign");
        let upper: Vec<[f64; 2]> =
            serde_json::from_value(section["upper"].clone()).map_err(|e| e.to_string())?;
        let lower: Vec<[f64; 2]> =
            serde_json::from_value(section["lower"].clone()).map_err(|e| e.to_string())?;
        for p in intersection(list(&post["points"])?, list(&b["points"])?)? {
            if area(&p).abs() <= 0.01 {
                continue;
            }
            let values = p.iter().map(|p| number(p, axis) * sign);
            let from = values.clone().fold(f64::INFINITY, f64::min);
            let to = values.fold(f64::NEG_INFINITY, f64::max);
            let z = |line: &[[f64; 2]], s| crate::supplier_plank::interpolate(line, s);
            let low = z(&lower, from).min(z(&lower, to));
            let high = z(&upper, from).max(z(&upper, to));
            let world = p
                .iter()
                .map(|p| json!({"x":p["x"],"y":p["y"],"z":low+0.1}))
                .collect::<Loop>();
            cuts.push(json!({"partId":b["id"],"kind":"stringer","points":b["points"],"lowerZ":low,"upperZ":high,"inward":{"x":0,"y":0,"z":1},"pocket":{"worldContour":world,"depth":high-low-0.1}}));
        }
    }
    Ok(json!({"cuts":cuts}))
}
