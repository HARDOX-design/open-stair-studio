use clipper2_rust::*;
use serde_json::{json, Value};

fn array(value: &Value) -> Result<&Vec<Value>, String> {
    value
        .as_array()
        .ok_or_else(|| "Invalid polygon array".into())
}

fn coordinate(value: &Value, scale: f64) -> Result<i64, String> {
    let v = value.as_f64().ok_or("Invalid polygon coordinate")? * scale;
    if v.abs() > 1e15 {
        return Err("Polygon exceeds integer working range".into());
    }
    Ok(v.round() as i64)
}

fn integer_paths(value: &Value) -> Result<Paths64, String> {
    array(value)?
        .iter()
        .map(|ring| {
            array(ring)?
                .iter()
                .map(|p| {
                    Ok(Point64::new(
                        coordinate(&p["X"], 1.)?,
                        coordinate(&p["Y"], 1.)?,
                    ))
                })
                .collect()
        })
        .collect()
}

fn operation(name: &Value) -> Result<ClipType, String> {
    match name.as_str() {
        Some("intersection") => Ok(ClipType::Intersection),
        Some("union") => Ok(ClipType::Union),
        Some("difference") => Ok(ClipType::Difference),
        Some("xor") => Ok(ClipType::Xor),
        _ => Err("Invalid boolean operation".into()),
    }
}

// Ring positions, rather than input winding, specify holes in GeoJSON.
const PLAN_SCALE: f64 = 1e8;
fn plan_paths(multi: &Value) -> Result<Paths64, String> {
    let mut paths = Vec::new();
    for polygon in array(multi)? {
        for (i, ring) in array(polygon)?.iter().enumerate() {
            let mut path = array(ring)?
                .iter()
                .map(|p| {
                    Ok(Point64::new(
                        coordinate(&p[0], PLAN_SCALE)?,
                        coordinate(&p[1], PLAN_SCALE)?,
                    ))
                })
                .collect::<Result<Path64, String>>()?;
            if (area(&path) < 0.) != (i > 0) {
                path.reverse();
            }
            paths.push(path);
        }
    }
    Ok(paths)
}

type Xy = [f64; 2];

struct SourceEdges {
    edges: Vec<(Xy, Xy)>,
    stations: [Vec<f64>; 2],
}

fn station(stations: &[f64], value: f64) -> Option<f64> {
    let pos = stations.partition_point(|&v| v < value);
    [pos.checked_sub(1), Some(pos)]
        .into_iter()
        .flatten()
        .filter_map(|i| stations.get(i).copied())
        .find(|&v| {
            value == v
                || (v.abs() < f64::EPSILON && value.abs() < f64::EPSILON)
                || (value - v).powi(2) < f64::EPSILON.powi(2) * value * v
        })
}

impl SourceEdges {
    fn new(groups: &[Value]) -> Result<Self, String> {
        let mut edges = Vec::new();
        let mut stations = [vec![0.], vec![0.]];
        for group in groups {
            for polygon in array(group)? {
                for ring in array(polygon)? {
                    let mut points = array(ring)?
                        .iter()
                        .map(|p| {
                            Ok([
                                p[0].as_f64().ok_or("Invalid x")?,
                                p[1].as_f64().ok_or("Invalid y")?,
                            ])
                        })
                        .collect::<Result<Vec<_>, String>>()?;
                    for p in &mut points {
                        for i in 0..2 {
                            if let Some(v) = station(&stations[i], p[i]) {
                                p[i] = v;
                            } else {
                                let pos = stations[i].partition_point(|&v| v < p[i]);
                                stations[i].insert(pos, p[i]);
                            }
                        }
                    }
                    for (&a, &b) in points.iter().zip(points.iter().cycle().skip(1)) {
                        if a != b {
                            edges.push((a, b));
                        }
                    }
                }
            }
        }
        Ok(Self { edges, stations })
    }

    // Clipping determines connectivity on the grid. Restore original vertices
    // and analytical intersections for the next machining operation so rounding
    // a shared station on successive cuts cannot produce a spurious short edge.
    fn restore(&self, p: Xy) -> Xy {
        let tolerance = 3. / PLAN_SCALE;
        let distance = |q: Xy| (q[0] - p[0]).hypot(q[1] - p[1]);
        let mut vertex = None;
        let mut nearest = tolerance;
        let mut candidates = Vec::new();
        for &(a, b) in &self.edges {
            let d = distance(a);
            if d < nearest {
                nearest = d;
                vertex = Some(a);
            }
            if p[0] < a[0].min(b[0]) - tolerance
                || p[0] > a[0].max(b[0]) + tolerance
                || p[1] < a[1].min(b[1]) - tolerance
                || p[1] > a[1].max(b[1]) + tolerance
            {
                continue;
            }
            let dx = b[0] - a[0];
            let dy = b[1] - a[1];
            if ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx).abs() <= tolerance * dx.hypot(dy) {
                candidates.push(if a < b { (a, b) } else { (b, a) });
            }
        }
        if let Some(q) = vertex {
            return q;
        }
        let mut best = p;
        for (i, &(a, b)) in candidates.iter().enumerate() {
            for &(c, d) in &candidates[i + 1..] {
                let (ux, uy) = (b[0] - a[0], b[1] - a[1]);
                let (vx, vy) = (d[0] - c[0], d[1] - c[1]);
                let det = ux * vy - uy * vx;
                if det == 0. {
                    continue;
                }
                let (x, y) = (c[0] - a[0], c[1] - a[1]);
                let t = (x * vy - y * vx) / det;
                let s = (x * uy - y * ux) / det;
                let q = if ux == 0. {
                    [a[0], c[1] + vy / vx * (a[0] - c[0])]
                } else if vx == 0. {
                    [c[0], a[1] + uy / ux * (c[0] - a[0])]
                } else if uy == 0. {
                    [c[0] + vx / vy * (a[1] - c[1]), a[1]]
                } else if vy == 0. {
                    [a[0] + ux / uy * (c[1] - a[1]), c[1]]
                } else {
                    [
                        ((a[0] + t * ux) + (c[0] + s * vx)) / 2.,
                        ((a[1] + t * uy) + (c[1] + s * vy)) / 2.,
                    ]
                };
                let dist = distance(q);
                if dist < nearest {
                    best = q;
                    nearest = dist;
                }
            }
        }
        std::array::from_fn(|i| station(&self.stations[i], best[i]).unwrap_or(best[i]))
    }
}

fn closed_ring(path: &Path64, edges: &SourceEdges) -> Vec<Xy> {
    let mut points = path
        .iter()
        .map(|p| edges.restore([p.x as f64 / PLAN_SCALE, p.y as f64 / PLAN_SCALE]))
        .collect::<Vec<_>>();
    points.dedup();
    if points.len() > 1 && points.first() == points.last() {
        points.pop();
    }
    if points.len() > 2 {
        let n = points.len();
        points = (0..n)
            .filter_map(|i| {
                let a = points[(i + n - 1) % n];
                let b = points[i];
                let c = points[(i + 1) % n];
                let cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
                (cross != 0.).then_some(b)
            })
            .collect();
    }
    if let Some((i, _)) = points
        .iter()
        .enumerate()
        .min_by(|(_, a), (_, b)| a.partial_cmp(b).unwrap())
    {
        points.rotate_left(i);
        points.push(points[0]);
    }
    points
}

fn plan_boolean(input: &Value) -> Result<Value, String> {
    let groups = array(&input["groups"])?;
    let source = SourceEdges::new(groups)?;
    let mut inputs = groups.iter();
    let mut subject = plan_paths(inputs.next().ok_or("Missing polygon operand")?)?;
    let op = operation(&input["op"])?;
    for group in inputs {
        subject = boolean_op_64(op, FillRule::NonZero, &subject, &plan_paths(group)?);
    }
    let mut tree = PolyTree64::new();
    boolean_op_tree_64(
        ClipType::Union,
        FillRule::NonZero,
        &subject,
        &vec![],
        &mut tree,
    );
    let mut polygons = Vec::new();
    for (i, outer) in tree.nodes.iter().enumerate().skip(1) {
        if tree.is_hole(i) {
            continue;
        }
        let mut rings = vec![closed_ring(outer.polygon(), &source)];
        rings.extend(
            outer
                .children()
                .iter()
                .map(|&j| closed_ring(tree.nodes[j].polygon(), &source)),
        );
        polygons.push(rings);
    }
    polygons.sort_by(|a, b| a.partial_cmp(b).unwrap());
    Ok(json!(polygons))
}

pub fn contour_boolean(input: &Value) -> Result<Value, String> {
    if input["groups"].is_array() {
        return plan_boolean(input);
    }
    let paths = integer_paths(&input["paths"])?;
    if input["evenOddTree"] == true {
        let tree = solidmesh_clipper::clipper_statics::execute_tree(
            ClipType::Intersection,
            &paths,
            &integer_paths(&input["other"])?,
            FillRule::EvenOdd,
        )
        .map_err(|e| e.to_string())?;
        let ring = |p: &Path64| {
            trim_collinear_64(p, false)
                .iter()
                .map(|p| json!({"X":p.x,"Y":p.y}))
                .collect::<Vec<_>>()
        };
        let mut polygons = Vec::new();
        for (i, node) in tree.nodes.iter().enumerate().skip(1) {
            if tree.is_hole(i) {
                continue;
            }
            polygons.push(json!({"outer":ring(node.polygon()),
                "holes":node.children().iter().map(|&j|ring(tree.nodes[j].polygon())).collect::<Vec<_>>() }));
        }
        return Ok(json!(polygons));
    }
    let result = if let Some(delta) = input["delta"].as_f64() {
        let round = input["round"] == true;
        let paths = if round {
            paths
                .iter()
                .map(|path| {
                    let mut clean = solidmesh_clipper::clean_polygon(path, 20.);
                    if !solidmesh_clipper::orientation(&clean) {
                        clean.reverse();
                    }
                    clean
                })
                .collect()
        } else {
            paths
        };
        solidmesh_clipper::clipper_statics::offset_closed_polygons(
            &paths,
            delta,
            if round {
                JoinType::Round
            } else {
                JoinType::Miter
            },
            2.,
            if round { 50. } else { 0.25 },
        )
    } else {
        solidmesh_clipper::clipper_statics::execute(
            operation(&input["op"])?,
            &paths,
            &integer_paths(&input["other"])?,
            FillRule::NonZero,
        )
    }
    .map_err(|e| e.to_string())?;
    Ok(json!(result
        .iter()
        .map(|path| path
            .iter()
            .map(|p| json!({"X":p.x,"Y":p.y}))
            .collect::<Vec<_>>())
        .collect::<Vec<_>>()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rectangle(x: i32, y: i32, right: i32, top: i32) -> Value {
        json!([[x, y], [right, y], [right, top], [x, top], [x, y]])
    }

    #[test]
    fn reattaches_holes_and_emits_nested_islands() {
        let outer = rectangle(0, 0, 10, 10);
        let hole = rectangle(1, 1, 9, 9);
        let island = rectangle(3, 3, 7, 7);
        let result =
            contour_boolean(&json!({"op":"union","groups":[[[outer,hole],[island]]]})).unwrap();
        let polygons = result.as_array().unwrap();
        assert_eq!(polygons.len(), 2);
        assert_eq!(polygons[0].as_array().unwrap().len(), 2);
        assert_eq!(polygons[1].as_array().unwrap().len(), 1);
        assert_eq!(polygons[0][0][0], polygons[0][0][4]);
    }

    #[test]
    fn intersection_of_edge_touching_rectangles_has_no_area() {
        let a = rectangle(-5, 0, 0, 5);
        let b = rectangle(0, 0, 5, 5);
        let result = contour_boolean(&json!({"op":"intersection","groups":[[[a]],[[b]]]})).unwrap();
        assert_eq!(result, json!([]));
    }
}
