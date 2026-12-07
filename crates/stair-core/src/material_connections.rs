use wasm_bindgen::prelude::*;

/// Exact positive-moment envelope of piecewise uniform, fixed-point and moving loads.
/// Span and station in m; loads in kN. Output: maximum end reactions, moment in kNm.
#[wasm_bindgen]
pub fn precast_beam(span: f64, strips: &[f64], points: &[f64], moving: f64) -> Vec<f64> {
    if !span.is_finite()
        || span <= 0.
        || strips.len() % 3 != 0
        || points.len() % 2 != 0
        || strips.chunks_exact(3).any(|s| s[1] <= s[0])
    {
        return vec![f64::NAN; 3];
    }
    let strips: Vec<_> = strips.chunks_exact(3).map(|s| (s[0], s[1], s[2])).collect();
    let points: Vec<_> = points.chunks_exact(2).map(|s| (s[0], s[1])).collect();
    let total = strips.iter().map(|s| s.2).sum::<f64>() + points.iter().map(|s| s.1).sum::<f64>();
    let right = (strips
        .iter()
        .map(|&(a, b, g)| g * (a + b) / 2.)
        .sum::<f64>()
        + points.iter().map(|&(x, g)| g * x).sum::<f64>())
        / span;
    let left = total - right;
    let mut breaks = vec![0., span];
    for &(a, b, _) in &strips {
        breaks.extend([a, b]);
    }
    breaks.extend(points.iter().map(|s| s.0));
    breaks.sort_by(f64::total_cmp);
    breaks.dedup();
    let moment = |x: f64| {
        let mut m = left * x + moving * x * (span - x) / span;
        for &(a, b, g) in &strips {
            let end = x.min(b).max(a);
            m -= g * (end - a) / (b - a) * (x - (a + end) / 2.);
        }
        for &(a, g) in &points {
            m -= g * (x - a).max(0.);
        }
        m
    };
    let mut maximum = 0.0_f64;
    for interval in breaks.windows(2) {
        let (a, b) = (interval[0], interval[1]);
        let mid = (a + b) / 2.;
        let slope = left + moving * (1. - 2. * mid / span)
            - strips
                .iter()
                .map(|&(a, b, g)| g * ((mid - a) / (b - a)).clamp(0., 1.))
                .sum::<f64>()
            - points
                .iter()
                .map(|&(x, g)| if mid > x { g } else { 0. })
                .sum::<f64>();
        let curvature = 2. * moving / span
            + strips
                .iter()
                .map(|&(a, b, g)| if mid > a && mid < b { g / (b - a) } else { 0. })
                .sum::<f64>();
        let peak = if curvature > 0. {
            (mid + slope / curvature).clamp(a, b)
        } else {
            mid
        };
        maximum = maximum.max(moment(a)).max(moment(b)).max(moment(peak));
    }
    vec![left + moving, right + moving, maximum]
}

/// Resistance of a singly reinforced slab. NaN leaves an out-of-scope section open.
#[wasm_bindgen]
pub fn precast_moment(area: f64, width: f64, depth: f64, fyd: f64, fcd: f64) -> f64 {
    if [area, width, depth, fyd, fcd]
        .iter()
        .any(|v| !v.is_finite() || *v <= 0.)
    {
        return f64::NAN;
    }
    let x = area * fyd / (0.8 * width * fcd);
    if x / depth > 0.45 || (depth - x) * 0.0035 / x < fyd / 200000. {
        return f64::NAN;
    }
    area * fyd * (depth - 0.4 * x) / 1e6
}

/// Resistance without shear reinforcement and minimum longitudinal reinforcement.
#[wasm_bindgen]
pub fn precast_section(
    area: f64,
    width: f64,
    depth: f64,
    strength: f64,
    gamma: f64,
    bar_yield: f64,
) -> Vec<f64> {
    let rho = (area / (width * depth)).min(0.02);
    let k = (1. + (200. / depth).sqrt()).min(2.);
    let shear = ((0.18 / gamma) * k * (100. * rho * strength).cbrt())
        .max(0.035 * k.powf(1.5) * strength.sqrt())
        * width
        * depth
        / 1000.;
    let fctm = 0.3 * strength.powf(2. / 3.);
    vec![shear, (0.26 * fctm / bar_yield).max(0.0013) * width * depth]
}

#[wasm_bindgen]
pub fn steel_anchor(
    n: f64,
    v: f64,
    mx: f64,
    my: f64,
    mz: f64,
    sx: f64,
    sy: f64,
    nrd: f64,
    vrd: f64,
) -> Vec<f64> {
    let tension = n + 1000. * (mx / sy + my / sx);
    let shear = v + 1000. * mz / sx.min(sy);
    vec![tension, shear, tension / nrd + shear / vrd]
}

/// End loads into the welded seats, foot and head plate; combined stress in the stringer.
#[wasm_bindgen]
pub fn steel_connection(
    dead_tread: f64,
    cleat: f64,
    area: f64,
    live: f64,
    point: f64,
    g: f64,
    q: f64,
    bottom_g: f64,
    bottom_q: f64,
    top_g: f64,
    top_q: f64,
    cos: f64,
    net_area: f64,
    stress: f64,
) -> Vec<f64> {
    let seat = (g * (dead_tread / 2. + cleat) + q * (live * area / 2000.).max(point)) / 1000.;
    let bottom = g * bottom_g + q * bottom_q.max(point);
    let top = g * top_g + q * top_q.max(point);
    let vertical = bottom.max(top);
    let normal = vertical * (1. - cos * cos).sqrt() / net_area;
    let tau = 1.5 * vertical * cos / net_area;
    vec![
        seat,
        bottom / 1000.,
        top / 1000.,
        (stress + normal).hypot(3.0_f64.sqrt() * tau),
    ]
}

/// Simply supported one-metre strip (kNm/m, kN/m) and central point load (kNm, kN).
#[wasm_bindgen]
pub fn engineering_loads(span_mm: f64, area: f64, point: f64) -> Vec<f64> {
    let length = span_mm / 1000.;
    vec![
        area * length.powi(2) / 8.,
        area * length / 2.,
        point * length / 4.,
        point / 2.,
    ]
}
