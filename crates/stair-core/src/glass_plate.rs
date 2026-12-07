use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn glass_element(dx: f64, dy: f64, plies: f64, ply: f64) -> Vec<f64> {
    let nu: f64 = 0.23;
    let flex = plies * 70000.0 * ply.powi(3) / (12.0 * (1.0 - nu.powi(2)));
    let transverse = plies * (5.0 / 6.0) * 70000.0 * ply / (2.0 * (1.0 + nu));
    let g = 1.0 / 3.0_f64.sqrt();
    let mut k = vec![0.0; 144];
    for x in [-g, g] {
        for y in [-g, g] {
            let mut b = [[0.0; 12]; 5];
            for (i, (sx, sy)) in [(-1., -1.), (1., -1.), (1., 1.), (-1., 1.)]
                .into_iter()
                .enumerate()
            {
                let j = 3 * i;
                let nx = sx * (1. + sy * y) / (2. * dx);
                let ny = sy * (1. + sx * x) / (2. * dy);
                b[0][j + 1] = nx;
                b[1][j + 2] = ny;
                b[2][j + 1] = ny;
                b[2][j + 2] = nx;
                b[3][j] = nx;
                b[3][j + 1] = -(1. + sy * y) / 4.;
                b[4][j] = ny;
                b[4][j + 2] = -(1. + sx * x) / 4.;
            }
            let [xx, yy, xy, sx, sy] = b;
            for i in 0..12 {
                for j in 0..12 {
                    let bend = xx[i] * xx[j]
                        + yy[i] * yy[j]
                        + nu * (xx[i] * yy[j] + yy[i] * xx[j])
                        + (1. - nu) * xy[i] * xy[j] / 2.;
                    k[i * 12 + j] +=
                        (flex * bend + transverse * (sx[i] * sx[j] + sy[i] * sy[j])) * dx * dy / 4.;
                }
            }
        }
    }
    k
}

// Compact lower-band Cholesky. An empty result signals singular contact.
#[wasm_bindgen]
pub fn glass_factor(mut matrix: Vec<f64>, stride: usize) -> Vec<f64> {
    if stride == 0 || matrix.len() % stride != 0 {
        return vec![];
    }
    for i in 0..matrix.len() / stride {
        let diag = i * stride;
        let start = (i + 1).saturating_sub(stride);
        let mut pivot = matrix[diag];
        for j in start..i {
            let r = diag + i - j;
            let s = j * stride;
            let mut val = matrix[r];
            for off in 1..=j - start {
                val -= matrix[r + off] * matrix[s + off];
            }
            let l = val / matrix[s];
            matrix[r] = l;
            pivot -= l * l;
        }
        if !pivot.is_finite() || pivot <= matrix[diag] * 1e-11 {
            return vec![];
        }
        matrix[diag] = pivot.sqrt();
    }
    matrix
}

#[wasm_bindgen]
pub fn glass_solve(matrix: &[f64], mut rhs: Vec<f64>, stride: usize) -> Vec<f64> {
    if stride == 0 || rhs.len().checked_mul(stride) != Some(matrix.len()) {
        return vec![];
    }
    for i in 0..rhs.len() {
        let row = i * stride;
        let mut v = rhs[i];
        for d in 1..=i.min(stride - 1) {
            v -= matrix[row + d] * rhs[i - d];
        }
        rhs[i] = v / matrix[row];
    }
    for i in (0..rhs.len()).rev() {
        let row = i * stride;
        let v = rhs[i] / matrix[row];
        rhs[i] = v;
        for d in 1..=i.min(stride - 1) {
            rhs[i - d] -= matrix[row + d] * v;
        }
    }
    rhs
}

#[wasm_bindgen]
pub fn glass_edge(
    dead: f64,
    live: f64,
    point: f64,
    arm: f64,
    width: f64,
    ply: f64,
    plies: f64,
) -> Vec<f64> {
    let area = plies * width * ply;
    let inertia = area * ply.powi(2) / 12.;
    let modulus = area * ply / 6.;
    let shear_rigidity = (5. / 6.) * (70000. / 3.) * area;
    let response = |q: f64, p: f64| {
        let m = q * arm.powi(2) / 2. + p * arm;
        let sigma = m / modulus;
        let shear = 1.5 * (q * arm + p) / area;
        (
            sigma / 2. + (sigma / 2.).hypot(shear),
            q * arm.powi(4) / (8. * 70000. * inertia)
                + p * arm.powi(3) / (3. * 70000. * inertia)
                + m / shear_rigidity,
        )
    };
    let a = response((dead + live) * width / 1000., 0.);
    let b = response(dead * width / 1000., point);
    vec![a.0.max(b.0), a.1.max(b.1)]
}

#[wasm_bindgen]
pub fn glass_strip(
    width: f64,
    ply: f64,
    layers: f64,
    dead: f64,
    live: f64,
    point: f64,
    g: f64,
    q: f64,
    l: f64,
    edge: f64,
) -> Vec<f64> {
    let bending = |line: f64, point: f64| {
        (line * l.powi(2) / 8. + point * l / 4.).max(line * edge.powi(2) / 2. + point * edge)
    };
    let envelope = |fg: f64, fq: f64| {
        bending((fg * dead + fq * live) * width / 1000., 0.)
            .max(bending(fg * dead * width / 1000., fq * point))
    };
    let deflection =
        |m: f64, ei: f64| m * (l.powi(2) / 8.).max((l * edge + edge.powi(2)) / 2.) / ei;
    let n = layers - 1.;
    let remaining = n - 1.;
    let service = envelope(1., 1.);
    vec![
        envelope(g, q) / (n * width * ply.powi(2) / 6.),
        deflection(service, 70000. * (n * width * ply.powi(3) / 12.)),
        if remaining > 0. {
            service / (remaining * width * ply.powi(2) / 6.)
        } else {
            f64::NAN
        },
        if remaining > 0. {
            deflection(service, 70000. * remaining * width * ply.powi(3) / 12.)
        } else {
            f64::NAN
        },
    ]
}
