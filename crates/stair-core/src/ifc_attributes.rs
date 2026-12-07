use serde_json::{json, Value};
use std::collections::HashMap;

fn records<'a>(data: &'a Value, key: &str) -> Result<&'a Vec<Value>, String> {
    data[key]
        .as_array()
        .ok_or_else(|| format!("Missing IFC field {key}"))
}

// Map IFC EXPRESS attributes to the IFCX unit-aware property and quantity sets.
pub fn attribute_sets(data: &Value) -> Result<Value, String> {
    let mut result = Vec::new();
    let units = &data["units"];
    for set in records(data, "sets")? {
        let quantity = set["quantity"] == true;
        let mut fields = serde_json::Map::new();
        let mut net = None;
        for row in records(set, "rows")? {
            let name = row["name"].as_str().ok_or("Missing IFC attribute name")?;
            if quantity {
                let (key, base) = [
                    ("VolumeValue", "VOLUMEUNIT"),
                    ("AreaValue", "AREAUNIT"),
                    ("LengthValue", "LENGTHUNIT"),
                    ("CountValue", "COUNT"),
                    ("WeightValue", "MASSUNIT"),
                    ("TimeValue", "TIMEUNIT"),
                ]
                .into_iter()
                .find(|(k, _)| !row[*k].is_null())
                .ok_or_else(|| format!("Onbekende IFC-hoeveelheid {name}"))?;
                let unit = row["unit"]
                    .as_str()
                    .or_else(|| units[base].as_str())
                    .unwrap_or(base);
                fields.insert(
                    name.into(),
                    json!({"value":row[key],"unit":unit,"type":row["type"]}),
                );
                if name == "NetVolume" && unit == "CUBIC_METRE" {
                    net = Some(row[key].clone());
                }
            } else {
                let value = row["list"]
                    .as_array()
                    .and_then(|v| {
                        v.first().map(|first| {
                            (
                                Value::Array(v.iter().map(|x| x["value"].clone()).collect()),
                                first["type"].clone(),
                            )
                        })
                    })
                    .or_else(|| {
                        row.get("nominal")
                            .map(|v| (v["value"].clone(), v["type"].clone()))
                    });
                if let Some((v, t)) = value {
                    let mut field = json!({"value":v,"type":t});
                    if let Some(unit) = row.get("unit") {
                        field["unit"] = unit.clone();
                    }
                    fields.insert(name.into(), field);
                }
            }
        }
        let mut item = json!({"targets":set["targets"],"name":set["name"],"fields":fields,"key":if quantity {"quantitySets"}else{"propertySets"}});
        if let Some(v) = net {
            item["netVolume"] = v;
        }
        result.push(item);
    }
    Ok(Value::Array(result))
}

// Build the IFC face loops in their original outward winding. Reuse exactly
// coincident detail vertices, with no tolerance welding at joinery edges.
pub fn faceted_shell(data: &Value) -> Result<Value, String> {
    let mut coords = Vec::new();
    let mut loops = Vec::new();
    let mut indices = HashMap::<[u64; 3], usize>::new();
    for face in data.as_array().ok_or("Missing IFC faces")? {
        let mut ring = Vec::new();
        for p in face.as_array().ok_or("Missing IFC face vertices")? {
            let coord = ["x", "y", "z"].map(|axis| p[axis].as_f64());
            let [Some(x), Some(y), Some(z)] = coord else {
                return Err("Invalid IFC point".into());
            };
            let key = [x, y, z].map(|v| if v == 0. { 0 } else { v.to_bits() });
            let id = *indices.entry(key).or_insert_with(|| {
                let id = coords.len();
                coords.push([x / 1000., y / 1000., z / 1000.]);
                id
            });
            ring.push(id);
        }
        loops.push(ring);
    }
    Ok(json!({"coordinates":coords,"loops":loops}))
}
