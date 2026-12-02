use super::number;
use serde_json::{json, Value};

/// Shared plan mitres for the inner and outer faces of faceted stringers.
/// `runs` are the lengths of the source rail facets, preserving the design
/// datum used by the existing CNC and IFC geometry on every platform.
pub fn winder_mitre(data: &Value) -> Result<Value, String> {
    let nodes = data["nodes"].as_array().ok_or("Missing rail stations")?;
    let runs = data["runs"].as_array().ok_or("Missing rail lengths")?;
    if nodes.len() < 2 || runs.len() != nodes.len() - 1 {
        return Err("Rail stations and facet lengths do not match".into());
    }
    let mut normals = Vec::with_capacity(runs.len());
    for (i, run) in runs.iter().enumerate() {
        let length = run.as_f64().ok_or("Invalid rail length")?;
        if length <= 0.0 || !length.is_finite() {
            return Err("Rail facet has zero length".into());
        }
        let dx = number(&nodes[i + 1], "x") - number(&nodes[i], "x");
        let dy = number(&nodes[i + 1], "y") - number(&nodes[i], "y");
        normals.push((-dy / length, dx / length));
    }
    let side = data["side"].as_f64().ok_or("Missing rail side")?;
    let thickness = data["thickness"]
        .as_f64()
        .ok_or("Missing stringer thickness")?;
    let points = nodes
        .iter()
        .enumerate()
        .map(|(i, point)| {
            let before = normals[i.saturating_sub(1)];
            let after = normals[i.min(normals.len() - 1)];
            let mitre = (before.0 + after.0, before.1 + after.1);
            let dot = before.0 * after.0 + before.1 * after.1;
            let scale = side * thickness / (1.0 + dot);
            json!({"x":number(point,"x")+mitre.0*scale,
                   "y":number(point,"y")+mitre.1*scale})
        })
        .collect::<Vec<_>>();
    Ok(json!(points))
}
