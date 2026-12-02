use std::io::{self, Read};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;
    let stairs: Vec<serde_json::Value> = serde_json::from_str(&input)?;
    let estimate = std::env::args().any(|arg| arg == "--estimate");
    let escape = std::env::args().any(|arg| arg == "--escape");
    let going_band = std::env::args().any(|arg| arg == "--going-band");
    let support_detail = std::env::args().any(|arg| arg == "--support-detail");
    let resistance = std::env::args().any(|arg| arg == "--resistance");
    let treads = std::env::args().any(|arg| arg == "--straight-treads");
    let landings = std::env::args().any(|arg| arg == "--standard-landings");
    let stringers = std::env::args().any(|arg| arg == "--closed-stringer");
    let cut_stringers = std::env::args().any(|arg| arg == "--cut-stringer");
    let winder_beams = std::env::args().any(|arg| arg == "--winder-beam");
    let winder_boards = std::env::args().any(|arg| arg == "--winder-board");
    let winder_mitres = std::env::args().any(|arg| arg == "--winder-mitre");
    let winder_rail_cuts = std::env::args().any(|arg| arg == "--winder-rail-cut");
    let results: Vec<serde_json::Value> = stairs
        .iter()
        .map(|stair| {
            if estimate {
                return Ok(stair_core::calculate_estimate(
                    &stair["geometry"],
                    &stair["estimate"],
                    stair["cncAllowance"].as_f64().unwrap_or(0.0),
                ));
            }
            if escape {
                return Ok(stair_core::check_escape_capacity(
                    &stair["input"],
                    &stair["model"],
                    &stair["geometry"],
                ));
            }
            if going_band {
                return Ok(serde_json::json!(stair_core::going_band_width(
                    &stair["front"],
                    &stair["normal"],
                    &stair["contour"],
                    stair["minimum"].as_f64().unwrap_or(0.0)
                )));
            }
            if support_detail {
                return Ok(stair_core::check_support_detail(
                    &stair["input"],
                    &stair["reactionKn"],
                    &stair["tread"],
                ));
            }
            if resistance {
                return Ok(stair_core::resistance_rows(
                    &stair["input"],
                    &stair["tread"],
                ));
            }
            if treads {
                return stair_core::straight_treads(&stair["stair"], &stair["dimensions"]);
            }
            if landings {
                return stair_core::standard_landings(&stair["stair"], &stair["dimensions"]);
            }
            if stringers {
                return stair_core::closed_stringer(stair);
            }
            if cut_stringers {
                return stair_core::cut_stringer_blank(stair);
            }
            if winder_beams {
                return stair_core::winder_beam(stair);
            }
            if winder_boards {
                return stair_core::winder_board(stair);
            }
            if winder_mitres {
                return stair_core::winder_mitre(stair);
            }
            if winder_rail_cuts {
                return stair_core::winder_rail_cut(stair);
            }
            if matches!(
                stair["type"].as_str(),
                Some("quarter_winder" | "half_winder" | "two_quarter_winder")
            ) {
                stair_core::derive_winder_base(stair)
            } else {
                stair_core::derive_stair(stair)
            }
        })
        .collect::<Result<_, _>>()?;
    println!("{}", serde_json::to_string(&results)?);
    Ok(())
}
