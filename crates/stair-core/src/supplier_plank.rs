use super::{number, point};
use serde_json::{json, Value};

type P = [f64; 3];
type Station = [f64; 2];
fn xyz(v: &Value) -> P {
    [number(v, "x"), number(v, "y"), number(v, "z")]
}
fn object(p: P) -> Value {
    json!({"x":p[0],"y":p[1],"z":p[2]})
}
fn delta(a: P, b: P) -> P {
    std::array::from_fn(|i| a[i] - b[i])
}
fn dot(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn unit(v: P) -> P {
    let n = v[0].hypot(v[1]).hypot(v[2]);
    v.map(|x| x / n)
}
fn range(vertices: &[P], axis: P) -> f64 {
    let (a, b) = vertices
        .iter()
        .map(|p| dot(*p, axis))
        .fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), v| {
            (a.min(v), b.max(v))
        });
    b - a
}
struct Shell {
    vertices: Vec<P>,
    faces: Vec<Vec<usize>>,
}
impl Shell {
    fn index(&mut self, p: P) -> usize {
        if let Some(i) = self
            .vertices
            .iter()
            .position(|q| (0..3).all(|k| (p[k] * 1e7).round() == (q[k] * 1e7).round()))
        {
            return i;
        }
        self.vertices.push(p);
        self.vertices.len() - 1
    }
    fn boundary(&mut self, face: Vec<usize>) {
        let key = |a: &[usize]| {
            let mut b = a.to_vec();
            b.sort_unstable();
            b
        };
        let candidate = key(&face);
        if let Some(i) = self.faces.iter().position(|f| key(f) == candidate) {
            self.faces.remove(i);
        } else {
            self.faces.push(face);
        }
    }
    fn layer(
        &mut self,
        section: &[Station],
        from: f64,
        to: f64,
        world: &impl Fn(Station, f64) -> P,
    ) {
        let first = section
            .iter()
            .map(|&p| self.index(world(p, from)))
            .collect::<Vec<_>>();
        let last = section
            .iter()
            .map(|&p| self.index(world(p, to)))
            .collect::<Vec<_>>();
        self.boundary(first.iter().rev().copied().collect());
        self.boundary(last.clone());
        for i in 0..first.len() {
            let j = (i + 1) % first.len();
            self.boundary(vec![first[i], first[j], last[j], last[i]]);
        }
    }
}

pub fn plank(v: &Value) -> Result<Value, String> {
    let stations =
        |key| serde_json::from_value::<Vec<Station>>(v[key].clone()).map_err(|e| e.to_string());
    let upper = stations("upper")?;
    let lower = stations("lower")?;
    if upper.len() < 2 || lower.len() < 2 {
        return Err("Missing supplier stringer stations".into());
    }
    let origin = xyz(&v["origin"]);
    let along_s = delta(xyz(&v["along"]), origin);
    let across = delta(xyz(&v["across"]), origin);
    let world = |p: Station, d: f64| {
        [
            origin[0] + p[0] * along_s[0] + d * across[0],
            origin[1] + p[0] * along_s[1] + d * across[1],
            p[1],
        ]
    };
    let tail = v["reverse"] == true;
    let t = number(v, "thickness");
    let rebate = number(v, "rebate");
    let along = unit(if tail { along_s.map(|n| -n) } else { along_s });
    let normal = across.map(|n| -n);
    let end_index = upper.len() - 1;
    let start = world(upper[if tail { end_index } else { 0 }], 0.0);
    let end = world(upper[if tail { 0 } else { end_index }], 0.0);
    let grain = unit(delta(end, start));
    let down = [
        along[0] * grain[2],
        along[1] * grain[2],
        -grain[0].hypot(grain[1]),
    ];
    let last = upper[end_index];
    let last_lower = lower[lower.len() - 1];
    let shoulder = v["shoulder"].as_f64();

    let extension = shoulder.map(|s| {
        [
            [s, last[1]],
            [s + t, last[1]],
            [s + t, last_lower[1]],
            [s, last_lower[1]],
        ]
    });
    let shape = upper
        .iter()
        .chain(lower.iter().rev())
        .copied()
        .collect::<Vec<_>>();
    let mut full = upper.clone();
    if let Some(ext) = extension {
        full.extend_from_slice(&ext[1..3]);
    }
    full.extend(lower.iter().rev().copied());
    let mut shell = Shell {
        vertices: vec![],
        faces: vec![],
    };
    let upper_end = extension.map(|e| e[1]).unwrap_or(last);
    let outer0 = if tail { upper_end } else { upper[0] };
    let outer1 = if tail { upper[0] } else { upper_end };
    for p in [start, end, world(outer1, t), world(outer0, t)] {
        shell.index(p);
    }
    if let Some(ext) = extension {
        shell.layer(&shape, 0.0, rebate, &world);
        shell.layer(&shape, rebate, t, &world);
        shell.layer(&ext, rebate, t, &world);
    } else {
        shell.layer(&shape, 0.0, t, &world);
    }
    let mut faces = vec![];
    for face in std::mem::take(&mut shell.faces) {
        if face.len() <= 4 {
            faces.push(face);
            continue;
        }
        let uv = face
            .iter()
            .flat_map(|&i| [dot(shell.vertices[i], along), shell.vertices[i][2]])
            .collect::<Vec<_>>();
        let signed = (0..face.len())
            .map(|i| {
                let a = 2 * i;
                let b = 2 * ((i + 1) % face.len());
                uv[a] * uv[b + 1] - uv[a + 1] * uv[b]
            })
            .sum::<f64>();
        let triangles: Vec<u32> = rearcut::earcut(&uv, &[], 2);
        for tri in triangles.chunks_exact(3) {
            let mut f = tri.iter().map(|&i| face[i as usize]).collect::<Vec<_>>();
            if signed <= 0.0 {
                f.reverse();
            }
            faces.push(f);
        }
    }
    let mut volume = 0.0;
    for face in &faces {
        let a = shell.vertices[face[0]];
        for i in 1..face.len() - 1 {
            let b = shell.vertices[face[i]];
            let c = shell.vertices[face[i + 1]];
            volume += dot(
                a,
                [
                    b[1] * c[2] - b[2] * c[1],
                    b[2] * c[0] - b[0] * c[2],
                    b[0] * c[1] - b[1] * c[0],
                ],
            );
        }
    }
    volume /= 6.0;
    if volume < 0.0 {
        for f in &mut faces {
            f.reverse()
        }
        volume = -volume
    }
    let length = range(&shell.vertices, grain);
    let width = range(&shell.vertices, down);
    let mut plan = vec![world([upper[0][0], 0.0], 0.0), world([last[0], 0.0], 0.0)];
    if let Some(s) = shoulder {
        plan.extend([world([s, 0.0], rebate), world([s + t, 0.0], rebate)]);
    }
    plan.extend([world([upper_end[0], 0.0], t), world([upper[0][0], 0.0], t)]);
    let area = plan
        .iter()
        .zip(plan.iter().cycle().skip(1))
        .map(|(p, q)| p[0] * q[1] - q[0] * p[1])
        .sum::<f64>();
    if area < 0.0 {
        plan.reverse();
    }
    let axis = if along[0].abs() > 0.5 { 0 } else { 1 };
    let axis_name = if axis == 0 { "x" } else { "y" };
    let mut path = upper
        .iter()
        .map(|p| point(world(*p, 0.0)[axis], p[1]))
        .collect::<Vec<_>>();
    path.sort_by(|a, b| number(a, "x").total_cmp(&number(b, "x")));
    let outline = |p: &[Station]| p.iter().map(|q| object(world(*q, 0.0))).collect::<Vec<_>>();
    let rebates=extension.map(|ext|json!({"depthMm":rebate,"outline":outline(&ext),"shoulderPoint":object(world(ext[0],0.0)),"towardEnd":object(if tail{along.map(|n|-n)}else{along})})).into_iter().collect::<Vec<_>>();
    let side = number(v, "side");
    let number = v["number"].as_u64().ok_or("Missing stringer number")?;
    let mark = v["mark"].as_str().ok_or("Missing stair mark")?;
    let indices = shape
        .iter()
        .map(|p| shell.index(world(*p, 0.0)))
        .collect::<Vec<_>>();
    Ok(
        json!({"id":format!("{mark}-WG-{}{number}",if side>0.0{"L"}else{"R"}),"name":v["name"],"flightIndex":0,"side":side,"vertices":shell.vertices.iter().copied().map(object).collect::<Vec<_>>(),"faces":faces,
        "meshFaces":faces.iter().map(|f|f.iter().map(|&i|object(shell.vertices[i])).collect::<Vec<_>>()).collect::<Vec<_>>(),"housingOutline":indices,"sawnProfile":{"role":v["role"],"normal":object(normal),"outline":outline(&full),"rebates":rebates},
        "points":plan.iter().map(|p|point(p[0],p[1])).collect::<Vec<_>>(),"grainDirection":object(grain),"stockDepthDirection":object(down),"stockThicknessDirection":object(normal),"railSurface":{"axis":axis_name,"zero":0,"path":path},
        "topEdge":([start,end].map(|p|object([p[0]-normal[0]*t/2.0,p[1]-normal[1]*t/2.0,p[2]]))),
        "length":length,"width":width,"thickness":t,"stockLength":length,"stockWidth":width,"volume":volume/1e9,"blankVolume":length*width*t/1e9}),
    )
}
pub(super) fn interpolate(line: &[Station], x: f64) -> f64 {
    let Some(i) = line.iter().position(|p| p[0] >= x) else {
        return line.last().unwrap()[1];
    };
    if i == 0 {
        return line[0][1];
    }
    let [a, b] = line[i - 1];
    let [c, d] = line[i];
    b + (x - a) * (d - b) / (c - a)
}
fn moved(line: &[Station], knots: &[Station]) -> Vec<Station> {
    let mut stations = line.iter().map(|p| p[0]).collect::<Vec<_>>();
    for w in knots.windows(3) {
        let [s, t] = w[1];
        if (t - interpolate(&[w[0], w[2]], s)).abs() > 0.001 {
            stations.push(s);
        }
    }
    stations.sort_by(f64::total_cmp);
    stations.dedup();
    stations
        .into_iter()
        .map(|x| [x, interpolate(line, x)])
        .collect()
}
fn floor_cut(line: &[Station], level: f64, upper: bool) -> Vec<Station> {
    let mut result = vec![];
    for (i, &[s, z]) in line.iter().enumerate() {
        if i > 0 {
            let [last, previous] = line[i - 1];
            if (previous - level) * (z - level) < 0.0 {
                result.push([
                    last + (s - last) * (level - previous) / (z - previous),
                    level,
                ]);
            }
        }
        result.push([s, if upper { z.min(level) } else { z.max(level) }]);
    }
    result
        .iter()
        .enumerate()
        .filter(|(i, p)| {
            *i == 0
                || *i + 1 == result.len()
                || p[1] != level
                || result[i - 1][1] != level
                || result[i + 1][1] != level
        })
        .map(|(_, p)| *p)
        .collect()
}
pub fn section(v: &Value) -> Result<Value, String> {
    let s = &v["stair"];
    let role = v["role"].as_str().ok_or("Missing stringer role")?;
    let profile = &v["profile"];
    let rows = |key| {
        serde_json::from_value::<Vec<Station>>(profile[key].clone()).map_err(|e| e.to_string())
    };
    let upper = rows("upper")?;
    let lower = rows("lower")?;
    if upper.len() < 2
        || lower.len() < 2
        || (v["aa"] != true
            && (if role.ends_with("entry") {
                lower.len() < 3
            } else {
                upper.len() < 3
            }))
    {
        return Err("Missing supplier saw line".into());
    }
    let height = number(s, "floorHeight");
    let depth = number(s, "stringerDepth");
    let raise = number(s, "stringerUpstand");
    if v["aa"] == true {
        let mapped = |key: &str, line: &[Station], top: bool| -> Result<Vec<Station>, String> {
            let values = v[key]
                .as_array()
                .filter(|p| p.len() == line.len())
                .ok_or("Missing mapped AA saw stations")?;
            Ok(line
                .iter()
                .zip(values)
                .map(|(&[station, z], target)| {
                    let scale = height / 2960.0;
                    let level = if top {
                        z * scale
                    } else {
                        let top = interpolate(&upper, station);
                        top * scale - (top - z) * scale * (depth / 280.0)
                    };
                    [
                        target.as_f64().unwrap_or_default(),
                        (level + raise).clamp(0.0, height),
                    ]
                })
                .collect())
        };
        let mut top = mapped("mappedUpper", &upper, true)?;
        let mut bottom = mapped("mappedLower", &lower, false)?;
        let shoulder = if role == "outer-entry" {
            let at = top.last().unwrap()[0] - number(s, "stringerThickness");
            for line in [&mut top, &mut bottom] {
                let z = interpolate(line, at);
                let i = line
                    .iter()
                    .position(|p| p[0] >= at - 0.0002)
                    .unwrap_or(line.len() - 1);
                line.truncate(i);
                line.push([at, z]);
            }
            Some(at)
        } else {
            None
        };
        return Ok(json!({"upper":top,"lower":bottom,"shoulder":shoulder}));
    }
    let entry = role.ends_with("entry");
    let axis = if entry { "x" } else { "y" };
    let across = if entry { "y" } else { "x" };
    let board = &v["board"];
    let start = number(board, "start");
    let end = number(board, "end");
    let inside = number(board, "inside");
    let hand = if s["turnDirection"] == "right" {
        -1.0
    } else {
        1.0
    };
    let mut knots = vec![[upper[0][0], start]];
    if role == "outer-exit" {
        knots.push([38.0, number(s, "stringerThickness")]);
    }
    let treads = v["treads"].as_array().ok_or("Missing tread stations")?;
    for [level, source] in rows("noses")? {
        let corners = treads
            .get(level as usize - 1)
            .and_then(|p| p.as_array())
            .ok_or("Missing tread polygon")?;
        let station = corners
            .iter()
            .filter(|p| {
                ((if entry { hand } else { 1.0 }) * number(p, across) - inside).abs() < 0.002
            })
            .map(|p| number(p, axis) * if entry { 1.0 } else { hand })
            .fold(f64::INFINITY, f64::min);
        let prev = knots.last().unwrap();
        if source > prev[0] + 0.001 && station > prev[1] + 0.001 && station < end - 0.001 {
            knots.push([source, station]);
        }
    }
    knots.push([upper.last().unwrap()[0], end]);
    let mut uncut = upper.clone();
    if !entry {
        let n = uncut.len();
        let [a, b] = uncut[n - 3];
        let [c, d] = uncut[n - 2];
        let last = &mut uncut[n - 1];
        last[1] = d + (d - b) / (c - a) * (last[0] - c);
    }
    let mut under = lower;
    if entry {
        let [a, b] = under[1];
        let [c, d] = under[2];
        under[0][1] = b + (under[0][0] - a) * (d - b) / (c - a);
    }
    let top = moved(&uncut, &knots)
        .into_iter()
        .map(|[x, z]| [interpolate(&knots, x), z * height / 3000.0 + raise])
        .collect::<Vec<_>>();
    let top = if s["stringerTopFinish"] == "floor-flush" {
        floor_cut(&top, height, true)
    } else {
        top
    };
    let bottom = moved(&under, &knots)
        .into_iter()
        .map(|[x, z]| {
            let reference = interpolate(&upper, x);
            [
                interpolate(&knots, x),
                reference * height / 3000.0 + raise - (reference - z) * depth / 280.0,
            ]
        })
        .collect::<Vec<_>>();
    Ok(json!({"upper":top,"lower":floor_cut(&bottom,0.0,false)}))
}
