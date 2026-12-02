use serde_json::{json, Value};

use super::number;

const SCOPE: &str = "Nederlandse nieuwbouw, Bbl artikel 4.80 lid 1 en tabel 4.73. De uitkomst geldt in personen voor de opgegeven trap en geselecteerde delen met dezelfde bezetting. Opvang, gefaseerde ontruiming en routeverdeling vragen een afzonderlijke beoordeling.";

fn str_at<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or("")
}

fn reason(result: &mut Value, message: impl Into<String>) {
    result["reasons"]
        .as_array_mut()
        .unwrap()
        .push(json!(message.into()));
}

fn component(result: &mut Value, id: &str, label: String, mm: f64, rate: f64, people: &Value) {
    let capacity = (mm * rate / 1000.0).floor();
    let status = if people.is_null() {
        "open"
    } else if number(&json!({"value":people}), "value") <= capacity {
        "pass"
    } else {
        "fail"
    };
    result["rows"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":id,"label":label,
        "widthMm":mm,"rate":rate,"capacity":capacity as i64,"persons":people,"status":status}));
}

/// Existing Bbl route-capacity decision logic, with an explicit project context.
/// This reproduces the app's current calculation; it does not select the Bbl
/// profile or validate the source regulation for the user.
pub fn check_escape_capacity(input: &Value, model: &Value, geometry: &Value) -> Value {
    let mut result = json!({"status":"open","scope":SCOPE,"reasons":[],"rows":[],
        "capacity":null,"governing":[]});
    if str_at(input, "use") == "regular" {
        result["status"] = json!("na");
        return result;
    }
    let profile = str_at(&model["regulatory"], "profile");
    if profile == "NL_NEW_HOME" || str_at(input, "escapeFunction") == "other" {
        result["status"] = json!("na");
        reason(&mut result, "Voor deze gebruikscontext volgt geen getalsmatige uitkomst uit artikel 4.80 lid 1. Beoordeel de aangewezen voorschriften voor het project.");
        return result;
    }
    if !matches!(profile, "NL_NEW_EGRESS" | "NL_NEW_GENERAL")
        || str_at(&model["regulatory"], "construction") != "new"
        || str_at(input, "escapeFunction") != "listed"
    {
        reason(&mut result, "Selecteer het Nederlandse nieuwbouwprofiel en leg vast dat tabel 4.73 voor de gebruiksfunctie artikel 4.80 lid 1 aanwijst.");
        return result;
    }
    if (str_at(input, "use") == "escape-only") != (profile == "NL_NEW_EGRESS") {
        reason(&mut result, "Stem het gebruik van de trap en het maatprofiel voor uitsluitend ontvluchten op elkaar af.");
        return result;
    }
    let stair = &model["stair"];
    let between = number(stair, "width") - 2.0 * number(stair, "stringerThickness");
    let height = number(stair, "floorHeight");
    let going = number(stair, "going");
    let treads = geometry["treads"].as_array();
    let winder = geometry["dimensions"]["family"]["winder"] == true;
    let widths: Vec<f64> = if winder {
        treads
            .into_iter()
            .flatten()
            .filter_map(|t| t["eligibleAt170Mm"].as_f64())
            .collect()
    } else {
        vec![]
    };
    let model_band = if winder && treads.is_some_and(|t| !t.is_empty() && widths.len() == t.len()) {
        Some(widths.iter().copied().fold(between, f64::min))
    } else {
        None
    };
    result["modelBandLimitMm"] = json!(model_band);
    let people = &input["escapePersons"];
    let valid_people = people.as_i64().is_some_and(|p| p >= 1);
    if !valid_people {
        reason(&mut result, "Vul de bezetting van dit gedeelte in.");
    }
    if str_at(input, "escapeBasis").trim().is_empty() {
        reason(&mut result, "Leg de bezettingsstaat, gebruiksfunctie en gemeten route vast bij Uitgangspunten vluchtroute.");
    }
    if !(between > 0.0 && height > 0.0 && treads.is_some_and(|t| !t.is_empty())) {
        reason(&mut result, "Voltooi eerst de geometrie van de trap.");
    }
    let measured = input["escapeWidth"].as_f64();
    if measured.is_none_or(|v| v > between) {
        reason(&mut result, "Geef de kleinste vrije trapbreedte op, maximaal de afstand tussen de binnenzijden van de gemodelleerde wangen.");
    } else if winder
        && (input["escapeWinderWidth"].as_f64().is_none_or(|v| {
            v > measured.unwrap() || model_band.is_none_or(|limit| v > limit + 1e-7)
        }))
    {
        reason(&mut result, "Meet bij de verdreven treden de vrije strook met minstens 170 mm aantrede. Deze kan de gemeten vrije trapbreedte niet overschrijden.");
        if let Some(band) = model_band {
            reason(&mut result, format!("Volgens de tredecontouren is op de maatgevende neus ten hoogste {} mm beschikbaar op hele millimeters.", (band + 1e-7).floor() as i64));
        }
    } else if treads.is_some_and(|t| !t.is_empty()) && height > 0.0 {
        let eligible = if winder {
            number(input, "escapeWinderWidth")
        } else if going < 170.0 {
            0.0
        } else {
            measured.unwrap()
        };
        component(
            &mut result,
            "stair",
            format!("Trap · hoogteverschil {} mm", height),
            eligible,
            if height > 1000.0 { 45.0 } else { 90.0 },
            people,
        );
    }
    let section = str_at(input, "escapeSection");
    if section.contains("room") {
        if let Some(width) = input["escapeRoomWidth"].as_f64() {
            component(
                &mut result,
                "room",
                "Ruimte / bordes".into(),
                width,
                90.0,
                people,
            );
        } else {
            reason(
                &mut result,
                "Vul de vrije breedte van de geselecteerde ruimte in.",
            );
        }
    }
    if section.contains("door") {
        let rate = match str_at(input, "escapeDoor") {
            "double" => Some(90.0),
            "single" => Some(110.0),
            "other" => Some(135.0),
            _ => None,
        };
        if let (Some(rate), Some(width)) = (rate, input["escapeDoorWidth"].as_f64()) {
            component(&mut result, "door", "Doorgang".into(), width, rate, people);
        } else {
            reason(
                &mut result,
                "Geef het type en de vrije breedte van de geselecteerde doorgang op.",
            );
        }
    }
    let rows = result["rows"].as_array().unwrap().clone();
    if rows.iter().any(|r| r["status"] == "fail") {
        result["status"] = json!("fail");
    }
    if !result["reasons"].as_array().unwrap().is_empty() || rows.is_empty() {
        return result;
    }
    let capacity = rows
        .iter()
        .filter_map(|r| r["capacity"].as_i64())
        .min()
        .unwrap();
    result["capacity"] = json!(capacity);
    result["governing"] = json!(rows
        .iter()
        .filter(|r| r["capacity"] == capacity)
        .map(|r| r["id"].as_str().unwrap())
        .collect::<Vec<_>>());
    result["status"] = json!(if people.as_i64().unwrap_or(0) <= capacity {
        "pass"
    } else {
        "fail"
    });
    result
}
