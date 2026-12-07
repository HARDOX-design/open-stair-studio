use serde_json::{json, Value};

const EPS: f64 = 1e-7;

fn n(v: &Value, k: &str) -> Result<f64, String> {
    v[k].as_f64()
        .ok_or_else(|| format!("Missing fixture dimension {k}"))
}

fn strips(points: &[(f64, f64)]) -> Vec<Value> {
    let mut cuts: Vec<_> = points.iter().map(|p| p.0).collect();
    cuts.sort_by(f64::total_cmp);
    cuts.dedup();
    let mut result = Vec::new();
    for pair in cuts.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if b - a < EPS {
            continue;
        }
        let mid = (a + b) / 2.;
        let mut crossings = Vec::new();
        for (&(s, d), &(t, e)) in points.iter().zip(points.iter().cycle().skip(1)) {
            if s.min(t) < mid && mid < s.max(t) {
                let at = |x| d + (x - s) * (e - d) / (t - s);
                crossings.push((at(mid), at(a), at(b)));
            }
        }
        crossings.sort_by(|p, q| p.0.total_cmp(&q.0));
        if crossings.len() >= 2 && crossings[0].0.abs() <= EPS && crossings[1].0 >= EPS {
            result.push(json!({"from":a,"to":b,"startDepth":crossings[1].1.max(0.),"endDepth":crossings[1].2.max(0.)}));
        }
    }
    result
}

fn newel(data: &Value, with_pockets: bool) -> Result<Value, String> {
    let p = &data["post"];
    let (xmin, xmax, ymin, ymax, zmin, zmax) = (
        n(p, "xMin")?,
        n(p, "xMax")?,
        n(p, "yMin")?,
        n(p, "yMax")?,
        n(p, "lowerZ")?,
        n(p, "upperZ")?,
    );
    let mut faces = Vec::new();
    for (id, label, nx, ny) in [
        ("xMin", "X−", -1., 0.),
        ("xMax", "X+", 1., 0.),
        ("yMin", "Y−", 0., -1.),
        ("yMax", "Y+", 0., 1.),
    ] {
        let (sx, sy) = (ny, -nx);
        let x = if nx > 0. || sx < 0. { xmax } else { xmin };
        let y = if ny > 0. || sy < 0. { ymax } else { ymin };
        let mut face = json!({"id":id,"label":label,"postId":p["id"],"origin":{"x":x,"y":y,"z":zmin},
          "normal":{"x":nx,"y":ny,"z":0},"yAxis":{"x":sx,"y":sy,"z":0},"length":zmax-zmin,
          "width":if nx!=0. {ymax-ymin} else {xmax-xmin},"thickness":if nx!=0. {xmax-xmin} else {ymax-ymin}});
        if with_pockets {
            let mut pockets = Vec::new();
            for pocket in p["pockets"].as_array().ok_or("Missing newel pockets")? {
                let mut coords = Vec::new();
                for point in pocket["points"]
                    .as_array()
                    .ok_or("Missing pocket footprint")?
                {
                    let (dx, dy) = (n(point, "x")? - x, n(point, "y")? - y);
                    coords.push((dx * sx + dy * sy, -dx * nx - dy * ny));
                }
                let visible = strips(&coords);
                if !visible.is_empty() {
                    pockets.push(json!({"id":pocket["id"],"treadId":pocket["treadId"],"depth":pocket["depth"],
                      "lower":n(pocket,"lowerZ")?-zmin,"upper":n(pocket,"upperZ")?-zmin,"strips":visible}));
                }
            }
            face["pockets"] = json!(pockets);
        }
        faces.push(face);
    }
    Ok(json!(faces))
}

pub fn fixture(data: &Value) -> Result<Value, String> {
    match data["kind"].as_str() {
        Some("stockFaces") => newel(data, false),
        Some("faceSetups") => newel(data, true),
        Some("riserSpecs") => riser_specs(data),
        Some("aaSides") => aa_sides(data),
        Some("placeTread") => place_tread(data),
        Some("placePoints") => {
            let m = n(data, "margin")?;
            let points = data["points"]
                .as_array()
                .ok_or("Missing points")?
                .iter()
                .map(|p| Ok(json!({"x":n(p,"x")?+m,"y":n(p,"y")?+m})))
                .collect::<Result<Vec<_>, String>>()?;
            Ok(json!(points))
        }
        Some("grooveSetups") => groove_setups(data),
        Some("aaCandidates") => aa_candidates(data),
        Some("layerFrame") => layer_frame(data),
        Some("riserFrame") => riser_frame(data),
        Some("rectStock") => {
            let margin = n(data, "margin")?;
            Ok(
                json!({"length":n(data,"length")?+2.*margin,"width":n(data,"width")?+2.*margin,"thickness":n(data,"thickness")?,"margin":margin}),
            )
        }
        Some("profileBounds") => {
            let mut bounds = (
                f64::INFINITY,
                f64::INFINITY,
                f64::NEG_INFINITY,
                f64::NEG_INFINITY,
            );
            for p in data["points"].as_array().ok_or("Missing fixture contour")? {
                let (x, y) = (n(p, "x")?, n(p, "y")?);
                bounds = (
                    bounds.0.min(x),
                    bounds.1.min(y),
                    bounds.2.max(x),
                    bounds.3.max(y),
                );
            }
            let m = n(data, "margin")?;
            Ok(json!({"minX":bounds.0-m,"minY":bounds.1-m,"maxX":bounds.2+m,"maxY":bounds.3+m}))
        }
        _ => Err("Unknown fixture operation".into()),
    }
}
fn layer_frame(data: &Value) -> Result<Value, String> {
    let section = data["section"].as_array().ok_or("Missing ply section")?;
    let count = section.len();
    if count < 4 || count % 2 != 0 {
        return Err("Invalid ply section".into());
    }
    let half = count / 2;
    let foot = (n(&section[0], "y")? + n(&section[count - 1], "y")?) / 2.;
    let head = (n(&section[half - 1], "y")? + n(&section[half], "y")?) / 2.;
    let sign = n(data, "sign")?;
    let angle = (sign * (head - foot)).atan2(n(&section[half - 1], "x")? - n(&section[0], "x")?);
    let (s, c) = angle.sin_cos();
    let mut left = f64::INFINITY;
    let mut bottom = f64::INFINITY;
    let mut right = f64::NEG_INFINITY;
    let mut top = f64::NEG_INFINITY;
    for p in section {
        let (x, y) = (n(p, "x")?, n(p, "y")?);
        let (u, v) = (c * x + s * sign * y, -s * x + c * sign * y);
        left = left.min(u);
        right = right.max(u);
        bottom = bottom.min(v);
        top = top.max(v);
    }
    Ok(json!({"c":c,"s":s,"left":left,"bottom":bottom,"lengthMm":right-left,"widthMm":top-bottom}))
}

type V3 = [f64; 3];
fn vector(p: &Value) -> Result<V3, String> {
    Ok([n(p, "x")?, n(p, "y")?, n(p, "z")?])
}
fn point(p: V3) -> Value {
    json!({"x":p[0],"y":p[1],"z":p[2]})
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn riser_frame(data: &Value) -> Result<Value, String> {
    let axis = vector(&data["axis"])?;
    let x = if axis[2].abs() > 0.5 {
        [0., 1., 0.]
    } else {
        [-axis[1], axis[0], 0.]
    };
    let y = [
        axis[1] * x[2] - axis[2] * x[1],
        axis[2] * x[0] - axis[0] * x[2],
        axis[0] * x[1] - axis[1] * x[0],
    ];
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    let corners = data["corners"]
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or("Missing riser stock corners")?;
    for p in corners {
        let v = vector(p)?;
        for (i, u) in [x, y, axis].iter().enumerate() {
            let t = dot(*u, v);
            lo[i] = lo[i].min(t);
            hi[i] = hi[i].max(t);
        }
    }
    let origin = std::array::from_fn(|i| x[i] * lo[0] + y[i] * lo[1] + axis[i] * hi[2]);
    Ok(
        json!({"minX":lo[0],"minY":lo[1],"maxX":hi[0],"maxY":hi[1],"maxZ":hi[2],
      "localFrame":{"origin":point(origin),"xAxis":point(x),"yAxis":point(y),"zAxis":point(axis)}}),
    )
}
fn aa_candidates(data: &Value) -> Result<Value, String> {
    let f = &data["face"];
    let frame = &f["frame"];
    let o = vector(&frame["origin"])?;
    let y = vector(&frame["yAxis"])?;
    let z = vector(&frame["zAxis"])?;
    let thick = n(f, "thickness")?;
    let mut side = Vec::new();
    for p in data["outline"].as_array().ok_or("Missing AA footprint")? {
        let dx = p[0].as_f64().ok_or("Invalid x")? - o[0];
        let dy = p[1].as_f64().ok_or("Invalid y")? - o[1];
        side.push((dx * y[0] + dy * y[1], -dx * z[0] - dy * z[1]));
    }
    let edges = || side.iter().zip(side.iter().cycle().skip(1));
    let world = |s: f64, d: f64| [o[0] + s * y[0] - d * z[0], o[1] + s * y[1] - d * z[1]];
    let mut out = Vec::new();
    if side.iter().all(|p| p.1 > EPS) {
        return Ok(json!(out));
    }
    for (&(s, depth), &(t, other_depth)) in edges() {
        if !(depth > EPS
            && depth <= thick / 2.
            && (depth - other_depth).abs() < EPS
            && (s - t).abs() > 0.001)
        {
            continue;
        }
        let anchor = (s + t) / 2.;
        let mut events = vec![0., depth];
        events.extend(
            side.iter()
                .map(|p| p.1)
                .filter(|&v| v > EPS && v < depth - EPS),
        );
        events.sort_by(f64::total_cmp);
        let mut slices = Vec::new();
        let mut strips = Vec::new();
        for interval in events.windows(2) {
            let (d0, d1) = (interval[0], interval[1]);
            if d1 - d0 < EPS {
                continue;
            }
            let mid = (d0 + d1) / 2.;
            let mut crossings = Vec::new();
            for (&(s, d), &(t, e)) in edges() {
                if (d < mid) == (e < mid) {
                    continue;
                }
                let at = |depth| s + (depth - d) * (t - s) / (e - d);
                crossings.push((at(mid), at(d0), at(d1)));
            }
            crossings.sort_by(|p, q| p.0.total_cmp(&q.0));
            if crossings.is_empty() || crossings.len() % 2 != 0 {
                slices.clear();
                break;
            }
            let gap =
                |pair: &[(f64, f64, f64)]| 0f64.max(pair[0].0 - anchor).max(anchor - pair[1].0);
            let pair = crossings
                .chunks_exact(2)
                .min_by(|p, q| gap(p).total_cmp(&gap(q)))
                .unwrap();
            let (l, r) = (pair[0], pair[1]);
            slices.push(json!({"d0":d0,"d1":d1,"left":{"mid":l.0,"from":l.1,"to":l.2},"right":{"mid":r.0,"from":r.1,"to":r.2}}));
            strips.push(json!([[
                world(l.1, d0),
                world(r.1, d0),
                world(r.2, d1),
                world(l.2, d1)
            ]]));
        }
        if !slices.is_empty() {
            out.push(json!({"depth":depth,"slices":slices,"strips":strips}));
        }
    }
    Ok(json!(out))
}
fn groove_setups(data: &Value) -> Result<Value, String> {
    let id = data["id"].as_str().ok_or("Missing groove host ID")?;
    let top = &data["top"];
    let thickness = n(data, "thickness")?;
    let margin = n(data, "margin")?;
    let elevation = n(data, "elevation")?;
    let (length, width) = (n(data, "length")?, n(data, "width")?);
    let (stock_x, stock_y) = (length + 2. * margin, width + 2. * margin);
    let (tx, ty) = (vector(&top["xAxis"])?, vector(&top["yAxis"])?);
    let pockets = data["pockets"].as_array().ok_or("Missing grooves")?;
    let mut setups = Vec::new();
    for (face, sign) in [("underside", -1.), ("top", 1.)] {
        let bottom = sign < 0.;
        let mut cuts = Vec::new();
        let y0 = if bottom { width + margin } else { -margin };
        let o = [
            n(&top["origin"], "x")? - margin * tx[0] + y0 * ty[0],
            n(&top["origin"], "y")? - margin * tx[1] + y0 * ty[1],
            elevation - if bottom { thickness } else { 0. },
        ];
        let y = [sign * ty[0], sign * ty[1], 0.];
        let z = [0., 0., sign];
        for p in pockets.iter().filter(|p| p["face"] == face) {
            let pid = p["id"].as_str().ok_or("Missing groove ID")?;
            if (dot(vector(&p["inward"])?, z) + 1.).abs() > 0.00001 {
                return Err(format!("{pid}: verkeerde insteekrichting."));
            }
            let mut contour = Vec::new();
            for vertex in p["worldContour"]
                .as_array()
                .ok_or("Missing world contour")?
            {
                let v = vector(vertex)?;
                let v = [v[0] - o[0], v[1] - o[1], v[2] - o[2]];
                if dot(v, z).abs() > 0.001 {
                    return Err(format!(
                        "{id}: groef ligt buiten het gekozen bewerkingsvlak."
                    ));
                }
                contour.push(json!({"x":dot(v,tx),"y":dot(v,y)}));
            }
            cuts.push(json!({"id":pid,"contour":contour}));
        }
        if cuts.is_empty() {
            continue;
        }
        let machine = |points: &Value| -> Result<Vec<Value>, String> {
            points
                .as_array()
                .ok_or("Missing groove outline")?
                .iter()
                .map(|p| {
                    let y = n(p, "y")?;
                    Ok(json!({"x":n(p,"x")?+margin,"y":margin+if bottom{width-y}else{y}}))
                })
                .collect()
        };
        let mut setup = json!({"id":id,"face":face,"margin":margin,"thickness":thickness,"length":stock_x,"width":stock_y,
          "frame":{"origin":point(o),"xAxis":top["xAxis"],"yAxis":point(y),"zAxis":point(z)},
          "outline":[{"x":0,"y":0},{"x":stock_x,"y":0},{"x":stock_x,"y":stock_y},{"x":0,"y":stock_y}],
          "partContour":machine(&data["contour"])?,"pockets":cuts,"issues":[],
          "stockPlanes":[{"a":-1,"b":0,"c":0,"d":0},{"a":1,"b":0,"c":0,"d":stock_x},
            {"a":0,"b":-1,"c":0,"d":0},{"a":0,"b":1,"c":0,"d":stock_y}]});
        if data["nose"].is_array() {
            setup["nose"] = json!(machine(&data["nose"])?);
        }
        setups.push(setup);
    }
    Ok(json!(setups))
}
fn aa_sides(data: &Value) -> Result<Value, String> {
    use super::contour_boolean::contour_boolean;
    let faces = data["faces"].as_array().ok_or("Missing AA faces")?;
    let mut candidates = Vec::new();
    for (index, face) in faces.iter().enumerate() {
        let options = aa_candidates(&json!({"outline":data["outline"],"face":face}))?;
        for c in options.as_array().unwrap() {
            // Clipper expects a list of multipolygons. Each strip here has one exterior ring.
            let groups: Vec<_> = c["strips"]
                .as_array()
                .unwrap()
                .iter()
                .map(|s| json!([s]))
                .collect();
            let covered = contour_boolean(&json!({"op":"union","groups":groups}))?;
            candidates.push((index, n(c, "depth")?, c["slices"].clone(), covered));
        }
    }
    let mut choices = Vec::new();
    for i in 0..candidates.len() {
        choices.push(vec![i]);
    }
    for (i, a) in candidates.iter().enumerate() {
        for (j, b) in candidates.iter().enumerate().skip(i + 1) {
            if a.0 != b.0 {
                choices.push(vec![i, j]);
            }
        }
    }
    let reach = |ids: &[usize]| ids.iter().map(|&i| candidates[i].1).fold(0., f64::max);
    choices.sort_by(|a, b| reach(a).total_cmp(&reach(b)).then(a.len().cmp(&b.len())));
    for choice in choices {
        let mut groups = vec![json!([[data["target"]]])];
        groups.extend(choice.iter().map(|&i| candidates[i].3.clone()));
        let difference = contour_boolean(&json!({"op":"difference","groups":groups}))?;
        let mut area = 0.;
        for poly in difference.as_array().unwrap() {
            for ring in poly.as_array().unwrap() {
                let pts = ring.as_array().unwrap();
                let mut twice = 0.;
                for (p, q) in pts.iter().zip(pts.iter().cycle().skip(1)) {
                    twice += p[0].as_f64().unwrap() * q[1].as_f64().unwrap()
                        - q[0].as_f64().unwrap() * p[1].as_f64().unwrap();
                }
                area += twice / 2.;
            }
        }
        if area.abs() < 0.00005 {
            return Ok(json!(choice
                .iter()
                .map(|&i| {
                    let (face, depth, slices, _) = &candidates[i];
                    json!({"faceIndex":face,"depth":depth,"slices":slices})
                })
                .collect::<Vec<_>>()));
        }
    }
    Err(format!(
        "De insteek van {} is niet volledig bereikbaar vanaf de zijvlakken van {}.",
        data["partId"].as_str().unwrap_or(""),
        data["postId"].as_str().unwrap_or("")
    ))
}

fn place_tread(data: &Value) -> Result<Value, String> {
    let margin = n(data, "margin")?;
    let place = |points: &Value| -> Result<Vec<Value>, String> {
        points
            .as_array()
            .ok_or("Invalid tread contour")?
            .iter()
            .map(|p| Ok(json!({"x":n(p,"x")?+margin,"y":n(p,"y")?+margin})))
            .collect()
    };
    let contour = place(&data["contour"])?;
    let length = n(data, "length")?;
    let width = n(data, "width")?;
    if contour.iter().any(|p| {
        let x = p["x"].as_f64().unwrap();
        let y = p["y"].as_f64().unwrap();
        x < margin - EPS
            || y < margin - EPS
            || x > length + margin + EPS
            || y > width + margin + EPS
    }) {
        return Err("De contour valt buiten de ruwmaat van het tredeblad.".into());
    }
    let mut tongues = Vec::new();
    for t in data["tongues"].as_array().ok_or("Missing tongues")? {
        let full = t["fullContour"].as_bool().unwrap_or(false);
        let invalid = "De insteeklip heeft geen bruikbare hoekpunten.";
        let raw = t["points"].as_array().ok_or(invalid)?;
        if if full { raw.len() < 3 } else { raw.len() != 4 } {
            return Err(invalid.into());
        }
        let points = place(&t["points"]).map_err(|_| invalid.to_string())?;
        if !full
            && points.iter().any(|p| {
                !contour.iter().any(|q| {
                    (p["x"].as_f64().unwrap() - q["x"].as_f64().unwrap())
                        .hypot(p["y"].as_f64().unwrap() - q["y"].as_f64().unwrap())
                        < EPS
                })
            })
        {
            return Err("Een lip ontbreekt op de tredecontour.".into());
        }
        tongues.push(points);
    }
    Ok(json!({"contour":contour,"tongues":tongues}))
}
fn riser_specs(data: &Value) -> Result<Value, String> {
    let plan = data["plan"].as_array().ok_or("Missing riser plan")?;
    let x_axis = vector(&data["frame"]["xAxis"])?;
    let y_axis = vector(&data["frame"]["yAxis"])?;
    let z_axis = vector(&data["frame"]["zAxis"])?;
    let origin = vector(&data["frame"]["origin"])?;
    let tool = n(data, "diameter")?;
    let details = data["features"]
        .as_array()
        .ok_or("Missing riser features")?;
    let h = n(data, "height")?;
    let mut specs = vec![
        json!({"id":"bovenkant","label":"Bovenkant","axis":point([0.,0.,1.]),"root":point([0.,0.,h])}),
        json!({"id":"voet","label":"Voet","axis":point([0.,0.,-1.]),"root":point([0.,0.,0.])}),
    ];
    let mut points = Vec::new();
    for p in plan {
        points.push([n(p, "x")?, n(p, "y")?]);
    }
    let mut features = Vec::new();
    for f in details {
        let inward = vector(&f["inward"])?;
        let mut contour = Vec::new();
        for p in f["tongueWorldContour"]
            .as_array()
            .ok_or("Missing tongue contour")?
        {
            let v = vector(p)?;
            let d = std::array::from_fn(|i| v[i] - origin[i]);
            contour.push([dot(x_axis, d), dot(y_axis, d), dot(z_axis, d)]);
        }
        features.push(([dot(inward, x_axis), dot(inward, y_axis)], contour));
    }
    let area: f64 = points
        .iter()
        .zip(points.iter().cycle().skip(1))
        .map(|(a, b)| a[0] * b[1] - a[1] * b[0])
        .sum();
    let mut count = [0, 0];
    let mut detail_sides = Vec::new();
    for (i, (a, b)) in points.iter().zip(points.iter().cycle().skip(1)).enumerate() {
        let dx = b[0] - a[0];
        let dy = b[1] - a[1];
        let len = dx.hypot(dy);
        if len < EPS || dx.abs() / len < EPS {
            continue;
        }
        let axis = [area.signum() * dy / len, -area.signum() * dx / len, 0.];
        let (side, k) = if axis[1] > 0. {
            ("links", 0)
        } else {
            ("rechts", 1)
        };
        count[k] += 1;
        let number = count[k];
        let next = (i + 1) % points.len();
        let edge = json!([{"x":a[0],"y":a[1]},{"x":b[0],"y":b[1]}]);
        let cut = if let Some(cut) = data["cut"].as_array() {
            Some(cut.iter().all(|p| {
                [a, b].iter().any(|q| {
                    let x = p["x"].as_f64().unwrap_or(f64::NAN);
                    let y = p["y"].as_f64().unwrap_or(f64::NAN);
                    (x - q[0]).hypot(y - q[1]) < 0.001
                })
            }))
        } else {
            None
        };
        let suffix = if cut == Some(true) {
            " · zaagsnede aan de spilzijde"
        } else {
            ""
        };
        let mut spec = json!({"id":format!("{side}-{number}"),"label":format!("Kop {side} · vlak {number}{suffix}"),"side":side,"axis":point(axis),"root":plan[i],"endEdge":edge});
        if let Some(c) = cut {
            spec["newelSideCut"] = json!(c);
        }
        specs.push(spec);
        for (corner, other, index) in [(a, b, i), (b, a, next)] {
            let prev = points[(index + points.len() - 1) % points.len()];
            let after = points[(index + 1) % points.len()];
            let turn = area.signum()
                * ((corner[0] - prev[0]) * (after[1] - prev[1])
                    - (corner[1] - prev[1]) * (after[0] - prev[0]));
            if turn >= -EPS {
                continue;
            }
            let tangent = [
                (other[0] - corner[0]) / len,
                (other[1] - corner[1]) / len,
                0.,
            ];
            if let Some((_, contour)) = features
                .iter()
                .find(|(n, _)| n[0] * axis[0] + n[1] * axis[1] > 1. - EPS)
            {
                let gap = contour
                    .iter()
                    .map(|p| tangent[0] * (p[0] - corner[0]) + tangent[1] * (p[1] - corner[1]))
                    .fold(f64::INFINITY, f64::min);
                if gap < tool + 0.001 && !detail_sides.contains(&side) {
                    detail_sides.push(side);
                }
            } else if features
                .iter()
                .any(|(n, _)| n[1] != 0. && n[1].signum() == axis[1].signum())
            {
                let idx = index + 1;
                specs.push(json!({"id":format!("{side}-flank-{number}-{idx}"),"label":format!("Kop {side} · flank {number} bij knik {idx}"),
                  "side":side,"axis":point(tangent),"normal":point(axis),"root":plan[index],"endEdge":edge,"flank":true}));
            }
        }
    }
    let detail_diameter = data["detailDiameter"].as_f64().unwrap_or(f64::INFINITY);
    for spec in &mut specs {
        spec["detail"] = json!(
            detail_sides.contains(&spec["side"].as_str().unwrap_or("")) && detail_diameter < tool
        );
    }
    Ok(json!({"specs":specs,"detailSides":detail_sides}))
}
