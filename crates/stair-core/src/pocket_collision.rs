use serde::Deserialize;
use serde_json::Value;

const EPS: f64 = 1e-7;
#[derive(Clone, Copy, Deserialize, serde::Serialize)]
pub(crate) struct P {
    pub(crate) x: f64,
    pub(crate) y: f64,
}
impl P {
    pub(crate) fn minus(self, b: P) -> P {
        P {
            x: self.x - b.x,
            y: self.y - b.y,
        }
    }
    pub(crate) fn dot(self, b: P) -> f64 {
        self.x * b.x + self.y * b.y
    }
    pub(crate) fn cross(self, b: P) -> f64 {
        self.x * b.y - self.y * b.x
    }
}
#[derive(Deserialize)]
struct Plane {
    p: P,
    normal: P,
}
#[derive(Deserialize)]
struct Polygon {
    points: Vec<P>,
    #[serde(default)]
    planes: Vec<Plane>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Op {
    id: String,
    tread_id: String,
    riser_id: Option<String>,
    #[serde(rename = "loop")]
    outline: Polygon,
    ring: Vec<P>,
    relief: Vec<P>,
    relief_roots: Option<Vec<P>>,
    #[serde(default)]
    full_contour: bool,
    #[serde(default)]
    shared_with_treads: Vec<String>,
}
pub(crate) fn edges(p: &[P]) -> impl Iterator<Item = (P, P)> + '_ {
    p.iter().copied().zip(p.iter().copied().cycle().skip(1))
}
fn point_segment(p: P, a: P, b: P) -> f64 {
    let e = b.minus(a);
    let d = e.dot(e);
    let t = (p.minus(a).dot(e) / if d != 0. { d } else { 1. }).clamp(0., 1.);
    (p.x - (a.x + e.x * t)).hypot(p.y - (a.y + e.y * t))
}
pub(crate) fn gap(a: P, b: P, c: P, d: P) -> f64 {
    let ab = b.minus(a);
    let cd = d.minus(c);
    let det = ab.cross(cd);
    if det.abs() > EPS {
        let ac = c.minus(a);
        let t = ac.cross(cd) / det;
        let u = ac.cross(ab) / det;
        if (0.0..=1.0).contains(&t) && (0.0..=1.0).contains(&u) {
            return 0.;
        }
    }
    point_segment(a, c, d)
        .min(point_segment(b, c, d))
        .min(point_segment(c, a, b))
        .min(point_segment(d, a, b))
}
pub(crate) fn inside(p: P, ring: &[P]) -> bool {
    edges(ring).fold(false, |state, (a, b)| {
        state ^ ((a.y > p.y) != (b.y > p.y) && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y))
    })
}
impl Op {
    fn excursions(&self) -> impl Iterator<Item = (P, P)> + '_ {
        self.relief.iter().copied().enumerate().map(|(i, end)| {
            let start = self
                .relief_roots
                .as_ref()
                .and_then(|v| v.get(i))
                .copied()
                .unwrap_or_else(|| self.ring[i]);
            (start, end)
        })
    }
    fn near(&self, other: &Self, radius: f64) -> bool {
        let target = &other.outline;
        self.excursions().any(|(start, end)| {
            target
                .planes
                .iter()
                .all(|plane| end.minus(plane.p).dot(plane.normal) >= 0.)
                || edges(&target.points).any(|(a, b)| gap(start, end, a, b) <= radius + 0.001)
        })
    }
    fn intersects(&self, other: &Self, radius: f64) -> bool {
        let target = &other.outline.points;
        let hits =
            |a, b, reach| inside(a, target) || edges(target).any(|(p, q)| gap(a, b, p, q) <= reach);
        edges(&self.outline.points).any(|(a, b)| hits(a, b, EPS))
            || self.excursions().any(|(a, b)| hits(b, a, radius + 0.001))
    }
    fn separates(&self, other: &Self) -> bool {
        self.outline.planes.iter().any(|plane| {
            other
                .outline
                .points
                .iter()
                .all(|q| q.minus(plane.p).dot(plane.normal) < -EPS)
        })
    }
}
pub fn check_neighbours(input: &Value) -> Result<Value, String> {
    let ops: Vec<Op> =
        serde_json::from_value(input["operations"].clone()).map_err(|e| e.to_string())?;
    let radius = input["radius"].as_f64().ok_or("Ongeldige freesstraal.")?;
    for a in &ops {
        if a.ring
            .len()
            .max(a.relief_roots.as_ref().map_or(0, Vec::len))
            < a.relief.len()
        {
            return Err(format!("{}: ongeldige hoekontlasting.", a.id));
        }
    }
    for (i, a) in ops.iter().enumerate() {
        for b in &ops[i + 1..] {
            let clash = || {
                a.excursions().any(|(p, q)| {
                    b.excursions()
                        .any(|(r, s)| gap(p, q, r, s) <= 2. * radius + 0.001)
                })
            };
            if a.full_contour || b.full_contour {
                if (a.riser_id.is_some()
                    && b.riser_id.is_none()
                    && a.shared_with_treads.contains(&b.tread_id))
                    || (b.riser_id.is_some()
                        && a.riser_id.is_none()
                        && b.shared_with_treads.contains(&a.tread_id))
                {
                    continue;
                }
                if a.intersects(b, radius) || b.intersects(a, radius) || clash() {
                    return Err(format!(
                        "{} en {} · freesgebieden raken elkaar.",
                        a.id, b.id
                    ));
                }
            } else if (!a.separates(b) && !b.separates(a))
                || a.near(b, radius)
                || b.near(a, radius)
                || clash()
            {
                return Err(format!("{} en {}: freesgebieden raken elkaar. Controleer maatvoering en hoekontlasting.",a.id,b.id));
            }
        }
    }
    Ok(Value::Bool(true))
}
