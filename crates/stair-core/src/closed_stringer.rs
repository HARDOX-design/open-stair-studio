use super::{js_or, number};
use serde_json::{json, Value};

type Pt = (f64, f64);
fn xy(p: &Value) -> Pt {
    (number(p, "x"), number(p, "y"))
}
fn add(a: Pt, b: Pt) -> Pt {
    (a.0 + b.0, a.1 + b.1)
}
fn scale(a: Pt, k: f64) -> Pt {
    (a.0 * k, a.1 * k)
}
fn point(p: Pt) -> Value {
    json!({"x":p.0,"y":p.1})
}
fn xyz(p: Pt, z: f64) -> Value {
    json!({"x":p.0,"y":p.1,"z":z})
}
fn svg(points: &[Value]) -> String {
    points
        .iter()
        .map(|p| format!("{:.2},{:.2}", number(p, "x"), number(p, "y")))
        .collect::<Vec<_>>()
        .join(" ")
}
fn world(origin: Pt, d: Pt, n: Pt, station: f64, lateral: f64, z: f64) -> Value {
    xyz(add(add(origin, scale(d, station)), scale(n, lateral)), z)
}

/// Unfinished solid blank for one closed, straight stringer. End treatments,
/// housings and lamination are applied to this blank by the part-detail layer.
pub fn closed_stringer(data: &Value) -> Result<Value, String> {
    let stair = &data["stair"];
    let flight = &data["flight"];
    let side = data["side"].as_i64().ok_or("Missing stringer side")?;
    if side != 1 && side != -1 {
        return Err("Stringer side must be -1 or 1".into());
    }
    let n = xy(&data["normal"]);
    let d = xy(&flight["direction"]);
    let flight_origin = xy(&flight["origin"]);
    let entry = number(data, "entry");
    let end_station = number(data, "endStation");
    let support = number(data, "support");
    let floor_board = data["floorBoard"] == true;
    let going = number(stair, "going").max(0.0);
    let width = number(stair, "width").max(0.0);
    let thickness = js_or(number(stair, "stringerThickness"), 50.0).max(20.0);
    let depth = js_or(number(stair, "stringerDepth"), 280.0);
    let upstand = number(stair, "stringerUpstand");
    let nose = number(stair, "nosing");
    let rear_offset = stair["wel"].as_f64().unwrap_or(0.0);
    let first = flight["index"].as_i64().unwrap_or(0);
    let top_elevation = number(flight, "topElevation");
    let base_elevation = number(flight, "baseElevation");
    let rise = number(flight, "rise");
    let tread_count = flight["treadCount"].as_i64().unwrap_or(0);
    let start_station = -entry * going - nose;
    let run = end_station - start_station;
    let head_run = if floor_board {
        rear_offset + number(stair, "riserThickness")
    } else if stair["type"] == "straight" && stair["riserBoards"] == "closed" {
        rear_offset
    } else {
        0.0
    };
    let extra_rise = if going > 0.0 {
        head_run * rise / going
    } else {
        0.0
    };
    let beam_rise = (tread_count as f64 + entry) * rise + extra_rise;
    let length = run.hypot(beam_rise);
    let axis = if length > 0.0 {
        (d.0 * run / length, d.1 * run / length, beam_rise / length)
    } else {
        (d.0, d.1, 0.0)
    };
    let down = (d.0 * axis.2, d.1 * axis.2, -axis.0.hypot(axis.1));
    let lateral = side as f64 * (width / 2.0 - thickness / 2.0);
    let beam_start = add(
        add(flight_origin, scale(d, -entry * going)),
        scale(n, lateral),
    );
    let top_start = base_elevation + (1.0 - entry) * rise + upstand;
    let origin = xyz(
        add(beam_start, scale((down.0, down.1), depth / 2.0)),
        top_start + down.2 * depth / 2.0,
    );
    let frame = json!({"origin":origin,"axis":{"x":axis.0,"y":axis.1,"z":axis.2},
        "sideAxis":{"x":n.0,"y":n.1,"z":0},
        "down":{"x":down.0,"y":down.1,"z":down.2}});
    let top_end = top_elevation + upstand + extra_rise;
    let vertical_depth = depth * length / run;
    let bottom_start = (top_start - vertical_depth).max(support);
    let bottom_end = (top_end - vertical_depth).max(support);
    let pitch = (top_end - top_start) / (end_station - start_station);
    let knee = (start_station + (support - top_start + vertical_depth) / pitch)
        .min(end_station)
        .max(start_station);
    let has_foot = knee > start_station + 1e-7 && knee < end_station - 1e-7;
    let center = add(
        add(flight_origin, scale(d, (start_station + end_station) / 2.0)),
        scale(n, lateral),
    );
    let half_run = scale(d, (end_station - start_station) / 2.0);
    let half_width = scale(n, thickness / 2.0);
    let points = [
        add(add(center, scale(half_run, -1.0)), scale(half_width, -1.0)),
        add(add(center, half_run), scale(half_width, -1.0)),
        add(add(center, half_run), half_width),
        add(add(center, scale(half_run, -1.0)), half_width),
    ]
    .map(point)
    .to_vec();
    let svg_points = svg(&points);
    let inner = side as f64 * (width / 2.0 - thickness);
    let outer = side as f64 * width / 2.0;
    let vertices = if has_foot {
        vec![
            world(flight_origin, d, n, start_station, inner, top_start),
            world(flight_origin, d, n, end_station, inner, top_end),
            world(flight_origin, d, n, end_station, outer, top_end),
            world(flight_origin, d, n, start_station, outer, top_start),
            world(flight_origin, d, n, start_station, inner, bottom_start),
            world(flight_origin, d, n, knee, inner, support),
            world(flight_origin, d, n, end_station, inner, bottom_end),
            world(flight_origin, d, n, end_station, outer, bottom_end),
            world(flight_origin, d, n, knee, outer, support),
            world(flight_origin, d, n, start_station, outer, bottom_start),
        ]
    } else {
        vec![
            world(flight_origin, d, n, start_station, inner, top_start),
            world(flight_origin, d, n, end_station, inner, top_end),
            world(flight_origin, d, n, end_station, outer, top_end),
            world(flight_origin, d, n, start_station, outer, top_start),
            world(flight_origin, d, n, start_station, inner, bottom_start),
            world(flight_origin, d, n, end_station, inner, bottom_end),
            world(flight_origin, d, n, end_station, outer, bottom_end),
            world(flight_origin, d, n, start_station, outer, bottom_start),
        ]
    };
    let contour: Vec<Vec<usize>> = if has_foot {
        vec![
            vec![0, 1, 2, 3],
            vec![9, 8, 5, 4],
            vec![8, 7, 6, 5],
            vec![4, 5, 6, 1, 0],
            vec![6, 7, 2, 1],
            vec![7, 8, 9, 3, 2],
            vec![9, 4, 0, 3],
        ]
    } else {
        vec![
            vec![0, 1, 2, 3],
            vec![7, 6, 5, 4],
            vec![4, 5, 1, 0],
            vec![5, 6, 2, 1],
            vec![6, 7, 3, 2],
            vec![7, 4, 0, 3],
        ]
    };
    let faces: Vec<Vec<usize>> = contour
        .into_iter()
        .map(|mut f| {
            if side < 0 {
                f.reverse();
            }
            f
        })
        .collect();
    let mesh_faces: Vec<Vec<Value>> = faces
        .iter()
        .map(|face| face.iter().map(|i| vertices[*i].clone()).collect())
        .collect();
    let stock: Vec<(f64, f64)> = vertices
        .iter()
        .map(|p| {
            let station = (number(p, "x") - flight_origin.0) * d.0
                + (number(p, "y") - flight_origin.1) * d.1
                - start_station;
            let h = number(p, "z") - top_start;
            (
                (station * run + h * beam_rise) / length,
                (h * run - station * beam_rise) / length,
            )
        })
        .collect();
    let extent = |f: fn(&(f64, f64)) -> f64| {
        stock.iter().map(f).fold(f64::NEG_INFINITY, f64::max)
            - stock.iter().map(f).fold(f64::INFINITY, f64::min)
    };
    let stock_length = extent(|p| p.0);
    let stock_width = extent(|p| p.1);
    let knee_top = top_start + (knee - start_station) * pitch;
    let section_area = if has_foot {
        (knee - start_station) * ((top_start - bottom_start) + (knee_top - support)) / 2.0
            + (end_station - knee) * vertical_depth
    } else {
        (end_station - start_station) * ((top_start - bottom_start) + (top_end - bottom_end)) / 2.0
    };
    let mark = stair["mark"].as_str().unwrap_or("");
    Ok(
        json!({"id":format!("{mark}-WG{}-{}",first+1,if side>0 {"L"} else {"R"}),
        "flightIndex":first,"side":side,"frame":frame,"length":length,
        "vertices":vertices,"faces":faces,"meshFaces":mesh_faces,
        "housingOutline":if has_foot {vec![0,1,6,5,4]} else {vec![0,1,5,4]},
        "width":depth,"thickness":thickness,"volume":section_area*thickness/1e9,
        "stockLength":stock_length,"stockWidth":stock_width,
        "blankVolume":stock_length*stock_width*thickness/1e9,
        "points":points,"svgPoints":svg_points}),
    )
}
