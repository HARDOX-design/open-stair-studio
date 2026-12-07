//! Profile a tread or stringer using the compiled, compensated path in G54.
use serde_json::Value;
use std::fmt::Write;

pub fn profile_nc(data: &Value) -> Result<Value, String> {
    let list = |key: &str| -> Result<Vec<&str>, String> {
        data[key]
            .as_array()
            .ok_or_else(|| format!("Missing {key}"))?
            .iter()
            .map(|v| v.as_str().ok_or_else(|| format!("Invalid {key}")))
            .collect()
    };
    let field = |key: &str| data[key].as_str().ok_or_else(|| format!("Missing {key}"));
    let points = list("xy")?;
    let first = points.first().ok_or("Missing profile path")?;
    let levels = list("levels")?;
    let safe = field("safeZ")?;
    let cut = field("cutFeed")?;
    let plunge = field("plungeFeed")?;
    let mut program = String::new();
    for line in list("header")? {
        writeln!(program, "{line}").unwrap();
    }
    let mut blocks = String::new();
    for (i, p) in points.iter().skip(1).enumerate() {
        if i == 0 {
            writeln!(blocks, "G1 {p} F{cut}").unwrap();
        } else {
            writeln!(blocks, "G1 {p}").unwrap();
        }
    }
    let reuse =
        data["allowSubroutine"] == true && points.len().saturating_mul(levels.len()) > 100000;
    if reuse {
        writeln!(program, "o1000 sub\n{blocks}o1000 endsub").unwrap();
    }
    writeln!(
        program,
        "G21 G17 G90 G94 G97 G40 G49 G80 G61 G54\nG0 Z{safe}\nM3 S{}",
        field("spindleSpeed")?
    )
    .unwrap();
    for line in list("preparation")? {
        writeln!(program, "{line}").unwrap();
    }
    writeln!(program, "G0 {first}").unwrap();
    for z in levels {
        writeln!(program, "G1 Z{z} F{plunge}").unwrap();
        program.push_str(if reuse { "o1000 call\n" } else { &blocks });
    }
    writeln!(program, "G0 Z{safe}\nM5\nM2").unwrap();
    Ok(Value::String(program))
}
