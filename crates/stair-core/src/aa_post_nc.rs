use serde_json::{json, Value};

const EPS: f64 = 1e-7;

fn number(v: &Value, key: &str) -> Result<f64, String> {
    v[key]
        .as_f64()
        .ok_or_else(|| format!("Missing AA mortise dimension {key}"))
}

#[derive(Clone, Copy)]
struct Edge {
    from: f64,
    to: f64,
}
impl Edge {
    fn read(value: &Value) -> Result<Self, String> {
        Ok(Self {
            from: number(value, "from")?,
            to: number(value, "to")?,
        })
    }
    fn at(self, f: f64) -> f64 {
        self.from + (self.to - self.from) * f
    }
}

struct Slice {
    d0: f64,
    d1: f64,
    left: Edge,
    right: Edge,
}
fn slices(data: &Value) -> Result<Vec<Slice>, String> {
    data["slices"]
        .as_array()
        .ok_or("Missing AA mortise slices")?
        .iter()
        .map(|s| {
            Ok(Slice {
                d0: number(s, "d0")?,
                d1: number(s, "d1")?,
                left: Edge::read(&s["left"])?,
                right: Edge::read(&s["right"])?,
            })
        })
        .collect()
}

struct Neighbour {
    depth: f64,
    lower: f64,
    upper: f64,
    slices: Vec<Slice>,
}
struct Opening {
    x0: f64,
    x1: f64,
    y0: f64,
    y1: f64,
}

impl Neighbour {
    fn opening(&self, depth: f64) -> Option<Opening> {
        if depth > self.depth + EPS {
            return None;
        }
        let (mut y0, mut y1) = (f64::NEG_INFINITY, f64::INFINITY);
        for s in &self.slices {
            if s.d0 >= depth {
                break;
            }
            let t = ((depth - s.d0) / (s.d1 - s.d0)).min(1.);
            y0 = y0.max(s.left.from).max(s.left.at(t));
            y1 = y1.min(s.right.from).min(s.right.at(t));
        }
        Some(Opening {
            x0: self.lower,
            x1: self.upper,
            y0,
            y1,
        })
    }
}
impl Opening {
    fn contains(&self, x1: f64, x2: f64, y1: f64, y2: f64) -> bool {
        x1.min(x2) >= self.x0 - EPS
            && x1.max(x2) <= self.x1 + EPS
            && y1.min(y2) >= self.y0 - EPS
            && y1.max(y2) <= self.y1 + EPS
    }
}

fn point(x: f64, y: f64) -> Value {
    json!({"x":x,"y":y})
}
fn rect(lower: f64, left: f64, upper: f64, right: f64) -> [Value; 4] {
    [
        point(lower, left),
        point(upper, left),
        point(upper, right),
        point(lower, right),
    ]
}

pub fn aa_post_nc(data: &Value) -> Result<Value, String> {
    let slices = slices(data)?;
    let first = slices.first().ok_or("Missing AA mortise mouth")?;
    let last = slices.last().unwrap();
    let part = data["partId"].as_str().ok_or("Missing AA mortise part")?;
    let label = data["faceLabel"]
        .as_str()
        .ok_or("Missing AA spindle setup")?;
    let cam = &data["cam"];
    let thickness = number(data, "depth")?;
    if thickness > number(cam, "fluteLength")? + EPS {
        return Err(format!(
            "De snijlengte is te kort voor {part} op vlak {label}."
        ));
    }
    let lower = number(data, "lower")?;
    let upper = number(data, "upper")?;
    let length = number(data, "length")?;
    let width = number(data, "width")?;
    let diameter = number(cam, "toolDiameter")?;
    let step_down = number(cam, "stepDown")?;
    let step_over = diameter * number(cam, "stepoverPercent")? / 100.;
    let allowance = number(data, "allowance")?;
    let tolerance = number(data, "tolerance")?;
    if !(diameter > 0. && step_down > 0. && step_over > 0. && tolerance > 0.) {
        return Err("Invalid AA milling dimensions".into());
    }
    let radius = diameter / 2.;
    let r = radius - allowance;
    let foot = lower < EPS;
    let head = upper > length - EPS;
    let xmin = if foot { -radius } else { lower + r };
    let xmax = if head { length + radius } else { upper - r };
    if xmin > xmax || upper <= lower || lower < -EPS || upper > length + EPS {
        return Err(format!(
            "Controleer de freesdiameter en de hoogte van het huis voor {part}."
        ));
    }
    let neighbours = data["others"]
        .as_array()
        .ok_or("Missing adjoining AA housings")?
        .iter()
        .map(|s| {
            Ok(Neighbour {
                depth: number(s, "depth")?,
                lower: number(s, "lower")?,
                upper: number(s, "upper")?,
                slices: self::slices(s)?,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
    let mut levels = Vec::new();
    let (mut future_left, mut future_right) = (f64::INFINITY, f64::NEG_INFINITY);
    // Inspect from the back to the mouth: the full cutter cylinder must
    // enter each deeper layer without removing an adjacent bearing face.
    for s in slices.iter().rev() {
        let sweep = (s.left.to - s.left.from)
            .abs()
            .max((s.right.to - s.right.from).abs());
        let count = ((s.d1 - s.d0) / step_down)
            .ceil()
            .max((sweep / tolerance).ceil())
            .max(1.) as usize;
        for j in (1..=count).rev() {
            let lo = (j - 1) as f64 / count as f64;
            let hi = j as f64 / count as f64;
            let (l0, l1, r0, r1) = (s.left.at(lo), s.left.at(hi), s.right.at(lo), s.right.at(hi));
            let start = l0.min(l1).min(future_left);
            let end = r0.max(r1).max(future_right);
            if l0.max(l1) - start > tolerance + 0.0001 || end - r0.min(r1) > tolerance + 0.0001 {
                return Err(format!(
                    "De schuine huiswand voor {part} is ondersneden op vlak {label}."
                ));
            }
            future_left = start;
            future_right = end;
            let left = start < EPS;
            let right = end > width - EPS;
            let ymin = if left { -radius } else { start + r };
            let ymax = if right { width + radius } else { end - r };
            if ymin > ymax {
                return Err(format!("De frees is te breed voor {part} op vlak {label}."));
            }
            let depth = s.d0 + (s.d1 - s.d0) * hi;
            let openings = neighbours
                .iter()
                .filter_map(|n| n.opening(depth))
                .collect::<Vec<_>>();
            let mut path = Vec::new();
            for (x, y, dx, dy, closed_x, closed_y) in [
                (xmin, ymin, 1., 1., !foot, !left),
                (xmax, ymin, -1., 1., !head, !left),
                (xmax, ymax, -1., -1., !head, !right),
                (xmin, ymax, 1., -1., !foot, !right),
            ] {
                path.push(point(x, y));
                if closed_x && closed_y {
                    let cx = if dx > 0. { lower } else { upper };
                    let cy = if dy > 0. { start } else { end };
                    if openings
                        .iter()
                        .any(|b| b.contains(cx, cx + dx * diameter, cy, cy - dy * radius))
                    {
                        path.push(point(x, cy));
                    } else if openings
                        .iter()
                        .any(|b| b.contains(cx, cx - dx * radius, cy, cy + dy * diameter))
                    {
                        path.push(point(cx, y));
                    } else {
                        if cam["cornerMode"] != "dogbone" {
                            return Err(format!(
                                "Kies hoekontlasting (dogbone) voor de rechte kop van {part}."
                            ));
                        }
                        let shift = r * (1. - 1. / 2_f64.sqrt());
                        path.push(point(x - dx * shift, y - dy * shift));
                    }
                    path.push(point(x, y));
                }
            }
            path.push(path[0].clone());
            let rows = ((ymax - ymin) / step_over).ceil().max(1.) as usize;
            for k in 0..=rows {
                let y = ymin + (ymax - ymin) * k as f64 / rows as f64;
                let (x0, x1) = if k % 2 == 1 {
                    (xmax, xmin)
                } else {
                    (xmin, xmax)
                };
                path.push(point(x0, y));
                path.push(point(x1, y));
            }
            levels.push(json!({"depth":depth,"path":path}));
        }
    }
    levels.reverse();
    Ok(
        json!({"partId":part,"kind":data["partKind"],"lower":lower,"upper":upper,"depth":thickness,
        "contour":rect(lower,first.left.from,upper,first.right.from),
        "floorContour":rect(lower,last.left.to,upper,last.right.to),"levels":levels}),
    )
}
