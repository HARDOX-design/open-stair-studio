use serde_json::{json, Value};

use super::number;

fn point(x: f64, y: f64) -> Value {
    json!({"x":x,"y":y})
}
fn xy(p: &Value) -> (f64, f64) {
    (number(p, "x"), number(p, "y"))
}
fn add(a: (f64, f64), b: (f64, f64)) -> (f64, f64) {
    (a.0 + b.0, a.1 + b.1)
}
fn scale(a: (f64, f64), k: f64) -> (f64, f64) {
    (a.0 * k, a.1 * k)
}
fn svg(points: &[Value]) -> String {
    points
        .iter()
        .map(|p| format!("{:.2},{:.2}", number(p, "x"), number(p, "y")))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Finished rectangular tread blanks for straight flights. The same corner
/// contour is consumed by drawings, machining and BIM in the app.
pub fn straight_treads(stair: &Value, dimensions: &Value) -> Result<Value, String> {
    let flights = dimensions["flights"]
        .as_array()
        .ok_or("Missing stair flights")?;
    let width = number(stair, "width").max(0.0);
    let going = number(stair, "going").max(0.0);
    let thickness = super::js_or(number(stair, "treadThickness"), 40.0).max(10.0);
    let stringer_thickness = super::js_or(number(stair, "stringerThickness"), 50.0).max(20.0);
    let overhang = number(stair, "stringerOverhang");
    let left_edge = if stair["stringerLeft"] == "cut" {
        width / 2.0 + overhang
    } else {
        width / 2.0 - stringer_thickness
    };
    let right_edge = if stair["stringerRight"] == "cut" {
        -width / 2.0 - overhang
    } else {
        -width / 2.0 + stringer_thickness
    };
    let tread_width = (left_edge - right_edge).max(1.0);
    let tread_offset = (left_edge + right_edge) / 2.0;
    let closed = stair["riserBoards"] == "closed";
    let automatic = stair["riserPosition"] != "manual";
    let grooved = closed && stair["riserJoint"] == "housed" && automatic;
    let uses_grooves = closed
        && matches!(
            stair["riserJoint"].as_str(),
            Some("rear-fixed" | "housed" | "full-contour")
        );
    let rear_seat = if grooved {
        number(stair, "riserThickness")
    } else {
        0.0
    };
    let rear_offset = stair["wel"].as_f64().unwrap_or(0.0);
    let front_lip = if stair["wel"].is_null()
        && uses_grooves
        && automatic
        && stair["wellatType"] == "chamfered"
    {
        number(stair, "wellatWidth")
    } else {
        0.0
    };
    let effective_depth = going + rear_offset + front_lip;
    let physical_run = effective_depth + rear_seat;
    let manual_inset = if !stair["wel"].is_null() && closed && !automatic {
        number(stair, "riserTopInset") + number(stair, "riserBottomInset")
    } else {
        0.0
    };
    let nose = number(stair, "nosing");
    let mark = stair["mark"].as_str().unwrap_or("");
    let mut treads = Vec::new();
    for flight in flights {
        let origin = xy(&flight["origin"]);
        let direction = xy(&flight["direction"]);
        let normal = (-direction.1, direction.0);
        let tread_count = flight["treadCount"].as_i64().unwrap_or(0);
        for step in 0..tread_count {
            let center = add(
                add(
                    origin,
                    scale(
                        direction,
                        step as f64 * going - nose - front_lip + physical_run / 2.0,
                    ),
                ),
                scale(normal, tread_offset),
            );
            let half_run = scale(direction, physical_run / 2.0);
            let half_width = scale(normal, tread_width / 2.0);
            let corners = [
                add(add(center, scale(half_run, -1.0)), scale(half_width, -1.0)),
                add(add(center, half_run), scale(half_width, -1.0)),
                add(add(center, half_run), half_width),
                add(add(center, scale(half_run, -1.0)), half_width),
            ]
            .map(|p| point(p.0, p.1));
            let visible_run = effective_depth
                - if step + 1 < tread_count {
                    manual_inset
                } else {
                    0.0
                };
            let level = flight["firstRiser"].as_i64().unwrap_or(0) + step + 1;
            let svg_points = svg(&corners);
            treads.push(json!({"id":format!("{mark}-TD-{:02}",treads.len()+1),
                "flightIndex":flight["index"],"step":step+1,"level":level,
                "elevation":number(flight,"baseElevation")+(step+1) as f64*number(flight,"rise"),
                "frontEdge":[corners[0].clone(),corners[3].clone()],
                "area":physical_run*tread_width,"goingAtWalkline":going,
                "depthAtWalkline":visible_run,"narrowDepth":visible_run,
                "length":physical_run,"width":tread_width,"thickness":thickness,
                "volume":physical_run*tread_width*thickness/1e9,
                "points":corners,"svgPoints":svg_points,
                "center":point(center.0,center.1),"direction":flight["direction"]}));
        }
    }
    Ok(json!(treads))
}
