use serde_json::{json, Map, Value};
use std::collections::HashSet;

type Object = Map<String, Value>;

fn js_trim(text: &str) -> &str {
    text.trim_matches(|c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}')
}

fn field_value(field: &Value, value: &Value) -> Result<Value, String> {
    let valid = match field["type"].as_str() {
        Some("select") => field["options"]
            .as_array()
            .is_some_and(|options| options.iter().any(|option| option.get(0) == Some(value))),
        Some("text") => value.as_str().is_some_and(|s| {
            s.encode_utf16().count() <= field["maxLength"].as_u64().unwrap_or(160) as usize
                && !s.chars().any(|c| c < ' ')
        }),
        _ => value.as_f64().is_some_and(|n| {
            n.is_finite()
                && n >= field["min"].as_f64().unwrap_or(f64::NEG_INFINITY)
                && n <= field["max"].as_f64().unwrap_or(f64::INFINITY)
                && (field["step"].as_f64() != Some(1.0) || n.fract() == 0.0)
        }),
    };
    if !valid {
        return Err(format!(
            "Controleer de invoer voor {}.",
            field["label"].as_str().unwrap_or("")
        ));
    }
    if field["type"] == "text" {
        return Ok(json!(js_trim(value.as_str().unwrap())));
    }
    Ok(value.clone())
}

fn fields(schema: &Value, raw: &Value, defaults: &Value) -> Result<Object, String> {
    let mut result = Object::new();
    for field in schema.as_array().ok_or("Onbekend componenttype.")? {
        let key = field["key"].as_str().ok_or("Ontbrekende veldnaam.")?;
        let val = raw
            .get(key)
            .or_else(|| defaults.get(key))
            .unwrap_or(&field["default"]);
        result.insert(key.into(), field_value(field, val)?);
    }
    Ok(result)
}

fn identifier(s: &str, max: usize) -> bool {
    !s.is_empty()
        && s.len() <= max
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

fn evidence_stamp(stamp: &Value) -> bool {
    let Some(s) = stamp.as_str() else {
        return false;
    };
    let bytes = s.as_bytes();
    bytes.len() == 36
        && bytes[14] == b'5'
        && matches!(bytes[19].to_ascii_lowercase(), b'8' | b'9' | b'a' | b'b')
        && bytes.iter().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                *b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}

fn ground(value: &Value, types: &Value) -> Result<Value, String> {
    if value.is_null() {
        return Ok(json!({}));
    }
    let raw = value
        .as_object()
        .filter(|o| o.len() <= 500)
        .ok_or("Ongeldige ondergrondgegevens.")?;
    let mut result = Object::new();
    for (id, plan) in raw {
        if !identifier(id, 90) || !plan.is_object() {
            return Err("Ongeldige ankergroep.".into());
        }
        if !types
            .as_array()
            .is_some_and(|list| list.contains(&plan["type"]))
        {
            return Err("Ongeldig ondergrondtype.".into());
        }
        let mut clean = Object::new();
        clean.insert("type".into(), plan["type"].clone());
        for key in ["reference", "grade"] {
            if !plan[key]
                .as_str()
                .is_some_and(|s| s.encode_utf16().count() <= 160)
            {
                return Err("Ongeldige ondergrondreferentie.".into());
            }
            clean.insert(key.into(), plan[key].clone());
        }
        for key in ["edgeMm", "spacingMm", "tensionRd", "shearRd"] {
            if !plan[key]
                .as_f64()
                .is_some_and(|n| (0.0..=100000.0).contains(&n))
            {
                return Err("Ongeldige ondergrondmaat of weerstand.".into());
            }
            clean.insert(key.into(), plan[key].clone());
        }
        result.insert(id.clone(), Value::Object(clean));
    }
    Ok(Value::Object(result))
}

fn lift_plans(value: &Value, schema: &Value) -> Result<Value, String> {
    let source = value
        .as_object()
        .ok_or("Ongeldige hijsplannen van prefabelementen.")?;
    let mut result = Object::new();
    for (id, plan) in source {
        if !matches!(
            id.as_str(),
            "vlucht-1" | "vlucht-2" | "onderbordes" | "tussenbordes" | "bovenbordes"
        ) || !plan.is_object()
        {
            return Err(format!(
                "Onbekend prefabelement of ongeldig hijsplan: {id}."
            ));
        }
        let mut cleaned = Object::new();
        for (k, v) in plan.as_object().unwrap() {
            let f = schema
                .as_array()
                .and_then(|fs| fs.iter().find(|f| f["key"].as_str() == Some(k)))
                .ok_or_else(|| format!("Onbekend hijsplangegeven: {k}."))?;
            cleaned.insert(k.clone(), field_value(f, v)?);
        }
        if !cleaned.is_empty() {
            result.insert(id.clone(), Value::Object(cleaned));
        }
    }
    Ok(Value::Object(result))
}

// A legacy storey is checked against the slab before its strict field type is
// checked. Reproduce the numeric primitive coercion of that comparison so
// malformed older projects retain their original diagnostic.
fn height_comparison(value: &Value) -> Option<f64> {
    fn number(s: &str) -> Option<f64> {
        let s = js_trim(s);
        if s.is_empty() {
            return Some(0.);
        }
        for (prefix, radix) in [("0x", 16), ("0b", 2), ("0o", 8)] {
            if s.get(..2).is_some_and(|p| p.eq_ignore_ascii_case(prefix)) {
                let digits = s.get(2..)?;
                if digits.is_empty() {
                    return None;
                }
                return digits.chars().try_fold(0., |sum, c| {
                    Some(sum * (radix as f64) + c.to_digit(radix)? as f64)
                });
            }
        }
        // Rust additionally accepts "inf", which ECMAScript does not.
        if s.eq_ignore_ascii_case("inf")
            || s.eq_ignore_ascii_case("-inf")
            || s.eq_ignore_ascii_case("+inf")
        {
            return None;
        }
        s.parse().ok()
    }
    match value {
        Value::Array(a) if a.is_empty() => Some(0.),
        Value::Array(a) if a.len() == 1 => match &a[0] {
            Value::Bool(_) => None,
            v => height_comparison(v),
        },
        Value::Null => Some(0.),
        Value::Bool(v) => Some(if *v { 1. } else { 0. }),
        Value::String(s) => number(s),
        Value::Number(v) => v.as_f64(),
        _ => None,
    }
}

fn well(raw: &Value, schema: &Value) -> Result<Value, String> {
    let instances = raw["instances"]
        .as_array()
        .filter(|a| a.len() <= 80)
        .ok_or("Ongeldig trappenhuis of te veel componenten.")?;
    let mut result = fields(&schema["well"], raw, &schema["defaults"])?;
    if !raw["uid"].is_null() && !raw["uid"].as_str().is_some_and(|s| identifier(s, 64)) {
        return Err("Ongeldige identificatie van het trappenhuis.".into());
    }
    result.insert("uid".into(), raw["uid"].clone());
    let slab = result["slabThickness"].as_f64().unwrap();
    if slab >= result["storeyHeight"].as_f64().unwrap() {
        return Err("De vloerdikte moet kleiner zijn dan de verdiepingshoogte.".into());
    }
    let mut heights = Object::new();
    if !raw["heights"].is_null() {
        let hf = schema["well"]
            .as_array()
            .and_then(|a| a.iter().find(|f| f["key"] == "storeyHeight"))
            .ok_or("Ontbrekende bouwlaaghoogte.")?;
        for (key, value) in raw["heights"]
            .as_object()
            .ok_or("Ongeldige bouwlaaghoogten.")?
        {
            let valid = key
                .parse::<u8>()
                .is_ok_and(|n| n <= 39 && n.to_string() == *key);
            if !valid || height_comparison(value).is_some_and(|n| n <= slab) {
                return Err("Ongeldige bouwlaag of hoogteverschil.".into());
            }
            heights.insert(key.clone(), field_value(hf, value)?);
        }
    }
    result.insert("heights".into(), Value::Object(heights));
    let mut ids = HashSet::new();
    let mut marks = HashSet::new();
    let mut cleaned = Vec::new();
    for item in instances {
        let kind = item["type"].as_str().unwrap_or("");
        let id = item["id"].as_str().unwrap_or("");
        let mark = js_trim(item["mark"].as_str().unwrap_or(""));
        if schema["types"].get(kind).is_none()
            || js_trim(id).is_empty()
            || !ids.insert(id)
            || mark.is_empty()
            || matches!(&item["params"], Value::Null | Value::Bool(false))
            || item["params"].as_f64() == Some(0.0)
            || item["params"].as_str() == Some("")
        {
            return Err("Onvolledig of dubbel trappenhuiscomponent.".into());
        }
        if !marks.insert(mark.to_uppercase()) {
            return Err(format!(
                "Elk trappenhuiscomponent heeft een eigen merk nodig: {mark}."
            ));
        }
        let mut instance = fields(&schema["placement"], item, &Value::Null)?;
        instance.insert("id".into(), json!(id));
        instance.insert("type".into(), json!(kind));
        instance.insert("mark".into(), json!(mark));
        instance.insert(
            "params".into(),
            Value::Object(fields(
                &schema["types"][kind],
                &item["params"],
                &Value::Null,
            )?),
        );
        if let Some(plans) = item.get("liftPlans") {
            if kind != "concrete" {
                return Err("Elementhijsplannen horen bij een prefab betontrap.".into());
            }
            let clean = lift_plans(plans, &schema["lift"])?;
            if clean.as_object().is_some_and(|o| !o.is_empty()) {
                instance.insert("liftPlans".into(), clean);
            }
        }
        if let Some(e) = item.get("glassEdgeEvidence") {
            if kind != "glass"
                || !e.as_object().is_some_and(|o| {
                    o.iter().all(|(k, v)| {
                        matches!(k.as_str(), "tread" | "arrival") && evidence_stamp(v)
                    })
                })
            {
                return Err(
                    "Ongeldige koppeling tussen het glasrapport en de berekende plaat.".into(),
                );
            }
            instance.insert("glassEdgeEvidence".into(), e.clone());
        }
        if let Some(g) = item.get("connectionGround") {
            instance.insert("connectionGround".into(), ground(g, &schema["ground"])?);
        }
        cleaned.push(Value::Object(instance));
    }
    result.insert("instances".into(), Value::Array(cleaned));
    Ok(Value::Object(result))
}

fn engineering(input: &Value, schema: &Value) -> Result<Value, String> {
    let v = &input["raw"];
    let key = input["key"].as_str().ok_or("Onbekend dossiergegeven.")?;
    if !schema["keys"]
        .as_array()
        .is_some_and(|a| a.iter().any(|k| k == key))
    {
        return Err("Onbekend dossiergegeven.".into());
    }
    let f = &schema["fields"][key];
    let label = f["label"].as_str().unwrap_or(key);
    let nullable = input["nullable"] == true;
    let number = v.as_f64().filter(|n| n.abs() <= 9007199254740991.0);
    if f["type"] == "select" {
        if !f["options"]
            .as_array()
            .is_some_and(|a| a.iter().any(|o| o.get(0) == Some(v)))
        {
            return Err(format!("Ongeldige keuze voor {label}."));
        }
    } else if f.is_object() && f["type"] != "text" {
        let min = f["min"].as_f64().unwrap_or(0.0);
        if !nullable
            && !number.is_some_and(|n| {
                n >= min
                    && (f["exclusiveMin"] != true || n > min)
                    && n <= f["max"].as_f64().unwrap_or(f64::INFINITY)
                    && (f["integer"] != true || n.fract() == 0.0)
            })
        {
            return Err(format!("Ongeldige waarde voor {label}."));
        }
    } else if let Some(options) = schema["choices"][key].as_array() {
        if !options.contains(v) {
            return Err("Onbekende keuze voor het engineeringdossier.".into());
        }
    } else if let Some(name) = schema["quantities"][key].as_str() {
        if !nullable && !number.is_some_and(|n| n >= 0.0 && (key != "spanMm" || n > 0.0)) {
            let sign = if key == "spanMm" {
                "positief"
            } else {
                "niet-negatief"
            };
            return Err(format!("{name} vereist een {sign} getal."));
        }
    } else if !v.is_string() {
        return Err("Gebruik tekst voor de omschrijving in het engineeringdossier.".into());
    }
    Ok(v.clone())
}

pub fn validate(input: &Value, schema: &Value) -> Result<Value, String> {
    let raw = &input["raw"];
    match input["op"].as_str() {
        Some("build") => crate::component_build_checks::build_checks(input, schema),
        Some("assembly") => crate::component_clearance::assembly_checks(raw),
        Some("engineering") => engineering(input, &schema["engineering"]),
        Some("well") => well(raw, schema),
        Some("ground") => ground(raw, &schema["ground"]),
        Some("lift") => lift_plans(raw, &schema["lift"]),
        Some("field") => field_value(&input["field"], raw),
        _ => Err("Onbekende componentvalidatie.".into()),
    }
}
