use serde::Deserialize;
use serde_json::{json, Value};

const EPS: f64 = 1e-7;
#[derive(Clone, Copy, Deserialize)]
struct Rect {
    x0: f64,
    x1: f64,
    y0: f64,
    y1: f64,
}

fn openings(stock: Rect, keep: &[Rect]) -> Vec<Rect> {
    let mut xs = vec![stock.x0, stock.x1];
    xs.extend(
        keep.iter()
            .flat_map(|b| [b.x0, b.x1])
            .filter(|x| *x > stock.x0 && *x < stock.x1),
    );
    xs.sort_by(f64::total_cmp);
    let stations: Vec<_> = xs
        .iter()
        .enumerate()
        .filter(|(i, x)| *i == 0 || **x - xs[i - 1] > EPS)
        .map(|(_, x)| *x)
        .collect();
    let mut regions = Vec::new();
    for (i, &x0) in stations.iter().enumerate() {
        for &x1 in &stations[i + 1..] {
            let mut blocked: Vec<_> = keep
                .iter()
                .filter(|b| b.x1 > x0 + EPS && b.x0 < x1 - EPS)
                .collect();
            blocked.sort_by(|a, b| a.y0.total_cmp(&b.y0));
            let mut low = stock.y0;
            for b in blocked {
                if b.y0 >= stock.y1 {
                    break;
                }
                if b.y0 > low + EPS {
                    regions.push(Rect {
                        x0,
                        x1,
                        y0: low,
                        y1: b.y0,
                    });
                }
                low = low.max(b.y1);
            }
            if stock.y1 > low + EPS {
                regions.push(Rect {
                    x0,
                    x1,
                    y0: low,
                    y1: stock.y1,
                });
            }
        }
    }
    regions
        .iter()
        .enumerate()
        .filter(|(i, b)| {
            !regions.iter().enumerate().any(|(j, a)| {
                *i != j
                    && a.x0 <= b.x0 + EPS
                    && a.x1 >= b.x1 - EPS
                    && a.y0 <= b.y0 + EPS
                    && a.y1 >= b.y1 - EPS
            })
        })
        .map(|(_, b)| *b)
        .collect()
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Layer {
    stock: Rect,
    keep: Vec<Rect>,
    z: f64,
    remaining: i64,
    diameter: f64,
    stepover: f64,
}

pub fn riser_layer(input: &Value) -> Result<Value, String> {
    let data: Layer = serde_json::from_value(input.clone()).map_err(|e| e.to_string())?;
    if data.diameter <= 0. || data.stepover <= 0. {
        return Err("Ongeldige freesdiameter of baanstap.".into());
    }
    let mut remaining = data.remaining;
    let stock = data.stock;
    let r = data.diameter / 2. + 0.00002;
    let apron = Rect {
        x0: stock.x0 - 2. * r,
        x1: stock.x1 + 2. * r,
        y0: stock.y0 - 2. * r,
        y1: stock.y1 + 2. * r,
    };
    let mut paths = Vec::new();
    for rect in openings(apron, &data.keep) {
        if rect.x1 < stock.x0 || rect.x0 > stock.x1 || rect.y1 < stock.y0 || rect.y0 > stock.y1 {
            continue;
        }
        let (x0, x1) = (
            (rect.x0 + r).max(stock.x0 - r),
            (rect.x1 - r).min(stock.x1 + r),
        );
        let (y0, y1) = (
            (rect.y0 + r).max(stock.y0 - r),
            (rect.y1 - r).min(stock.y1 + r),
        );
        if x1 < x0 - EPS || y1 < y0 - EPS {
            continue;
        }
        let across = x1 - x0 < y1 - y0;
        let span = if across { x1 - x0 } else { y1 - y0 };
        let count = (span / (data.diameter * data.stepover / 100.))
            .ceil()
            .max(1.);
        if 2. * (count + 1.) + 9. > remaining as f64 {
            return Err("Meer dan 100.000 NC-regels voor dit stootbord. Controleer freesdiameter, baanstap en dieptestap.".into());
        }
        let count = count as usize;
        remaining -= (2 * (count + 1) + 9) as i64;
        let point = |x: f64, y: f64| json!({"x":x,"y":y,"z":0});
        let mut points = Vec::with_capacity(2 * (count + 1) + 5);
        for i in 0..=count {
            let q = span * i as f64 / count as f64;
            let mut ends = if across {
                [point(x0 + q, y0), point(x0 + q, y1)]
            } else {
                [point(x0, y0 + q), point(x1, y0 + q)]
            };
            if i % 2 == 1 {
                ends.reverse();
            }
            points.extend(ends);
        }
        points.extend([
            point(x0, y0),
            point(x1, y0),
            point(x1, y1),
            point(x0, y1),
            point(x0, y0),
        ]);
        paths.push(json!({"z":data.z,"points":points}));
    }
    Ok(json!({"paths":paths,"remaining":remaining}))
}
