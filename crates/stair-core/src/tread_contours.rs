use serde_json::{json, Value};

const EPS: f64 = 1e-7;
type Point = [f64; 2];

fn scalar(v: &Value) -> Result<f64, String> {
    v.as_f64()
        .filter(|n| n.is_finite())
        .ok_or_else(|| "Invalid tread coordinate".into())
}

fn point(v: &Value) -> Result<Point, String> {
    Ok([scalar(&v["x"])?, scalar(&v["y"])?])
}

fn points(v: &Value) -> Result<Vec<Point>, String> {
    v.as_array()
        .ok_or("Missing tread contour")?
        .iter()
        .map(point)
        .collect()
}

fn to_json(p: Point) -> Value {
    json!({"x":p[0], "y":p[1]})
}

fn contour(p: &[Point]) -> Value {
    Value::Array(p.iter().copied().map(to_json).collect())
}

fn sub(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1]]
}
fn dot(a: Point, b: Point) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}
fn cross(a: Point, b: Point) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}

fn handed(v: &Value) -> Result<Value, String> {
    let mut p = points(&v["profile"])?;
    if v["right"] == true {
        for a in &mut p {
            a[1] = -a[1];
        }
    }
    let area = p
        .iter()
        .zip(p.iter().cycle().skip(1))
        .map(|(a, b)| cross(*a, *b))
        .sum::<f64>()
        * 0.5;
    if area < 0.0 {
        p.reverse();
    }
    let span = |axis: usize| {
        if p.is_empty() {
            return 0.;
        }
        let (lo, hi) = p
            .iter()
            .map(|q| q[axis])
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), x| {
                (lo.min(x), hi.max(x))
            });
        hi - lo
    };
    Ok(json!({"points":contour(&p),"area":area.abs(),"length":span(0),"width":span(1)}))
}

// Preserve concave stock corners and reversals. Stations at a rail vertex
// already contribute their endpoint, so only strictly interior vertices enter.
fn intervals(v: &Value) -> Result<Value, String> {
    let mut sides = Vec::new();
    for j in 0..2 {
        let rail = points(&v["sides"][j])?;
        let first = &v["from"][j];
        let last = &v["to"][j];
        let s0 = scalar(&first["index"])?;
        let s1 = scalar(&last["index"])?;
        let mut path = vec![point(&first["point"])?];
        for (i, p) in rail.iter().enumerate() {
            if i as f64 >= (s0 + EPS).ceil() && (i as f64) < s1 - EPS {
                path.push(*p);
            }
        }
        path.push(point(&last["point"])?);
        let mut out = vec![path[0]];
        for w in path.windows(3) {
            let u = sub(w[1], w[0]);
            let d = sub(w[2], w[1]);
            if cross(u, d).abs() > EPS * u[0].hypot(u[1]) * d[0].hypot(d[1]) || dot(u, d) < 0.0 {
                out.push(w[1]);
            }
        }
        out.push(*path.last().unwrap());
        sides.push(contour(&out));
    }
    Ok(Value::Array(sides))
}

fn strip(v: &Value) -> Result<Value, String> {
    let mut p = points(&v["stock"])?;
    for cut in v["cuts"].as_array().ok_or("Missing tread planes")? {
        let n = point(&cut["plane"]["n"])?;
        let c = scalar(&cut["plane"]["c"])?;
        let offset = scalar(&cut["offset"])?;
        let sign = scalar(&cut["sign"])?;
        let mut clipped = Vec::new();
        for (a, b) in p.iter().zip(p.iter().cycle().skip(1)) {
            let u = sign * (dot(*a, n) - c - offset);
            let w = sign * (dot(*b, n) - c - offset);
            if u >= 0. {
                clipped.push(*a);
            }
            if (u < 0.) != (w < 0.) {
                clipped.push([
                    a[0] + (b[0] - a[0]) * u / (u - w),
                    a[1] + (b[1] - a[1]) * u / (u - w),
                ]);
            }
        }
        p = clipped;
    }
    Ok(contour(&p))
}

fn crossing(frame: &Value, axis: usize, coord: f64) -> Result<Option<f64>, String> {
    let n = point(&frame["n"])?;
    let c = scalar(&frame["c"])?;
    Ok((n[1 - axis].abs() > 1e-8).then(|| (c - coord * n[axis]) / n[1 - axis]))
}

// AA uses measured setbacks along the receiving cheek. Keep the setback and
// the tongue depth in millimetres while the two nose planes move independently.
fn aa_profile(v: &Value) -> Result<Value, String> {
    let source = points(&v["source"])?;
    let mapped = points(&v["mapped"])?;
    if source.len() != mapped.len() {
        return Err("AA contour station count differs".into());
    }
    let depth = scalar(&v["depth"])?;
    let mut result = Vec::new();
    for (p, mut out) in source.into_iter().zip(mapped) {
        let mut supports = [None, None];
        for (axis, key) in ["x", "y"].iter().enumerate() {
            let faces = v["faces"][*key]
                .as_array()
                .ok_or("Missing AA bearing faces")?;
            for tongue in [false, true] {
                for f in faces {
                    let mouth = scalar(&f["face"])?;
                    let inward = scalar(&f["inward"])?;
                    if (p[axis] - mouth - if tongue { 12. * inward } else { 0. }).abs() < 0.015 {
                        let live = scalar(&f["liveMouth"])?;
                        supports[axis] =
                            Some((mouth, live, live + if tongue { depth * inward } else { 0. }));
                        break;
                    }
                }
                if supports[axis].is_some() {
                    break;
                }
            }
        }
        match supports {
            [Some(x), Some(y)] => out = [x.2, y.2],
            [None, None] => (),
            _ => {
                let axis = usize::from(supports[0].is_none());
                let (mouth, live, value) = supports[axis].unwrap();
                let mut gap = f64::INFINITY;
                let mut along = 0.;
                for i in 0..2 {
                    if let (Some(before), Some(after)) = (
                        crossing(&v["reference"][i], axis, mouth)?,
                        crossing(&v["live"][i], axis, live)?,
                    ) {
                        let d = p[1 - axis] - before;
                        if d.abs() < gap.abs() {
                            gap = d;
                            along = after;
                        }
                    }
                }
                if gap.is_finite() {
                    out[axis] = value;
                    out[1 - axis] = along + gap;
                }
            }
        }
        result.push(out);
    }
    Ok(contour(&result))
}

pub fn tread_contours(v: &Value) -> Result<Value, String> {
    match v["kind"].as_str() {
        Some("rayDepth") => ray_depth(v),
        Some("surveyedSide") => surveyed_side(v),
        Some("aaDepths") => aa_depths(v),
        Some("sideLengths") => side_lengths(v),
        Some("intervals") => intervals(v),
        Some("freeQuarter") => distribute_quarter(v, false),
        Some("postQuarter") => distribute_quarter(v, true),
        Some("strip") => strip(v),
        Some("aa") => aa_profile(v),
        Some("handed") => handed(v),
        _ => Err("Unknown tread contour operation".into()),
    }
}
fn distribute_quarter(v: &Value, at_post: bool) -> Result<Value, String> {
    let source = v["increments"]
        .as_array()
        .ok_or("Missing quarter increments")?;
    if source.is_empty() {
        return Err("Missing quarter angles".into());
    }
    let mut increments: Vec<_> = source.iter().map(scalar).collect::<Result<_, _>>()?;
    let wel = scalar(&v["wel"])?;
    let board = scalar(&v["board"])?;
    let lower = !at_post || v["lower"] == true;
    if !lower {
        increments.reverse();
    }
    let mut turn = 0.;
    let angles: Vec<_> = increments
        .iter()
        .enumerate()
        .map(|(i, step)| {
            // The supplier route sums radians at a post, degrees at a free corner.
            turn += if at_post {
                step * (std::f64::consts::PI / 180.)
            } else {
                *step
            };
            if i + 1 == increments.len() {
                std::f64::consts::FRAC_PI_2
            } else if at_post {
                turn
            } else {
                turn * (std::f64::consts::PI / 180.)
            }
        })
        .collect();
    let mut y = 0.;
    let mut x = 0.;
    let mut end_x = 0.;
    let mut before = 0.;
    let mut p1 = 0.;
    let target;
    let mut high;
    let (inset, outset) = if lower { (-wel, board) } else { (-board, wel) };
    if at_post {
        let post = &v["post"];
        y = scalar(&post[if lower { "yMin" } else { "yMax" }])?;
        x = scalar(&post["xMax"])?;
        end_x = scalar(&v["endX"])?;
        p1 = (end_x + scalar(&post["endGoing"])? - x) * angles[0].cos();
        target = (scalar(&v["middleY"])? - y) * if lower { 1. } else { -1. };
        high = (scalar(&post["length"])? + scalar(&post["width"])?)
            .max(2. * target.abs() + wel + board);
    } else {
        before = scalar(&v["before"])?;
        target = scalar(&v["after"])?;
        if before + board > 0. || target - wel < 0. {
            return Ok(Value::Null);
        }
        high = target - before;
    }
    let chains = |gap: f64| {
        let mut nose = before + inset;
        let mut back = before + outset;
        angles
            .iter()
            .enumerate()
            .map(|(i, angle)| {
                let cos = if !at_post && i + 1 == angles.len() {
                    0.
                } else {
                    angle.cos()
                };
                let sin = angle.sin();
                let project = |c: f64| c * if c < 0. { cos } else { sin };
                let chainage = |p: f64| p / if p < 0. { cos } else { sin };
                let plane = if at_post && i == 0 {
                    p1
                } else {
                    // On the free corner the new nose plane clears the full back
                    // edge of the previous board. The post instead spaces each
                    // corresponding face along its supporting cheek.
                    let back_offset = if at_post { outset } else { 0.0 };
                    (project(nose + gap) - inset).max(project(back + gap) - back_offset)
                };
                nose = chainage(plane + inset);
                back = chainage(plane + outset);
                chainage(plane)
            })
            .collect::<Vec<_>>()
    };
    let last = angles.len() - 1;
    if chains(0.)[last] > target + if at_post { 1e-6 } else { 1e-8 } {
        return Ok(Value::Null);
    }
    let mut low = 0.;
    for _ in 0..45 {
        let gap = (low + high) * 0.5;
        if chains(gap)[last] > target {
            high = gap;
        } else {
            low = gap;
        }
    }
    let mut settled = chains((low + high) * 0.5);
    settled[last] = target;
    let mut cuts:Vec<_>=angles.iter().zip(settled).map(|(&angle,chain)|{
        if at_post {
            json!({"x":x+chain.min(0.),"y":y+if lower{1.}else{-1.}*chain.max(0.),"angle":if lower{angle}else{std::f64::consts::PI-angle}})
        } else {json!({"angle":angle,"chain":chain})}
    }).collect();
    if !lower {
        cuts.pop();
        cuts.reverse();
        cuts.push(json!({"x":end_x,"y":y,"angle":std::f64::consts::PI}));
    }
    Ok(Value::Array(cuts))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reversed_concave_outline_keeps_stock_area() {
        let v = json!({"kind":"handed","right":true,"profile":[
            {"x":0,"y":0},{"x":40,"y":0},{"x":40,"y":10},{"x":10,"y":10},
            {"x":10,"y":30},{"x":0,"y":30}]});
        let out = tread_contours(&v).unwrap();
        assert_eq!(out["area"], 600.0);
        assert_eq!(out["points"][0], json!({"x":0.0,"y":-30.0}));
        assert_eq!(out["length"], 40.0);
        assert_eq!(out["width"], 30.0);
    }

    #[test]
    fn cut_stock_at_rotated_front_and_square_back() {
        let stock = json!([{"x":0,"y":0},{"x":10,"y":0},{"x":10,"y":10},{"x":0,"y":10}]);
        let cuts = json!([{"plane":{"n":{"x":1,"y":1},"c":5},"offset":1,"sign":1},
                        {"plane":{"n":{"x":1,"y":0},"c":8},"offset":0,"sign":-1}]);
        let p = strip(&json!({"stock":stock,"cuts":cuts})).unwrap();
        assert_eq!(p.as_array().unwrap().len(), 5);
        assert_eq!(handed(&json!({"profile":p})).unwrap()["area"], 62.0);
    }

    #[test]
    fn quarter_allots_inner_face_to_prescribed_end() {
        let v =
            json!({"increments":[20.,30.,40.],"before":-200.,"after":250.,"wel":45.,"board":14.});
        let cuts = distribute_quarter(&v, false).unwrap();
        let out = cuts.as_array().unwrap();
        assert!(out
            .windows(2)
            .all(|p| p[0]["chain"].as_f64().unwrap() < p[1]["chain"].as_f64().unwrap()));
        assert_eq!(out[2]["chain"], 250.);
        let invalid =
            json!({"before":-5.,"after":250.,"increments":[45.,45.],"wel":45.,"board":14.});
        assert!(distribute_quarter(&invalid, false).unwrap().is_null());
    }
}

fn ray_depth(v: &Value) -> Result<Value, String> {
    let path = points(&v["path"])?;
    let origin = point(&v["origin"])?;
    let normal = point(&v["normal"])?;
    let tolerance = scalar(&v["tolerance"])?;
    let mut distance = f64::INFINITY;
    for (a, b) in path.iter().zip(path.iter().cycle().skip(1)) {
        let edge = sub(*b, *a);
        let divisor = cross(normal, edge);
        if divisor.abs() < tolerance {
            continue;
        }
        let delta = sub(*a, origin);
        let along = cross(delta, edge) / divisor;
        let fraction = cross(delta, normal) / divisor;
        let accepted = if v["strict"] == true {
            fraction > -tolerance && fraction < 1. + tolerance
        } else {
            fraction >= -tolerance && fraction <= 1. + tolerance
        };
        if along > tolerance && accepted {
            distance = distance.min(along);
        }
    }
    Ok(if distance.is_finite() {
        json!(distance)
    } else {
        Value::Null
    })
}

fn surveyed_side(v: &Value) -> Result<Value, String> {
    let path = points(&v["path"])?;
    let front = point(&v["front"]["n"])?;
    let rear = point(&v["rear"]["n"])?;
    let front_c = scalar(&v["front"]["c"])?;
    let rear_c = scalar(&v["rear"]["c"])?;
    let offset = scalar(&v["offset"])?;
    let tag_front = |p| (dot(p, front) - front_c - offset).abs() < 1e-6;
    let tag_rear = |p| (dot(p, rear) - rear_c).abs() < 1e-6;
    let edges: Vec<_> = path
        .iter()
        .copied()
        .zip(path.iter().copied().cycle().skip(1))
        .collect();
    let Some(first) = edges
        .iter()
        .position(|&(a, b)| tag_front(a) && tag_front(b))
    else {
        return Ok(json!(0.0));
    };
    let mut side = 0;
    let mut lengths = [0.0f64; 2];
    for &(a, b) in edges.iter().cycle().skip(first).take(edges.len()) {
        if tag_rear(a) && tag_rear(b) {
            side = 1;
        } else if !tag_front(a) || !tag_front(b) {
            let delta = sub(b, a);
            lengths[side] += delta[0].hypot(delta[1]);
        }
    }
    Ok(json!(lengths[0].min(lengths[1])))
}

fn aa_depths(v: &Value) -> Result<Value, String> {
    let normal = point(&v["normal"])?;
    let origin = point(&v["origin"])?;
    let edge = points(&v["edge"])?;
    if edge.len() != 2 {
        return Err("Expected two AA nosing ends".into());
    }
    let cast = |p, face: &Value| -> Result<f64, String> {
        let n = point(&face["n"])?;
        let d = dot(normal, n);
        Ok(if d > 0.0001 {
            (scalar(&face["c"])? - dot(p, n)) / d
        } else {
            0.0
        })
    };
    Ok(
        json!({"going":cast(origin,&v["next"])?,"depth":cast(origin,&v["back"])?,
        "narrow":cast(edge[0],&v["back"])?.min(cast(edge[1],&v["back"])?).max(0.0)}),
    )
}

fn side_lengths(v: &Value) -> Result<Value, String> {
    let sides = v["sides"].as_array().ok_or("Missing tread sides")?;
    if sides.len() != 2 {
        return Err("Expected two tread sides".into());
    }
    let mut min = f64::INFINITY;
    for side in sides {
        let path = points(side)?;
        let length = path
            .windows(2)
            .map(|p| {
                let d = sub(p[1], p[0]);
                d[0].hypot(d[1])
            })
            .sum();
        min = min.min(length);
    }
    Ok(json!(min))
}
