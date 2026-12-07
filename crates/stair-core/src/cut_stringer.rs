use super::number;
use serde_json::{json, Value};

fn x(p: &Value) -> f64 {
    number(p, "x")
}
fn z(p: &Value) -> f64 {
    number(p, "z")
}
fn section_point(x: f64, z: f64) -> Value {
    json!({"x":x,"z":z})
}
fn plan_point(x: f64, y: f64) -> Value {
    json!({"x":x,"y":y})
}
fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

type Xz = (f64, f64);

fn turn(a: Xz, b: Xz, c: Xz) -> f64 {
    (b.0 - a.0) * (c.1 - b.1) - (b.1 - a.1) * (c.0 - b.0)
}

fn encloses(a: Xz, b: Xz, c: Xz, p: Xz) -> bool {
    (c.0 - p.0) * (a.1 - p.1) >= (a.0 - p.0) * (c.1 - p.1)
        && (a.0 - p.0) * (b.1 - p.1) >= (b.0 - p.0) * (a.1 - p.1)
        && (b.0 - p.0) * (c.1 - p.1) >= (c.0 - p.0) * (b.1 - p.1)
}

// The notched section is a single simple ring. Clip ears in perimeter order,
// starting at the last inserted corner, to preserve existing IFC face indices.
fn prism_faces(section: &[Value], vertices: &[Value]) -> Result<Vec<Vec<usize>>, String> {
    let n = section.len();
    let pts: Vec<_> = section.iter().map(|p| (x(p), z(p))).collect();
    let area: f64 = pts
        .iter()
        .zip(pts.iter().cycle().skip(1))
        .map(|(p, q)| p.0 * q.1 - q.0 * p.1)
        .sum();
    let mut ring: Vec<_> = (0..n).collect();
    if area < 0.0 {
        ring.reverse();
    }
    let mut faces = Vec::with_capacity(n * 3);
    let mut at = n - 1;
    let mut skipped = 0;
    while ring.len() > 2 {
        let count = ring.len();
        let a = ring[(at + count - 1) % count];
        let b = ring[at];
        let c = ring[(at + 1) % count];
        let blocked = turn(pts[a], pts[b], pts[c]) <= 0.0
            || ring.iter().enumerate().any(|(i, &p)| {
                p != a
                    && p != b
                    && p != c
                    && pts[a] != pts[p]
                    && encloses(pts[a], pts[b], pts[c], pts[p])
                    && turn(
                        pts[ring[(i + count - 1) % count]],
                        pts[p],
                        pts[ring[(i + 1) % count]],
                    ) <= 0.0
            });
        if blocked {
            skipped += 1;
            if skipped == count {
                return Err("De keepboomdoorsnede heeft geen gesloten zaagcontour.".into());
            }
            at = (at + 1) % count;
        } else {
            faces.push(vec![a, b, c]);
            faces.push(vec![c + n, b + n, a + n]);
            ring.remove(at);
            at %= ring.len();
            skipped = 0;
        }
    }
    for i in 0..n {
        let j = (i + 1) % n;
        faces.push(vec![i, j, j + n, i + n]);
    }
    let coords: Vec<_> = vertices
        .iter()
        .map(|v| [x(v), number(v, "y"), z(v)])
        .collect();
    let mut volume = 0.0;
    for face in &faces {
        let [ax, ay, az] = coords[face[0]];
        for edge in face[1..].windows(2) {
            let [bx, by, bz] = coords[edge[0]];
            let [cx, cy, cz] = coords[edge[1]];
            volume +=
                ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
        }
    }
    if volume < 0.0 {
        for face in &mut faces {
            face.reverse();
        }
    }
    Ok(faces)
}

/// Keepboom section, triangulated solid, sawn blank and stock contour.
pub fn cut_stringer_blank(data: &Value) -> Result<Value, String> {
    let stair = &data["stair"];
    let flight = &data["flight"];
    let normal = &data["normal"];
    let side = data["side"].as_i64().ok_or("Missing stringer side")?;
    if side != 1 && side != -1 {
        return Err("Stringer side must be -1 or 1".into());
    }
    let rise = number(flight, "rise");
    let base = number(flight, "baseElevation");
    let going = number(stair, "going");
    let tread_thickness = number(stair, "treadThickness");
    let thickness = number(stair, "stringerThickness");
    let depth = number(stair, "stringerDepth");
    let nose = number(stair, "nosing");
    let closed = stair["riserBoards"] == "closed";
    let automatic = stair["riserPosition"] != "manual";
    let on_landing = flight["index"].as_i64().unwrap_or(0) > 0
        && closed
        && automatic
        && matches!(
            stair["riserJoint"].as_str(),
            Some("rear-butt" | "rear-fixed" | "full-contour")
        );
    let entry = flight["index"].as_i64().unwrap_or(0) > 0 && !on_landing;
    let rear_seat = stair["wel"].as_f64().unwrap_or(0.0)
        + if closed && automatic && stair["riserJoint"] == "housed" {
            number(stair, "riserThickness")
        } else {
            0.0
        };
    let bearing = if on_landing {
        (going / 2.0).min(thickness)
    } else {
        0.0
    };
    let start_x = if entry { -going } else { -nose - bearing };
    let mut top = Vec::<Value>::new();
    if entry {
        let landing = number(stair, "landingThickness");
        let level = base
            - if landing == 0.0 {
                tread_thickness
            } else {
                landing
            };
        top.push(section_point(start_x, level));
        top.push(section_point(-nose + rear_seat, level));
    }
    let tread_count = flight["treadCount"].as_i64().unwrap_or(0);
    for step in 0..tread_count {
        let level = base + (step + 1) as f64 * rise - tread_thickness;
        let seat_start = if step == 0 && !entry {
            -nose
        } else {
            step as f64 * going - nose + rear_seat
        };
        if step == 0 && on_landing {
            let bevel = (rise * bearing / going).min((rise - tread_thickness) / 2.0);
            top.push(section_point(start_x, level - bevel));
        }
        top.push(section_point(seat_start, level));
        top.push(section_point(
            (step + 1) as f64 * going - nose + rear_seat,
            level,
        ));
    }
    let mut compact = Vec::<Value>::new();
    for p in top {
        if compact
            .last()
            .is_none_or(|last| x(last) != x(&p) || z(last) != z(&p))
        {
            compact.push(p);
        }
    }
    if compact.is_empty() {
        return Err("Ongeldige keepboomdoorsnede.".into());
    }
    let slope = rise / going;
    let intercept = compact
        .iter()
        .map(|p| z(p) - slope * (x(p) - start_x))
        .fold(f64::INFINITY, f64::min)
        - depth;
    let end_x = tread_count as f64 * going - nose + rear_seat;
    let support_z = if on_landing { base } else { 0.0 };
    let bottom_at = |station: f64| intercept + slope * (station - start_x);
    let mut section = compact.clone();
    section.push(section_point(end_x, bottom_at(end_x).max(support_z)));
    let knee = start_x + (support_z - intercept) / slope;
    if knee > start_x && knee < end_x {
        section.push(section_point(knee, support_z));
    }
    section.push(section_point(start_x, bottom_at(start_x).max(support_z)));
    let area = (0..section.len())
        .map(|i| {
            let p = &section[i];
            let q = &section[(i + 1) % section.len()];
            x(p) * z(q) - x(q) * z(p)
        })
        .sum::<f64>()
        .abs()
        / 2.0;
    if !(area > 0.0 && depth > 0.0 && thickness > 0.0) {
        return Err("Ongeldige keepboomdoorsnede.".into());
    }
    let center_y = side as f64 * (number(stair, "width") / 2.0 - thickness / 2.0);
    let origin = &flight["origin"];
    let direction = &flight["direction"];
    let world = |p: &Value, offset: f64| {
        json!({
        "x":number(origin,"x")+number(direction,"x")*x(p)+number(normal,"x")*(center_y+offset),
        "y":number(origin,"y")+number(direction,"y")*x(p)+number(normal,"y")*(center_y+offset),"z":z(p)})
    };
    let vertices: Vec<Value> = section
        .iter()
        .map(|p| world(p, -thickness / 2.0))
        .chain(section.iter().map(|p| world(p, thickness / 2.0)))
        .collect();
    let faces = prism_faces(&section, &vertices)?;
    let mesh: Vec<Vec<&Value>> = faces
        .iter()
        .map(|f| f.iter().map(|&i| &vertices[i]).collect())
        .collect();
    let c = 1.0_f64.hypot(slope);
    let stock: Vec<(f64, f64)> = section
        .iter()
        .map(|p| {
            (
                ((x(p) - start_x) + slope * z(p)) / c,
                (z(p) - slope * (x(p) - start_x)) / c,
            )
        })
        .collect();
    let min_u = stock.iter().map(|p| p.0).fold(f64::INFINITY, f64::min);
    let max_u = stock.iter().map(|p| p.0).fold(f64::NEG_INFINITY, f64::max);
    let min_v = stock.iter().map(|p| p.1).fold(f64::INFINITY, f64::min);
    let max_v = stock.iter().map(|p| p.1).fold(f64::NEG_INFINITY, f64::max);
    let outline: Vec<Value> = stock
        .iter()
        .map(|p| plan_point(round3(p.0 - min_u), round3(p.1 - min_v)))
        .collect();
    let stock_length = max_u - min_u;
    let stock_width = max_v - min_v;
    let center_x = number(origin, "x")
        + number(direction, "x") * (start_x + end_x) / 2.0
        + number(normal, "x") * center_y;
    let center_y_plan = number(origin, "y")
        + number(direction, "y") * (start_x + end_x) / 2.0
        + number(normal, "y") * center_y;
    let half_run = (end_x - start_x) / 2.0;
    let half_width = thickness / 2.0;
    let mut corners = Vec::<Value>::new();
    for along in [-1.0, 1.0] {
        for across in [-1.0, 1.0] {
            corners.push(plan_point(
                center_x
                    + number(direction, "x") * along * half_run
                    + number(normal, "x") * across * half_width,
                center_y_plan
                    + number(direction, "y") * along * half_run
                    + number(normal, "y") * across * half_width,
            ));
        }
    }
    let points = [
        corners[0].clone(),
        corners[2].clone(),
        corners[3].clone(),
        corners[1].clone(),
    ];
    let svg_points = points
        .iter()
        .map(|p| format!("{:.2},{:.2}", number(p, "x"), number(p, "y")))
        .collect::<Vec<_>>()
        .join(" ");
    let mark = stair["mark"].as_str().unwrap_or("");
    let index = flight["index"].as_i64().unwrap_or(0);
    Ok(
        json!({"id":format!("{mark}-WG{}-{}",index+1,if side>0 {"L"} else {"R"}),
        "flightIndex":index,"side":side,"profile":"cut",
        "name":format!("Keepboom {} · {}",if side>0 {"links"} else {"rechts"},flight["label"].as_str().unwrap_or("")),
        "length":stock_length,"width":stock_width,"thickness":thickness,"volume":area*thickness/1e9,
        "blankVolume":stock_length*stock_width*thickness/1e9,"minWeb":depth,
        "section":section,"outline":outline,"vertices":vertices,"faces":faces,"meshFaces":mesh,
        "topEdge":[world(&compact[0],0.0),world(compact.last().unwrap(),0.0)],
        "points":points,"svgPoints":svg_points}),
    )
}
