use serde_json::Value;
use std::fmt::Write;
use wasm_bindgen::prelude::*;

fn quoted(text: &str, out: &mut String) {
    out.push('\'');
    for c in text.chars() {
        match c {
            '\'' => out.push_str("''"),
            '\\' => out.push_str("\\\\"),
            ' '..='~' => out.push(c),
            '\u{10000}'.. => write!(out, "\\X4\\{:08X}\\X0\\", c as u32).unwrap(),
            _ => write!(out, "\\X2\\{:04X}\\X0\\", c as u32).unwrap(),
        }
    }
    out.push('\'');
}

fn scalar(kind: u64, value: &Value, out: &mut String) -> Result<(), String> {
    let v = value
        .as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| value.to_string());
    match kind {
        1 => quoted(&v, out),
        3 => write!(
            out,
            ".{}.",
            match v.as_str() {
                "true" => "T",
                "false" => "F",
                _ => &v,
            }
        )
        .unwrap(),
        4 => {
            if !v.parse::<f64>().is_ok_and(f64::is_finite) {
                return Err(format!("Invalid STEP real {v}"));
            }
            let (mantissa, exponent) = v
                .split_once(['e', 'E'])
                .map_or((v.as_str(), None), |(m, e)| (m, Some(e)));
            out.push_str(mantissa);
            if !mantissa.contains('.') {
                out.push('.');
            }
            if let Some(e) = exponent {
                out.push('E');
                out.push_str(e);
            }
        }
        5 => write!(out, "#{v}").unwrap(),
        10 => out.push_str(&v),
        _ => return Err(format!("Unsupported STEP token {kind}")),
    }
    Ok(())
}

fn token(v: &Value, out: &mut String) -> Result<(), String> {
    if v.is_null() {
        out.push('$');
        return Ok(());
    }
    if let Some(list) = v.as_array() {
        out.push('(');
        for (i, item) in list.iter().enumerate() {
            if i != 0 {
                out.push(',');
            }
            token(item, out)?;
        }
        out.push(')');
        return Ok(());
    }
    let kind = v["type"].as_u64().ok_or("Missing STEP token type")?;
    let value = v
        .get("internalValue")
        .or_else(|| v.get("_internalValue"))
        .unwrap_or(&v["value"]);
    match kind {
        0 => out.push('*'),
        2 => {
            out.push_str(v["label"].as_str().ok_or("Missing STEP select type")?);
            out.push('(');
            scalar(
                v["valueType"]
                    .as_u64()
                    .ok_or("Missing STEP select value type")?,
                value,
                out,
            )?;
            out.push(')');
        }
        k => scalar(k, value, out)?,
    }
    Ok(())
}

fn step_records(input: &str, first: bool, last: bool) -> Result<String, String> {
    let records: Vec<(Option<u32>, String, Value)> =
        serde_json::from_str(input).map_err(|e| e.to_string())?;
    let mut out = String::new();
    if first {
        out.push_str("ISO-10303-21;\nHEADER;\n");
    }
    for (id, name, args) in records {
        if let Some(id) = id {
            write!(out, "#{id}=").unwrap();
        }
        out.push_str(&name);
        token(&args, &mut out)?;
        out.push_str(";\n");
    }
    if first {
        out.push_str("ENDSEC;\nDATA;\n");
    }
    if last {
        out.push_str("ENDSEC;\nEND-ISO-10303-21;\n");
    }
    Ok(out)
}

#[wasm_bindgen]
pub fn ifc_step_records(input: &str, first: bool, last: bool) -> Result<String, JsValue> {
    step_records(input, first, last).map_err(|e| JsValue::from_str(&e))
}

#[wasm_bindgen]
pub fn ifcx_document(id: &str, timestamp: &str, nodes: &str) -> Result<String, JsValue> {
    let data: Vec<Value> =
        serde_json::from_str(nodes).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let doc = serde_json::json!({
        "header":{"id":id,"ifcxVersion":"ifcx_alpha","dataVersion":"1.0.0","author":"Open Stair Studio","timestamp":timestamp},
        "imports":[{"uri":"https://ifcx.dev/@standards.buildingsmart.org/ifc/core/ifc@v5a.ifcx"},{"uri":"https://ifcx.dev/@standards.buildingsmart.org/ifc/core/prop@v5a.ifcx"},{"uri":"https://ifcx.dev/@openusd.org/usd@v1.ifcx"}],
        "schemas":{"openaec::ifc4":{"value":{"dataType":"Object"}}},
        "data":data
    });
    Ok(doc.to_string())
}

#[wasm_bindgen]
pub fn csv_document(input: &str, quote_all: bool) -> Result<String, JsValue> {
    let rows: Vec<Vec<String>> =
        serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let mut result = String::from("\u{feff}");
    for (i, row) in rows.iter().enumerate() {
        if i > 0 {
            result.push_str("\r\n");
        }
        for (j, cell) in row.iter().enumerate() {
            if j > 0 {
                result.push(';');
            }
            if !quote_all && !cell.contains([';', '"', '\r', '\n']) {
                result.push_str(cell);
                continue;
            }
            result.push('"');
            result.push_str(&cell.replace('"', "\"\""));
            result.push('"');
        }
    }
    Ok(result)
}

#[wasm_bindgen]
pub fn json_document(input: &str) -> Result<String, JsValue> {
    let value: Value =
        serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    serde_json::to_string_pretty(&value).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn workshop_zip(input: &str) -> Result<Vec<u8>, JsValue> {
    use std::io::{Cursor, Write};
    let entries: Vec<(String, String)> =
        serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let mut archive = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for (name, content) in entries {
        archive
            .start_file(name, options)
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
        archive
            .write_all(content.as_bytes())
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
    }
    Ok(archive
        .finish()
        .map_err(|e| JsValue::from_str(&e.to_string()))?
        .into_inner())
}
