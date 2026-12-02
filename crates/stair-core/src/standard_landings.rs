use serde_json::{json, Value};

use super::{js_or, number};

fn point(x: f64, y: f64) -> Value {
    json!({"x":x,"y":y})
}
fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Vec<Value> {
    vec![point(x0, y0), point(x1, y0), point(x1, y1), point(x0, y1)]
}
fn svg(points: &[Value]) -> String {
    points
        .iter()
        .map(|p| format!("{:.2},{:.2}", number(p, "x"), number(p, "y")))
        .collect::<Vec<_>>()
        .join(" ")
}

type Rectangle = (f64, f64, f64, f64);

fn rear_fixed_points(
    stair: &Value,
    station: f64,
    width: f64,
    length: f64,
    gap: f64,
    return_start: f64,
) -> Result<Vec<Value>, String> {
    let kind = stair["type"].as_str().unwrap_or("");
    let nose = number(stair, "nosing");
    let half = width / 2.0;
    let wel = stair["wel"].as_f64().unwrap_or(0.0);
    let legacy_lip = if stair["wel"].is_null() && stair["wellatType"] == "chamfered" {
        number(stair, "wellatWidth")
    } else {
        0.0
    };
    let back = station - nose + wel;
    let entry = station - nose - legacy_lip;
    let depart = back - station;
    let mut plates: Vec<Rectangle> = Vec::new();
    match kind {
        "landing" => plates.push((entry, -half, station + length + depart, half)),
        "half_turn" => {
            let split = (width + gap) / 2.0;
            plates.push((entry, -half, station + length, split));
            let edge = return_start - depart;
            if edge < station + length {
                plates.push((edge, split, station + length, 3.0 * half + gap));
            }
        }
        "quarter_turn" => {
            let outgoing_y = length - half + depart;
            plates.push((entry.max(station), -half, station + width, outgoing_y));
            if entry < station {
                plates.push((entry, -half, station, half));
            } else if entry > station && outgoing_y > half {
                plates.push((station, half, entry, outgoing_y));
            }
        }
        _ => return Err("Unsupported rear-fixed landing family".into()),
    }
    let mirrored = kind != "landing" && stair["turnDirection"] == "right";
    let depth = js_or(number(stair, "stringerThickness"), 50.0).max(20.0);
    let mut cuts: Vec<Rectangle> = Vec::new();
    if back > entry {
        let upper = if mirrored {
            &stair["stringerRight"]
        } else {
            &stair["stringerLeft"]
        };
        let lower = if mirrored {
            &stair["stringerLeft"]
        } else {
            &stair["stringerRight"]
        };
        if upper != "cut" {
            cuts.push((entry, half - depth, back, half));
        }
        if lower != "cut" {
            cuts.push((entry, -half, back, -half + depth));
        }
    }
    let mut xs: Vec<f64> = plates
        .iter()
        .chain(cuts.iter())
        .flat_map(|r| [r.0, r.2])
        .collect();
    let mut ys: Vec<f64> = plates
        .iter()
        .chain(cuts.iter())
        .flat_map(|r| [r.1, r.3])
        .collect();
    xs.sort_by(f64::total_cmp);
    xs.dedup();
    ys.sort_by(f64::total_cmp);
    ys.dedup();
    let cell = |i: usize, j: usize| {
        let px = (xs[i] + xs[i + 1]) / 2.0;
        let py = (ys[j] + ys[j + 1]) / 2.0;
        plates
            .iter()
            .any(|r| px > r.0 && px < r.2 && py > r.1 && py < r.3)
            && !cuts
                .iter()
                .any(|r| px > r.0 && px < r.2 && py > r.1 && py < r.3)
    };
    let mut edges: Vec<((usize, usize), (usize, usize))> = Vec::new();
    for i in 0..xs.len() - 1 {
        for j in 0..ys.len() - 1 {
            if !cell(i, j) {
                continue;
            }
            if j == 0 || !cell(i, j - 1) {
                edges.push(((i, j), (i + 1, j)));
            }
            if i + 2 == xs.len() || !cell(i + 1, j) {
                edges.push(((i + 1, j), (i + 1, j + 1)));
            }
            if j + 2 == ys.len() || !cell(i, j + 1) {
                edges.push(((i + 1, j + 1), (i, j + 1)));
            }
            if i == 0 || !cell(i - 1, j) {
                edges.push(((i, j + 1), (i, j)));
            }
        }
    }
    if edges.is_empty() {
        return Err("Empty landing contour".into());
    }
    let start = edges
        .iter()
        .map(|edge| edge.0)
        .min()
        .ok_or("Empty landing contour")?;
    let mut path = vec![start];
    let mut current = start;
    loop {
        let next = edges
            .iter()
            .find(|edge| edge.0 == current)
            .ok_or("Open landing contour")?
            .1;
        if next == start {
            break;
        }
        if path.len() > edges.len() {
            return Err("Open landing contour".into());
        }
        path.push(next);
        current = next;
    }
    let mut compact: Vec<(usize, usize)> = Vec::new();
    for i in 0..path.len() {
        let prev = path[(i + path.len() - 1) % path.len()];
        let here = path[i];
        let next = path[(i + 1) % path.len()];
        if (prev.0 == here.0 && here.0 == next.0) || (prev.1 == here.1 && here.1 == next.1) {
            continue;
        }
        compact.push(here);
    }
    Ok(compact.iter().map(|&(i, j)| point(xs[i], ys[j])).collect())
}

/// Landing plate outline, including the cheek returns for rear-fixed risers.
pub fn standard_landings(stair: &Value, dimensions: &Value) -> Result<Value, String> {
    let kind = stair["type"].as_str().unwrap_or("straight");
    if kind == "straight" {
        return Ok(json!([]));
    }
    if !matches!(kind, "quarter_turn" | "half_turn" | "landing") {
        return Err(format!("Unsupported landing family {kind}"));
    }
    let flights = dimensions["flights"]
        .as_array()
        .ok_or("Missing stair flights")?;
    if flights.len() != 2 {
        return Err("Landing requires two flights".into());
    }
    let width = number(stair, "width").max(0.0);
    let going = number(stair, "going").max(0.0);
    let landing_length = width.max(js_or(number(stair, "landingLength"), width));
    let lane_gap = number(stair, "laneGap").max(0.0);
    let thickness = js_or(number(stair, "treadThickness"), 40.0).max(10.0);
    let first = &flights[0];
    let first_end = (first["risers"].as_i64().unwrap_or(0) - 1).max(0) as f64 * going;
    let nose = number(stair, "nosing");
    let has_wel = !stair["wel"].is_null();
    let entry = if has_wel {
        first_end - nose
    } else {
        first_end.min(first_end - nose)
    };
    let rear_offset = stair["wel"].as_f64().unwrap_or(0.0);
    let board_thickness = if stair["riserBoards"] == "closed" {
        number(stair, "riserThickness")
    } else {
        0.0
    };
    let outgoing_allowance = (board_thickness + rear_offset - nose).max(0.0);
    let quarter_length = if kind == "quarter_turn" {
        number(dimensions, "landingTravel")
    } else {
        landing_length
    };
    let rear_fixed = stair["riserBoards"] == "closed"
        && stair["riserPosition"] != "manual"
        && matches!(
            stair["riserJoint"].as_str(),
            Some("rear-butt" | "rear-fixed" | "full-contour")
        );
    let points = if rear_fixed {
        rear_fixed_points(
            stair,
            first_end,
            width,
            quarter_length,
            lane_gap,
            number(&flights[1]["origin"], "x"),
        )?
    } else {
        match kind {
            "quarter_turn" => rect(
                entry,
                -width / 2.0,
                first_end + width,
                quarter_length - width / 2.0 + outgoing_allowance,
            ),
            "landing" => rect(
                entry,
                -width / 2.0,
                first_end + landing_length + outgoing_allowance,
                width / 2.0,
            ),
            _ => {
                let return_start = number(&flights[1]["origin"], "x");
                let outgoing_edge = return_start + nose - rear_offset - board_thickness;
                let far_y = width + lane_gap + width / 2.0;
                let mut points = rect(
                    entry.min(outgoing_edge),
                    -width / 2.0,
                    first_end + landing_length,
                    far_y,
                );
                if outgoing_edge >= first_end + landing_length {
                    points = rect(
                        entry,
                        -width / 2.0,
                        first_end + landing_length,
                        (width + lane_gap) / 2.0,
                    );
                } else if (has_wel || return_start != first_end)
                    && (entry - outgoing_edge).abs() > 1e-7
                {
                    let split_y = (width + lane_gap) / 2.0;
                    points = vec![
                        point(entry, -width / 2.0),
                        points[1].clone(),
                        points[2].clone(),
                        point(outgoing_edge, far_y),
                        point(outgoing_edge, split_y),
                        point(entry, split_y),
                    ];
                }
                points
            }
        }
    };
    let xs = points.iter().map(|p| number(p, "x")).collect::<Vec<_>>();
    let ys = points.iter().map(|p| number(p, "y")).collect::<Vec<_>>();
    let length = xs.iter().copied().fold(f64::NEG_INFINITY, f64::max)
        - xs.iter().copied().fold(f64::INFINITY, f64::min);
    let board_width = ys.iter().copied().fold(f64::NEG_INFINITY, f64::max)
        - ys.iter().copied().fold(f64::INFINITY, f64::min);
    let area = (0..points.len())
        .map(|i| {
            let q = (i + 1) % points.len();
            xs[i] * ys[q] - ys[i] * xs[q]
        })
        .sum::<f64>()
        .abs()
        / 2.0;
    let mirrored = stair["turnDirection"] == "right" && kind != "landing";
    let actual = if mirrored {
        let mut mirrored_points = points
            .iter()
            .map(|p| point(number(p, "x"), -number(p, "y")))
            .collect::<Vec<_>>();
        if rear_fixed {
            mirrored_points.reverse();
        }
        mirrored_points
    } else {
        points
    };
    let svg_points = svg(&actual);
    let landing_thickness = js_or(number(stair, "landingThickness"), thickness);
    let mark = stair["mark"].as_str().unwrap_or("");
    Ok(
        json!([{"id":format!("{mark}-LB-01"),"level":first["risers"],
        "elevation":first["topElevation"],"length":length,"width":board_width,
        "thickness":landing_thickness,"area":area,
        "volume":area*landing_thickness/1e9,
        "blankVolume":length*board_width*landing_thickness/1e9,
        "points":actual,"svgPoints":svg_points}]),
    )
}
