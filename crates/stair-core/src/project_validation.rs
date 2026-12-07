use serde_json::{json, Value};

fn digits(value: &str) -> bool {
    !value.is_empty() && value.bytes().all(|c| c.is_ascii_digit())
}

fn supported_version(version: &str) -> bool {
    let parts: Vec<_> = version.split('.').collect();
    if !(2..=3).contains(&parts.len()) || (parts.len() == 3 && !digits(parts[2])) {
        return false;
    }
    if parts[0] == "0" {
        return (1..=13).any(|minor| minor.to_string() == parts[1]);
    }
    parts[0].len() == 4
        && parts[0].starts_with("20")
        && digits(parts[0])
        && (1..=2).contains(&parts[1].len())
        && digits(parts[1])
}

fn check_header(data: &Value) -> Value {
    let header = &data["header"];
    if data["projectRecord"] != true
        || (data["stairRecord"] != true
            && !(header["stairEnabled"] == false && data["stairAbsent"] == true))
    {
        return json!("Projectgegevens of trap ontbreken.");
    }
    if header.get("app").is_some_and(|app| *app != data["app"])
        || header.get("units").is_some_and(|u| *u != "mm")
    {
        return json!("Open een Open Stair Studio-project met maten in millimeter.");
    }
    if header
        .get("version")
        .is_some_and(|v| !v.as_str().is_some_and(supported_version))
    {
        return json!("Deze projectversie wordt niet ondersteund.");
    }
    if let Some(schema) = header.get("schema") {
        if !data["supportedSchemas"]
            .as_array()
            .is_some_and(|v| v.contains(schema))
        {
            return json!("Onbekend projectformaat.");
        }
    }
    if data["stairRecord"] == true {
        if let Some(missing) = data["requiredFields"]
            .as_array()
            .and_then(|v| v.iter().find(|f| f["present"] != true))
        {
            return json!(format!(
                "Trapgegeven ontbreekt: {}.",
                missing["label"].as_str().unwrap_or("Trapfamilie")
            ));
        }
    }
    Value::Null
}

fn quarter_offsets(data: &Value) -> Value {
    let Some(offsets) = data["values"].as_array() else {
        return json!(
            "Geef één grensverschuiving per verdreven trede op of kies de automatische verdeling."
        );
    };
    let size = offsets.len();
    if size > 8
        || (size != 0
            && (size < 2
                || data
                    .get("count")
                    .is_some_and(|count| count.as_u64() != Some(size as u64))))
    {
        return json!(
            "Geef één grensverschuiving per verdreven trede op of kies de automatische verdeling."
        );
    }
    if offsets.iter().any(|entry| !entry.is_number()) {
        return json!("Elke grensverschuiving moet een eindige maat in millimeters zijn.");
    }
    Value::Null
}

fn quarter_angles(data: &Value) -> Value {
    let Some(angles) = data["values"]
        .as_array()
        .filter(|v| (2..=8).contains(&v.len()))
    else {
        return json!("Kies twee tot acht verdreven treden per kwart.");
    };
    let mut total = 0.;
    for angle in angles {
        let Some(angle) = angle.as_f64().filter(|angle| *angle > 0. && *angle < 90.) else {
            return json!("Elke draaihoek moet tussen 0° en 90° liggen.");
        };
        total += angle;
    }
    if (total - 90.).abs() > 1e-6 {
        return json!("De draaihoeken van één kwart moeten samen 90° zijn.");
    }
    Value::Null
}

pub fn project_validation(data: &Value) -> Result<Value, String> {
    Ok(match data["kind"].as_str() {
        Some("header") => check_header(data),
        Some("angles") => quarter_angles(data),
        Some("offsets") => quarter_offsets(data),
        Some("number") => {
            let value = data["value"].as_f64();
            let integer = data["integer"] == true;
            let minimum = data["min"].as_f64().ok_or("Missing numeric minimum")?;
            let maximum = data["max"].as_f64().ok_or("Missing numeric maximum")?;
            match value {
                None => json!("type"),
                Some(n) if integer && n.fract() != 0. => json!("type"),
                Some(n) if n < minimum || n > maximum => json!("range"),
                _ => Value::Null,
            }
        }
        _ => return Err("Unknown project validation operation".into()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn supported_project_versions() {
        for v in ["0.1", "0.13.26", "2026.50", "2026.50.0", "2099.00.012"] {
            assert!(supported_version(v), "{v}");
        }
        for v in [
            "0.0",
            "0.01",
            "0.14.0",
            "2100.1",
            "2026.100",
            "2026.1.",
            "2026.1.-1",
        ] {
            assert!(!supported_version(v), "{v}");
        }
    }
}
