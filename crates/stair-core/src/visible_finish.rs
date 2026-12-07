use serde_json::{json, Value};

type Point = [f64; 2];
#[derive(Clone, Copy)]
struct Flank {
    normal: Point,
    length: f64,
}
#[derive(Clone, Copy)]
struct Offset {
    vector: Point,
    radius: f64,
}
#[derive(Clone, Copy)]
struct Node {
    p: Point,
    z: f64,
    r: f64,
}

fn dot(a: Point, b: Point) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}
fn cross(a: Point, b: Point) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}
fn minus(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1]]
}

fn swept_gap(a: Node, b: Node, q: Point, w: Point) -> f64 {
    let edge = minus(w, q);
    let len2 = dot(edge, edge);
    let gap = |t: f64| {
        let p = [
            a.p[0] + t * (b.p[0] - a.p[0]) - q[0],
            a.p[1] + t * (b.p[1] - a.p[1]) - q[1],
        ];
        let u = (dot(p, edge) / len2).clamp(0., 1.);
        (p[0] - u * edge[0]).hypot(p[1] - u * edge[1]) - (a.r + t * (b.r - a.r))
    };
    let (mut lo, mut hi) = (0., 1.);
    for _ in 0..58 {
        let p = (2. * lo + hi) / 3.;
        let s = (lo + 2. * hi) / 3.;
        if gap(p) < gap(s) {
            hi = s;
        } else {
            lo = p;
        }
    }
    gap(0.).min(gap(1.)).min(gap((lo + hi) / 2.))
}

struct Fixture {
    thickness: f64,
    slope: f64,
    kerf: f64,
    min: Point,
    max: Point,
}

fn number(v: &Value) -> Result<f64, String> {
    v.as_f64()
        .filter(|v| v.is_finite())
        .ok_or_else(|| "Niet-eindige maat voor de V-frees.".into())
}

fn cut_window(pocket: &Value, fixture: &Fixture) -> Result<(Value, f64, f64), String> {
    let id = pocket["id"].as_str().unwrap_or("");
    let mut mouth = pocket["contour"]
        .as_array()
        .ok_or("De zichtopening heeft geen oppervlak.")?
        .iter()
        .map(|v| Ok([number(&v["x"])?, number(&v["y"])?]))
        .collect::<Result<Vec<_>, String>>()?;
    let n = mouth.len();
    let area = mouth
        .iter()
        .zip(mouth.iter().cycle().skip(1))
        .fold(0., |sum, (a, b)| sum + a[0] * b[1] - a[1] * b[0]);
    if n < 3 || area.abs() < 0.000001 {
        return Err("De zichtopening heeft geen oppervlak.".into());
    }
    if area < 0. {
        mouth.reverse();
    }
    let mut flanks = Vec::with_capacity(n);
    for (&a, &b) in mouth.iter().zip(mouth.iter().cycle().skip(1)) {
        let d = minus(b, a);
        let length = d[0].hypot(d[1]);
        if length < 0.00001 {
            return Err(format!("{id} · te korte zichtkant voor het freesnulpunt."));
        }
        flanks.push(Flank {
            normal: [-d[1] / length, d[0] / length],
            length,
        });
    }
    let mut offsets = Vec::with_capacity(n);
    for (i, b) in flanks.iter().enumerate() {
        let a = flanks[(i + n - 1) % n];
        let den = 1. + dot(a.normal, b.normal);
        if den <= 1e-9 {
            return Err(format!("{id} · teruglopende contourkant op het zichtvlak."));
        }
        let vector = [
            (a.normal[0] + b.normal[0]) / den,
            (a.normal[1] + b.normal[1]) / den,
        ];
        let radius = if cross(a.normal, b.normal) < -1e-10 {
            0.
        } else {
            fixture
                .kerf
                .min(0.45 * a.length.min(b.length) / cross(vector, b.normal).abs().max(1e-12))
        };
        offsets.push(Offset { vector, radius });
    }
    let node = |i: usize, o: Offset| Node {
        p: [
            mouth[i][0] + o.radius * o.vector[0],
            mouth[i][1] + o.radius * o.vector[1],
        ],
        z: -fixture.thickness - o.radius / fixture.slope,
        r: o.radius,
    };
    // A reflex or short chord can bring the cone close to a third physical
    // flank. Score at point contact until every swept segment fits.
    loop {
        let mut changed = false;
        for i in 0..n {
            let j = (i + 1) % n;
            let (a, b) = (node(i, offsets[i]), node(j, offsets[j]));
            if a.r + b.r == 0. {
                continue;
            }
            for (k, f) in flanks.iter().enumerate() {
                if k == i {
                    continue;
                }
                let margin = |v: Node| dot(minus(v.p, mouth[k]), f.normal) - v.r;
                if margin(a) >= -0.000001 && margin(b) >= -0.000001 {
                    continue;
                }
                if swept_gap(a, b, mouth[k], mouth[(k + 1) % n]) < -0.000001 {
                    offsets[i].radius = 0.;
                    offsets[j].radius = 0.;
                    changed = true;
                    break;
                }
            }
        }
        if !changed {
            break;
        }
    }
    let inner = offsets
        .into_iter()
        .enumerate()
        .map(|(i, o)| node(i, o))
        .collect::<Vec<_>>();
    let max = inner.iter().map(|p| p.r).fold(0., f64::max);
    let min = inner.iter().map(|p| p.r).fold(f64::INFINITY, f64::min);
    if max / fixture.slope < 0.0001 {
        return Err(format!(
            "{id} · het profiel is te smal voor een doorlopende snede met deze V-punt."
        ));
    }
    let start = json!({"x":(inner[0].p[0]+inner[1].p[0])/2.,"y":(inner[0].p[1]+inner[1].p[1])/2.,"z":(inner[0].z+inner[1].z)/2.});
    let mut path = vec![start.clone()];
    for j in 1..=n {
        let i = j % n;
        let v = inner[i];
        let inner_point = json!({"x":v.p[0],"y":v.p[1],"z":v.z,"r":v.r});
        path.push(inner_point.clone());
        path.push(json!({"x":mouth[i][0],"y":mouth[i][1],"z":-fixture.thickness}));
        path.push(inner_point);
    }
    path.push(start);
    for p in &path {
        let radius = -number(&p["z"])? * fixture.slope;
        for (i, key) in ["x", "y"].iter().enumerate() {
            let v = number(&p[key])?;
            if v - radius < fixture.min[i] - 0.0001 || v + radius > fixture.max[i] + 0.0001 {
                return Err(format!(
                    "{id} · vergroot de opspanrand voor de V-frees en de rugvrijloop."
                ));
            }
        }
    }
    Ok((json!({"id":id,"path":path}), min, max))
}

pub fn visible_finish(data: &Value) -> Result<Value, String> {
    let angle = data["angle"].as_f64().unwrap_or(f64::NAN);
    let pockets = data["pockets"].as_array().ok_or("Geen vensters.")?;
    if ![90., 120.].contains(&angle)
        || pockets.is_empty()
        || pockets.iter().any(|p| {
            p["visibleFinish"]["includedAngleDeg"].as_f64() != Some(angle) || p["through"] != true
        })
    {
        return Err("Alle vensters in deze opspanning vragen dezelfde scherpe V-punt en een doorlopende snede.".into());
    }
    let slope = (angle * std::f64::consts::PI / 360.).tan();
    let stock = &data["stock"];
    let cam = &data["cam"];
    let thickness = number(&data["thickness"])?;
    let fixture = Fixture {
        thickness,
        slope,
        kerf: number(&cam["breakthrough"])?.min(0.3) * slope,
        min: [number(&stock["minX"])?, number(&stock["minY"])?],
        max: [number(&stock["maxX"])?, number(&stock["maxY"])?],
    };
    let mut operations = Vec::new();
    let mut min = f64::INFINITY;
    let mut max = 0_f64;
    let mut nodes = 0;
    for pocket in pockets {
        let (op, lo, hi) = cut_window(pocket, &fixture)?;
        min = min.min(lo);
        max = max.max(hi);
        nodes += op["path"].as_array().unwrap().len() + 3;
        operations.push(op);
    }
    let breakthrough = max / slope;
    let depth = thickness + breakthrough;
    let passes = (depth / number(&cam["stepDown"])?).ceil();
    if passes * nodes as f64 > 100000. {
        return Err(
            "De diepte per gang genereert meer dan 100.000 regels voor het V-programma.".into(),
        );
    }
    Ok(
        json!({"includedAngleDeg":angle,"minimumCutterDiameterMm":2.*depth*slope,"cuttingDepthMm":depth,"actualBreakthroughMm":breakthrough,
        "minimumCornerBreakthroughMm":min/slope,"passes":passes,"operations":operations}),
    )
}
