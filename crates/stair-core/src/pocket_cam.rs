use serde_json::{json, Value};

const EPS: f64 = 1e-7;
#[derive(Clone, Copy)]
struct Point(f64, f64);

impl Point {
    fn read(value: &Value) -> Result<Self, String> {
        Ok(Self(
            value["x"].as_f64().ok_or("Ongeldige X-maat.")?,
            value["y"].as_f64().ok_or("Ongeldige Y-maat.")?,
        ))
    }
    fn value(self) -> Value {
        json!({"x":self.0,"y":self.1})
    }
    fn distance(self, q: Point) -> f64 {
        (self.0 - q.0).hypot(self.1 - q.1)
    }
}
fn turn(a: Point, b: Point, c: Point) -> f64 {
    (b.0 - a.0) * (c.1 - a.1) - (b.1 - a.1) * (c.0 - a.0)
}
fn coords(source: &Value) -> Result<Vec<Point>, String> {
    source
        .as_array()
        .ok_or("Ongeldige contour.")?
        .iter()
        .map(Point::read)
        .collect()
}
fn area(points: &[Point]) -> f64 {
    points
        .iter()
        .zip(points.iter().cycle().skip(1))
        .map(|(a, b)| a.0 * b.1 - a.1 * b.0)
        .sum::<f64>()
        / 2.
}
fn convex(data: &Value) -> Result<Value, String> {
    let id = data["label"].as_str().unwrap_or("");
    let invalid = || format!("{id}: ongeldige contour.");
    let input = coords(&data["source"]).map_err(|_| invalid())?;
    if input.is_empty() {
        return Err(invalid());
    }
    let mut pts: Vec<Point> = Vec::new();
    for p in input {
        if pts.last().is_none_or(|q| p.distance(*q) > EPS) {
            pts.push(p)
        }
    }
    if pts.len() > 1 && pts[0].distance(pts[pts.len() - 1]) < EPS {
        pts.pop();
    }
    let signed = area(&pts);
    if signed.abs() < 0.001 {
        return Err(format!("{id}: contour heeft geen bruikbaar oppervlak."));
    }
    if signed < 0. {
        pts.reverse();
    }
    for i in (0..pts.len()).rev() {
        let n = pts.len();
        if n <= 3 {
            break;
        }
        let (a, b, c) = (pts[(i + n - 1) % n], pts[i], pts[(i + 1) % n]);
        if turn(a, b, c).abs() < EPS && (b.0 - a.0) * (c.0 - b.0) + (b.1 - a.1) * (c.1 - b.1) > 0. {
            pts.remove(i);
        }
    }
    let mut planes = Vec::new();
    for (a, b) in pts.iter().zip(pts.iter().cycle().skip(1)) {
        let len = a.distance(*b);
        let normal = Point((a.1 - b.1) / len, (b.0 - a.0) / len);
        if pts
            .iter()
            .any(|q| (q.0 - a.0) * normal.0 + (q.1 - a.1) * normal.1 < -EPS)
        {
            return Err(format!(
                "{id}: het CNC-profiel vereist een convexe contour."
            ));
        }
        planes.push(json!({"p":a.value(),"normal":normal.value()}));
    }
    Ok(json!({"points":pts.into_iter().map(Point::value).collect::<Vec<_>>(),"planes":planes}))
}

fn boundary(ring: &[Point], a: (Point, usize), b: (Point, usize), path: &mut Vec<Value>) {
    let n = ring.len();
    let mut forward = Vec::new();
    let mut back = Vec::new();
    let mut i = a.1;
    while i != b.1 {
        i = (i + 1) % n;
        forward.push(ring[i]);
    }
    i = a.1;
    while i != b.1 {
        back.push(ring[i]);
        i = (i + n - 1) % n;
    }
    let length = |via: &[Point]| {
        let mut last = a.0;
        let mut sum = 0.;
        for &p in via {
            sum += last.distance(p);
            last = p;
        }
        sum + last.distance(b.0)
    };
    let route = if length(&forward) <= length(&back) {
        forward
    } else {
        back
    };
    path.extend(route.into_iter().map(Point::value));
}
fn raster(data: &Value, full: bool) -> Result<Value, String> {
    let ring = coords(&data["ring"])?;
    if ring.len() < 3 {
        return Err("Lege freesbaan voor de volledige contour.".into());
    }
    let lo = ring.iter().map(|p| p.1).fold(f64::INFINITY, f64::min);
    let hi = ring.iter().map(|p| p.1).fold(f64::NEG_INFINITY, f64::max);
    let rows = if full {
        let step = data["step"]
            .as_f64()
            .filter(|v| *v > 0.)
            .ok_or("Ongeldige baanstap.")?;
        ((hi - lo) / step).ceil().max(1.) as usize
    } else {
        data["rows"].as_u64().ok_or("Ongeldig aantal gangen.")? as usize
    };
    if rows > 50000 {
        return Err("De baanstap vraagt meer dan 100.000 NC-regels voor één huis.".into());
    }
    let n = ring.len();
    let convex = (0..n).all(|i| turn(ring[i], ring[(i + 1) % n], ring[(i + 2) % n]) >= -EPS);
    let mut path = Vec::new();
    let mut last = None;
    for i in 0..rows {
        let y = lo + (i as f64 + 0.5) * (hi - lo) / rows as f64;
        let mut hits = Vec::new();
        for (j, a) in ring.iter().enumerate() {
            let b = ring[(j + 1) % n];
            if (a.1 > y) != (b.1 > y) {
                hits.push((Point(a.0 + (b.0 - a.0) * (y - a.1) / (b.1 - a.1), y), j));
            }
        }
        hits.sort_by(|a, b| {
            let order = a.0 .0.total_cmp(&b.0 .0);
            if i % 2 == 0 {
                order
            } else {
                order.reverse()
            }
        });
        if !full && hits.len() != 2 {
            return Err("De baan doorsnijdt de kamercontour niet eenduidig.".into());
        }
        if hits.len() % 2 != 0 {
            return Err("De freesbaan heeft een open dwarsdoorsnede.".into());
        }
        for pair in hits.chunks_exact(2) {
            if full && !convex {
                if let Some(prev) = last {
                    boundary(&ring, prev, pair[0], &mut path);
                }
            }
            for &(p, edge) in pair {
                let mut v = p.value();
                if full {
                    v["edge"] = json!(edge);
                }
                path.push(v);
            }
            last = Some(pair[1]);
        }
        if path.len() > 100000 {
            return Err("De contour vraagt meer dan 100.000 NC-regels voor één huis.".into());
        }
    }
    if full && !convex {
        if let Some(prev) = last {
            boundary(&ring, prev, (ring[0], 0), &mut path);
            path.push(json!({"x":ring[0].0,"y":ring[0].1,"edge":0}));
        }
    }
    if path.is_empty() {
        return Err("Lege freesbaan voor de volledige contour.".into());
    }
    Ok(if full {
        json!({"path":path,"rows":rows})
    } else {
        Value::Array(path)
    })
}
pub fn pocket_cam(data: &Value) -> Result<Value, String> {
    match data["kind"].as_str() {
        Some("visibleFinish") => crate::visible_finish::visible_finish(data),
        Some("curvedRoots" | "curvedTongue") => crate::curved_tongue::curved_tongue(data),
        Some("riserLayer") => crate::riser_layer::riser_layer(data),
        Some("neighbours") => crate::pocket_collision::check_neighbours(data),
        Some("treadPath") => crate::tread_path::tread_path(data),
        Some("treadJoins") => crate::tread_joins::tread_joins(data),
        Some("fullFinish") => crate::pocket_finish::pocket_finish(data),
        Some("convex") => convex(data),
        Some("raster") => raster(data, false),
        Some("fullRaster") => raster(data, true),
        _ => Err("Onbekende CNC-kamerbewerking.".into()),
    }
}
