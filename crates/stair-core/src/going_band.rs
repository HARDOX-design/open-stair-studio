use serde_json::Value;

fn x(p: &Value) -> f64 {
    p["x"].as_f64().unwrap_or(0.0)
}
fn y(p: &Value) -> f64 {
    p["y"].as_f64().unwrap_or(0.0)
}

/// Width along a tread nosing where the full minimum going fits within the
/// next-tread polygon. The overlap of the upper tread is excluded.
pub fn going_band_width(front: &Value, normal: &Value, contour: &Value, minimum: f64) -> f64 {
    let Some(front) = front.as_array().filter(|v| v.len() >= 2) else {
        return 0.0;
    };
    let Some(contour) = contour.as_array() else {
        return 0.0;
    };
    let start = &front[0];
    let end = &front[1];
    let length = (x(end) - x(start)).hypot(y(end) - y(start));
    if length <= 0.0 {
        return 0.0;
    }
    let ux = (x(end) - x(start)) / length;
    let uy = (y(end) - y(start)) / length;
    let points: Vec<(f64, f64)> = contour
        .iter()
        .map(|p| {
            let px = x(p) - x(start);
            let py = y(p) - y(start);
            (px * ux + py * uy, px * x(normal) + py * y(normal))
        })
        .collect();
    let mut blocked = Vec::<(f64, f64)>::new();
    const EPSILON: f64 = 1e-7;
    for i in 0..points.len() {
        let (mut ax, mut ay) = points[i];
        let (mut bx, mut by) = points[(i + 1) % points.len()];
        if ay > by {
            (ax, bx) = (bx, ax);
            (ay, by) = (by, ay);
        }
        if by <= EPSILON || ay >= minimum - EPSILON {
            continue;
        }
        let at = |v: f64| ax + (bx - ax) * (v - ay) / (by - ay);
        let x1 = if ay < 0.0 { at(0.0) } else { ax };
        let x2 = if by > minimum { at(minimum) } else { bx };
        let left = 0.0_f64.max(x1.min(x2));
        let right = length.min(x1.max(x2));
        if right > left + EPSILON {
            blocked.push((left, right));
        }
    }
    blocked.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut cursor: f64 = 0.0;
    let mut widest: f64 = 0.0;
    for (left, right) in blocked {
        widest = widest.max(left - cursor);
        cursor = cursor.max(right);
    }
    widest.max(length - cursor)
}
