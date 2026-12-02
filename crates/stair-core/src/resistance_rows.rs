use serde_json::{json, Value};

use super::number;

struct Section {
    width: f64,
    ei: f64,
    ga: Option<f64>,
    m_rd: f64,
    v_rd: f64,
    description: &'static str,
    formula: &'static str,
}

fn section(input: &Value) -> Section {
    let b = number(input, "effectiveWidthMm");
    match input["structureType"].as_str().unwrap_or("") {
        "glass" => Section {
            width: b,
            ei: number(input, "glassE") * b * number(input, "glassDeflectionThicknessMm").powi(3)
                / 12.0,
            ga: None,
            m_rd: number(input, "glassFd") * b * number(input, "glassStressThicknessMm").powi(2)
                / 6.0,
            v_rd: number(input, "glassShearRd") * 1000.0,
            description: "glasstrook",
            formula: "MRd = fd · b · hσ² / 6, EI = E · b · hw³ / 12",
        },
        "grating" => {
            let t = number(input, "barWidthMm");
            let h = number(input, "barHeightMm");
            let e = number(input, "steelE");
            Section {
                width: number(input, "barPitchMm"),
                ei: e * t * h.powi(3) / 12.0,
                ga: Some((5.0 / 6.0) * t * h * (e / 3.0)),
                m_rd: number(input, "steelFd") * t * h.powi(2) / 6.0,
                v_rd: number(input, "barShearRd") * 1000.0,
                description: "enkele draagstaaf",
                formula: "MRd = fd · t · h² / 6, EI = E · t · h³ / 12, volledige P op één staaf",
            }
        }
        _ => Section {
            width: b,
            ei: number(input, "cltEI") * 1e9 * b / 1000.0,
            ga: Some(number(input, "cltGA") * b),
            m_rd: number(input, "cltMRd") * 1e6 * b / 1000.0,
            v_rd: number(input, "cltVRd") * b,
            description: "CLT-strook",
            formula: "EI, GA, MRd en VRd per meter × effectieve strookbreedte in m",
        },
    }
}

#[expect(
    clippy::too_many_arguments,
    reason = "Every demand row records its two cases and reporting units explicitly"
)]
fn govern(
    id: &str,
    label: String,
    area: f64,
    point: f64,
    limit: f64,
    unit: &str,
    point_case: &str,
    formula: &str,
) -> Value {
    let demand = area.max(point);
    let ratio = demand / limit;
    let valid =
        [area, point, ratio, limit].iter().all(|v| v.is_finite()) && demand > 0.0 && limit > 0.0;
    json!({"id":id,"label":label,"demand":if valid {Some(demand)} else {None},
        "limit":if valid {Some(limit)} else {None},"unit":unit,
        "status":if valid {if ratio<=1.0 {"pass"} else {"fail"}} else {"open"},
        "ratio":if valid {Some(ratio)} else {None},
        "caseLabel":if point>area {point_case} else {"G + verdeelde vlaklast q"},
        "formula":formula})
}

/// Numerical UGT/BGT demand rows. Field and contour validation stays in the
/// caller, so no result is used without the original model applicability gate.
pub fn resistance_rows(input: &Value, tread: &Value) -> Value {
    let system = input["structureType"].as_str().unwrap_or("");
    let s = section(input);
    let valid = [s.width, s.ei, s.m_rd, s.v_rd, s.ga.unwrap_or(1.0)]
        .iter()
        .all(|v| v.is_finite() && *v > 0.0);
    if !valid {
        return json!({"valid":false,"rows":[]});
    }
    let length = number(input, "spanMm");
    let dead = number(input, "deadArea");
    let load = number(input, "loadArea");
    let g = dead * s.width / 1000.0;
    let q = load * s.width / 1000.0;
    let p = number(input, "loadPoint") * 1000.0;
    let gd = number(input, "gammaG") * g;
    let qd = number(input, "gammaQ") * q;
    let pd = number(input, "gammaQ") * p;
    let mid_case = "G + puntlast P op veldmidden";
    let end_case = "G + puntlast P bij opleglijn";
    let bending = govern(
        "bending",
        format!("UGT · buiging {}", s.description),
        (gd + qd) * length.powi(2) / 8e6,
        (gd * length.powi(2) / 8.0 + pd * length / 4.0) / 1e6,
        s.m_rd / 1e6,
        "kN·m",
        mid_case,
        &format!("M = wL²/8 + PL/4. {}", s.formula),
    );
    let shear = govern(
        "shear",
        format!("UGT · dwarskracht {}", s.description),
        (gd + qd) * length / 2000.0,
        (gd * length / 2.0 + pd) / 1000.0,
        s.v_rd / 1000.0,
        "kN",
        end_case,
        "V = wL/2 + P met de volledige puntlast nabij één oplegging.",
    );
    let udl = |w: f64| {
        5.0 * w * length.powi(4) / (384.0 * s.ei)
            + s.ga.map_or(0.0, |ga| w * length.powi(2) / (8.0 * ga))
    };
    let point_deflection =
        p * length.powi(3) / (48.0 * s.ei) + s.ga.map_or(0.0, |ga| p * length / (4.0 * ga));
    let creep = if system == "clt" {
        number(input, "cltKdef")
    } else {
        0.0
    };
    let variable = if system == "clt" {
        1.0 + number(input, "cltPsi2") * creep
    } else {
        1.0
    };
    let deflection_formula=match system {
        "clt"=>"uG(1+kdef) + uQ(1+ψ₂kdef). uq = 5wL⁴/(384EI) + wL²/(8GA), uP = PL³/(48EI) + PL/(4GA).",
        "grating"=>"uq = 5wL⁴/(384EI) + wL²/(8GA), uP = PL³/(48EI) + PL/(4GA). Netto rechthoek: GA = (5/6)th · E/3 als conservatieve schuifstijfheid.",
        _=>"uq = 5wL⁴/(384EI), uP = PL³/(48EI). Permanente en veranderlijke bijdragen opgeteld met de onderbouwde vervormingseffectieve dikte.",
    };
    let deflection = govern(
        "deflection",
        format!(
            "{} {}",
            if system == "clt" {
                "BGT · einddoorbuiging"
            } else {
                "BGT · doorbuiging"
            },
            s.description
        ),
        udl(g) * (1.0 + creep) + udl(q) * variable,
        udl(g) * (1.0 + creep) + point_deflection * variable,
        number(input, "deflectionLimitMm"),
        "mm",
        mid_case,
        deflection_formula,
    );
    let physical_depth = number(tread, "length");
    let full_g = number(input, "gammaG") * dead * physical_depth / 1000.0;
    let full_q = number(input, "gammaQ") * load * physical_depth / 1000.0;
    let connection=govern("connection","UGT · verticale verbinding per oplegzijde".into(),
        (full_g+full_q)*length/2000.0,(full_g*length/2.0+pd)/1000.0,
        number(input,"connectionRd"),"kN",end_case,
        "R = wL/2 + P met w over de volledige fysieke tredediepte. Vergelijk met Rd van de zwakste complete aansluiting.");
    let patch_area = number(input, "pointPatchLengthMm") * number(input, "pointPatchWidthMm") / 1e6;
    let patch=govern("patch","UGT · lokale belasting bij rand of hoek".into(),
        number(input,"gammaQ")*load*patch_area,pd/1000.0,
        number(input,"patchRd"),"kN","G + puntlast P bij rand of hoek",
        "max(γQ · qk · Alastvlak, γQ · Pk). Rd geldt als extra lokale last boven de aanwezige γG · Gk.");
    json!({"valid":true,"rows":[bending,shear,deflection,connection,patch]})
}
