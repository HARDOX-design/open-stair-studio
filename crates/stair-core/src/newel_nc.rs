use serde_json::{json, Value};
use std::fmt::Write as _;

const EPS: f64 = 1e-7;

fn measure(input: &Value, key: &str) -> Result<f64, String> {
    input[key]
        .as_f64()
        .ok_or_else(|| format!("Missing CNC dimension {key}"))
}

struct Strip {
    from: f64,
    to: f64,
    start: f64,
    end: f64,
}

fn lanes(strips: &[Strip], depth: f64, radius: f64, width: f64) -> Vec<Value> {
    let mut spans: Vec<(f64, f64)> = Vec::new();
    for s in strips {
        if s.start.max(s.end) + EPS < depth {
            continue;
        }
        let (mut left, mut right) = (s.from, s.to);
        if s.start.min(s.end) + EPS < depth {
            let at = s.from + (s.to - s.from) * (depth - s.start) / (s.end - s.start);
            if s.start < s.end {
                left = at;
            } else {
                right = at;
            }
        }
        if right - left < EPS {
            continue;
        }
        if let Some(last) = spans.last_mut().filter(|last| left <= last.1 + EPS) {
            last.1 = right;
        } else {
            spans.push((left, right));
        }
    }
    spans
        .into_iter()
        .filter_map(|(a, b)| {
            let from = if a < EPS { -radius } else { a + radius };
            let to = if b > width - EPS {
                width + radius
            } else {
                b - radius
            };
            (from <= to + EPS).then(|| json!({"from":from,"to":to}))
        })
        .collect()
}

fn plan(data: &Value) -> Result<Value, String> {
    let pocket = &data["pocket"];
    let strips = pocket["strips"]
        .as_array()
        .ok_or("Missing pocket strips")?
        .iter()
        .map(|s| {
            Ok(Strip {
                from: measure(s, "from")?,
                to: measure(s, "to")?,
                start: measure(s, "startDepth")?,
                end: measure(s, "endDepth")?,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
    let cam = &data["cam"];
    let diameter = measure(cam, "toolDiameter")?;
    let down = measure(cam, "stepDown")?;
    let across = diameter * measure(cam, "stepoverPercent")? / 100.;
    if !(diameter > 0. && down > 0. && across > 0.) {
        return Err("Invalid cutter step".into());
    }
    let radius = diameter / 2.;
    let first = measure(pocket, "lower")? + radius;
    let last = measure(pocket, "upper")? - radius;
    if first > last + EPS {
        return Ok(Value::Null);
    }
    let limit = measure(data, "workingDepth")?;
    let width = measure(data, "width")?;
    let tapered = strips.iter().any(|s| (s.start - s.end).abs() > EPS);
    let step = if tapered { down.min(0.5) } else { down };
    let mut stops = strips
        .iter()
        .flat_map(|s| [s.start.min(limit), s.end.min(limit)])
        .filter(|d| *d > EPS)
        .collect::<Vec<_>>();
    stops.sort_by(f64::total_cmp);
    stops.dedup();
    let mut levels = Vec::new();
    let mut previous = 0.;
    for stop in stops {
        let n = ((stop - previous) / step).ceil() as usize;
        for i in 1..=n {
            let depth = previous + (stop - previous) * i as f64 / n as f64;
            let paths = lanes(&strips, depth, radius, width);
            if !paths.is_empty() {
                levels.push(json!({"depth":depth,"lanes":paths}));
            }
        }
        previous = stop;
    }
    if levels.is_empty() {
        return Ok(Value::Null);
    }
    let intervals = ((last - first).max(0.) / across).ceil() as usize;
    let rows = (0..=intervals)
        .map(|i| {
            if intervals == 0 {
                first
            } else {
                first + (last - first) * i as f64 / intervals as f64
            }
        })
        .collect::<Vec<_>>();
    Ok(json!({"levels":levels,"xRows":rows,"tapered":tapered}))
}

// Words arrive already rounded by the established four-decimal LinuxCNC
// formatter. Each open lane starts with its own retract and plunge.
fn motions(data: &Value) -> Result<Value, String> {
    let text = |v: &Value, key: &str| {
        v[key]
            .as_str()
            .map(str::to_owned)
            .ok_or_else(|| format!("Missing NC word {key}"))
    };
    let safe = text(data, "safeZ")?;
    let feed = text(data, "cutFeed")?;
    let plunge = text(data, "plungeFeed")?;
    let rows = data["rows"]
        .as_array()
        .ok_or("Missing NC rows")?
        .iter()
        .map(|v| v.as_str().ok_or("Invalid NC row"))
        .collect::<Result<Vec<_>, _>>()?;
    let first = rows.first().ok_or("Empty NC rows")?;
    let last = rows.last().unwrap();
    let mut program = String::new();
    for level in data["levels"].as_array().ok_or("Missing NC levels")? {
        let depth = text(level, "depth")?;
        for lane in level["lanes"].as_array().ok_or("Missing NC lanes")? {
            let from = text(lane, "from")?;
            let to = text(lane, "to")?;
            writeln!(
                program,
                "G0 Z{safe}\nG0 X{first} Y{from}\nG1 Z-{depth} F{plunge}"
            )
            .unwrap();
            for (i, x) in rows.iter().enumerate() {
                if i > 0 {
                    writeln!(program, "G1 X{x} F{feed}").unwrap();
                }
                let y = if i % 2 == 1 { &from } else { &to };
                writeln!(program, "G1 Y{y} F{feed}").unwrap();
            }
            let y = if rows.len() % 2 == 1 { &from } else { &to };
            writeln!(program, "G1 X{first}\nG1 Y{y}\nG1 X{last}").unwrap();
        }
    }
    program.pop();
    Ok(Value::String(program))
}

pub fn newel_nc(data: &Value) -> Result<Value, String> {
    match data["kind"].as_str() {
        Some("faceSetups" | "stockFaces" | "rectStock" | "profileBounds" | "layerFrame" | "riserFrame" | "aaCandidates" | "grooveSetups" | "aaSides" | "placeTread" | "placePoints" | "riserSpecs") => super::cnc_fixture::fixture(data),
        Some("aaOperation") => super::aa_post_nc::aa_post_nc(data),
        Some("plan") => plan(data),
        Some("motions") => motions(data),
        _ => Err("Unknown newel NC operation".into()),
    }
}
