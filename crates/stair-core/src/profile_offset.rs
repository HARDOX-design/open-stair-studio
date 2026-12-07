use wasm_bindgen::prelude::*;

type Point = [f64; 2];

fn edges(points: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    points
        .iter()
        .copied()
        .zip(points.iter().copied().cycle().skip(1))
}
fn distance(a: Point, b: Point) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}
fn midpoint(a: Point, b: Point) -> Point {
    [(a[0] + b[0]) / 2., (a[1] + b[1]) / 2.]
}
fn edge_distance(p: Point, a: Point, b: Point) -> f64 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let length = dx * dx + dy * dy;
    let t = if length == 0. {
        0.
    } else {
        (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length).clamp(0., 1.)
    };
    (p[0] - a[0] - t * dx).hypot(p[1] - a[1] - t * dy)
}
fn side(a: Point, b: Point, p: Point) -> f64 {
    (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
}

#[wasm_bindgen]
pub fn compensated_profile(
    contour: &[f64],
    path: &[f64],
    reliefs: &[f64],
    radius: f64,
    corner_stock: f64,
) -> Result<Vec<f64>, JsValue> {
    let contour = contour.as_chunks::<2>().0;
    let path = path.as_chunks::<2>().0;
    let reliefs = reliefs.as_chunks::<2>().0;
    if path.len() < 3 {
        return Err(JsValue::from_str(
            "De freesbaan vormt geen enkele gesloten contour.",
        ));
    }
    let nearest = |p| {
        edges(path)
            .map(|(a, b)| edge_distance(p, a, b))
            .chain(reliefs.iter().map(|&q| distance(p, q)))
            .fold(f64::INFINITY, f64::min)
    };
    for (p, q) in edges(contour) {
        if nearest(p).max(nearest(midpoint(p, q))) > radius + corner_stock {
            return Err(JsValue::from_str("De frees bereikt een binnenhoek van deze contour onvoldoende. Kies een kleinere diameter."));
        }
        for (a, b) in edges(path) {
            if (0..2).any(|i| {
                a[i].max(b[i]) < p[i].min(q[i]) - radius || a[i].min(b[i]) > p[i].max(q[i]) + radius
            }) {
                continue;
            }
            if (side(a, b, p) * side(a, b, q) < 0. && side(p, q, a) * side(p, q, b) < 0.)
                || edge_distance(p, a, b)
                    .min(edge_distance(q, a, b))
                    .min(edge_distance(a, p, q))
                    .min(edge_distance(b, p, q))
                    < radius - 0.0003
            {
                return Err(JsValue::from_str("De gecompenseerde freesbaan snijdt in de netto contour. Controleer de detailmaat en freesdiameter."));
            }
        }
    }
    let mut first = 0;
    let mut longest = 0.;
    for (i, (a, b)) in edges(path).enumerate() {
        let length = distance(a, b);
        if length > longest {
            longest = length;
            first = i;
        }
    }
    let start = midpoint(path[first], path[(first + 1) % path.len()]);
    Ok([start]
        .iter()
        .chain(&path[first + 1..])
        .chain(&path[..=first])
        .chain([start].iter())
        .flatten()
        .copied()
        .collect())
}

/// Return the two projected stations only for a single interior interval.
#[wasm_bindgen]
pub fn inset_line_range(
    vertices: &[f64],
    sizes: &[u32],
    ox: f64,
    oy: f64,
    dx: f64,
    dy: f64,
) -> Vec<f64> {
    let mut points = vertices.as_chunks::<2>().0;
    let mut hits = Vec::new();
    for &size in sizes {
        let Some((ring, remain)) = points.split_at_checked(size as usize) else {
            return Vec::new();
        };
        points = remain;
        for (p, q) in edges(ring) {
            let a = dx * (p[1] - oy) - dy * (p[0] - ox);
            let b = dx * (q[1] - oy) - dy * (q[0] - ox);
            if (a > 0.) == (b > 0.) {
                continue;
            }
            let t = a / (a - b);
            hits.push((p[0] + t * (q[0] - p[0]) - ox) * dx + (p[1] + t * (q[1] - p[1]) - oy) * dy);
        }
    }
    if hits.len() != 2 {
        return Vec::new();
    }
    hits.sort_by(f64::total_cmp);
    hits
}
