use crate::pocket_collision::P;
use serde::Deserialize;
use serde_json::{json, Value};
use std::f64::consts::{FRAC_PI_4, PI};

const EPS: f64 = 1e-7;
#[derive(Deserialize)]
struct Tongue {
    #[serde(rename = "pocketId")]
    pocket_id: Option<String>,
    points: [P; 4],
}
fn unit(v: P) -> P {
    let n = v.x.hypot(v.y);
    P {
        x: v.x / n,
        y: v.y / n,
    }
}
fn normal(v: P) -> P {
    P { x: v.y, y: -v.x }
}
fn shift(p: P, v: P, d: f64) -> Value {
    json!({"x":p.x+v.x*d,"y":p.y+v.y*d})
}
fn dist(p: P, q: P) -> f64 {
    (p.x - q.x).hypot(p.y - q.y)
}
pub fn tread_joins(data: &Value) -> Result<Value, String> {
    let contour: Vec<P> =
        serde_json::from_value(data["contour"].clone()).map_err(|e| e.to_string())?;
    let tongues: Vec<Tongue> =
        serde_json::from_value(data["tongues"].clone()).map_err(|e| e.to_string())?;
    let radius = data["radius"]
        .as_f64()
        .filter(|v| *v > 0.)
        .ok_or("Ongeldige freesstraal.")?;
    let n = contour.len();
    if n < 3 {
        return Err("Ongeldige tredecontour.".into());
    }
    let mut joins = Vec::with_capacity(n);
    for (i, &corner) in contour.iter().enumerate() {
        let (prev, next) = (contour[(i + n - 1) % n], contour[(i + 1) % n]);
        let (incoming, outgoing) = (unit(corner.minus(prev)), unit(next.minus(corner)));
        let (before, after) = (normal(incoming), normal(outgoing));
        let turn = incoming.cross(outgoing).atan2(incoming.dot(outgoing));
        if turn.abs() < EPS {
            joins.push(json!({"points":[shift(corner,before,radius)]}));
            continue;
        }
        if PI - turn.abs() < EPS {
            return Err("De tredecontour bevat een teruglopende kant.".into());
        }
        if turn > 0. {
            let start = before.y.atan2(before.x);
            let sectors = turn / FRAC_PI_4;
            let nearest = sectors.round();
            let count = if (sectors - nearest).abs() < 1e-12 {
                nearest
            } else {
                sectors.ceil()
            }
            .max(1.) as usize;
            let angle = turn / count as f64;
            let mut pts = vec![shift(corner, before, radius)];
            for k in 0..count {
                let mid = start + (k as f64 + 0.5) * angle;
                pts.push(shift(
                    corner,
                    P {
                        x: mid.cos(),
                        y: mid.sin(),
                    },
                    radius / (angle / 2.).cos(),
                ));
            }
            pts.push(shift(corner, after, radius));
            joins.push(json!({"points":pts}));
            continue;
        }
        let bisector = unit(P {
            x: before.x + after.x,
            y: before.y + after.y,
        });
        let entry = shift(corner, bisector, radius / before.dot(bisector));
        let (mut axis, mut walk, mut pocket) = (bisector, 0, None);
        'flank: for tongue in &tongues {
            for (root, tip) in [(0, 1), (3, 2)] {
                if dist(corner, tongue.points[root]) > EPS {
                    continue;
                }
                if dist(prev, tongue.points[tip]) < EPS {
                    axis = before;
                    walk = 1;
                } else if dist(next, tongue.points[tip]) < EPS {
                    axis = after;
                    walk = -1;
                } else {
                    return Err("De flank van een insteeklip ontbreekt in de tredecontour.".into());
                }
                pocket = tongue.pocket_id.as_deref();
                break 'flank;
            }
        }
        let center = shift(corner, axis, radius);
        joins.push(json!({"points":[entry,center,entry],"relief":{"corner":data["contour"][i],"entry":entry,"center":center,"radius":radius,"pocketId":pocket},"shoulderWalk":walk}));
    }
    Ok(Value::Array(joins))
}
