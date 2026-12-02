use super::number;
use serde_json::{json, Value};

fn xyz(x: f64, y: f64, z: f64) -> Value {
    json!({"x":x,"y":y,"z":z})
}
fn dot(a: &Value, b: &Value) -> f64 {
    number(a, "x") * number(b, "x") + number(a, "y") * number(b, "y")
}
fn volume(vertices: &[Value], faces: &[Vec<usize>]) -> f64 {
    let mut six = 0.0;
    for face in faces {
        let a = &vertices[face[0]];
        for i in 1..face.len() - 1 {
            let b = &vertices[face[i]];
            let c = &vertices[face[i + 1]];
            six += number(a, "x")
                * (number(b, "y") * number(c, "z") - number(b, "z") * number(c, "y"))
                + number(a, "y")
                    * (number(b, "z") * number(c, "x") - number(b, "x") * number(c, "z"))
                + number(a, "z")
                    * (number(b, "x") * number(c, "y") - number(b, "y") * number(c, "x"));
        }
    }
    six / 6.0
}

/// A faceted winder's sawn member between two mitre stations.
pub fn winder_beam(data: &Value) -> Result<Value, String> {
    let a = &data["a"];
    let b = &data["b"];
    let outer_a = &data["outerA"];
    let outer_b = &data["outerB"];
    let stair = &data["stair"];
    let side = data["side"].as_i64().ok_or("Missing winder beam side")?;
    let number_index = data["number"]
        .as_i64()
        .ok_or("Missing winder beam number")?;
    let dx = number(b, "x") - number(a, "x");
    let dy = number(b, "y") - number(a, "y");
    let dz = number(b, "z") - number(a, "z");
    let run = data["_run"].as_f64().unwrap_or_else(|| dx.hypot(dy));
    let axis_length = data["_axisLength"]
        .as_f64()
        .unwrap_or_else(|| run.hypot(dz));
    if run <= 0.0 || axis_length <= 0.0 {
        return Err("Zero-length winder beam".into());
    }
    let tangent = (dx / run, dy / run);
    let axis = xyz(dx / axis_length, dy / axis_length, dz / axis_length);
    let down = xyz(
        tangent.0 * (dz / axis_length),
        tangent.1 * (dz / axis_length),
        -run / axis_length,
    );
    let side_axis = xyz(-tangent.1, tangent.0, 0.0);
    let top = [a.clone(), b.clone(), outer_b.clone(), outer_a.clone()];
    let depth = number(stair, "stringerDepth");
    let (low_a, low_b) = if data["soffit"].is_array() {
        (
            data["soffit"][0].as_f64().unwrap_or(0.0),
            data["soffit"][1].as_f64().unwrap_or(0.0),
        )
    } else {
        (number(a, "z") - depth, number(b, "z") - depth)
    };
    let bottom = [low_a, low_b, low_b, low_a]
        .iter()
        .enumerate()
        .map(|(i, z)| xyz(number(&top[i], "x"), number(&top[i], "y"), z.max(0.0)))
        .collect::<Vec<_>>();
    let mut vertices = top.iter().chain(bottom.iter()).cloned().collect::<Vec<_>>();
    let crosses_floor = low_a < -1e-7 && low_b > 1e-7;
    let (mut faces, housing_outline): (Vec<Vec<usize>>, Vec<usize>) = if crosses_floor {
        let fraction = -low_a / (low_b - low_a);
        let floor_point = |start: &Value, end: &Value| {
            xyz(
                number(start, "x") + (number(end, "x") - number(start, "x")) * fraction,
                number(start, "y") + (number(end, "y") - number(start, "y")) * fraction,
                0.0,
            )
        };
        vertices.push(floor_point(a, b));
        vertices.push(floor_point(outer_a, outer_b));
        vertices.push(floor_point(a, outer_b));
        (
            vec![
                vec![0, 1, 2],
                vec![0, 2, 3],
                vec![6, 5, 8, 10],
                vec![9, 6, 10],
                vec![10, 8, 4],
                vec![7, 9, 10, 4],
                vec![4, 8, 5, 1, 0],
                vec![5, 6, 2, 1],
                vec![6, 9, 7, 3, 2],
                vec![7, 4, 0, 3],
            ],
            vec![0, 1, 5, 8, 4],
        )
    } else {
        (
            vec![
                vec![0, 1, 2],
                vec![0, 2, 3],
                vec![6, 5, 4],
                vec![7, 6, 4],
                vec![4, 5, 1, 0],
                vec![5, 6, 2, 1],
                vec![6, 7, 3, 2],
                vec![7, 4, 0, 3],
            ],
            vec![0, 1, 5, 4],
        )
    };
    if side < 0 {
        for face in &mut faces {
            face.reverse();
        }
    }
    let mesh_faces = faces
        .iter()
        .map(|face| {
            face.iter()
                .map(|&i| vertices[i].clone())
                .collect::<Vec<_>>()
        })
        .collect::<Vec<_>>();
    let mut points = top
        .iter()
        .map(|p| json!({"x":number(p,"x"),"y":number(p,"y")}))
        .collect::<Vec<_>>();
    if side < 0 {
        points.reverse();
    }
    let extent = |direction: &Value| {
        let values = vertices
            .iter()
            .map(|p| dot(p, direction) + number(p, "z") * number(direction, "z"))
            .collect::<Vec<_>>();
        values.iter().copied().fold(f64::NEG_INFINITY, f64::max)
            - values.iter().copied().fold(f64::INFINITY, f64::min)
    };
    let length = extent(&axis);
    let width = extent(&down);
    let thickness = number(stair, "stringerThickness");
    let label = if side > 0 { "L" } else { "R" };
    let svg_points = points
        .iter()
        .map(|p| format!("{:.2},{:.2}", number(p, "x"), number(p, "y")))
        .collect::<Vec<_>>()
        .join(" ");
    Ok(
        json!({"id":format!("{}-WG-{label}{number_index}",stair["mark"].as_str().unwrap_or("")),
      "name":format!("Wangsegment {label}{number_index} · verstek"),"flightIndex":0,"side":side,
      "length":length,"width":width,"thickness":thickness,"vertices":vertices,"faces":faces,
      "meshFaces":mesh_faces,"housingOutline":housing_outline,"grainDirection":axis,
      "stockDepthDirection":down,"stockThicknessDirection":side_axis,
      "volume":volume(&vertices,&faces)/1e9,"blankVolume":length*width*thickness/1e9,
      "points":points,"svgPoints":svg_points}),
    )
}
