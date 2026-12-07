use serde_json::{json, Value};

type Point = (f64, f64);

fn number(value: &Value, key: &str) -> Result<f64, String> {
    value[key]
        .as_f64()
        .ok_or_else(|| format!("Missing post coordinate {key}"))
}

fn point(value: &Value) -> Result<Point, String> {
    Ok((number(value, "x")?, number(value, "y")?))
}

fn xy(p: Point) -> Value {
    json!({"x":p.0,"y":p.1})
}

fn loop_area(points: &[Point]) -> f64 {
    points
        .iter()
        .zip(points.iter().cycle().skip(1))
        .fold(0., |sum, (a, b)| sum + a.0 * b.1 - a.1 * b.0)
        / 2.
}

fn clip_plane(points: &[Point], at: Point, forward: Point, sign: f64) -> Vec<Value> {
    let distance = |p: Point| sign * ((p.0 - at.0) * forward.0 + (p.1 - at.1) * forward.1);
    let mut result = Vec::new();
    for (&a, &b) in points.iter().zip(points.iter().cycle().skip(1)) {
        let da = distance(a);
        let db = distance(b);
        if da >= 0. {
            result.push(xy(a));
        }
        if (da < 0.) != (db < 0.) {
            let t = da / (da - db);
            result.push(xy((a.0 + t * (b.0 - a.0), a.1 + t * (b.1 - a.1))));
        }
    }
    result
}

fn house_contours(data: &Value) -> Result<Value, String> {
    let rings = data["rings"].as_array().ok_or("Missing housing rings")?;
    let surveyed = data["surveyed"].as_bool().ok_or("Missing housing type")?;
    let mut profiles = Vec::new();
    for ring in rings {
        let ring = ring.as_array().ok_or("Invalid housing ring")?;
        if ring.len() < 4 || ring.first() != ring.last() {
            return Err("Expected closed housing ring".into());
        }
        let mut points = Vec::with_capacity(ring.len() - 1);
        for p in &ring[..ring.len() - 1] {
            points.push((
                p[0].as_f64().ok_or("Missing housing X")?,
                p[1].as_f64().ok_or("Missing housing Y")?,
            ));
        }
        if surveyed {
            if loop_area(&points).abs() > 0.01 {
                profiles.push(points.into_iter().map(xy).collect::<Vec<_>>());
            }
        } else {
            let mut contour = Vec::new();
            for (i, &b) in points.iter().enumerate() {
                let a = points[(i + points.len() - 1) % points.len()];
                let c = points[(i + 1) % points.len()];
                let before = (b.0 - a.0, b.1 - a.1);
                let after = (c.0 - b.0, c.1 - b.1);
                if (before.0 * after.1 - before.1 * after.0).abs()
                    > 1e-6 * (before.0.hypot(before.1) + after.0.hypot(after.1))
                {
                    contour.push(xy(b));
                }
            }
            profiles.push(contour);
        }
    }
    Ok(json!(profiles))
}

pub fn post_contours(data: &Value) -> Result<Value, String> {
    match data["kind"].as_str() {
        Some("rectangle") => {
            let (x0, y0, x1, y1) = (
                number(data, "xMin")?,
                number(data, "yMin")?,
                number(data, "xMax")?,
                number(data, "yMax")?,
            );
            Ok(json!([(x0, y0), (x1, y0), (x1, y1), (x0, y1)].map(xy)))
        }
        Some("houses") => house_contours(data),
        Some("stock" | "plane") => {
            let mut points = data["points"]
                .as_array()
                .ok_or("Missing post contour")?
                .iter()
                .map(point)
                .collect::<Result<Vec<_>, _>>()?;
            if data["kind"] == "plane" {
                let plane = &data["plane"];
                return Ok(json!(clip_plane(
                    &points,
                    point(&plane["at"])?,
                    point(&plane["forward"])?,
                    number(data, "sign")?
                )));
            }
            if points.len() < 3 {
                return Err("Expected a complete post contour".into());
            }
            let x_min = points.iter().map(|p| p.0).fold(f64::INFINITY, f64::min);
            let x_max = points.iter().map(|p| p.0).fold(f64::NEG_INFINITY, f64::max);
            let y_min = points.iter().map(|p| p.1).fold(f64::INFINITY, f64::min);
            let y_max = points.iter().map(|p| p.1).fold(f64::NEG_INFINITY, f64::max);
            if loop_area(&points) <= 0. {
                points.reverse();
            }
            let (width, length, height) = (
                x_max - x_min,
                y_max - y_min,
                number(data, "upperZ")? - number(data, "lowerZ")?,
            );
            Ok(
                json!({"points":points.into_iter().map(xy).collect::<Vec<_>>(),"xMin":x_min,"xMax":x_max,"yMin":y_min,"yMax":y_max,"width":width,"length":length,"height":height,"blankVolume":length*width*height/1e9}),
            )
        }
        _ => Err("Unknown post contour operation".into()),
    }
}
