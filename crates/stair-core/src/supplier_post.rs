use crate::{contour_boolean::contour_boolean, number};
use serde_json::{json, Value};

fn list(v: &Value) -> Result<&Vec<Value>, String> {
    v.as_array().ok_or_else(|| "Missing post ring".into())
}
fn plan(points: &Value) -> Result<Value, String> {
    Ok(json!([[list(points)?
        .iter()
        .map(|p| [number(p, "x"), number(p, "y")])
        .collect::<Vec<_>>()]]))
}
fn boolean(op: &str, groups: Vec<&Value>) -> Result<Value, String> {
    contour_boolean(&json!({"op":op,"groups":groups}))
}
fn cap(faces: &mut Vec<Value>, shape: &Value, z: f64, up: bool) -> Result<(), String> {
    for polygon in list(shape)? {
        let mut flat = vec![];
        let mut holes: Vec<usize> = vec![];
        for (i, ring) in list(polygon)?.iter().enumerate() {
            if i > 0 {
                holes.push(flat.len() / 2);
            }
            let ring = list(ring)?;
            for p in ring.iter().take(ring.len().saturating_sub(1)) {
                flat.extend([
                    p[0].as_f64().ok_or("Missing X")?,
                    p[1].as_f64().ok_or("Missing Y")?,
                ]);
            }
        }
        let indices: Vec<u32> = rearcut::earcut(&flat, &holes, 2);
        for triangle in indices.chunks_exact(3) {
            let mut corners = triangle
                .iter()
                .map(|i| json!({"x":flat[2*(*i as usize)],"y":flat[2*(*i as usize)+1],"z":z}))
                .collect::<Vec<_>>();
            if !up {
                corners.reverse();
            }
            faces.push(json!(corners));
        }
    }
    Ok(())
}
pub fn aa_shell(v: &Value) -> Result<Value, String> {
    let post = &v["post"];
    let stock = plan(&post["points"])?;
    let low = number(post, "lowerZ");
    let high = number(post, "upperZ");
    let mut cuts = vec![];
    let mut levels = vec![low, high];
    for h in list(&v["housings"])? {
        let a = number(h, "lowerZ").max(low);
        let b = number(h, "upperZ").min(high);
        if b > a {
            cuts.push((a, b, plan(&h["points"])?));
            levels.extend([a, b]);
        }
    }
    levels.sort_by(f64::total_cmp);
    levels.dedup();
    let mut faces = vec![];
    let mut volume = 0.0;
    for (i, &z) in levels.iter().enumerate() {
        let next = levels.get(i + 1).copied();
        let intervals = |pred: &dyn Fn(f64, f64) -> bool| {
            cuts.iter()
                .filter(|(a, b, _)| pred(*a, *b))
                .map(|(_, _, p)| p)
                .collect::<Vec<_>>()
        };
        let active = intervals(&|a, b| next.is_some_and(|n| a < n && b > z));
        let difference = |base: &Value, subtract: &[&Value]| {
            boolean(
                "difference",
                std::iter::once(base)
                    .chain(subtract.iter().copied())
                    .collect(),
            )
        };
        let shape = if next.is_some() {
            difference(&stock, &active)?
        } else {
            json!([])
        };
        if i == 0 {
            cap(&mut faces, &shape, z, false)?;
        } else {
            let below = intervals(&|a, b| a < z && b >= z);
            if next.is_none() {
                cap(&mut faces, &difference(&stock, &below)?, z, true)?;
            } else {
                for (changes, covered, up) in [
                    (intervals(&|a, _| a == z), &below, true),
                    (intervals(&|_, b| b == z), &active, false),
                ] {
                    if changes.is_empty() {
                        continue;
                    }
                    let added = difference(&boolean("union", changes)?, covered)?;
                    if !list(&added)?.is_empty() {
                        cap(
                            &mut faces,
                            &boolean("intersection", vec![&stock, &added])?,
                            z,
                            up,
                        )?;
                    }
                }
            }
        }
        if let Some(next) = next {
            for poly in list(&shape)? {
                for ring in list(poly)? {
                    for edge in list(ring)?.windows(2) {
                        let a = &edge[0];
                        let b = &edge[1];
                        let xy = |p: &Value, z| json!({"x":p[0],"y":p[1],"z":z});
                        let cross = a[0].as_f64().unwrap() * b[1].as_f64().unwrap()
                            - a[1].as_f64().unwrap() * b[0].as_f64().unwrap();
                        volume += cross * (next - z) / 2.0;
                        faces.push(json!([xy(a, z), xy(b, z), xy(b, next), xy(a, next)]));
                    }
                }
            }
        }
    }
    Ok(json!({"faces":faces,"volume":volume}))
}

fn rings(polygon: &Value) -> Result<Vec<Vec<Value>>, String> {
    let shapes = crate::post_contours(&json!({"kind":"houses","surveyed":false,"rings":polygon}))?;
    list(&shapes)?.iter().map(|p| list(p).cloned()).collect()
}
fn area(points: &[Value]) -> f64 {
    points
        .iter()
        .zip(points.iter().cycle().skip(1))
        .map(|(p, q)| number(p, "x") * number(q, "y") - number(p, "y") * number(q, "x"))
        .sum::<f64>()
        / 2.0
}
fn touches(points: &[Value], post: &Value) -> bool {
    points
        .iter()
        .zip(points.iter().cycle().skip(1))
        .any(|(a, b)| {
            [
                ("x", "y", "xMin", "yMin", "yMax"),
                ("x", "y", "xMax", "yMin", "yMax"),
                ("y", "x", "yMin", "xMin", "xMax"),
                ("y", "x", "yMax", "xMin", "xMax"),
            ]
            .iter()
            .any(|&(axis, other, face, low, high)| {
                (number(a, axis) - number(post, face)).abs() < 1e-6
                    && (number(b, axis) - number(post, face)).abs() < 1e-6
                    && number(post, high).min(number(a, other).max(number(b, other)))
                        - number(post, low).max(number(a, other).min(number(b, other)))
                        > 1e-6
            })
        })
}
fn horizontal(p: &[Value], z: f64, up: bool) -> Value {
    let mut points = p
        .iter()
        .map(|p| json!({"x":p["x"],"y":p["y"],"z":z}))
        .collect::<Vec<_>>();
    if !up {
        points.reverse();
    }
    json!(points)
}
fn walls(faces: &mut Vec<Value>, points: &[Value], low: f64, high: f64) {
    if high <= low + 1e-6 {
        return;
    }
    let at = |p: &Value, z| json!({"x":p["x"],"y":p["y"],"z":z});
    for (a, b) in points.iter().zip(points.iter().cycle().skip(1)) {
        faces.push(json!([at(a, low), at(b, low), at(b, high), at(a, high)]));
    }
}

pub fn devries_post(v: &Value) -> Result<Value, String> {
    let mut post = v["post"].clone();
    let stock = crate::post_contours(
        &json!({"kind":"stock","points":v["points"],"lowerZ":post["lowerZ"],"upperZ":post["upperZ"]}),
    )?;
    for key in ["points", "yMin", "yMax"] {
        post[key] = stock[key].clone();
    }
    let plan_stock = plan(&post["points"])?;
    let housing = number(&post, "housing");
    let clearance = number(&post, "clearance");
    let mut ids = vec![];
    let mut pockets = vec![];
    let mut removed = 0.0;
    for tread in list(&v["treads"])? {
        let mut cuts = vec![];
        if housing != 0.0 {
            let partner = plan(&tread["points"])?;
            let overlaps = boolean("intersection", vec![&plan_stock, &partner])?;
            let contours = list(&overlaps)?
                .iter()
                .map(|poly| poly[0].clone())
                .collect::<Vec<_>>();
            cuts = rings(&json!(contours))?;
        }
        if cuts.is_empty() && !touches(list(&tread["points"])?, &post) {
            continue;
        }
        ids.push(tread["id"].clone());
        let elevation = number(tread, "elevation");
        let low = elevation - number(tread, "thickness") - clearance / 2.0;
        let high = elevation + clearance / 2.0;
        for (i, p) in cuts.into_iter().enumerate() {
            removed += area(&p).abs() * (high - low);
            let suffix = if i == 0 {
                String::new()
            } else {
                format!("-{}", i + 1)
            };
            pockets.push(json!({"id":format!("{}-H-{}{}",post["id"].as_str().ok_or("Missing post id")?,tread["step"],suffix),"treadId":tread["id"],"points":p,"lowerZ":low,"upperZ":high,"depth":housing}));
        }
    }
    let stock_points = list(&post["points"])?;
    let low = number(&post, "lowerZ");
    let high = number(&post, "upperZ");
    let mut faces = vec![
        horizontal(stock_points, low, false),
        horizontal(stock_points, high, true),
    ];
    let mut z = low;
    for pocket in &mut pockets {
        let lower = number(pocket, "lowerZ");
        let upper = number(pocket, "upperZ");
        walls(&mut faces, stock_points, z, lower);
        let remaining = boolean("difference", vec![&plan_stock, &plan(&pocket["points"])?])?;
        let mut lands = vec![];
        for poly in list(&remaining)? {
            let parts = rings(poly)?;
            lands.push(parts.iter().map(|p| area(p)).sum::<f64>());
            for part in parts {
                walls(&mut faces, &part, lower, upper);
            }
        }
        if lands.len() > 1 {
            lands.sort_by(f64::total_cmp);
            lands.pop();
            pocket["cornerLandsMm2"] = json!(lands);
        }
        let points = list(&pocket["points"])?;
        faces.push(horizontal(points, lower, true));
        faces.push(horizontal(points, upper, false));
        z = upper;
    }
    walls(&mut faces, stock_points, z, high);
    let blank = number(&post, "length") * number(&post, "width") * number(&post, "height") / 1e9;
    post["blankVolume"] = json!(blank);
    post["volume"] = json!(blank - removed / 1e9);
    post["pockets"] = json!(pockets);
    post["connectedTreadIds"] = json!(ids);
    post["meshFaces"] = json!(faces);
    Ok(post)
}
fn surveyed_overlap(points: &Value, post: &Value) -> Result<Vec<Vec<Value>>, String> {
    let intersection = boolean("intersection", vec![&plan(points)?, &plan(post)?])?;
    let rings = list(&intersection)?
        .iter()
        .map(|p| p[0].clone())
        .collect::<Vec<_>>();
    let overlaps = crate::post_contours(&json!({"kind":"houses","surveyed":true,"rings":rings}))?;
    list(&overlaps)?.iter().map(|p| list(p).cloned()).collect()
}
pub fn aa_connections(v: &Value) -> Result<Value, String> {
    let post = &v["post"];
    let mut cuts = list(&v["cuts"])?.clone();
    let mut pockets = vec![];
    let mut connections = vec![];
    let mut details = vec![];
    let lower = number(post, "lowerZ");
    let upper = number(post, "upperZ");
    let depth = number(post, "housing");
    for member in list(&v["parts"])? {
        let high = number(member, "elevation");
        let low = high - number(member, "thickness");
        if high <= lower || low >= upper {
            continue;
        }
        let mut overlaps = surveyed_overlap(&member["points"], &post["points"])?;
        let tread = member["step"].is_number();
        if overlaps.is_empty() {
            if tread && depth == 0.0 && touches(list(&member["points"])?, post) {
                connections.push(member["id"].clone());
            }
            continue;
        }
        if tread {
            connections.push(member["id"].clone());
            for (i, p) in overlaps.iter_mut().enumerate() {
                if area(p) <= 0.0 {
                    p.reverse();
                }
                pockets.push(json!({"id":format!("{}-H-{}-{i}",post["id"].as_str().ok_or("Missing AA post id")?,member["step"]),"treadId":member["id"],"points":p,"lowerZ":low,"upperZ":high,"depth":depth}));
            }
        } else {
            details.push(member["id"].clone());
        }
        cuts.push(json!({"partId":member["id"],"kind":member["kind"],"points":member["points"],"lowerZ":low,"upperZ":high}));
    }
    let mut mortises = vec![];
    for cut in &cuts {
        for ring in surveyed_overlap(&cut["points"], &post["points"])? {
            mortises.push(json!({"partId":cut["partId"],"kind":cut["kind"],"points":ring,"partnerPlan":cut["points"],"lowerZ":number(cut,"lowerZ").max(lower),"upperZ":number(cut,"upperZ").min(upper)}));
        }
    }
    Ok(
        json!({"cuts":cuts,"pockets":pockets,"connections":connections,"details":details,"mortises":mortises}),
    )
}
