use super::{number, point};
use serde_json::{json, Value};
use std::f64::consts::FRAC_PI_2;

pub fn automatic_rails(data: &Value) -> Result<Value, String> {
    let n = |key| number(data, key);
    let going = n("going");
    let start = n("start");
    let first_end = n("firstEnd");
    let end = n("end");
    let middle = n("middleRun");
    let radius = n("radius");
    let angle = n("angle");
    let half_width = n("clearWidth") / 2.0;
    let per_quarter = n("perQuarter");
    let turns = n("turnSteps") as usize;
    if turns > 80 || radius <= 0.0 || per_quarter <= 0.0 {
        return Err("Invalid winder rail stations".into());
    }
    let extension = n("extension");
    let last = n("totalRun") + extension;
    let mut stations = vec![-extension];
    if middle > 0.0 {
        stations.extend((0..turns).map(|i| {
            start + (i as f64 + 0.5) * going + if i as f64 >= per_quarter { middle } else { 0.0 }
        }));
    } else {
        stations.extend((0..=turns).map(|i| start + i as f64 * going));
    }
    stations.push(last);
    let square = data["square"] == true;
    let outer_stations = if square {
        let mut result = vec![-extension, start];
        for i in 0..(angle / FRAC_PI_2).round() as usize {
            result.push(
                start + (i as f64 + 0.5) * FRAC_PI_2 * radius + if i > 0 { middle } else { 0.0 },
            );
            if i == 0 && middle > 0.0 {
                result.extend([first_end, first_end + middle]);
            }
        }
        result.extend([end, last]);
        result
    } else {
        stations.clone()
    };
    let rail_point = |s: f64, outer: bool| {
        let straight = (s - first_end).max(0.0).min(middle);
        let a = ((s - start - straight) / radius).max(0.0).min(angle);
        let (sin, cos) = a.sin_cos();
        if square && outer && s > start && s < end {
            let r = (radius + half_width) / sin.abs().max(cos.abs());
            return point(start + r * sin, radius + straight - r * cos);
        }
        let offset = if outer { -half_width } else { half_width };
        let r = if middle > 0.0 && s > start && s < end {
            (radius - offset) / (FRAC_PI_2 / (2.0 * per_quarter)).cos()
        } else {
            radius - offset
        };
        let tail = if s < start {
            s - start
        } else {
            (s - end).max(0.0)
        };
        point(
            start + r * sin + cos * tail,
            radius + straight - r * cos + sin * tail,
        )
    };
    let inner: Vec<_> = stations.iter().map(|&s| rail_point(s, false)).collect();
    let outer: Vec<_> = outer_stations
        .iter()
        .map(|&s| rail_point(s, true))
        .collect();
    Ok(json!({"railStations":[stations,outer_stations],"sides":[inner,outer]}))
}

#[derive(Clone, Copy, serde::Deserialize)]
struct Vertex {
    x: f64,
    y: f64,
    #[serde(default)]
    z: f64,
}

#[derive(serde::Deserialize)]
struct ViewPart {
    points: Vec<Vertex>,
    #[serde(default)]
    elevation: f64,
    #[serde(default)]
    thickness: f64,
    #[serde(default, rename = "meshFaces")]
    mesh_faces: Vec<Vec<Vertex>>,
    frame: Option<Frame>,
    #[serde(default)]
    length: f64,
    #[serde(default)]
    width: f64,
}
#[derive(serde::Deserialize)]
struct Frame {
    origin: Vertex,
    axis: Vertex,
    #[serde(rename = "sideAxis")]
    side: Vertex,
    down: Vertex,
}
#[derive(serde::Deserialize)]
struct Layout {
    boards: Vec<ViewPart>,
    tread_count: usize,
    beams: Vec<ViewPart>,
    width: f64,
    turns: usize,
    project: bool,
}
struct Face {
    kind: &'static str,
    points: Vec<[f64; 2]>,
    depth: f64,
}
struct Camera {
    cos: f64,
    sin: f64,
    faces: Vec<Face>,
}
impl Camera {
    fn face(&mut self, vertices: &[Vertex], kind: &'static str) {
        if vertices.len() < 3 {
            return;
        }
        let mut depth = 0.;
        let mut points = Vec::with_capacity(vertices.len());
        for v in vertices {
            let x = v.x * self.cos - v.y * self.sin;
            let y = v.x * self.sin + v.y * self.cos;
            depth = depth + x - y + v.z;
            points.push([(x + y) * 3_f64.sqrt() / 2., (x - y) / 2. - v.z]);
        }
        let winding = points
            .iter()
            .zip(points.iter().cycle().skip(1))
            .fold(0., |sum, (a, b)| sum + a[0] * b[1] - b[0] * a[1]);
        if winding < 0. {
            self.faces.push(Face {
                kind,
                points,
                depth: depth / vertices.len() as f64,
            });
        }
    }
    fn prism(
        &mut self,
        top: &[Vertex],
        bottom: &[Vertex],
        kind: &'static str,
        sides: [&'static str; 2],
    ) {
        self.face(top, kind);
        self.face(&bottom.iter().rev().copied().collect::<Vec<_>>(), kind);
        for i in 0..top.len() {
            let j = (i + 1) % top.len();
            self.face(&[bottom[i], bottom[j], top[j], top[i]], sides[i % 2]);
        }
    }
    fn beam(&mut self, part: &ViewPart) {
        if !part.mesh_faces.is_empty() || part.frame.is_none() {
            for face in &part.mesh_faces {
                self.face(face, "stringer");
            }
            return;
        }
        let f = part.frame.as_ref().unwrap();
        let corners = |depth| {
            let h = part.thickness / 2.;
            [(0., -h), (part.length, -h), (part.length, h), (0., h)].map(|(a, s)| Vertex {
                x: f.origin.x + f.axis.x * a + f.side.x * s + f.down.x * depth,
                y: f.origin.y + f.axis.y * a + f.side.y * s + f.down.y * depth,
                z: f.origin.z + f.axis.z * a + f.down.z * depth,
            })
        };
        self.prism(
            &corners(-part.width / 2.),
            &corners(part.width / 2.),
            "stringer",
            ["stringer"; 2],
        );
    }
}
fn bounds(points: impl Iterator<Item = [f64; 2]>) -> Option<[f64; 4]> {
    let mut bounds = None;
    for [x, y] in points {
        let b = bounds.get_or_insert([x, y, x, y]);
        b[0] = b[0].min(x);
        b[1] = b[1].min(y);
        b[2] = b[2].max(x);
        b[3] = b[3].max(y);
    }
    bounds
}
pub fn stair_views(input: &str) -> Result<String, String> {
    let l: Layout = serde_json::from_str(input).map_err(|e| e.to_string())?;
    let b = bounds(
        l.boards
            .iter()
            .chain(&l.beams)
            .flat_map(|p| p.points.iter().map(|v| [v.x, v.y])),
    );
    let (plan, foot) = if let Some([x, y, x2, y2]) = b {
        let pad = 180_f64.max(l.width * 0.22);
        (
            json!({"x":x-pad,"y":y-pad,"width":(x2-x+2.*pad).max(1.),"height":(y2-y+2.*pad).max(1.)}),
            json!({"x":x,"y":y,"width":x2-x,"depth":y2-y}),
        )
    } else {
        (
            json!({"x":-100,"y":-100,"width":200,"height":200}),
            json!({"x":0,"y":0,"width":0,"depth":0}),
        )
    };
    let mut faces = Vec::new();
    if l.project {
        let (cos, sin) = [(1., 0.), (0., 1.), (-1., 0.), (0., -1.)]
            .get(l.turns)
            .ok_or("Invalid camera rotation")?;
        let mut camera = Camera {
            cos: *cos,
            sin: *sin,
            faces: Vec::new(),
        };
        for (i, p) in l.boards.iter().enumerate() {
            let top = p
                .points
                .iter()
                .map(|v| Vertex {
                    z: p.elevation,
                    ..*v
                })
                .collect::<Vec<_>>();
            let bottom = top
                .iter()
                .map(|v| Vertex {
                    z: v.z - p.thickness,
                    ..*v
                })
                .collect::<Vec<_>>();
            camera.prism(
                &top,
                &bottom,
                if i < l.tread_count { "top" } else { "landing" },
                ["front", "side"],
            );
        }
        for beam in &l.beams {
            camera.beam(beam);
        }
        if let Some([x, y, x2, y2]) =
            bounds(camera.faces.iter().flat_map(|f| f.points.iter().copied()))
        {
            let factor = (630. / (x2 - x).max(1.)).min(360. / (y2 - y).max(1.));
            let ox = 410. - (x + x2) / 2. * factor;
            let oy = 265. - (y + y2) / 2. * factor;
            camera.faces.sort_by(|a, b| {
                a.depth
                    .partial_cmp(&b.depth)
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
            for f in camera.faces {
                let pts = f
                    .points
                    .iter()
                    .map(|p| [p[0] * factor + ox, p[1] * factor + oy])
                    .collect::<Vec<_>>();
                faces.push(json!({"type":f.kind,"points":pts}));
            }
        }
    }
    Ok(json!({"footprint":foot,"planBox":plan,"isoFaces":faces}).to_string())
}

pub fn model_schedule(data: &Value) -> Result<Value, String> {
    let list = |key: &str| data[key].as_array().map(Vec::as_slice).unwrap_or_default();
    let winder = data["winder"] == true;
    let mut parts = Vec::new();
    let mut joints = Vec::new();
    let mut net = 0.;
    let mut gross = 0.;
    if winder {
        for t in list("treads") {
            net += number(t, "volume");
            gross += number(t, "blankVolume");
        }
        for post in list("newels") {
            let connections = post["connectedTreadIds"]
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_default();
            let pockets = post["pockets"]
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_default();
            for (i, t) in list("treads").iter().enumerate() {
                if connections.contains(&t["id"]) {
                    let depth = pockets
                        .iter()
                        .find(|p| p["treadId"] == t["id"])
                        .map(|p| number(p, "depth"))
                        .unwrap_or(0.);
                    joints.push(json!([i,{"postId":post["id"],"depth":depth}]));
                }
            }
            parts.push(json!({"id":post["id"],"name":post["name"].as_str().unwrap_or(if post["corner"]=="lower" {"Onderspil"} else {"Bovenspil"}),
               "kind":"quarterNewel","quantity":1,"length":post["height"],"width":post["length"],"thickness":post["width"],
               "volume":post["volume"],"blankVolume":post["blankVolume"],"pocketCount":pockets.len()}));
        }
    } else {
        let tread = &data["tread"];
        let volume: f64 = list("treads").iter().map(|t| number(t, "volume")).sum();
        parts.push(json!({"id":tread["id"],"name":"Trede · rechthoekig","quantity":list("treads").len(),"length":tread["length"],
            "width":tread["width"],"thickness":tread["thickness"],"volume":volume}));
        for p in list("landings").iter().chain(list("frame")) {
            let mut row = json!({"id":p["id"],"name":p["name"].as_str().unwrap_or("Bordesplaat · referentiemaat"),"quantity":1,
                "length":p["length"],"width":p["width"],"thickness":p["thickness"],"volume":p["volume"]});
            if let Some(kind) = p.get("kind") {
                row["kind"] = kind.clone();
            }
            parts.push(row);
        }
    }
    for beam in list("beams") {
        let name = beam["name"].as_str().map(str::to_owned).unwrap_or_else(|| {
            if winder {
                "Wangsegment".into()
            } else {
                let side = if number(beam, "side") > 0. {
                    "links"
                } else {
                    "rechts"
                };
                let flight = beam["flightIndex"].as_u64().unwrap_or(0) as usize;
                format!(
                    "Ingekroosde boom {side} · {}",
                    data["labels"][flight].as_str().unwrap_or("")
                )
            }
        });
        let mut row = json!({"id":beam["id"],"name":name,"quantity":1,"length":beam.get("stockLength").filter(|v|!v.is_null()).unwrap_or(&beam["length"]),
            "width":beam.get("stockWidth").filter(|v|!v.is_null()).unwrap_or(&beam["width"]),"thickness":beam["thickness"],"volume":beam["volume"]});
        if winder {
            row["kind"] = json!("stringer");
            row["blankVolume"] = beam
                .get("blankVolume")
                .filter(|v| !v.is_null())
                .unwrap_or(&beam["volume"])
                .clone();
            row["pocketCount"] = beam["pocketCount"].clone();
        }
        parts.push(row);
    }
    for part in &parts {
        net += number(part, "volume");
        if winder {
            gross += number(part, "blankVolume");
        }
    }
    if !winder {
        let excess: f64 = list("beams")
            .iter()
            .chain(list("landings"))
            .map(|p| (number(p, "blankVolume") - number(p, "volume")).max(0.))
            .sum();
        gross = net + excess;
    }
    Ok(json!({"parts":parts,"joints":joints,"volume":net,"blankVolume":gross}))
}

/// Unfolded elevation shown on the project drawing, including intermediate landings.
pub fn elevation_points(data: &Value) -> Result<Value, String> {
    let flights = data["flights"].as_array().ok_or("Missing flight list")?;
    let stations = data["stations"].as_array();
    let get_station = |i: usize, fallback: f64| {
        stations
            .and_then(|s| s.get(i))
            .and_then(Value::as_f64)
            .unwrap_or(fallback)
    };
    let going = number(data, "going");
    let scale_x = (number(data, "width") - 237.0) / number(data, "totalRun").max(1.0);
    let scale_y = (number(data, "height") - 215.0) / number(data, "floorHeight").max(1.0);
    let position = |run: f64, z: f64| {
        [
            105.0 + run * scale_x,
            number(data, "height") - 110.0 - z * scale_y,
        ]
    };
    let mut points = vec![position(0.0, 0.0)];
    let mut station = 0.0;
    for flight in flights {
        let risers = number(flight, "risers") as usize;
        let treads = number(flight, "treadCount") as usize;
        if risers > 100_000 {
            return Err("Too many risers in elevation".into());
        }
        for i in 0..risers {
            let at = get_station(i, station + i as f64 * going);
            let z = if i + 1 == risers {
                number(flight, "topElevation")
            } else {
                number(flight, "baseElevation") + (i + 1) as f64 * number(flight, "rise")
            };
            points.push(position(at, z));
            if i < treads {
                points.push(position(get_station(i + 1, at + going), z));
            }
        }
        station += treads as f64 * going;
        if number(flight, "index") < number(data, "flightCount") - 1.0 {
            station += number(data, "landingTravel");
            points.push(position(station, number(flight, "topElevation")));
        }
    }
    Ok(json!(points))
}
