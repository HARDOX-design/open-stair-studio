use serde_json::{json, Value};
use std::collections::HashMap;

const EPS: f64 = 1e-6;
type Key = [i64; 3];

#[derive(Copy, Clone, Debug)]
struct Point(f64, f64, f64);

impl Point {
    fn read(value: &Value) -> Result<Self, String> {
        let n = |k: &str| {
            value[k]
                .as_f64()
                .ok_or_else(|| format!("Missing point coordinate {k}"))
        };
        Ok(Self(n("x")?, n("y")?, n("z")?))
    }
    fn value(self) -> Value {
        json!({"x":self.0,"y":self.1,"z":self.2})
    }
    fn key(self) -> Key {
        [self.0, self.1, self.2].map(|v| ((v / EPS + 0.5).floor()) as i64)
    }
    fn blend(self, b: Self, t: f64) -> Self {
        Self(
            self.0 + (b.0 - self.0) * t,
            self.1 + (b.1 - self.1) * t,
            self.2 + (b.2 - self.2) * t,
        )
    }
    fn at_z(self, z: f64) -> Self {
        Self(self.0, self.1, z)
    }
    fn plan_distance(self, b: Self) -> f64 {
        (self.0 - b.0).hypot(self.1 - b.1)
    }
    fn dot(self, b: Self) -> f64 {
        self.0 * b.0 + self.1 * b.1 + self.2 * b.2
    }
    fn cross(self, b: Self) -> Self {
        Self(
            self.1 * b.2 - self.2 * b.1,
            self.2 * b.0 - self.0 * b.2,
            self.0 * b.1 - self.1 * b.0,
        )
    }
}

fn extent(points: impl Iterator<Item = Point>, axis: Point) -> f64 {
    let (lo, hi) = points
        .map(|p| p.dot(axis))
        .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| {
            (lo.min(v), hi.max(v))
        });
    (hi - lo).max(0.0)
}

// Preserve every intersection with a face diagonal. CNC and BIM then share
// the same watertight tessellation, including narrow bearing faces at the toe.
fn horizontal_cut(
    polygons: Vec<Vec<Point>>,
    z: f64,
    below: bool,
) -> Result<Vec<Vec<Point>>, String> {
    let inside = |p: Point| {
        if below {
            p.2 <= z + EPS
        } else {
            p.2 >= z - EPS
        }
    };
    if polygons.iter().flatten().copied().all(inside) {
        return Ok(polygons);
    }
    let mut result = Vec::new();
    let mut boundary: Vec<(Point, Point)> = Vec::new();
    for polygon in polygons {
        let mut face = Vec::new();
        for (&a, &b) in polygon.iter().zip(polygon.iter().cycle().skip(1)) {
            if inside(a) {
                face.push(a);
            }
            let (da, db) = (a.2 - z, b.2 - z);
            if (da > EPS && db < -EPS) || (da < -EPS && db > EPS) {
                face.push(a.blend(b, da / (da - db)).at_z(z));
            }
        }
        if face.len() < 3 {
            continue;
        }
        for (&a, &b) in face.iter().zip(face.iter().cycle().skip(1)) {
            if (a.2 - z).abs() > EPS || (b.2 - z).abs() > EPS {
                continue;
            }
            if let Some(i) = boundary
                .iter()
                .position(|(p, q)| p.key() == a.key() && q.key() == b.key())
            {
                boundary.remove(i);
            } else {
                boundary.push((b, a));
            }
        }
        result.push(face);
    }
    while !boundary.is_empty() {
        let start = boundary[0].0.key();
        let mut cursor = start;
        let mut cap = Vec::new();
        loop {
            let i = boundary
                .iter()
                .position(|e| e.0.key() == cursor)
                .ok_or("Open stringer cut boundary")?;
            let (a, b) = boundary.remove(i);
            cap.push(a);
            cursor = b.key();
            if cursor == start {
                break;
            }
        }
        if cap.len() >= 3 {
            result.push(cap);
        }
    }
    Ok(result)
}

fn indices(value: &Value, count: usize) -> Result<Vec<usize>, String> {
    value
        .as_array()
        .ok_or("Missing stringer contour")?
        .iter()
        .map(|v| {
            v.as_u64()
                .and_then(|n| usize::try_from(n).ok())
                .filter(|&n| n < count)
                .ok_or_else(|| "Invalid stringer vertex index".into())
        })
        .collect()
}

pub fn stringer_ends(data: &Value) -> Result<Value, String> {
    let beam = &data["beam"];
    let stair = &data["stair"];
    let foot = data["foot"] == true;
    let head = data["head"] == true;
    let trim = data["trimHead"].as_bool().unwrap_or(head);
    let mut patch = json!({});
    if !foot && !head && !trim {
        return Ok(patch);
    }
    let original = beam["vertices"]
        .as_array()
        .ok_or("Missing stringer vertices")?
        .iter()
        .map(Point::read)
        .collect::<Result<Vec<_>, _>>()?;
    if original.len() < 4 {
        return Err("Missing stringer plan corners".into());
    }
    let (a, b, d) = (original[0], original[1], original[3]);
    let run = a.plan_distance(b);
    if run <= EPS {
        return Ok(patch);
    }
    let along = Point((b.0 - a.0) / run, (b.1 - a.1) / run, 0.0);
    let pitch = (b.2 - a.2) / run;
    let fixed = stair["type"] == "two_quarter_winder" && stair["twoQuarterLayout"] == "dimensioned";
    let extension = if foot && !fixed {
        super::number(stair, "stringerFootExtension")
    } else {
        0.0
    };
    let flush = trim && stair["stringerTopFinish"] == "floor-flush";
    let floor = super::number(stair, "floorHeight");
    let front_height = a.2 - pitch * extension;
    let mut issue = None;
    if foot && extension > 0.0 && front_height <= EPS {
        issue=Some("De gekozen voetuitloop bereikt de vloer met de bovenkant van de wang. Verkort de uitloop.");
    }
    if flush
        && original
            .iter()
            .filter(|p| p.plan_distance(b) < EPS)
            .all(|p| p.2 >= floor - EPS)
    {
        issue=Some("De vloerlijn laat geen hout over aan de loodrechte kop. Vergroot de wanghoogte of verklein het voorhout.");
    }
    let mut vertices = original.clone();
    let mut housing = indices(&beam["housingOutline"], vertices.len())?;
    let changed = issue.is_none()
        && (extension > EPS || (flush && original.iter().any(|p| p.2 > floor + EPS)));
    if changed {
        let shifted: Vec<_> = original
            .iter()
            .copied()
            .map(|p| {
                if extension > 0.0 && (p.plan_distance(a) < EPS || p.plan_distance(d) < EPS) {
                    Point(
                        p.0 - extension * along.0,
                        p.1 - extension * along.1,
                        if p.2 <= EPS {
                            0.0
                        } else {
                            p.2 - extension * pitch
                        },
                    )
                } else {
                    p
                }
            })
            .collect();
        let mut polygons = Vec::new();
        for face in beam["faces"].as_array().ok_or("Missing stringer faces")? {
            polygons.push(
                indices(face, shifted.len())?
                    .into_iter()
                    .map(|i| shifted[i])
                    .collect(),
            );
        }
        if extension != 0.0 {
            polygons = horizontal_cut(polygons, 0.0, false)?;
        }
        if flush {
            polygons = horizontal_cut(polygons, floor, true)?;
        }
        vertices.clear();
        let mut keys = HashMap::new();
        let mut index = |p: Point| {
            *keys.entry(p.key()).or_insert_with(|| {
                vertices.push(p);
                vertices.len() - 1
            })
        };
        let cap = |p: Point| if flush { p.at_z(p.2.min(floor)) } else { p };
        for &p in &shifted[..4] {
            index(cap(p));
        }
        let faces: Vec<Vec<usize>> = polygons
            .iter()
            .map(|f| f.iter().copied().map(&mut index).collect())
            .collect();
        housing = faces
            .iter()
            .find(|f| {
                f.iter().all(|&i| {
                    let p = vertices[i];
                    ((p.1 - a.1) * along.0 - (p.0 - a.0) * along.1).abs() < EPS
                })
            })
            .ok_or("Missing finished cheek face")?
            .clone();
        let direction = |name: &str, fallback: &str| {
            Point::read(
                beam.get(name)
                    .filter(|v| !v.is_null())
                    .unwrap_or(&beam["frame"][fallback]),
            )
        };
        let grain = direction("grainDirection", "axis")?;
        let down = direction("stockDepthDirection", "down")?;
        let stock_length = extent(vertices.iter().copied(), grain);
        let stock_width = extent(vertices.iter().copied(), down);
        let start = shifted[0].blend(shifted[3], 0.5);
        let end = shifted[1].blend(shifted[2], 0.5);
        let rail_end = if flush && end.2 > floor && start.2 < floor {
            start.blend(end, (floor - start.2) / (end.2 - start.2))
        } else {
            cap(end)
        };
        let framed = !beam["frame"].is_null();
        let mut outline = vertices
            .get(..4)
            .ok_or("Collapsed stringer corners")?
            .to_vec();
        if !framed && super::number(beam, "side") < 0.0 {
            outline.reverse();
        }
        let mut six_volume = 0.0;
        for face in &faces {
            for pair in face[1..].windows(2) {
                six_volume += vertices[face[0]].dot(vertices[pair[0]].cross(vertices[pair[1]]));
            }
        }
        patch = json!({"vertices":vertices.iter().map(|p|p.value()).collect::<Vec<_>>(),
            "meshFaces":polygons.iter().map(|f| f.iter().map(|p|p.value()).collect::<Vec<_>>()).collect::<Vec<_>>(),
            "faces":faces,"housingOutline":housing,"grainDirection":grain.value(),"topEdge":[cap(start).value(),rail_end.value()],
            "points":outline.iter().map(|p|json!({"x":p.0,"y":p.1})).collect::<Vec<_>>(),
            "length":if framed {super::number(beam,"length")+extension*1f64.hypot(pitch)} else {stock_length},
            "width":if framed {super::number(beam,"width")} else {stock_width},
            "stockLength":stock_length,"stockWidth":stock_width,"volume":six_volume/6e9,
            "blankVolume":stock_length*stock_width*super::number(beam,"thickness")/1e9});
    }
    let length_at = |z: f64| {
        extent(
            housing
                .iter()
                .map(|&i| vertices[i])
                .filter(|p| (p.2 - z).abs() < EPS),
            along,
        )
    };
    if changed || foot || head {
        patch["endTreatment"] = json!({});
    }
    if foot {
        let bearing = length_at(0.0);
        patch["endTreatment"]["foot"] = json!({"extensionMm":extension,"bearingLengthMm":bearing,"frontHeightMm":front_height,"fixedEnvelope":fixed});
        if issue.is_none() && extension > 0.0 && bearing < EPS {
            issue=Some("De gekozen voetuitloop laat geen vlakke zool op de vloer over. Vergroot de uitloop of de wanghoogte.");
        }
    }
    if head {
        patch["endTreatment"]["head"] = json!({"finish":stair["stringerTopFinish"].as_str().unwrap_or("plumb"),
            "levelMm":if flush {floor} else {b.2},"flatLengthMm":if flush {length_at(floor)} else {0.0}});
    }
    if (changed || foot || head) && issue.is_some() {
        patch["endTreatmentIssue"] = json!(issue);
    }
    Ok(patch)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn disabled_finishes_leave_even_a_legacy_blank_untouched() {
        assert_eq!(stringer_ends(&json!({})).unwrap(), json!({}));
    }

    #[test]
    fn sole_clip_joins_diagonal_intersections_on_mirrored_cheeks() {
        for side in [-1.0, 1.0] {
            let v = [
                Point(0.0, 0.0, -2.0),
                Point(10.0, 0.0, 2.0),
                Point(0.0, 0.0, 2.0),
                Point(0.0, 4.0 * side, -2.0),
                Point(10.0, 4.0 * side, 2.0),
                Point(0.0, 4.0 * side, 2.0),
            ];
            let faces = vec![
                vec![0, 1, 2],
                vec![3, 5, 4],
                vec![0, 3, 4],
                vec![0, 4, 1],
                vec![1, 4, 5, 2],
                vec![2, 5, 3, 0],
            ];
            let clipped = horizontal_cut(
                faces
                    .into_iter()
                    .map(|f| f.into_iter().map(|i| v[i]).collect())
                    .collect(),
                0.0,
                false,
            )
            .unwrap();
            let sole = clipped
                .iter()
                .find(|f| f.iter().all(|p| p.2 == 0.0))
                .unwrap();
            assert_eq!(sole.len(), 5);
            assert_eq!(extent(sole.iter().copied(), Point(1.0, 0.0, 0.0)), 5.0);
            let mut half_edges = HashMap::new();
            for f in &clipped {
                for (a, b) in f.iter().zip(f.iter().cycle().skip(1)) {
                    assert!(half_edges.insert((a.key(), b.key()), ()).is_none());
                }
            }
            assert!(half_edges
                .keys()
                .all(|(a, b)| half_edges.contains_key(&(*b, *a))));
        }
    }
}
