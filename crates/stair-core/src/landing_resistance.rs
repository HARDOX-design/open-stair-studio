use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
struct Member {
    id: String,
    length: Option<f64>,
    width: Option<f64>,
    thickness: Option<f64>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Input {
    area_m2: Option<f64>,
    area_load: Option<f64>,
    point_load: Option<f64>,
    permanent_load: Option<f64>,
    gamma_g: Option<f64>,
    gamma_q: Option<f64>,
    declared_rd: Option<f64>,
    elastic_modulus: Option<f64>,
    bending_rd: Option<f64>,
    deflection_ratio: Option<f64>,
    screws_per_joint: Vec<usize>,
    members: Vec<Member>,
}
pub fn landing_resistance(input: &Value) -> Result<Value, String> {
    let d: Input = serde_json::from_value(input.clone()).map_err(|e| e.to_string())?;
    let positive = |x: Option<f64>| x.filter(|v| *v > 0.);
    let loads = positive(d.area_m2)
        .zip(positive(d.area_load))
        .zip(positive(d.point_load))
        .zip(d.permanent_load.filter(|v| *v >= 0.))
        .map(|(((a, q), p), g)| (a, q, p, g));
    let factors = d
        .gamma_g
        .filter(|v| *v >= 1.)
        .zip(d.gamma_q.filter(|v| *v >= 1.));
    let characteristic = loads.map(|(a, q, p, g)| ((g + q) * a, g * a + p));
    let design = loads
        .zip(factors)
        .map(|((a, q, p, g), (gg, gq))| ((gg * g + gq * q) * a, gg * g * a + gq * p));
    let cases = |c: Option<(f64, f64)>| c.map(|(a, p)| json!({"area":a,"point":p}));
    let total = |c: Option<(f64, f64)>| c.map(|(a, p)| a.max(p));
    let joint = total(design)
        .filter(|_| !d.screws_per_joint.is_empty())
        .map(|value| value / d.screws_per_joint.len() as f64);
    let screw = joint
        .zip(d.screws_per_joint.iter().min().filter(|n| **n > 0))
        .map(|(value, n)| value / *n as f64);
    let ratio =
        |v: Option<f64>, capacity: Option<f64>| v.zip(positive(capacity)).map(|(x, y)| x / y);
    let utilization = ratio(screw, d.declared_rd);
    let mut over = utilization.is_some_and(|v| v > 1.);
    let mut members = Vec::new();
    for m in d.members {
        let span = positive(m.length);
        let line = loads.zip(span).map(|((a, q, p, g), l)| {
            (
                g * a * 1000. / (4. * l),
                q * a * 1000. / (4. * l),
                p * 1000. / 4.,
            )
        });
        let moment = line
            .zip(factors)
            .zip(span)
            .map(|(((g, q, p), (gg, gq)), l)| {
                ((gg * g + gq * q) * l.powi(2) / 8.).max(gg * g * l.powi(2) / 8. + gq * p * l / 4.)
            });
        let section = positive(m.width).zip(positive(m.thickness));
        let stress = ratio(moment, section.map(|(w, h)| w * h.powi(2) / 6.));
        let deflection = line
            .zip(span)
            .zip(section)
            .zip(positive(d.elastic_modulus))
            .map(|((((g, q, p), l), (w, h)), e)| {
                let ei = e * (w * h.powi(3) / 12.);
                (5. * (g + q) * l.powi(4) / (384. * ei))
                    .max(5. * g * l.powi(4) / (384. * ei) + p * l.powi(3) / (48. * ei))
            });
        let limit = ratio(span, d.deflection_ratio);
        let bending = ratio(stress, d.bending_rd);
        let sag = ratio(deflection, limit);
        over |= bending.is_some_and(|v| v > 1.) || sag.is_some_and(|v| v > 1.);
        members.push(json!({"id":m.id,"span":m.length,"q":line.map(|(g,q,_)|g+q),"p":loads.map(|(_,_,p,_)|p*1000./4.),
            "moment":moment,"bendingStress":stress,"deflection":deflection,"deflectionLimit":limit,"bendingUtilization":bending,"deflectionUtilization":sag}));
    }
    Ok(
        json!({"over":over,"memberChecks":members,"totalLoad":total(characteristic),"designLoad":total(design),
         "governingCase":design.map(|(a,p)|if p>a{"puntlast"}else{"vlaklast"}),"characteristicCases":cases(characteristic),
         "designCases":cases(design),"jointDemand":joint,"screwDemand":screw,"utilization":utilization}),
    )
}
