use serde::Deserialize;
use std::fmt::Write;

#[derive(Deserialize)]
struct Layer {
    name: String,
    owner: String,
    shapes: Vec<Shape>,
}

#[derive(Deserialize)]
struct Shape {
    handle: String,
    #[serde(flatten)]
    entity: Entity,
}

// Coordinates arrive as the caller's decimal strings to preserve the full
// original precision, including exponent notation for very small offsets.
#[derive(Deserialize)]
#[serde(tag = "kind")]
enum Entity {
    Line {
        start: [String; 2],
        end: [String; 2],
    },
    Polyline {
        points: Vec<Vec<String>>,
        closed: bool,
        widths: Option<[String; 2]>,
    },
    Text {
        at: [String; 2],
        height: String,
        rotation: String,
        value: String,
        horizontal: String,
        vertical: String,
    },
}

fn tag(out: &mut String, code: u16, value: &str) {
    writeln!(out, "{code}\n{value}").expect("writing to a String");
}

fn point(out: &mut String, base: u16, xy: &[String; 2]) {
    tag(out, base, &xy[0]);
    tag(out, base + 10, &xy[1]);
    tag(out, base + 20, "0");
}

pub fn entities(input: &str) -> Result<String, String> {
    let layer: Layer = serde_json::from_str(input).map_err(|e| e.to_string())?;
    let mut out = String::new();
    write_layer(&mut out, &layer)?;
    out.pop();
    Ok(out)
}

fn write_layer(out: &mut String, layer: &Layer) -> Result<(), String> {
    for shape in &layer.shapes {
        let (kind, class) = match &shape.entity {
            Entity::Line { .. } => ("LINE", "AcDbLine"),
            Entity::Polyline { .. } => ("LWPOLYLINE", "AcDbPolyline"),
            Entity::Text { .. } => ("TEXT", "AcDbText"),
        };
        tag(out, 0, kind);
        tag(out, 5, &shape.handle);
        tag(out, 330, &layer.owner);
        tag(out, 100, "AcDbEntity");
        tag(out, 100, class);
        tag(out, 8, &layer.name);
        match &shape.entity {
            Entity::Line { start, end } => {
                point(out, 10, &start);
                point(out, 11, &end);
            }
            Entity::Polyline {
                points,
                closed,
                widths,
            } => {
                tag(out, 6, "ByLayer");
                tag(out, 62, "256");
                tag(out, 370, "-1");
                tag(out, 90, &points.len().to_string());
                tag(out, 70, if *closed { "1" } else { "0" });
                for p in points {
                    if p.len() < 2 {
                        return Err("DXF polylijn mist een puntcoördinaat".into());
                    }
                    tag(out, 10, &p[0]);
                    tag(out, 20, &p[1]);
                    if let Some([start, end]) = widths {
                        tag(out, 40, start);
                        tag(out, 41, end);
                    }
                    if let Some(bulge) = p.get(2) {
                        tag(out, 42, bulge);
                    }
                }
            }
            Entity::Text {
                at,
                height,
                rotation,
                value,
                horizontal,
                vertical,
            } => {
                point(out, 10, &at);
                tag(out, 40, &height);
                tag(out, 1, &value);
                tag(out, 50, &rotation);
                let h = match horizontal.as_str() {
                    "center" => 1,
                    "right" => 2,
                    _ => 0,
                };
                let v = match vertical.as_str() {
                    "bottom" => 1,
                    "middle" => 2,
                    "top" => 3,
                    _ => 0,
                };
                if h != 0 || v != 0 {
                    tag(out, 72, &h.to_string());
                    point(out, 11, &at);
                    tag(out, 100, "AcDbText");
                    tag(out, 73, &v.to_string());
                } else {
                    tag(out, 100, "AcDbText");
                }
            }
        }
    }
    Ok(())
}

#[derive(Deserialize)]
struct Drawing {
    headers: Vec<(String, Vec<(u16, String)>)>,
    tables: Vec<(u16, String)>,
    blocks: Vec<(u16, String)>,
    objects: Vec<(u16, String)>,
    layers: Vec<Layer>,
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn dxf_document(input: &str) -> Result<String, wasm_bindgen::JsValue> {
    let doc: Drawing =
        serde_json::from_str(input).map_err(|e| wasm_bindgen::JsValue::from_str(&e.to_string()))?;
    let mut out = String::new();
    for name in [
        "HEADER", "CLASSES", "TABLES", "BLOCKS", "ENTITIES", "OBJECTS",
    ] {
        tag(&mut out, 0, "SECTION");
        tag(&mut out, 2, name);
        match name {
            "HEADER" => {
                for (key, tags) in &doc.headers {
                    tag(&mut out, 9, &format!("${key}"));
                    for (code, value) in tags {
                        tag(&mut out, *code, value);
                    }
                }
            }
            "ENTITIES" => {
                for layer in &doc.layers {
                    write_layer(&mut out, layer)
                        .map_err(|e| wasm_bindgen::JsValue::from_str(&e))?;
                }
            }
            section => {
                let tags: &[(u16, String)] = match section {
                    "TABLES" => &doc.tables,
                    "BLOCKS" => &doc.blocks,
                    "OBJECTS" => &doc.objects,
                    _ => &[],
                };
                for (code, value) in tags {
                    tag(&mut out, *code, value);
                }
            }
        }
        tag(&mut out, 0, "ENDSEC");
    }
    out.push_str("0\nEOF");
    Ok(out)
}
