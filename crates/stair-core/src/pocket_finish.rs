use crate::pocket_collision::{edges, inside, P};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
struct Plane {
    a: f64,
    b: f64,
    c: f64,
    d: f64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Input {
    id: String,
    radius: f64,
    depth: f64,
    ring: Vec<P>,
    points: Vec<P>,
    corner_ring: Vec<P>,
    contacts: Vec<Vec<P>>,
    dogbone: bool,
    open_edge: bool,
    stock_planes: Vec<Plane>,
    part_contour: Option<Vec<P>>,
}
fn distance(p: P, q: P) -> f64 {
    (p.x - q.x).hypot(p.y - q.y)
}
fn closest(p: P, a: P, b: P) -> P {
    let edge = b.minus(a);
    let div = edge.dot(edge);
    let t = if div > 0. {
        (p.minus(a).dot(edge) / div).clamp(0., 1.)
    } else {
        0.
    };
    P {
        x: a.x + t * edge.x,
        y: a.y + t * edge.y,
    }
}
#[derive(Clone, Copy)]
struct Hit {
    p: P,
    i: usize,
    d: f64,
}
impl Hit {
    fn json(self) -> Value {
        json!({"x":self.p.x,"y":self.p.y,"edge":self.i})
    }
}
fn nearest(p: P, ring: &[P]) -> Hit {
    let mut best = Hit {
        p,
        i: 0,
        d: f64::INFINITY,
    };
    for (i, (a, b)) in edges(ring).enumerate() {
        let q = closest(p, a, b);
        let d = distance(p, q);
        if d < best.d {
            best = Hit { p: q, i, d };
        }
    }
    best
}
struct Excursion {
    entry: Hit,
    root: Hit,
    end: P,
}
fn point(p: P) -> Value {
    json!({"x":p.x,"y":p.y})
}
fn reachable(p: P, ring: &[P], reliefs: &[Excursion], radius: f64) -> bool {
    inside(p, ring)
        || nearest(p, ring).d <= radius + 0.001
        || reliefs
            .iter()
            .any(|e| distance(p, closest(p, e.root.p, e.end)) <= radius + 0.001)
}

pub fn pocket_finish(value: &Value) -> Result<Value, String> {
    let d: Input = serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
    if d.ring.len() < 3 || d.corner_ring.len() < 3 || d.radius <= 0. || d.contacts.is_empty() {
        return Err(format!(
            "{} mist een geldige insteekcontour van het bijbehorende onderdeel.",
            d.id
        ));
    }
    let mut reliefs = Vec::new();
    if d.dogbone {
        for &corner in d.contacts.iter().flatten() {
            if reachable(corner, &d.ring, &reliefs, d.radius) {
                continue;
            }
            if !inside(corner, &d.points) && nearest(corner, &d.points).d > 0.001 {
                return Err(format!(
                    "{} · de insteekcontour valt buiten de geprogrammeerde kamer.",
                    d.id
                ));
            }
            let root = nearest(corner, &d.corner_ring);
            let f = (d.radius - 0.001) / root.d;
            let end = P {
                x: corner.x + (root.p.x - corner.x) * f,
                y: corner.y + (root.p.y - corner.y) * f,
            };
            reliefs.push(Excursion {
                entry: nearest(root.p, &d.ring),
                root,
                end,
            });
        }
    }
    for contour in &d.contacts {
        for (a, b) in edges(contour) {
            let n = (distance(a, b) / d.radius).ceil().max(1.) as usize;
            for i in 0..n {
                let p = P {
                    x: a.x + (b.x - a.x) * i as f64 / n as f64,
                    y: a.y + (b.y - a.y) * i as f64 / n as f64,
                };
                if !reachable(p, &d.ring, &reliefs, d.radius) {
                    return Err(format!("{} · de frees laat hout staan in de insteekcontour. Kies hoekontlasting of een kleinere frees.",d.id));
                }
            }
        }
    }
    if !d.open_edge {
        let centres = || d.ring.iter().copied().chain(reliefs.iter().map(|e| e.end));
        for plane in &d.stock_planes {
            let limit =
                plane.d - 0.0_f64.max(-plane.c * d.depth) - d.radius * plane.a.hypot(plane.b);
            if centres().any(|p| plane.a * p.x + plane.b * p.y > limit + 0.001) {
                return Err(format!(
                    "{} · de frees doorbreekt een gesloten plankrand. Kies een kleinere frees.",
                    d.id
                ));
            }
        }
        if let Some(part) = d.part_contour {
            if centres().any(|p| !inside(p, &part) || nearest(p, &part).d < d.radius - 0.001) {
                return Err(format!(
                    "{} · de frees doorbreekt een gesloten rand van het afgewerkte onderdeel.",
                    d.id
                ));
            }
        }
    }
    let mut finish = vec![point(d.ring[0])];
    for (i, &p) in d.ring.iter().enumerate() {
        let mut cuts: Vec<_> = reliefs.iter().filter(|e| e.entry.i == i).collect();
        cuts.sort_by(|a, b| distance(p, a.entry.p).total_cmp(&distance(p, b.entry.p)));
        for e in cuts {
            finish.extend([
                e.entry.json(),
                e.root.json(),
                point(e.end),
                e.root.json(),
                e.entry.json(),
            ]);
        }
        finish.push(point(d.ring[(i + 1) % d.ring.len()]));
    }
    Ok(
        json!({"finish":finish,"relief":reliefs.iter().map(|e|point(e.end)).collect::<Vec<_>>(),
        "reliefRoots":reliefs.iter().map(|e|e.root.json()).collect::<Vec<_>>(),
        "reliefEntries":reliefs.iter().map(|e|e.entry.json()).collect::<Vec<_>>()}),
    )
}
