use super::{number, steel_response::steel_beam};
use serde_json::{json, Value};

const DENSITY: f64 = 7850e-9;
const G: f64 = 9.81;
const PI: f64 = std::f64::consts::PI;

pub fn forces(data: &Value) -> Result<Value, String> {
    let p = &data["p"];
    let n = |key| number(p, key);
    let tr = |key| number(&data["track"], key);
    let l = number(data, "length");
    let (b, h, t) = (n("sectionWidth"), n("sectionDepth"), n("sectionWall"));
    let (width, span) = (n("width"), n("rollerBearingSpan"));
    let (hr, ar) = (n("hingePinDiameter") / 2., n("rollerAxleDiameter") / 2.);
    let (eye, cheek) = (n("hingeEyeThickness"), n("hingeCheekThickness"));
    let (g, q) = (n("designGammaG"), n("designGammaQ"));
    let offset = n("offset");
    let low = n("waterLow");
    let high = n("waterHigh");
    let captured = p["trackMode"] == "captured";
    let force_high = high + if captured { n("keeperGap") } else { 0. };
    let reachable = if captured && offset + force_high < l {
        force_high
    } else {
        high
    };
    let states = [low, reachable, (-offset).clamp(low, reachable)].map(|level| {
        let sin = (level + offset) / l;
        let cos = ((1. - sin) * (1. + sin)).sqrt();
        (sin, cos, l * cos)
    });
    let abs_sin = states.iter().map(|s| s.0.abs()).fold(0., f64::max);
    let horizontal = states.iter().map(|s| s.2).fold(l, f64::min);
    let max_cos = states.iter().map(|s| s.1).fold(0., f64::max);
    let area = b * h - (b - 2. * t) * (h - 2. * t);
    let inertia = (b * h.powi(3) - (b - 2. * t) * (h - 2. * t).powi(3)) / 12.;
    let beam_center = h / 2. + 65.;
    let deck_top = beam_center + h / 2. + 30.;
    let dead = area * DENSITY * G + n("extraDead") * width / 2000.;
    let deck = l
        * width
        * 30.
        * if p["deck"] == "steel" {
            DENSITY
        } else {
            700e-9
        }
        / 2.;
    let rail = (2. * PI * 400. * l + ((l / 1000.).ceil() + 1.) * PI * 324. * 1000.) * DENSITY;
    let bearing = tr("movingMassKg")
        + DENSITY
            * (50. * 10. * b.max(span + 8.)
                + PI * hr.powi(2) * (eye + 2. * cheek + 10.)
                + 2. * (hr + 16.) * (hr + 86.) * eye
                + 4. * (hr + 18.) * (75. + hr + 18.) * cheek
                + 4. * (ar + 15.) * 115. * 8.
                + PI * (3600. * (span - 12.) + ar.powi(2) * (span + 14.)));
    let single = (deck + rail + bearing) * G;
    let over = (b / 2.).powi(2) / (2. * (width - b));
    let down = n("variableLoad") * (width / 2. + over) / 1000.;
    let up = n("upliftLoad") * (width / 2. + over) / 1000.;
    let edge = n("variableLoad") * over / 1000.;
    let live = down.max(up);
    let overhang = b / (2. * (width - b));
    let point = n("pointLoad") * 1000. * (1. + overhang);
    let beam = |gf, qf| {
        steel_beam(
            l,
            inertia,
            2. * inertia / h,
            dead,
            live,
            point,
            single,
            max_cos,
            gf,
            qf,
            n("designLimit"),
        )
    };
    let response = beam(g, q);
    let mass_height = 80_f64.max(tr("movingMassHeightMm"));
    let beam_couple = area * DENSITY * G * l * beam_center;
    let deck_couple = deck * G * deck_top
        + rail * G * (deck_top + 1020.)
        + n("extraDead") * width / 2000. * l * deck_top;
    let fitting = g * bearing * G * mass_height;
    let eccentric = (g * (beam_couple + bearing * G * mass_height + deck_couple)
        + q * (live * l).max(point) * deck_top)
        * abs_sin;
    let moment = (response[0] + eccentric) / 1e6;
    let support = response[3] + eccentric / horizontal;
    let total = g * (dead * l + single) + q * (live * l).max(point);
    let axial = (total + eccentric / horizontal) * abs_sin / 1000.;
    let sag = response[2] + eccentric * l.powi(2) / (8. * 210000. * inertia);
    let adverse = q
        * (n("pointLoad") * 1000. * overhang)
            .max(edge * l / 2.)
            .max(up * l / 2.);
    let down_couple = g * (beam_couple + deck_couple) + q * (down * l).max(point) * deck_top;
    let up_couple = q
        * (up * l)
            .max(edge * l)
            .max(n("pointLoad") * 1000. * overhang)
        * deck_top;
    let lower = |sign: f64| {
        states
            .iter()
            .map(|s| {
                let influence = sign * s.0 / s.2;
                area * DENSITY * G * l / 2.
                    - adverse
                    - influence.abs() * fitting
                    - (influence * down_couple).max(-influence * up_couple)
            })
            .fold(f64::INFINITY, f64::min)
    };
    let roller = lower(1.);
    let hinge = lower(-1.);
    let service = beam(1., 1.)[3] + eccentric / horizontal;
    let pin = 2. * hr;
    let axle = 2. * ar;
    let axle_w = PI * axle.powi(3) / 32.;
    let spacing = eye + 4. + cheek;
    let deflection = |span: f64, d: f64| {
        1000. * (service * span.powi(3) / (48. * 210000. * (PI * d.powi(4) / 64.)))
    };
    let capture = (-roller).max(0.) / 1000. * n("captureFactor").max(1.);
    let spread = n("keeperSpread");
    let local = json!({
        "normalStress":moment*1e6*h/(2.*inertia)+axial*1000./area,
        "pinShear":support/(2.*(PI*pin.powi(2)/4.)), "eyeBearing":support/(pin*eye),
        "cheekBearing":support/(2.*pin*cheek),"axleBend":support*span/(4.*axle_w),
        "pinBend":support*spacing*8./(PI*pin.powi(3)),"pinSag":deflection(spacing,pin),
        "axleSag":deflection(span,axle),"captureForce":capture,
        "substrate":(support+g*tr("fixedMassKg")*G)/1000.,
        "stripStress":(spread>0.).then(||6.*capture*1000.*(n("keeperOverlap")+n("keeperSideGap"))/(spread*n("keeperThickness").powi(2))),
        "keeperAxle":capture*1000.*tr("axleLeverMm")/axle_w
    });
    Ok(
        json!({"local":local,"I":inertia,"area":area,"moment":moment,"support":support,"axial":axial,"sag":sag,
        "favourableReaction":roller.min(hinge),"rollUp":(-roller).max(0.)/1000.,"hingeUp":(-hinge).max(0.)/1000.,"serviceReaction":service}),
    )
}

pub fn track(data: &Value) -> Result<Value, String> {
    let p = &data["p"];
    let n = |key| number(p, key);
    let l = number(data, "length");
    let low = n("offset") + n("waterLow");
    let high = n("offset")
        + n("waterHigh")
        + if p["trackMode"] == "captured" {
            n("keeperGap")
        } else {
            0.
        };
    let reachable = low.abs().max(high.abs()) < l;
    let project = |z: f64| ((l - z) * (l + z)).sqrt();
    let closest = 0_f64.clamp(low, high);
    let min = reachable.then(|| project(low).min(project(high)));
    let max = reachable.then(|| project(closest));
    let radius = n("rollerAxleDiameter") / 2.;
    let nose = radius + 15.;
    let toe = 45.;
    let s_min = if reachable { closest.abs() / l } else { 0. };
    let s_max = if reachable {
        low.abs().max(high.abs()) / l
    } else {
        1.
    };
    let s = (nose / nose.hypot(toe)).clamp(s_min, s_max);
    let cheek = 60. - (toe * (1. - s * s).sqrt() + nose * s);
    let pos = (high / l).max(0.);
    let hardware = max
        .map(|x| cheek.min(115. - (x - n("trackMin")).max(0.) * (pos / (1. - pos * pos).sqrt())));
    let margin = |min: f64, max: f64, r: f64| (min - n("trackMin")).min(n("trackMax") - max) - r;
    let wheel = margin(number(data, "steep"), number(data, "flat"), 60.);
    Ok(
        json!({"canCatch":reachable,"minX":min,"maxX":max,"wheelMargin":wheel,
        "captureMargin":min.zip(max).map(|(a,b)|margin(a,b,radius)),"hardware":hardware}),
    )
}
