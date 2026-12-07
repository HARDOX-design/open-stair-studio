use serde_json::Value;
use std::fmt::Write as _;

pub fn machining_program(data: &Value) -> Result<Value, String> {
    let list = |v: &Value, key: &str| -> Result<Vec<String>, String> {
        v[key]
            .as_array()
            .ok_or_else(|| format!("Missing {key}"))?
            .iter()
            .map(|s| {
                s.as_str()
                    .map(str::to_owned)
                    .ok_or_else(|| format!("Invalid {key}"))
            })
            .collect()
    };
    let field = |key: &str| data[key].as_str().ok_or_else(|| format!("Missing {key}"));
    let safe = field("safe")?;
    let cut_feed = field("cutFeed")?;
    let plunge = field("plungeFeed")?;
    let mut result = String::new();
    for line in list(data, "header")? {
        writeln!(result, "{line}").unwrap();
    }
    if data["mode"] == "variableDepth" {
        for op in data["operations"].as_array().ok_or("Missing V windows")? {
            let path = op["path"].as_array().ok_or("Missing V path")?;
            let start = path.first().ok_or("Empty V path")?;
            let passes = data["passes"].as_u64().ok_or("Missing V passes")?;
            let depth = data["depth"].as_f64().ok_or("Missing V depth")?;
            let coord = |p: &Value, k: &str| p[k].as_f64().ok_or("Invalid V coordinate");
            writeln!(
                result,
                "(V window {})",
                op["id"].as_str().ok_or("Missing V window id")?
            )
            .unwrap();
            for pass in 1..=passes {
                let lift = depth * (1.0 - pass as f64 / passes as f64);
                writeln!(
                    result,
                    "G0 Z{safe}\nG0 X{} Y{}\nG1 Z{} F{plunge}",
                    nc_four(coord(start, "x")?),
                    nc_four(coord(start, "y")?),
                    nc_four(coord(start, "z")? + lift)
                )
                .unwrap();
                for (i, p) in path[1..].iter().enumerate() {
                    write!(
                        result,
                        "G1 X{} Y{} Z{}",
                        nc_four(coord(p, "x")?),
                        nc_four(coord(p, "y")?),
                        nc_four(coord(p, "z")? + lift)
                    )
                    .unwrap();
                    if i == 0 {
                        write!(result, " F{cut_feed}").unwrap();
                    }
                    result.push('\n');
                }
            }
        }
        writeln!(result, "G0 Z{safe}\nM5\nM2").unwrap();
        return Ok(Value::String(result));
    }
    let blocks = data["blocks"]
        .as_array()
        .ok_or("Missing machining blocks")?;
    let reuse = data["subroutines"] == true;
    let mut cuts = Vec::with_capacity(blocks.len());
    for (i, b) in blocks.iter().enumerate() {
        let mut lines = String::new();
        for (k, m) in list(b, "moves")?.iter().enumerate() {
            if k == 0 {
                writeln!(lines, "G1 {m} F{cut_feed}").unwrap();
            } else {
                writeln!(lines, "G1 {m}").unwrap();
            }
        }
        if reuse {
            let id = 1000 + i;
            writeln!(result, "o{id} sub\n{lines}o{id} endsub").unwrap();
        }
        cuts.push(lines);
    }
    writeln!(
        result,
        "G21 G17 G90 G94 G97 G40 G49 G80 G61 G54\nG0 Z{safe}\nM3 S{}",
        field("spindle")?
    )
    .unwrap();
    for (i, b) in blocks.iter().enumerate() {
        if let Some(c) = b["caption"].as_str().filter(|s| !s.is_empty()) {
            writeln!(result, "{c}").unwrap();
        }
        let start = b["start"].as_str().ok_or("Missing tool entry")?;
        for z in list(b, "levels")? {
            writeln!(result, "G0 Z{safe}\nG0 {start}\nG1 Z{z} F{plunge}").unwrap();
            if reuse {
                writeln!(result, "o{} call", 1000 + i).unwrap();
            } else {
                result.push_str(&cuts[i]);
            }
        }
    }
    writeln!(result, "G0 Z{safe}\nM5\nM2").unwrap();
    Ok(Value::String(result))
}

// Match Number(value.toFixed(4)) on the validated machine coordinate range.
// Exact half-way values have an odd numerator when expressed in 32nds of a mm.
pub(crate) fn nc_four(v: f64) -> String {
    let n = v.abs() * 32.0;
    let rounded = if n.fract() == 0.0 && (n as u64) % 2 == 1 {
        format!("{:.4}", (v * 10000.0).round() / 10000.0)
    } else {
        format!("{v:.4}")
    };
    let compact = rounded.trim_end_matches('0').trim_end_matches('.');
    if compact == "-0" {
        "0".into()
    } else {
        compact.into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn v_cutter_precision_preserves_shop_rounding() {
        for (value, expected) in [
            (0.03125, "0.0313"),
            (-0.03125, "-0.0313"),
            (-0.00004, "0"),
            (10.0, "10"),
        ] {
            assert_eq!(nc_four(value), expected);
        }
    }
}
