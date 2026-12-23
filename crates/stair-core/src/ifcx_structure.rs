use serde_json::{json, Map, Value};
use std::collections::HashMap;

const ALPHABET: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";

fn uuid(guid: &str) -> Result<String, String> {
    let invalid = || "Ongeldig IFC-GlobalId in IFCX-export.".to_string();
    if guid.len() != 22 || !matches!(guid.as_bytes()[0], b'0'..=b'3') {
        return Err(invalid());
    }
    let mut value = 0u128;
    for digit in guid.bytes() {
        let n = ALPHABET
            .iter()
            .position(|v| *v == digit)
            .ok_or_else(invalid)?;
        value = (value << 6) | n as u128;
    }
    let h = format!("{value:032x}");
    Ok(format!(
        "{}-{}-{}-{}-{}",
        &h[..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..]
    ))
}

fn rows<'a>(input: &'a Value, key: &str) -> Result<&'a Vec<Value>, String> {
    input[key]
        .as_array()
        .ok_or_else(|| format!("IFCX: ontbrekende tabel {key}."))
}

pub fn ifcx_structure(input: &Value) -> Result<Value, String> {
    let products = rows(input, "products")?;
    let mut nodes = Vec::with_capacity(products.len());
    let mut indices = HashMap::with_capacity(products.len());
    let mut paths = Vec::with_capacity(products.len());
    for (i, p) in products.iter().enumerate() {
        let id = p["id"].as_u64().ok_or("Onbekend IFC-onderdeel.")?;
        let guid = p["globalId"].as_str().ok_or("IFC-GlobalId ontbreekt.")?;
        let path = uuid(guid)?;
        let code = p["code"].as_str().ok_or("IFC-klasse ontbreekt.")?;
        let mut source = p["fields"].as_object().cloned().unwrap_or_default();
        source.insert("globalId".into(), json!(guid));
        let mut attributes = json!({"bsi::ifc::class":{"code":code,"uri":format!("https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/{code}")}});
        for key in ["Name", "Description"] {
            if let Some(v) = source
                .get(key)
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
            {
                attributes[format!("bsi::ifc::prop::{key}")] = json!(v);
            }
        }
        attributes["openaec::ifc4::element"] = Value::Object(source);
        indices.insert(id, i);
        nodes.push(json!({"path":path,"attributes":attributes}));
        paths.push(path);
    }
    let lookup = |id: &Value| id.as_u64().and_then(|v| indices.get(&v).copied());
    for group in rows(input, "groups")? {
        let owner = lookup(&group["parent"]).ok_or("IFCX-ouder ontbreekt.")?;
        let children = nodes[owner]
            .as_object_mut()
            .unwrap()
            .entry("children")
            .or_insert_with(|| Value::Object(Map::new()))
            .as_object_mut()
            .unwrap();
        for id in rows(group, "children")? {
            let child = lookup(id).ok_or("IFCX-kind ontbreekt.")?;
            let label = products[child]["childKey"].as_str().unwrap_or("Object");
            let key = if children.contains_key(label) {
                format!("{label}_{}", paths[child].replace("-", ""))
            } else {
                label.into()
            };
            children.insert(key, json!(paths[child]));
        }
    }
    for row in rows(input, "assignments")? {
        if let Some(owner) = lookup(&row["owner"]) {
            let targets = rows(row, "targets")?
                .iter()
                .filter_map(|id| lookup(id).map(|i| &paths[i]))
                .collect::<Vec<_>>();
            let mut item = json!({"type":row["type"],"targets":targets});
            if let Some(name) = row.get("name") {
                item["name"] = name.clone();
            }
            nodes[owner]["attributes"]["openaec::ifc4::element"]
                .as_object_mut()
                .unwrap()
                .entry("assignments")
                .or_insert_with(|| json!([]))
                .as_array_mut()
                .unwrap()
                .push(item);
        }
    }
    for row in rows(input, "connections")? {
        if let (Some(a), Some(b)) = (lookup(&row["owner"]), lookup(&row["target"])) {
            let mut item = json!({"target":paths[b]});
            if let Some(name) = row.get("name") {
                item["name"] = name.clone();
            }
            nodes[a]["attributes"]["openaec::ifc4::element"]
                .as_object_mut()
                .unwrap()
                .entry("connections")
                .or_insert_with(|| json!([]))
                .as_array_mut()
                .unwrap()
                .push(item);
        }
    }
    Ok(Value::Array(nodes))
}
