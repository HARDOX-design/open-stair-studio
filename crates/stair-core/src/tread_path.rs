use crate::pocket_collision::{edges, gap, inside, P};
use serde::Deserialize;
use serde_json::{json, Value};

const EPS: f64 = 1e-7;
#[derive(Deserialize)]
struct Join {
    points: Vec<P>,
    #[serde(default)]
    relief: Option<Value>,
}
#[derive(Deserialize)]
struct Relief {
    center: P,
}
#[derive(Deserialize)]
struct Tongue {
    points: Vec<P>,
}
#[derive(Deserialize)]
struct Input {
    contour: Vec<P>,
    joins: Vec<Join>,
    reliefs: Vec<Relief>,
    tongues: Vec<Tongue>,
    radius: f64,
}
struct Segment {
    a: P,
    b: P,
    relief: Option<usize>,
}
fn distance(a: P, b: P) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}
fn lens_overlaps(a: P, b: P, r: f64, outline: &[P]) -> bool {
    if distance(a, b) >= 2. * r - EPS {
        return false;
    }
    let mid = P {
        x: a.x + (b.x - a.x) * 0.5,
        y: a.y + (b.y - a.y) * 0.5,
    };
    for (p, q) in edges(outline) {
        let len = distance(q, p);
        let unit = P {
            x: (q.x - p.x) / len,
            y: (q.y - p.y) / len,
        };
        let (mut lo, mut hi) = (0.0_f64, len);
        for center in [a, b] {
            let d = center.minus(p);
            let perp = d.cross(unit).abs();
            if perp >= r - EPS {
                hi = lo;
                break;
            }
            let along = d.dot(unit);
            let span = (r * r - perp * perp).sqrt();
            lo = lo.max(along - span);
            hi = hi.min(along + span);
        }
        if hi - lo > EPS {
            return true;
        }
    }
    inside(mid, outline)
}
pub fn tread_path(value: &Value) -> Result<Value, String> {
    let d: Input = serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
    if d.joins.len() != d.contour.len()
        || d.joins.len() < 3
        || d.joins.iter().any(|j| j.points.is_empty())
    {
        return Err("Ongeldige tredecontour.".into());
    }
    let mut segments = Vec::new();
    let mut segment = |a, b, relief| {
        if distance(a, b) > EPS {
            segments.push(Segment { a, b, relief });
        }
    };
    for (i, j) in d.joins.iter().enumerate() {
        for pair in j.points.windows(2) {
            segment(pair[0], pair[1], j.relief.as_ref().map(|_| i));
        }
        segment(
            *j.points.last().unwrap(),
            d.joins[(i + 1) % d.joins.len()].points[0],
            None,
        );
    }
    for (i, a) in d.reliefs.iter().enumerate() {
        if d.reliefs[i + 1..]
            .iter()
            .any(|b| lens_overlaps(a.center, b.center, d.radius, &d.contour))
        {
            return Err("Twee hoekontlastingen grijpen in elkaar. Kies een kleinere frees of verplaats de schouders.".into());
        }
    }
    let mut first = 0;
    for (i, s) in segments.iter().enumerate() {
        for (j, (p, q)) in edges(&d.contour).enumerate() {
            if s.relief == Some(j) || s.relief == Some((j + 1) % d.contour.len()) {
                continue;
            }
            if gap(s.a, s.b, p, q) < d.radius - EPS {
                return Err("De frees raakt een aangrenzende contourkant. Kies een kleinere diameter of vergroot de afstand tussen de schouders.".into());
            }
        }
        if s.relief.is_some()
            && d.tongues
                .iter()
                .any(|t| edges(&t.points).any(|(p, q)| gap(s.a, s.b, p, q) < d.radius - EPS))
        {
            return Err("De hoekontlasting raakt een insteeklip. Kies een kleinere frees.".into());
        }
        if s.relief.is_none() && distance(s.a, s.b) > distance(segments[first].a, segments[first].b)
        {
            first = i;
        }
    }
    let s = segments.get(first).ok_or("Lege freesbaan voor de trede.")?;
    let start = json!({"x":s.a.x+(s.b.x-s.a.x)*0.5,"y":s.a.y+(s.b.y-s.a.y)*0.5});
    let mut path = vec![start.clone()];
    path.extend(
        segments[first..]
            .iter()
            .chain(segments[..first].iter())
            .map(|s| json!({"x":s.b.x,"y":s.b.y})),
    );
    path.push(start);
    Ok(Value::Array(path))
}
