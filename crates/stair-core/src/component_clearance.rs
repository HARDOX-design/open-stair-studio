use serde::Deserialize;
use serde_json::{json, Value};

const TOL: f64 = 0.01;
#[derive(Clone, Copy, Deserialize)]
struct Box3 {
    xmin: f64,
    xmax: f64,
    ymin: f64,
    ymax: f64,
    zmin: f64,
    zmax: f64,
}
#[derive(Clone, Copy, Deserialize)]
struct Point {
    x: f64,
    y: f64,
}
#[derive(Deserialize)]
struct Zone {
    polygon: Vec<Point>,
    zmin: f64,
    zmax: f64,
}
#[derive(Deserialize)]
struct Part {
    bounds: Option<Box3>,
    moves: bool,
    label: String,
}
#[derive(Deserialize)]
struct Item {
    mark: String,
    bounds: Option<Box3>,
    parts: Vec<Part>,
    zone: Option<Zone>,
}
impl Box3 {
    fn intersects(self, b: Self) -> bool {
        self.xmax > b.xmin + TOL
            && b.xmax > self.xmin + TOL
            && self.ymax > b.ymin + TOL
            && b.ymax > self.ymin + TOL
            && self.zmax > b.zmin + TOL
            && b.zmax > self.zmin + TOL
    }
    fn polygon(self) -> [Point; 4] {
        let p = |x, y| Point { x, y };
        [
            p(self.xmin, self.ymin),
            p(self.xmax, self.ymin),
            p(self.xmax, self.ymax),
            p(self.xmin, self.ymax),
        ]
    }
}

fn range(poly: &[Point], x: f64, y: f64) -> (f64, f64) {
    poly.iter()
        .map(|p| p.x * x + p.y * y)
        .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), dot| {
            (lo.min(dot), hi.max(dot))
        })
}
impl Zone {
    fn overlaps(&self, b: &[Point], zmin: f64, zmax: f64) -> bool {
        if self.zmax <= zmin + TOL || zmax <= self.zmin + TOL {
            return false;
        }
        let a = &self.polygon[..];
        for poly in [a, b] {
            for (p, q) in poly.iter().zip(poly.iter().cycle().skip(1)) {
                let (dx, dy) = (q.x - p.x, q.y - p.y);
                let len = dx.hypot(dy);
                if len == 0.0 {
                    continue;
                }
                let (ax, ay) = (-dy / len, dx / len);
                let (amin, amax) = range(a, ax, ay);
                let (bmin, bmax) = range(b, ax, ay);
                if amax <= bmin + TOL || bmax <= amin + TOL {
                    return false;
                }
            }
        }
        true
    }
    fn hits(&self, b: Option<Box3>) -> bool {
        b.is_some_and(|b| self.overlaps(&b.polygon(), b.zmin, b.zmax))
    }
}
fn hit(a: &Item, b: &Item) -> Option<String> {
    let z = a.zone.as_ref()?;
    if !z.hits(b.bounds) {
        return None;
    }
    let part = b
        .parts
        .iter()
        .find(|p| !(b.zone.is_some() && p.moves) && z.hits(p.bounds))?;
    Some(format!("De bedieningsomhullende van {} overlapt mogelijk met {} ({}). Controleer de vrije ruimte tijdens openen en ontvouwen.",a.mark,b.mark,part.label))
}
pub fn assembly_checks(raw: &Value) -> Result<Value, String> {
    let items: Vec<Item> = serde_json::from_value(raw.clone()).map_err(|e| e.to_string())?;
    let mut fixed = Vec::new();
    let mut moving = Vec::new();
    for (i, a) in items.iter().enumerate() {
        for (j, b) in items.iter().enumerate().skip(i + 1) {
            if a.bounds.zip(b.bounds).is_some_and(|(x, y)| x.intersects(y)) {
                let pair = a.parts.iter().find_map(|p| {
                    b.parts
                        .iter()
                        .find(|q| p.bounds.zip(q.bounds).is_some_and(|(x, y)| x.intersects(y)))
                        .map(|q| (p, q))
                });
                if let Some((p, q)) = pair {
                    fixed.push(json!([i,j,format!("Onderdeelomhullenden overlappen bij {} ({}) en {} ({}). Controleer de aansluiting of verplaats het component.",a.mark,p.label,b.mark,q.label)]));
                }
            }
            let msg=hit(a,b).or_else(||hit(b,a)).or_else(||{
                let (za,zb)=(a.zone.as_ref()?,b.zone.as_ref()?);
                za.overlaps(&zb.polygon,zb.zmin,zb.zmax).then(||format!("De bedieningsomhullenden van {} en {} overlappen mogelijk. Controleer de vrije ruimte bij gelijktijdige bediening.",a.mark,b.mark))
            });
            if let Some(text) = msg {
                moving.push(json!([i, j, text]));
            }
        }
    }
    fixed.extend(moving);
    Ok(Value::Array(fixed))
}
