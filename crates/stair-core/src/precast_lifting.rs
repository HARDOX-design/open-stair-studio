use serde_json::{json, Value};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn precast_lift_shares(points: &[f64], cx: f64, cy: f64, equalised: bool) -> Vec<f64> {
    if points.len() != 8 {
        return vec![];
    }
    let mut order = [0, 1, 2, 3];
    let x = |i: usize| points[2 * i];
    let y = |i: usize| points[2 * i + 1];
    order.sort_by(|&a, &b| x(a).total_cmp(&x(b)));
    for row in order.chunks_exact_mut(2) {
        row.sort_by(|&a, &b| y(a).total_cmp(&y(b)));
        if (x(row[0]) - x(row[1])).abs() > 0.01 || y(row[1]) - y(row[0]) <= 0.01 {
            return vec![];
        }
    }
    let a = x(order[0]);
    let b = x(order[2]);
    if b - a <= 0.01 || cx <= a || cx >= b {
        return vec![];
    }
    let t = (cx - a) / (b - a);
    let mut shares = vec![0.; 4];
    for (i, row) in order.chunks_exact(2).enumerate() {
        let v = (cy - y(row[0])) / (y(row[1]) - y(row[0]));
        if v <= 0. || v >= 1. {
            return vec![];
        }
        let fraction = if i == 0 { 1. - t } else { t };
        shares[row[0]] = fraction * if equalised { 1. - v } else { 1. };
        shares[row[1]] = fraction * if equalised { v } else { 1. };
    }
    shares
}

#[wasm_bindgen]
pub fn precast_mould_contact(outline: &[f64], width: f64) -> Vec<f64> {
    let points: Vec<_> = outline.chunks_exact(2).collect();
    let edges = points.iter().zip(points.iter().cycle().skip(1));
    let signed_area = edges
        .clone()
        .map(|(a, b)| a[0] * b[1] - b[0] * a[1])
        .sum::<f64>();
    let sign = if signed_area == 0. {
        0.
    } else {
        signed_area.signum()
    };
    let mut length = 0.;
    let mut first = 0.;
    for (a, b) in edges {
        if (b[0] - a[0]) * sign <= 0.00001 {
            continue;
        }
        let len = (b[0] - a[0]).hypot(b[1] - a[1]);
        length += len;
        first += len * (a[0] + b[0]) / 2.;
    }
    vec![length * width / 1e6, first / length, width / 2.]
}

#[wasm_bindgen]
pub fn precast_handling(
    flight: bool,
    width: f64,
    profile: &[f64],
    stations: &[f64],
    centre: f64,
    load: f64,
) -> Vec<f64> {
    let mut stations = stations.to_vec();
    stations.sort_by(f64::total_cmp);
    stations.dedup();
    if stations.len() != 2 {
        return vec![];
    }
    let (lo, hi) = (stations[0], stations[1]);
    if !(hi - lo > 0. && (hi - lo).is_finite()) || centre <= lo || centre >= hi {
        return vec![];
    }
    let outline: Vec<_> = profile.chunks_exact(2).collect();
    let mut cuts = if flight {
        outline.iter().map(|p| p[0]).collect()
    } else {
        vec![0., width]
    };
    cuts.extend([lo, hi]);
    cuts.sort_by(f64::total_cmp);
    cuts.dedup();
    let thickness = |x: f64| {
        if !flight {
            return 1.;
        }
        let mut heights = vec![];
        for (a, b) in outline.iter().zip(outline.iter().cycle().skip(1)) {
            if x > a[0].min(b[0]) && x < a[0].max(b[0]) {
                heights.push(a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]));
            }
        }
        heights.sort_by(f64::total_cmp);
        heights.chunks_exact(2).map(|h| h[1] - h[0]).sum::<f64>()
    };
    let mut area = 0.;
    let mut intervals = vec![];
    for pair in cuts.windows(2) {
        let a = pair[0];
        let length = pair[1] - a;
        let first = thickness(a + length * 0.25);
        let last = thickness(a + length * 0.75);
        intervals.push((
            a,
            length,
            (3. * first - last) / 2.,
            2. * (last - first) / length,
        ));
        area += (first + last) * length / 2.;
    }
    if !area.is_finite() || area <= 0. {
        return vec![];
    }
    let scale = load / area;
    let second = load * (centre - lo) / (hi - lo);
    let (mut shear, mut moment, mut sagging, mut hogging) = (0., 0., 0.0_f64, 0.0_f64);
    for (a, l, w, slope) in intervals {
        if a == lo {
            shear += load - second;
        }
        if a == hi {
            shear += second;
        }
        let force = |t: f64| scale * (w * t + slope * t * t / 2.);
        let bending =
            |t: f64| moment + shear * t - scale * (w * t * t / 2. + slope * t * t * t / 6.);
        let end = bending(l);
        if shear > 0. && shear < force(l) {
            let mut lower = 0.;
            let mut upper = l;
            for _ in 0..45 {
                let m = (lower + upper) / 2.;
                if force(m) > shear {
                    upper = m;
                } else {
                    lower = m;
                }
            }
            sagging = sagging.max(bending((lower + upper) / 2.));
        }
        sagging = sagging.max(end);
        hogging = hogging.max(-end);
        moment = end;
        shear -= force(l);
    }
    vec![sagging / 1000., hogging / 1000.]
}

/// Distinct products may specify more reinforcement than section equilibrium requires.
/// Keep an unverified local strut-and-tie lever out of the quantified force.
fn local_detail(v: &Value) -> Value {
    let n = |key: &str| v[key].as_f64().unwrap_or(f64::NAN);
    let fyd = n("yield") / n("factor");
    match v["kind"].as_str() {
        Some("bearing") => {
            let flight = v["flight"] == true;
            let head = v["head"] == true;
            let load_arm = (n("tongue") + n("joint")) / 2.;
            let x = if flight {
                if head {
                    n("top") - load_arm
                } else {
                    0.
                }
            } else {
                2. * load_arm
            };
            let face = if flight {
                if head {
                    n("count") * n("rise")
                } else {
                    0.
                }
            } else {
                -n("thickness")
            };
            let mut limit = f64::INFINITY;
            if let Some(bars) = v["bars"].as_array() {
                for bar in bars {
                    let mut count = 0;
                    for line in bar.as_array().into_iter().flatten() {
                        if line["type"] != "line" {
                            continue;
                        }
                        let coord = |point: &str, axis: &str| {
                            line[point][axis].as_f64().unwrap_or(f64::NAN)
                        };
                        let (a, b) = (coord("start", "x"), coord("end", "x"));
                        if a.min(b) <= x
                            && x <= a.max(b)
                            && (coord("start", "z") - coord("end", "z")).abs() < 0.001
                            && (coord("start", "y") - coord("end", "y")).abs() < 0.001
                            && (a - b).abs() > 1.
                        {
                            count += 1;
                            let z = coord("start", "z");
                            limit = limit.min(if flight { face - z } else { z - face });
                        }
                    }
                    if count != 2 {
                        limit = f64::NAN;
                        break;
                    }
                }
            }
            let max_lever = (limit.is_finite() && limit > 0.).then_some(limit);
            let lever = n("lever");
            let valid = lever.is_finite() && lever > 0. && max_lever.is_some_and(|x| lever < x);
            let reaction = n("reaction");
            let force = (valid && reaction.is_finite() && reaction > 0.)
                .then(|| reaction * load_arm / lever + n("horizontal"));
            let required = force.map_or(0., |f| 1000. * f / fyd).max(n("minimum"));
            json!({"validArm":valid,"maxLeverMm":max_lever,"loadArmMm":load_arm,"forceKN":force,"requiredAreaMm2":required})
        }
        Some("lifting") => {
            let force = [n("free"), n("strip")]
                .into_iter()
                .filter(|x| x.is_finite())
                .reduce(f64::max);
            json!({"forceKN":force,"requiredAreaMm2":n("minimum")})
        }
        _ => {
            json!({"forceKN":n("tension"),"requiredAreaMm2":n("minimum").max(n("tension")*1000./fyd)})
        }
    }
}
#[wasm_bindgen]
pub fn precast_local_detail_json(input: &str) -> Result<String, JsValue> {
    let v = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    Ok(local_detail(&v).to_string())
}

#[wasm_bindgen]
pub fn precast_anchor_interaction(tension: f64, shear: f64, nrd: f64, vrd: f64) -> f64 {
    if !(tension > 0. || shear > 0.)
        || (tension != 0. && !(nrd.is_finite() && nrd > 0.))
        || (shear != 0. && !(vrd.is_finite() && vrd > 0.))
    {
        return f64::NAN;
    }
    (if tension != 0. { tension / nrd } else { 0. }) + (if shear != 0. { shear / vrd } else { 0. })
}

/// Resolve vertical station loads to individual inclined sling forces (kN).
/// Stripping uses the combined centroid of gravity and mould adhesion.
#[wasm_bindgen]
pub fn precast_lift_actions(
    points: &[f64],
    shares: &[f64],
    weight: f64,
    angle: f64,
    hoist: f64,
    cx: f64,
    cy: f64,
    equalised: bool,
    mode: u8,
    adhesion_pressure: f64,
    area: f64,
    contact_x: f64,
    contact_y: f64,
) -> Vec<f64> {
    let mut out = vec![f64::NAN; 11];
    if mode == 1 {
        out[1] = 0.;
    }
    if shares.len() != 4 {
        return out;
    }
    let cosine = angle.cos();
    for (i, &fraction) in shares.iter().enumerate() {
        out[3 + i] = weight * hoist * fraction / cosine;
    }
    out[0] = weight * hoist * shares.iter().copied().fold(f64::NEG_INFINITY, f64::max) / cosine;
    let (stripping_weight, strip_shares) = match mode {
        1 => (weight, shares.to_vec()),
        2 if adhesion_pressure.is_finite()
            && adhesion_pressure > 0.
            && area.is_finite()
            && area > 0. =>
        {
            let adhesion = adhesion_pressure * area;
            out[1] = adhesion;
            let total = weight + adhesion;
            let x = (weight * cx + adhesion * contact_x) / total;
            let y = (weight * cy + adhesion * contact_y) / total;
            (total, precast_lift_shares(points, x, y, equalised))
        }
        _ => return out,
    };
    if strip_shares.len() == 4 {
        for (i, &share) in strip_shares.iter().enumerate() {
            out[7 + i] = stripping_weight * share / cosine;
        }
        out[2] = out[7..11].iter().copied().fold(f64::NEG_INFINITY, f64::max);
    }
    out
}
