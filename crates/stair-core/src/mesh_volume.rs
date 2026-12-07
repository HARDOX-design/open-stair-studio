//! Check the exact indexed triangle mesh that is handed to the IFC writer.
use serde_json::Value;
use std::collections::HashMap;

fn vertex(value: &Value) -> Result<[f64; 3], String> {
    let v = value
        .as_array()
        .filter(|v| v.len() == 3)
        .ok_or("Malformed vertex")?;
    let read = |i: usize| {
        v[i].as_f64()
            .filter(|n| n.is_finite())
            .ok_or_else(|| "Invalid coordinate".to_owned())
    };
    Ok([read(0)?, read(1)?, read(2)?])
}

pub fn mesh_volume(data: &Value) -> Result<Value, String> {
    let label = data["label"].as_str().unwrap_or("");
    let vertices = data["coordinates"]
        .as_array()
        .ok_or("Missing coordinates")?
        .iter()
        .map(vertex)
        .collect::<Result<Vec<_>, _>>()?;
    let triangles = data["triangles"].as_array().ok_or("Missing triangles")?;
    let mut edges = HashMap::<(usize, usize), [usize; 2]>::new();
    let mut six_volume = 0.0;
    for triangle in triangles {
        let ids = triangle
            .as_array()
            .filter(|t| t.len() == 3)
            .ok_or("Malformed triangle")?;
        let mut ix = [0; 3];
        for (i, id) in ids.iter().enumerate() {
            ix[i] = id
                .as_u64()
                .and_then(|n| usize::try_from(n).ok())
                .and_then(|n| n.checked_sub(1))
                .filter(|&n| n < vertices.len())
                .ok_or("Invalid vertex index")?;
        }
        let [a, b, c] = ix.map(|i| vertices[i]);
        let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let cross = [
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0],
        ];
        if cross[0].hypot(cross[1]).hypot(cross[2]) < 1e-9 {
            return Err(format!("Driehoek zonder oppervlakte in {label}."));
        }
        six_volume += a[0] * cross[0] + a[1] * cross[1] + a[2] * cross[2];
        for (x, y) in [(ix[0], ix[1]), (ix[1], ix[2]), (ix[2], ix[0])] {
            edges.entry((x.min(y), x.max(y))).or_default()[usize::from(x >= y)] += 1;
        }
    }
    if !six_volume.is_finite() || six_volume <= 0.0 || edges.values().any(|count| *count != [1, 1])
    {
        return Err(format!("De triangulatie vormt geen gesloten volume voor {label}. Controleer de onderdeelgeometrie."));
    }
    let volume = six_volume / 6.0;
    if let Some(expected) = data["expectedVolumeMm3"].as_f64() {
        if (volume - expected).abs() > 0.01_f64.max(expected * 1e-7) {
            return Err(format!(
                "Het gesloten meshvolume wijkt af van de houtstaat voor {label}."
            ));
        }
    }
    Ok(Value::from(volume))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn checks_the_oriented_boundary_and_volume() {
        let mut data = json!({"coordinates":[[0,0,0],[1,0,0],[0,1,0],[0,0,1]],
            "triangles":[[1,3,2],[1,2,4],[1,4,3],[2,3,4]], "label":"test"});
        assert_eq!(mesh_volume(&data).unwrap(), json!(1.0 / 6.0));
        data["expectedVolumeMm3"] = json!(2.0);
        assert!(mesh_volume(&data).unwrap_err().contains("houtstaat"));
        data["triangles"].as_array_mut().unwrap().pop();
        assert!(mesh_volume(&data).unwrap_err().contains("gesloten volume"));
    }
}
