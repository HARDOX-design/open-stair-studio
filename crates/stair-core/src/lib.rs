//! Parametric stair dimensions shared by the desktop and browser builds.
//! Geometry, structural resistance and exports are migrated separately; the
//! JSON shape matches the existing dimension and calculation results.

use serde_json::{json, Value};
use wasm_bindgen::prelude::*;

mod escape;
pub use escape::check_escape_capacity;
mod going_band;
pub use going_band::going_band_width;
mod support_detail;
pub use support_detail::check_support_detail;
mod resistance_rows;
pub use resistance_rows::resistance_rows;
mod straight_treads;
pub use straight_treads::straight_treads;
mod standard_landings;
pub use standard_landings::standard_landings;
mod closed_stringer;
pub use closed_stringer::closed_stringer;
mod cut_stringer;
pub use cut_stringer::cut_stringer_blank;
mod winder_beam;
pub use winder_beam::winder_beam;
mod winder_board;
pub use winder_board::winder_board;
mod winder_mitre;
pub use winder_mitre::winder_mitre;
mod winder_rail_cut;
pub use winder_rail_cut::winder_rail_cut;

fn number(value: &Value, key: &str) -> f64 {
    match &value[key] {
        Value::Number(n) => n.as_f64().unwrap_or(0.0),
        Value::String(s) => s.trim().parse().unwrap_or(0.0),
        Value::Bool(true) => 1.0,
        _ => 0.0,
    }
}

fn finite(value: f64) -> f64 {
    if value.is_finite() {
        value
    } else {
        0.0
    }
}

fn js_or(value: f64, fallback: f64) -> f64 {
    if value == 0.0 {
        fallback
    } else {
        value
    }
}

fn point(x: f64, y: f64) -> Value {
    json!({"x": finite(x), "y": finite(y)})
}

#[expect(
    clippy::too_many_arguments,
    reason = "Flight datums are passed explicitly for parity with the saved project model"
)]
fn flight(
    index: usize,
    first_riser: i64,
    count: i64,
    origin: Value,
    direction: Value,
    landing_elevation: f64,
    height: f64,
    nominal_rise: f64,
    fixed: bool,
    last: usize,
) -> Value {
    let base = if index == 0 { 0.0 } else { landing_elevation };
    let top = if index == last {
        height
    } else {
        landing_elevation
    };
    let rise = if fixed {
        (top - base) / count as f64
    } else {
        nominal_rise
    };
    json!({"index":index,"label":format!("Vlucht {}",index+1),"firstRiser":first_riser,
           "risers":count,"treadCount":count-1,"origin":origin,"direction":direction,
           "baseElevation":finite(base),"topElevation":finite(top),"rise":finite(rise)})
}

/// Derive a straight, quarter landing, straight landing or half landing stair.
/// Winder families have a separate dimension kernel and are rejected here.
pub fn derive_stair(stair: &Value) -> Result<Value, String> {
    let kind = stair["type"].as_str().unwrap_or("straight");
    let (family_id, label, icon, count) = match kind {
        "quarter_turn" => (kind, "Kwartslag met bordes", "↱", 2),
        "landing" => (kind, "Bordestrap", "⌞", 2),
        "half_turn" => (kind, "Halfslag met bordes", "↶", 2),
        "quarter_winder" | "half_winder" | "two_quarter_winder" => {
            return Err(format!(
                "Winder family {kind} is not migrated to stair-core yet"
            ))
        }
        _ => ("straight", "Steektrap", "↗", 1),
    };
    let risers = js_or(number(stair, "risers"), 2.0).round().clamp(2.0, 80.0) as i64;
    let height = finite(number(stair, "floorHeight"));
    let going = finite(number(stair, "going"));
    let width = finite(number(stair, "width"));
    let landing_length = width.max(js_or(number(stair, "landingLength"), width));
    let gap = js_or(number(stair, "laneGap"), 0.0).max(0.0);
    let mut first = (risers + count - 1) / count;
    let target = number(stair, "landingElevationMm");
    let fixed = count == 2 && risers >= 4 && target > 0.0 && target < height;
    let selected = number(stair, "landingRiser");
    if count == 2 && risers >= 4 {
        if selected.fract() == 0.0 && selected >= 2.0 && selected <= (risers - 2) as f64 {
            first = selected as i64;
        } else if fixed {
            first = (risers as f64 * target / height)
                .round()
                .clamp(2.0, (risers - 2) as f64) as i64;
        }
    }
    let nominal_rise = height / risers as f64;
    let elevation = if fixed {
        target
    } else {
        first as f64 * nominal_rise
    };
    let mirror = if stair["turnDirection"] == "right" {
        -1.0
    } else {
        1.0
    };
    let turn_x = (first - 1).max(0) as f64 * going;
    let mut flights = vec![flight(
        0,
        0,
        first,
        point(0.0, 0.0),
        point(1.0, 0.0),
        elevation,
        height,
        nominal_rise,
        fixed,
        (count - 1) as usize,
    )];
    if count == 2 {
        let (origin, direction) = match kind {
            "quarter_turn" => (
                point(
                    turn_x + width / 2.0,
                    mirror
                        * (landing_length + number(stair, "quarterDepartureOffset") - width / 2.0),
                ),
                point(0.0, mirror),
            ),
            "landing" => (point(turn_x + landing_length, 0.0), point(1.0, 0.0)),
            _ => (
                point(
                    turn_x + number(stair, "returnFlightOffset"),
                    mirror * (width + gap),
                ),
                point(-1.0, 0.0),
            ),
        };
        flights.push(flight(
            1,
            first,
            risers - first,
            origin,
            direction,
            elevation,
            height,
            nominal_rise,
            fixed,
            1,
        ));
    }
    let tread_count = risers - count;
    let return_offset = if kind == "half_turn" {
        number(stair, "returnFlightOffset")
    } else {
        0.0
    };
    let crossing = (return_offset.max(0.0) + if count == 2 { landing_length } else { 0.0 }) / 2.0;
    let traverse = if kind == "half_turn" {
        width + gap
    } else {
        0.0
    };
    let landing_travel = if kind == "quarter_turn" {
        width / 2.0 + flights[1]["origin"]["y"].as_f64().unwrap_or(0.0) * mirror
    } else {
        crossing + traverse + (crossing - return_offset)
    };
    let flight_heights: Vec<f64> = flights
        .iter()
        .map(|f| f["topElevation"].as_f64().unwrap() - f["baseElevation"].as_f64().unwrap())
        .collect();
    let flight_rises: Vec<f64> = flights
        .iter()
        .map(|f| f["rise"].as_f64().unwrap())
        .collect();
    let flight_risers: Vec<i64> = flights
        .iter()
        .map(|f| f["risers"].as_i64().unwrap())
        .collect();
    Ok(
        json!({"family":{"id":family_id,"label":label,"icon":icon,"flights":count},
             "risers":risers,"treadCount":tread_count,"flightCount":count,
             "flightRisers":flight_risers,"flightHeights":flight_heights,"flightRises":flight_rises,
             "rise":finite(nominal_rise),"totalRun":finite(tread_count as f64*going+landing_travel),
             "landingTravel":finite(landing_travel),
             "clearWidth":finite(width-2.0*number(stair,"stringerThickness")),
             "pitch":finite(nominal_rise.atan2(going).to_degrees()),"flights":flights}),
    )
}

/// Shared base dimensions for a continuously winding stair. Supplier-specific
/// measured walklines are applied by the layout module after this base step.
pub fn derive_winder_base(stair: &Value) -> Result<Value, String> {
    let kind = stair["type"].as_str().unwrap_or("");
    let (label, icon) = match kind {
        "quarter_winder" => ("Kwartslag met verdreven treden", "◴"),
        "half_winder" => ("Halfslag met verdreven treden", "◑"),
        "two_quarter_winder" => ("Tweekwartstrap met recht tussenstuk", "↶"),
        _ => return Err(format!("Unknown winder family {kind}")),
    };
    let risers = js_or(number(stair, "risers"), 2.0).round().clamp(2.0, 80.0) as i64;
    let tread_count = risers - 1;
    let going = number(stair, "going");
    let height = number(stair, "floorHeight");
    let rise = height / risers as f64;
    let dimensioned = kind == "two_quarter_winder" && stair["twoQuarterLayout"] == "dimensioned";
    let per_quarter = if dimensioned {
        stair["firstQuarterAngles"].as_array().map_or(0, Vec::len) as i64
    } else if stair["windersPerQuarter"].is_null() {
        4
    } else {
        number(stair, "windersPerQuarter") as i64
    };
    let upper_count = if dimensioned {
        stair["secondQuarterAngles"].as_array().map_or(0, Vec::len) as i64
    } else {
        per_quarter
    };
    let quarters = if kind == "quarter_winder" { 1 } else { 2 };
    let middle_steps = if kind == "two_quarter_winder" {
        if stair["middleSteps"].is_null() {
            5
        } else {
            number(stair, "middleSteps") as i64
        }
    } else {
        0
    };
    let turn_steps = per_quarter + if quarters == 2 { upper_count } else { 0 };
    let remaining = tread_count - turn_steps - middle_steps;
    let chosen_entry = if stair["entrySteps"].is_null() {
        -1
    } else {
        number(stair, "entrySteps") as i64
    };
    let entry_steps = if chosen_entry == -1 {
        (remaining as f64 / 2.0).floor() as i64
    } else {
        chosen_entry
    };
    let radius = per_quarter as f64 * going / std::f64::consts::FRAC_PI_2;
    let clear_width = number(stair, "width") - 2.0 * number(stair, "stringerThickness");
    let facet_cosine = (std::f64::consts::FRAC_PI_2 / (2.0 * per_quarter as f64)).cos();
    let plan_side_selected = (kind == "quarter_winder" || kind == "half_winder")
        && (stair["winderCurveSide"] == "both" || stair["winderCurveSide"] == "outer");
    let walkline_clearance = if middle_steps != 0 {
        radius - (radius - clear_width / 2.0) / facet_cosine
    } else if stair["outerShape"] == "faceted" && !plan_side_selected {
        (radius + clear_width / 2.0) * facet_cosine - radius
    } else {
        clear_width / 2.0
    };
    let flight = json!({"index":0,"firstRiser":0,"label":"Doorlopende vlucht",
        "risers":risers,"treadCount":tread_count,"origin":point(0.0,0.0),
        "direction":point(1.0,0.0),"rise":finite(rise),"baseElevation":0,
        "topElevation":finite(height)});
    Ok(
        json!({"family":{"id":kind,"label":label,"icon":icon,"flights":1,"winder":true},
        "risers":risers,"treadCount":tread_count,"flightCount":1,
        "flightRisers":[risers],"flightHeights":[finite(height)],"flightRises":[finite(rise)],
        "rise":finite(rise),"totalRun":finite(tread_count as f64*going),
        "pitch":finite(rise.atan2(going).to_degrees()),"flights":[flight],
        "landingTravel":0,"perQuarter":per_quarter,"turnSteps":turn_steps,
        "middleSteps":middle_steps,"entrySteps":entry_steps,"exitSteps":remaining-entry_steps,
        "radius":finite(radius),"clearWidth":finite(clear_width),
        "walklineClearance":finite(walkline_clearance),
        "angle":quarters as f64*std::f64::consts::FRAC_PI_2}),
    )
}

/// Estimate from the actual generated volumes and the project price inputs.
/// Values are indicative; this function does not perform structural approval.
pub fn calculate_estimate(geometry: &Value, estimate: &Value, cnc_allowance: f64) -> Value {
    let volume = number(geometry, "volume");
    let blank = geometry["blankVolume"].as_f64().unwrap_or(volume);
    let blank_volume = blank
        + if estimate["treadStock"] == "cnc" {
            cnc_allowance
        } else {
            0.0
        };
    let material_volume = blank_volume * js_or(number(estimate, "wasteFactor"), 1.0).max(1.0);
    let materials = material_volume * number(estimate, "timberPricePerM3").max(0.0);
    let labor = number(estimate, "laborHours").max(0.0) * number(estimate, "laborRate").max(0.0);
    let fasteners = geometry["landingFasteners"].as_array().map_or(0, Vec::len) as f64;
    let hardware = fasteners * number(estimate, "fastenerUnitPrice").max(0.0);
    let cost = materials + labor + hardware;
    let overhead = cost * number(estimate, "overheadPercent").max(0.0) / 100.0;
    let sales_base = cost + overhead;
    let margin_percent = number(estimate, "marginPercent").clamp(0.0, 99.0);
    let margin = sales_base * margin_percent / (100.0 - margin_percent).max(1.0);
    json!({"volume":finite(volume),"blankVolume":finite(blank_volume),
        "materialVolume":finite(material_volume),"materials":finite(materials),
        "labor":finite(labor),"hardware":finite(hardware),"overhead":finite(overhead),
        "margin":finite(margin),"costPrice":finite(sales_base),
        "indicativePrice":finite(sales_base+margin)})
}

#[wasm_bindgen]
pub fn derive_stair_json(input: &str) -> Result<String, JsValue> {
    let stair: Value =
        serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let derived = derive_stair(&stair).map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&derived).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn derive_winder_base_json(input: &str) -> Result<String, JsValue> {
    let stair: Value =
        serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let derived = derive_winder_base(&stair).map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&derived).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn calculate_estimate_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = calculate_estimate(
        &data["geometry"],
        &data["estimate"],
        number(&data, "cncAllowance"),
    );
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn check_escape_capacity_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = check_escape_capacity(&data["input"], &data["model"], &data["geometry"]);
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn going_band_width_json(input: &str) -> Result<f64, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    Ok(going_band_width(
        &data["front"],
        &data["normal"],
        &data["contour"],
        number(&data, "minimum"),
    ))
}

#[wasm_bindgen]
pub fn check_support_detail_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = check_support_detail(&data["input"], &data["reactionKn"], &data["tread"]);
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn resistance_rows_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = resistance_rows(&data["input"], &data["tread"]);
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn straight_treads_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result =
        straight_treads(&data["stair"], &data["dimensions"]).map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn standard_landings_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = standard_landings(&data["stair"], &data["dimensions"])
        .map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn closed_stringer_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = closed_stringer(&data).map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn cut_stringer_blank_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = cut_stringer_blank(&data).map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn winder_beam_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = winder_beam(&data).map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn winder_board_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = winder_board(&data).map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn winder_mitre_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = winder_mitre(&data).map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn winder_rail_cut_json(input: &str) -> Result<String, JsValue> {
    let data: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&e.to_string()))?;
    let result = winder_rail_cut(&data).map_err(|e| JsValue::from_str(&e))?;
    serde_json::to_string(&result).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn landing_height_splits_rises_and_mirrors() {
        let base = json!({"type":"quarter_turn","risers":18,"floorHeight":2880,
            "landingElevationMm":1350,"width":900,"going":250,"landingLength":1000,
            "turnDirection":"left","stringerThickness":50});
        let left = derive_stair(&base).unwrap();
        assert_eq!(left["flightRisers"], json!([8, 10]));
        assert_eq!(left["flightHeights"], json!([1350.0, 1530.0]));
        assert_eq!(left["flights"][0]["rise"], json!(168.75));
        let mut right = base;
        right["turnDirection"] = json!("right");
        let right = derive_stair(&right).unwrap();
        assert_eq!(
            left["flights"][1]["origin"]["y"].as_f64().unwrap(),
            -right["flights"][1]["origin"]["y"].as_f64().unwrap()
        );
    }

    #[test]
    fn winder_has_its_own_kernel() {
        assert!(derive_stair(&json!({"type":"quarter_winder"})).is_err());
        let winder = derive_winder_base(&json!({"type":"quarter_winder", "risers":18,
            "floorHeight":2880,"going":250,"width":900,"stringerThickness":50,
            "windersPerQuarter":4}))
        .unwrap();
        assert_eq!(winder["turnSteps"], 4);
        assert_eq!(winder["entrySteps"], 6);
    }

    #[test]
    fn estimate_accounts_for_cnc_stock_and_fasteners() {
        let geometry = json!({"volume":0.21,"blankVolume":0.28,"landingFasteners":[{},{}]});
        let estimate = json!({"treadStock":"cnc","wasteFactor":1.2,
            "timberPricePerM3":2400,"laborHours":14,"laborRate":62,
            "fastenerUnitPrice":3,"overheadPercent":12,"marginPercent":20});
        let result = calculate_estimate(&geometry, &estimate, 0.02);
        assert!((result["materialVolume"].as_f64().unwrap() - 0.36).abs() < 1e-12);
        assert_eq!(result["hardware"], json!(6.0));
    }

    #[test]
    fn glass_row_uses_full_point_load_and_effective_strip() {
        let input = json!({"structureType":"glass","effectiveWidthMm":100,
            "glassE":70000,"glassDeflectionThicknessMm":30,"glassStressThicknessMm":32,
            "glassFd":55,"glassShearRd":4,"spanMm":800,"deadArea":0.5,
            "loadArea":3,"loadPoint":2,"gammaG":1.35,"gammaQ":1.5,
            "deflectionLimitMm":10,"connectionRd":5,"patchRd":4,
            "pointPatchLengthMm":50,"pointPatchWidthMm":50});
        let result = resistance_rows(&input, &json!({"length":275}));
        assert_eq!(result["valid"], true);
        assert!((result["rows"][0]["demand"].as_f64().unwrap() - 0.6054).abs() < 1e-10);
        assert!((result["rows"][3]["demand"].as_f64().unwrap() - 3.07425).abs() < 1e-10);
    }

    #[test]
    fn escape_capacity_switches_rate_at_one_metre() {
        let input = json!({"use":"escape","escapeFunction":"listed","escapePersons":36,
            "escapeWidth":800,"escapeBasis":"Bezettingsstaat","escapeSection":"stair"});
        let mut model = json!({"regulatory":{"profile":"NL_NEW_GENERAL","construction":"new"},
            "stair":{"width":900,"stringerThickness":50,"going":250,"floorHeight":1000}});
        let geometry = json!({"dimensions":{"family":{"winder":false}},"treads":[{}]});
        assert_eq!(
            check_escape_capacity(&input, &model, &geometry)["capacity"],
            72
        );
        model["stair"]["floorHeight"] = json!(1000.01);
        assert_eq!(
            check_escape_capacity(&input, &model, &geometry)["capacity"],
            36
        );
    }

    #[test]
    fn going_band_excludes_short_corner() {
        let front = json!([{"x":0,"y":0},{"x":800,"y":0}]);
        let normal = json!({"x":0,"y":1});
        let contour = json!([{"x":0,"y":0},{"x":800,"y":0},
            {"x":800,"y":240},{"x":0,"y":100}]);
        assert!((going_band_width(&front, &normal, &contour, 170.0) - 400.0).abs() < 1e-10);
    }

    #[test]
    fn straight_parts_have_closed_blanks() {
        let stair = json!({"type":"straight","mark":"T-01","risers":18,
            "floorHeight":2880,"going":250,"width":900,"nosing":25,
            "treadThickness":40,"stringerThickness":50,"stringerDepth":280,
            "riserBoards":"none"});
        let dimensions = derive_stair(&stair).unwrap();
        let treads = straight_treads(&stair, &dimensions).unwrap();
        assert_eq!(treads.as_array().unwrap().len(), 17);
        assert_eq!(treads[0]["frontEdge"].as_array().unwrap().len(), 2);
        let data = json!({"stair":stair,"flight":dimensions["flights"][0],
            "side":1,"normal":{"x":0,"y":1},"entry":0,
            "endStation":4225,"support":0,"floorBoard":false});
        let beam = closed_stringer(&data).unwrap();
        assert!(beam["faces"].as_array().unwrap().len() >= 6);
        assert!(beam["volume"].as_f64().unwrap() > 0.0);
    }
}
