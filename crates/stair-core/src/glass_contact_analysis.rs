use super::glass_contact_mesh::{Mesh, Plate};
use serde_json::{json, Value};
use wasm_bindgen::prelude::*;

struct Case {
    id: &'static str,
    label: &'static str,
    site: Option<[f64; 2]>,
    mirror: Option<(&'static str, &'static str)>,
}

fn sites(p: &Plate) -> [Case; 7] {
    let dy = p.depth - p.patch;
    let dx = p.width - p.patch;
    [
        Case {
            id: "front-right",
            label: "Neus · rechterhoek",
            site: Some([0., 0.]),
            mirror: Some(("front-left", "Neus · linkerhoek")),
        },
        Case {
            id: "front-middle",
            label: "Neus · midden",
            site: Some([0., dx / 2.]),
            mirror: None,
        },
        Case {
            id: "back-right",
            label: "Achterrand · rechterhoek",
            site: Some([dy, 0.]),
            mirror: Some(("back-left", "Achterrand · linkerhoek")),
        },
        Case {
            id: "back-middle",
            label: "Achterrand · midden",
            site: Some([dy, dx / 2.]),
            mirror: None,
        },
        Case {
            id: "side-right-middle",
            label: "Rechter zijrand · midden",
            site: Some([dy / 2., 0.]),
            mirror: Some(("side-left-middle", "Linker zijrand · midden")),
        },
        Case {
            id: "field-middle",
            label: "Plaatveld · midden",
            site: Some([dy / 2., dx / 2.]),
            mirror: None,
        },
        Case {
            id: "uniform",
            label: "Vlaklast",
            site: None,
            mirror: None,
        },
    ]
}

fn refine(p: &Plate, load: &Case, meshes: &mut Vec<Option<Mesh>>, fine: f64) -> Value {
    let mut previous: Option<Value> = None;
    let mut result = json!({"id":load.id,"label":load.label,"converged":false});
    for (level, factor) in [1.7, 1., 0.62, 0.39].into_iter().enumerate() {
        if meshes.len() <= level {
            meshes.push(Mesh::new(p, fine * factor));
        }
        let Some(mesh) = &mut meshes[level] else {
            result["reason"] =
                "De gevraagde verfijning overschrijdt de beschikbare netgrootte.".into();
            result["failureCode"] = "mesh".into();
            break;
        };
        result = mesh.load_case(p, load.site);
        result["id"] = load.id.into();
        result["label"] = load.label.into();
        result["mesh"] = mesh.dimensions();
        result["converged"] = false.into();
        if result["stable"] != true {
            if result["failureCode"] == "tipping" {
                break;
            }
            previous = None;
            continue;
        }
        if let Some(prior) = previous {
            let change = |key: &str| {
                let a = prior[key].as_f64().unwrap_or(f64::NAN);
                let b = result[key].as_f64().unwrap_or(f64::NAN);
                (a - b).abs() / a.max(b).max(1e-6)
            };
            let stress = change("stressMPa");
            let bound = change("principalBoundMPa");
            let pressure = change("contactPressureMPa");
            let displacement = change("deflectionMm");
            let force_change = stress.max(bound).max(pressure);
            let converged = force_change <= 0.15 && displacement <= 0.05;
            result["stressChange"] = stress.into();
            result["pressureChange"] = pressure.into();
            result["displacementChange"] = displacement.into();
            result["boundChange"] = bound.into();
            result["convergence"] = force_change.max(displacement).into();
            result["converged"] = converged.into();
            if converged {
                break;
            }
        }
        result["failureCode"] = "mesh".into();
        result["reason"]="De laatste twee netten liggen niet binnen 15% voor spanning en druk en 5% voor verplaatsing.".into();
        previous = Some(result.clone());
    }
    result
}

pub fn solve_plate(input: &Value) -> Value {
    let fail = |reason: &str| json!({"ok":false,"reason":reason,"cases":[]});
    let Some(p) = Plate::from_value(input) else {
        return fail(
            "Controleer plaatmaten, lastafdruk, positieve bedding, dragende bladen en belastingen.",
        );
    };
    let length = p.width.max(p.depth);
    let fine = (p.patch / 2.5)
        .min(p.pad_width / 2.5)
        .min(length / 32.)
        .min((p.end - p.start) / 2.5);
    if length / fine > 140. {
        return fail("De lokale maat ten opzichte van het paneel vraagt een fijner net dan deze rekenkern ondersteunt.");
    }
    let mut cases = Vec::new();
    let mut meshes = Vec::new();
    for load in sites(&p) {
        let result = refine(&p, &load, &mut meshes, fine);
        if let Some((id, label)) = load.mirror {
            let mut mirror = result.clone();
            mirror["id"] = id.into();
            mirror["label"] = label.into();
            for key in ["stressAt", "movementAt", "shearAt", "boundAt"] {
                if let Some(y) = mirror[key]["y"].as_f64() {
                    mirror[key]["y"] = (p.width - y).into();
                }
            }
            cases.extend([result, mirror]);
        } else {
            cases.push(result);
        }
    }
    let failure = cases.iter().find(|c| c["converged"] != true);
    let mut output = json!({"ok":failure.is_none(),"cases":cases,"model":"MITC4","E":70000,"nu":0.23,"shearFactor":5./6.,
        "meshes":meshes.iter().flatten().map(Mesh::dimensions).collect::<Vec<_>>()});
    if let Some(case) = failure {
        output["reason"] = case["reason"].clone();
    }
    output
}

#[wasm_bindgen]
pub fn glass_plate_json(input: &str) -> Result<String, JsValue> {
    let value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    Ok(solve_plate(&value).to_string())
}
