use crate::pocket_collision::{edges, gap, P};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Tongue {
    points: Vec<P>,
    plan_curved: Option<bool>,
    pocket_id: String,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Root {
    corner: P,
    center: P,
    pocket_id: Option<String>,
    shoulder: Vec<(P, P, P)>,
    edges: Vec<usize>,
}
fn dist(a: P, b: P) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}
fn unit(v: P) -> P {
    let n = v.x.hypot(v.y);
    P {
        x: v.x / n,
        y: v.y / n,
    }
}
fn right(v: P) -> P {
    P { x: v.y, y: -v.x }
}
fn shift(a: P, v: P, d: f64) -> P {
    P {
        x: a.x + v.x * d,
        y: a.y + v.y * d,
    }
}
fn roots(contour: &[P], tongues: &[Tongue], radius: f64) -> Result<Vec<Root>, String> {
    let n = contour.len();
    let mut roots = Vec::new();
    for tongue in tongues {
        let pts = &tongue.points;
        if pts.len() < 4 || (tongue.plan_curved == Some(true) && !pts.len().is_multiple_of(2)) {
            return Err("Ongeldige lipcontour.".into());
        }
        let pairs = if tongue.plan_curved == Some(true) {
            [(0, pts.len() - 1), (pts.len() / 2 - 1, pts.len() / 2)]
        } else {
            [(0, 1), (3, 2)]
        };
        let middle = P {
            x: pts.iter().map(|p| p.x).sum::<f64>() / pts.len() as f64,
            y: pts.iter().map(|p| p.y).sum::<f64>() / pts.len() as f64,
        };
        for (r, t) in pairs {
            let ideal = unit(pts[t].minus(pts[r]));
            let mut best = None;
            let mut score = 0.999;
            for (i, &p) in contour.iter().enumerate() {
                if dist(p, pts[r]) > 0.08 {
                    continue;
                }
                for (j, forward) in [((i + n - 1) % n, false), ((i + 1) % n, true)] {
                    let s = unit(contour[j].minus(p)).dot(ideal);
                    if s > score {
                        score = s;
                        best = Some((i, forward));
                    }
                }
            }
            let (i, forward) = best.ok_or_else(|| {
                format!(
                    "De kopse flank van {} ontbreekt op het tredeblad.",
                    tongue.pocket_id
                )
            })?;
            let corner = contour[i];
            let side = right(ideal);
            let sign = if middle.minus(pts[r]).dot(side) > 0. {
                -1.
            } else {
                1.
            };
            let mut root = Root {
                corner,
                center: shift(corner, side, sign * (radius + 0.0001)),
                pocket_id: Some(tongue.pocket_id.clone()),
                shoulder: vec![],
                edges: vec![],
            };
            let mut j = i;
            let mut previous = None;
            loop {
                let k = if forward {
                    (j + n - 1) % n
                } else {
                    (j + 1) % n
                };
                let along = unit(contour[k].minus(contour[j]));
                if previous.is_some_and(|p| along.dot(p) < 0.985) {
                    break;
                }
                root.shoulder.push((contour[j], contour[k], along));
                root.edges.push(if forward { k } else { j });
                previous = Some(along);
                j = k;
                if j == i || dist(corner, contour[j]) > 2. * radius + 30. {
                    break;
                }
            }
            roots.push(root);
        }
    }
    for (i, &corner) in contour.iter().enumerate() {
        if roots.iter().any(|r| dist(r.corner, corner) < 0.08) {
            continue;
        }
        let prev = (i + n - 1) % n;
        let a = unit(corner.minus(contour[prev]));
        let b = unit(contour[(i + 1) % n].minus(corner));
        if a.cross(b).atan2(a.dot(b)) >= -0.09 {
            continue;
        }
        let direction = unit(P {
            x: a.y + b.y,
            y: -a.x - b.x,
        });
        roots.push(Root {
            corner,
            center: shift(corner, direction, radius + 0.0001),
            pocket_id: None,
            shoulder: vec![],
            edges: vec![prev, i],
        });
    }
    Ok(roots)
}
fn interval(origin: P, axis: P, endpoints: [P; 2], r: f64) -> Option<(f64, f64)> {
    // Endpoints are the four-decimal coordinates emitted in the NC program.
    let [a, b] = endpoints.map(|p| {
        let v = p.minus(origin);
        P {
            x: v.dot(axis),
            y: axis.cross(v),
        }
    });
    if a.y.min(b.y) >= r - 1e-7 || a.y.max(b.y) <= -r + 1e-7 {
        return None;
    }
    let mut xs = vec![];
    for p in [a, b] {
        if p.y.abs() <= r {
            let span = (r * r - p.y * p.y).sqrt();
            xs.extend([p.x - span, p.x + span]);
        }
    }
    if (b.y - a.y).abs() > 1e-7 {
        let dir = unit(b.minus(a));
        for side in [-r, r] {
            let t = -(a.y + side * dir.x) / (b.y - a.y);
            if (0. ..=1.).contains(&t) {
                xs.push(a.x - side * dir.y + t * (b.x - a.x));
            }
        }
    }
    xs.first().map(|_| {
        (
            xs.iter().copied().fold(f64::INFINITY, f64::min),
            xs.iter().copied().fold(f64::NEG_INFINITY, f64::max),
        )
    })
}
fn entries(
    contour: &[P],
    tongues: &[Tongue],
    roots: &[Root],
    path: &[P],
    radius: f64,
) -> Result<Vec<(usize, f64, P)>, String> {
    let mut cuts = Vec::new();
    for root in roots {
        let mut entry = None;
        let mut best = f64::INFINITY;
        for (i, ends) in path.windows(2).enumerate() {
            let p = ends[0];
            let edge = ends[1].minus(p);
            let d = edge.dot(edge);
            let t = (root.center.minus(p).dot(edge) / if d != 0. { d } else { 1. }).clamp(0., 1.);
            let q = shift(p, edge, t);
            let distance = dist(root.center, q);
            if distance > radius * 2. + 0.02 || distance >= best {
                continue;
            }
            if tongues
                .iter()
                .any(|t| edges(&t.points).any(|(a, b)| gap(root.center, q, a, b) < radius - 0.001))
            {
                continue;
            }
            if edges(contour).enumerate().any(|(j, (a, b))| {
                !root.edges.contains(&j) && gap(root.center, q, a, b) < radius - 0.001
            }) {
                continue;
            }
            best = distance;
            entry = Some((i, t, q));
        }
        cuts.push(entry.ok_or_else(|| {
            format!(
                "De hoekontlasting bij {} past niet met deze frees.",
                root.pocket_id.as_deref().unwrap_or("het wangverstek")
            )
        })?);
    }
    Ok(cuts)
}
pub fn curved_tongue(data: &Value) -> Result<Value, String> {
    let parse_pts =
        |key: &str| serde_json::from_value::<Vec<P>>(data[key].clone()).map_err(|e| e.to_string());
    let contour = parse_pts("contour")?;
    let tongues: Vec<Tongue> =
        serde_json::from_value(data["tongues"].clone()).map_err(|e| e.to_string())?;
    let radius = data["radius"]
        .as_f64()
        .filter(|v| *v > 0.)
        .ok_or("Ongeldige freesstraal.")?;
    if contour.len() < 3 {
        return Err("Ongeldige tredecontour.".into());
    }
    if data["kind"] == "curvedRoots" {
        return Ok(json!(roots(&contour, &tongues, radius)?));
    }
    let path = parse_pts("path")?;
    let roots: Vec<Root> =
        serde_json::from_value(data["roots"].clone()).map_err(|e| e.to_string())?;
    let cuts = entries(&contour, &tongues, &roots, &path, radius)?;
    let mut by_segment = vec![Vec::new(); path.len()];
    let mut reliefs = Vec::new();
    let rounded = |p: P| P {
        x: crate::machining_program::nc_four(p.x).parse().unwrap(),
        y: crate::machining_program::nc_four(p.y).parse().unwrap(),
    };
    let endpoints: Vec<_> = cuts
        .iter()
        .zip(&roots)
        .map(|(cut, r)| [rounded(cut.2), rounded(r.center)])
        .collect();
    for (i, r) in roots.iter().enumerate() {
        let (segment, t, entry) = cuts[i];
        by_segment[segment].push((t, entry, r.center));
        let mut relief = json!({"corner":r.corner,"center":r.center,"entry":entry,"pocketId":r.pocket_id,"radius":radius});
        if let Some(id) = &r.pocket_id {
            let mut left = 0.;
            for &(p, q, along) in &r.shoulder {
                let length = dist(p, q);
                let mut cursor = 0.;
                let mut intervals: Vec<_> = endpoints
                    .iter()
                    .filter_map(|&pts| interval(p, along, pts, radius))
                    .collect();
                intervals.sort_by(|a, b| a.0.total_cmp(&b.0));
                for (a, b) in intervals {
                    if b <= 0. || a >= length {
                        continue;
                    }
                    left += (a - cursor).max(0.);
                    cursor = cursor.max(length.min(b));
                }
                left += (length - cursor).max(0.);
            }
            if left <= 0.001 {
                return Err(format!("Er blijft geen dragende schouder naast {id} over."));
            }
            relief["remainingShoulderLength"] = json!(left);
        }
        reliefs.push(relief);
    }
    let mut route = vec![];
    for (i, p) in path.into_iter().enumerate() {
        route.push(p);
        by_segment[i].sort_by(|a, b| a.0.total_cmp(&b.0));
        for &(_, q, center) in &by_segment[i] {
            route.extend([q, center, q]);
        }
    }
    Ok(json!({"path":route,"reliefs":reliefs}))
}
