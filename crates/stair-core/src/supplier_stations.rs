use wasm_bindgen::prelude::*;

/// Surveyed source/target station pairs. AA stores displacements, while the
/// De Vries templates store absolute stations and clamp at the first anchor.
#[wasm_bindgen]
pub fn map_supplier_stations(aa: bool, knots: &[f64], values: &[f64]) -> Vec<f64> {
    let (pairs, remainder) = knots.as_chunks::<2>();
    if pairs.is_empty() || !remainder.is_empty() {
        return Vec::new();
    }
    values
        .iter()
        .map(|&v| {
            if !aa && v <= pairs[0][0] {
                return pairs[0][1];
            }
            for window in pairs.windows(2) {
                let [a, u] = window[0];
                let [b, w] = window[1];
                if aa {
                    if v <= b && b - a > 1e-6 {
                        return v + u + (w - u) * ((v - a) / (b - a)).max(0.);
                    }
                } else if v <= b + 1e-6 {
                    return u + (v - a) / (b - a) * (w - u);
                }
            }
            let [last, end] = pairs[pairs.len() - 1];
            if aa {
                v + end
            } else {
                end + v - last
            }
        })
        .collect()
}

/// Rows hold the two mapped cheek endpoints, rotation and face displacement.
/// Return each live dividing plane as an oriented unit normal and intercept.
#[wasm_bindgen]
pub fn supplier_planes(rows: &[f64]) -> Vec<f64> {
    rows.as_chunks::<6>()
        .0
        .iter()
        .flat_map(|&[ax, ay, bx, by, degrees, offset]| {
            let length = (bx - ax).hypot(by - ay);
            let mut x = (by - ay) / length;
            let mut y = (ax - bx) / length;
            if x + y < 0. {
                x = -x;
                y = -y;
            }
            let radians = degrees * std::f64::consts::PI / 180.;
            let (s, c) = radians.sin_cos();
            let nx = x * c - y * s;
            let ny = x * s + y * c;
            [nx, ny, (ax + bx) / 2. * nx + (ay + by) / 2. * ny + offset]
        })
        .collect()
}

#[wasm_bindgen]
pub fn contour_grid(points: &[f64], to_grid: bool) -> Vec<f64> {
    points
        .iter()
        .map(|v| {
            if to_grid {
                // JavaScript ties go towards positive infinity, also below zero.
                let scaled = v * 1e5;
                let floor = scaled.floor();
                if scaled - floor >= 0.5 {
                    floor + 1.
                } else {
                    floor
                }
            } else {
                v / 1e5
            }
        })
        .collect()
}

#[wasm_bindgen]
pub fn contour_ccw(points: &[f64]) -> bool {
    let vertices = points.as_chunks::<2>().0;
    let sum = vertices
        .iter()
        .zip(vertices.iter().cycle().skip(1))
        .map(|(a, b)| (a[0] + b[0]) * (a[1] - b[1]))
        .sum::<f64>();
    sum <= 0.
}

/// Return [number of X stations, x-source/target pairs, y-source/target
/// pairs]. Empty output denotes a collapsed span in the resized AA plan.
#[wasm_bindgen]
pub fn supplier_knots(aa: bool, inputs: &[f64]) -> Vec<f64> {
    let (mut x, mut y) = (Vec::new(), Vec::new());
    if aa {
        let &[l, d, live_l, live_d, width_change, entry, three, has_c] = inputs else {
            return Vec::new();
        };
        let dl = live_l - l;
        let dd = live_d - d;
        x.push([0., 0.]);
        if three != 0. || has_c != 0. {
            x.push([90., 0.]);
        }
        x.extend([
            [l - 980., dl - width_change],
            [l - 890., dl - width_change],
            [l - 38., dl],
            [l, dl],
        ]);
        let shift = if three != 0. { dd } else { width_change };
        y.extend([[0., 0.], [38., 0.], [entry, shift], [entry + 90., shift]]);
        if three == 0. {
            y.push([d - 117., dd]);
        }
        y.extend([[d - 27., dd], [d, dd]]);
        for axis in [&mut x, &mut y] {
            axis.sort_by(|a, b| a[0].total_cmp(&b[0]));
            if axis
                .windows(2)
                .any(|p| p[1][0] + p[1][1] < p[0][0] + p[0][1] - 0.0001)
            {
                return Vec::new();
            }
        }
    } else {
        let &[l, d, w, t, xmin, xmax, ymin, ymax, live_l, live_d, live_w, live_t, live_xmin, live_xmax, live_ymin, live_ymax] =
            inputs
        else {
            return Vec::new();
        };
        x.extend([
            [0., 0.],
            [xmin, live_xmin],
            [l - w + t, live_l - live_w + live_t],
            [xmax, live_xmax],
            [l - t, live_l - live_t],
            [l, live_l],
        ]);
        y.extend([
            [0., 0.],
            [t, live_t],
            [ymin, live_ymin],
            [w - t, live_w - live_t],
            [ymax, live_ymax],
            [d, live_d],
        ]);
    }
    std::iter::once(x.len() as f64)
        .chain(x.into_iter().chain(y).flatten())
        .collect()
}
