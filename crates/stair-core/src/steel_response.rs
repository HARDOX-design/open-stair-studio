use wasm_bindgen::prelude::*;

const E: f64 = 210000.0;

// JavaScript reference models propagate a missing load through every envelope.
fn envelope(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.max(b)
    }
}

#[wasm_bindgen]
pub fn steel_beam(
    l: f64,
    inertia: f64,
    modulus: f64,
    dead: f64,
    live: f64,
    point: f64,
    single: f64,
    cos: f64,
    g: f64,
    q: f64,
    limit: f64,
) -> Vec<f64> {
    let permanent = dead * l.powi(2) / 8. + single * l / 4.;
    let variable = envelope(live * l.powi(2) / 8., point * l / 4.);
    let moment = cos * (g * permanent + q * variable);
    let sag = |line: f64, load: f64| {
        cos * (5. * line * l.powi(4) / 384. + load * l.powi(3) / 48.) / (E * inertia)
    };
    let end = dead * l / 2. + single;
    vec![
        moment,
        moment / modulus,
        sag(dead, single) + envelope(sag(live, 0.), sag(0., point)),
        g * end + q * envelope(live * l / 2., point),
        end,
        live * l / 2.,
        point,
        l / limit,
    ]
}

#[wasm_bindgen]
pub fn steel_stringer(
    l: f64,
    cos: f64,
    inertia: f64,
    modulus: f64,
    p: f64,
    g: f64,
    q: f64,
    limit: f64,
    loads: &[f64],
) -> Vec<f64> {
    if loads.len() % 3 != 0 {
        return vec![];
    }
    let mut stations: Vec<_> = loads.chunks_exact(3).map(|v| [v[0], v[1], v[2]]).collect();
    stations.sort_by(|a, b| a[0].total_cmp(&b[0]));
    let reaction = |key: usize, top: bool| {
        stations
            .iter()
            .map(|v| v[key] * (if top { v[0] } else { l - v[0] }) / l)
            .sum::<f64>()
    };
    let (bg, bq, tg, tq) = (
        reaction(1, false),
        reaction(2, false),
        reaction(1, true),
        reaction(2, true),
    );
    let moment = |area: bool| {
        let area_factor = if area { q } else { 0. };
        let point = if area { 0. } else { q * p };
        let mut shear = g * bg + area_factor * bq;
        let (mut prev, mut previous_moment, mut peak) = (0., 0., 0.0_f64);
        for &[x, dead, live] in stations.iter().chain(std::iter::once(&[l, 0., 0.])) {
            let at = |s: f64| previous_moment + shear * (s - prev) + point * s * (l - s) / l;
            peak = envelope(envelope(peak, at(prev)), at(x));
            if point != 0. {
                let vertex = l * (shear + point) / (2. * point);
                if vertex > prev && vertex < x {
                    peak = envelope(peak, at(vertex));
                }
            }
            previous_moment += shear * (x - prev);
            shear -= g * dead + area_factor * live;
            prev = x;
        }
        peak * cos
    };
    let sag = |area: bool| {
        let value = |x: f64, slope: bool| {
            stations
                .iter()
                .map(|&[station, dead, live]| {
                    let mirrored = x > station;
                    let (u, b) = if mirrored {
                        (l - x, station)
                    } else {
                        (x, l - station)
                    };
                    let scale =
                        (dead + if area { live } else { 0. }) * cos * b / (6. * l * E * inertia);
                    if slope {
                        scale * (l * l - b * b - 3. * u * u) * if mirrored { -1. } else { 1. }
                    } else {
                        scale * u * (l * l - b * b - u * u)
                    }
                })
                .sum::<f64>()
        };
        let (mut lo, mut hi) = (0., l);
        for _ in 0..40 {
            let mid = (lo + hi) / 2.;
            if value(mid, true) > 0. {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        value((lo + hi) / 2., false)
    };
    vec![
        envelope(moment(true), moment(false)) / modulus,
        envelope(
            sag(true),
            sag(false) + cos * p * l.powi(3) / (48. * E * inertia),
        ),
        l / limit,
        bg,
        bq,
        tg,
        tq,
    ]
}

/// Cantilever tube, timber cover and four-anchor wall plate for one tread or landing.
#[wasm_bindgen]
pub fn floating_response(
    length: f64,
    cover: f64,
    width: f64,
    height: f64,
    wall: f64,
    e: f64,
    pitch: f64,
    dead: f64,
    live: f64,
    point: f64,
    g: f64,
    q: f64,
    skin_width: f64,
    skin_height: f64,
    skin_e: f64,
    stair_width: f64,
    plate: f64,
    gap: f64,
    row_spacing: f64,
    lever: f64,
) -> Vec<f64> {
    // Missing project evidence enters these kernels as NaN; retain an open result.
    let max = |a: f64, b: f64| {
        if a.is_nan() || b.is_nan() {
            f64::NAN
        } else {
            a.max(b)
        }
    };
    let inertia =
        (width * height.powi(3) - (width - 2. * wall) * (height - 2. * wall).powi(3)) / 12.;
    let arm = |dist: f64, force: f64, fg: f64, fq: f64| {
        fg * (dead * pitch / 1000.) * dist
            + fq * max((live * 1.125 * pitch / 1000.) * dist, (1.5 * point) * force)
    };
    let la = length - cover;
    let ga = (5. / 6.) * (2. * wall * (height - 2. * wall)) * e / 3.;
    let fd = la.powi(2) * (6. * length.powi(2) - 4. * length * la + la.powi(2))
        / (24. * e * inertia)
        + (length * la - la.powi(2) / 2.) / ga;
    let fp = la.powi(2) * (3. * length - la) / (6. * e * inertia) + la / ga;
    let edge = pitch / 2.;
    let bending = |line: f64, force: f64| {
        max(
            line * pitch.powi(2) / 8. + force * pitch / 4.,
            line * edge.powi(2) / 2. + force * edge,
        )
    };
    let wood = |fg: f64, fq: f64| {
        max(
            bending((fg * dead + fq * live) * skin_width / 1000., 0.),
            bending(fg * dead * skin_width / 1000., fq * point),
        )
    };
    let deflection = wood(1., 1.) * max(pitch.powi(2) / 8., (pitch * edge + edge.powi(2)) / 2.)
        / (skin_e * skin_width * skin_height.powi(3) / 12.);
    let plate_width = 2. * pitch;
    let area = stair_width * plate_width / 1e6;
    let yc = plate + gap + stair_width / 2.;
    let shear = g * dead * area + q * max(live * area, point / 1000.);
    let moment = (g * dead * area * yc
        + q * max(live * area * yc, point / 1000. * (plate + length)))
        / 1000.;
    let radius = row_spacing.hypot(plate_width - 44.) / 2.;
    let torsion = q * max(
        live * area * plate_width / 8.,
        point / 1000. * plate_width / 2.,
    );
    vec![
        arm(length.powi(2) / 2., length, g, q),
        arm(length, 1., g, q),
        arm(fd, fp, 1., 1.),
        6. * wood(g, q) / (skin_width * skin_height.powi(2)),
        deflection,
        moment * 1000. / lever,
        shear + torsion / radius,
    ]
}
