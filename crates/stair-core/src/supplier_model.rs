use crate::{geometry_json, going_band, number, point, tread_contours};
use serde_json::{json, Value};
use wasm_bindgen::prelude::*;

fn build_tread(v: &Value) -> Result<Value, String> {
    let right = v["right"] == true;
    let reflect = |p: &Value| {
        point(
            number(p, "x"),
            number(p, "y") * if right { -1.0 } else { 1.0 },
        )
    };
    let front = &v["normal"];
    let rear = &v["rearNormal"];
    let step = v["step"].as_u64().ok_or("Missing tread number")?;
    let mark = v["mark"].as_str().ok_or("Missing stair mark")?;
    let stock = tread_contours::tread_contours(
        &json!({"kind":"handed","right":right,"profile":v["profile"]}),
    )?;
    let area = number(&stock, "area");
    let thickness = number(v, "thickness");
    let start = &v["start"];
    let end = &v["end"];
    let center = point(
        (number(start, "x") + number(end, "x")) / 2.0,
        (number(start, "y") + number(end, "y")) / 2.0,
    );
    let cross = number(front, "x") * number(rear, "y") - number(front, "y") * number(rear, "x");
    let front_edge: Vec<_> = v["edge"]
        .as_array()
        .ok_or("Missing tread front edge")?
        .iter()
        .map(reflect)
        .collect();
    let mut tread = json!({
        "id":format!("{mark}-TD-{step:02}"), "flightIndex":0,"step":step,"level":step,
        "points":stock["points"],"area":area,"length":stock["length"],"width":stock["width"],
        "elevation":number(v,"rise")*step as f64,"thickness":thickness,"volume":area*thickness/1e9,
        "center":reflect(&center),"direction":reflect(front),"frontEdge":front_edge,
        "isWinder":cross.abs()>if v["aa"]==true {0.001} else {0.00001},
        "depthAtWalkline":v["depth"],"goingAtWalkline":v["going"],"narrowDepth":v["narrow"],
        "eligibleAt170Mm":going_band::going_band_width(&v["opening"],front,&v["goingContour"],170.0)
    });
    for key in ["riserSeat", "exitRiserSeat", "windingDistribution"] {
        if let Some(value) = v.get(key) {
            tread[key] = value.clone();
        }
    }
    Ok(tread)
}
use crate::contour_boolean::contour_boolean;

type Loop = Vec<Value>;
const EPS: f64 = 1e-6;

fn list(v: &Value) -> Result<&Vec<Value>, String> {
    v.as_array()
        .ok_or_else(|| "Missing supplier polygon".into())
}
fn x(p: &Value) -> f64 {
    number(p, "x")
}
fn y(p: &Value) -> f64 {
    number(p, "y")
}
fn dot(p: &Value, n: &Value) -> f64 {
    x(p) * x(n) + y(p) * y(n)
}
fn area(p: &[Value]) -> f64 {
    p.iter()
        .zip(p.iter().cycle().skip(1))
        .map(|(a, b)| x(a) * y(b) - y(a) * x(b))
        .sum::<f64>()
        / 2.0
}
fn midpoint(a: &Value, b: &Value) -> Value {
    point((x(a) + x(b)) / 2.0, (y(a) + y(b)) / 2.0)
}
fn rect(a: f64, b: f64, c: f64, d: f64) -> Loop {
    vec![point(a, b), point(c, b), point(c, d), point(a, d)]
}
fn group(p: &[Value]) -> Value {
    json!([[p.iter().map(|q| [x(q), y(q)]).collect::<Vec<_>>()]])
}
fn outer(poly: &Value) -> Result<Loop, String> {
    let ring = list(&poly[0])?;
    Ok(ring
        .iter()
        .take(ring.len().saturating_sub(1))
        .map(|p| {
            point(
                p[0].as_f64().unwrap_or_default(),
                p[1].as_f64().unwrap_or_default(),
            )
        })
        .collect())
}
fn hand(p: &Value, right: bool) -> Value {
    point(x(p), if right { -y(p) } else { y(p) })
}
fn mirror(p: &[Value], right: bool) -> Loop {
    let mut result = p.iter().map(|q| hand(q, right)).collect::<Loop>();
    if area(&result) < 0.0 {
        result.reverse();
    }
    result
}
fn edge_on(p: &[Value], plane: &Value, d: f64) -> Option<[Value; 2]> {
    let n = &plane["n"];
    let mut hits = p
        .iter()
        .filter(|q| (dot(q, n) - number(plane, "c") - d).abs() < EPS)
        .collect::<Vec<_>>();
    let tangent = |p: &Value| -x(p) * y(n) + y(p) * x(n);
    hits.sort_by(|a, b| tangent(a).total_cmp(&tangent(b)));
    (hits.len() >= 2).then(|| [hits[0].clone(), hits[hits.len() - 1].clone()])
}

struct QuarterStock {
    stock: Loop,
    exposed: Value,
    recessed: Value,
}
impl QuarterStock {
    fn cut(
        &self,
        from: &Value,
        d0: f64,
        to: &Value,
        d1: f64,
        recessed: bool,
        back: Option<&Value>,
    ) -> Result<Loop, String> {
        let mut cuts = vec![
            json!({"plane":from,"offset":d0,"sign":1}),
            json!({"plane":to,"offset":d1,"sign":-1}),
        ];
        if let Some(b) = back {
            cuts.push(json!({"plane":b,"offset":0,"sign":-1}));
        }
        let strip = tread_contours(&json!({"kind":"strip","stock":self.stock,"cuts":cuts}))?;
        let strip = list(&strip)?;
        if strip.len() < 3 {
            return Ok(vec![]);
        }
        let wood = if recessed {
            &self.recessed
        } else {
            &self.exposed
        };
        let pieces = contour_boolean(&json!({"op":"intersection","groups":[group(strip),wood]}))?;
        let mut largest = vec![];
        for polygon in list(&pieces)? {
            let candidate = outer(polygon)?;
            if area(&candidate).abs() > area(&largest).abs() {
                largest = candidate
            }
        }
        Ok(largest)
    }
}

pub(super) fn devries(v: &Value) -> Result<Value, String> {
    let s = &v["stair"];
    let post = &v["post"];
    let planes = list(&v["planes"])?;
    if planes.len() != 16 {
        return Err("Expected sixteen surveyed planes".into());
    }
    let right = s["turnDirection"] == "right";
    let l = number(s, "outerLength");
    let d = number(s, "outerDepth");
    let w = number(s, "width");
    let t = number(s, "stringerThickness");
    let inside_x = l - w + t;
    let inside_y = w - t;
    let limit = 2.0 * l.max(d) + w;
    let corridor = group(&[
        point(-limit, t),
        point(l - t, t),
        point(l - t, limit),
        point(inside_x, limit),
        point(inside_x, inside_y),
        point(-limit, inside_y),
    ]);
    let domain = |depth: f64| {
        contour_boolean(
            &json!({"op":"difference","groups":[corridor,group(&rect(number(post,"xMin")+depth,number(post,"yMin")+depth,number(post,"xMax")-depth,number(post,"yMax")-depth))]}),
        )
    };
    let stock = QuarterStock {
        stock: rect(-limit, -limit, limit, limit),
        exposed: domain(0.0)?,
        recessed: domain(number(post, "housing"))?,
    };
    let mut treads = vec![];
    let mut walk = vec![];
    let wel = number(s, "wel");
    let rt = number(s, "riserThickness");
    let entry = v["entry"].as_u64().unwrap_or_default() as usize;
    let winders = v["winders"].as_u64().unwrap_or_default() as usize;
    for i in 0..15 {
        let f = &planes[i];
        let next = &planes[i + 1];
        let n = &f["n"];
        let step = i + 1;
        let profile = stock.cut(f, -wel, next, 0.0, true, None)?;
        let visible = stock.cut(f, -wel, next, 0.0, false, None)?;
        let going = stock.cut(f, -wel, next, -wel, false, None)?;
        let crossed = || {
            format!("De neuslijnen kruisen elkaar of missen de wang bij trede {step}. Controleer grens, hoek en buitenmaten.")
        };
        let front = edge_on(&visible, f, -wel).ok_or_else(crossed)?;
        let back = edge_on(&going, next, -wel).ok_or_else(crossed)?;
        let opening = edge_on(&going, f, -wel).ok_or_else(crossed)?;
        if front
            .iter()
            .any(|p| dot(p, &next["n"]) > number(next, "c") - wel + EPS)
            || back.iter().any(|p| dot(p, n) < number(f, "c") - wel - EPS)
        {
            return Err(crossed());
        }
        let start = midpoint(&opening[0], &opening[1]);
        let end = midpoint(&back[0], &back[1]);
        let ray = |p: &[Value]| {
            tread_contours(
                &json!({"kind":"rayDepth","origin":start,"normal":n,"path":p,"tolerance":EPS,"strict":true}),
            )
        };
        let depth = ray(&visible)?;
        let distance = ray(&going)?;
        if depth.is_null() || distance.as_f64().unwrap_or_default() <= 0.0 {
            return Err(format!("Er is geen beloopbaar vlak bij trede {step}."));
        }
        let seat = |plane: &Value, back: Option<&Value>| -> Result<Value, String> {
            let blank = stock.cut(plane, 0.0, plane, rt, false, None)?;
            let mut seat =
                json!({"direction":hand(&plane["n"],right),"points":mirror(&blank,right)});
            if let Some(b) =
                back.filter(|b| blank.iter().any(|p| dot(p, &b["n"]) > number(b, "c") + EPS))
            {
                let fitted = stock.cut(plane, 0.0, plane, rt, false, Some(b))?;
                let removed = area(&blank).abs() - area(&fitted).abs();
                if let Some(edge) = edge_on(&fitted, b, 0.0).filter(|_| removed > EPS) {
                    seat["riserCornerCut"] = json!({"hostId":format!("{}-TD-{step:02}",s["mark"].as_str().unwrap_or_default()),"areaMm2":removed,"edge":edge.iter().map(|p|hand(p,right)).collect::<Loop>()});
                }
                seat["points"] = json!(mirror(&fitted, right));
            }
            if list(&seat["points"])?.len() < 3 {
                return Err(format!(
                    "Het stootbord verliest de aansluiting op de wang bij trede {step}."
                ));
            }
            Ok(seat)
        };
        let edge = edge_on(&profile, f, -wel)
            .ok_or("De trede verliest zijn voorrand door de ingestelde spilverbinding.")?;
        let narrow = tread_contours(
            &json!({"kind":"surveyedSide","path":visible,"front":f,"offset":-wel,"rear":next}),
        )?;
        if narrow.as_f64().unwrap_or_default() < EPS {
            return Err(format!("De zijaansluiting van trede {step} valt weg. Controleer de neuslijnen bij de hoekspil."));
        }
        let mut args = json!({"mark":s["mark"],"step":step,"rise":number(s,"floorHeight")/16.0,"thickness":s["treadThickness"],"right":right,"profile":profile,"start":start,"end":end,"normal":n,"rearNormal":next["n"],"edge":edge,"opening":opening,"goingContour":going,"going":distance,"depth":depth,"narrow":narrow,"riserSeat":seat(f,(s["riserJoint"]=="rear-butt").then_some(next))?});
        if i == 14 {
            args["exitRiserSeat"] = seat(next, None)?;
        }
        if (entry..entry + winders).contains(&i) {
            let offset = |i: usize| s["singleQuarterOffsets"][i].as_f64().unwrap_or_default();
            args["windingDistribution"] = json!({"quarter":s["singleQuarterModel"],"index":i-entry+1,"frontOffsetMm":offset(i),"backOffsetMm":offset(i+1)});
        }
        let tread = build_tread(&args)?;
        if number(&tread, "area") <= EPS {
            return Err(format!(
                "De zaagcontour van trede {step} heeft geen oppervlak."
            ));
        }
        treads.push(tread);
        walk.push(hand(&start, right));
        if i == 14 {
            walk.push(hand(&end, right));
        }
    }
    let last = &planes[15];
    let cap = mirror(&stock.cut(last, -wel, last, rt, false, None)?, right);
    let rails = [
        vec![point(0.0, t), point(l - t, t), point(l - t, d)],
        vec![
            point(0.0, inside_y),
            point(number(post, "xMin"), inside_y),
            point(number(post, "xMin"), number(post, "yMin")),
            point(number(post, "xMax"), number(post, "yMin")),
            point(number(post, "xMax"), number(post, "yMax")),
            point(inside_x, number(post, "yMax")),
            point(inside_x, d),
        ],
    ]
    .map(|r| r.iter().map(|q| hand(q, right)).collect::<Loop>());
    Ok(json!({"treads":treads,"walkline":walk,"floorNosingPlan":cap,"rails":rails}))
}

#[wasm_bindgen]
pub fn supplier_layout_json(input: &str) -> Result<String, JsValue> {
    geometry_json(input, |v| {
        Ok(
            match if v["kind"] == "newelBlank" {
                crate::supplier_survey::devries_newel(&v["stair"], &v["reference"])
            } else if v["kind"] == "aaConnections" {
                crate::supplier_post::aa_connections(v)
            } else if v["kind"] == "aaBeamJoints" {
                crate::supplier_joints::beam_joints(v)
            } else if v["kind"] == "aaPostBeams" {
                crate::supplier_joints::post_beams(v)
            } else if v["kind"] == "section" {
                crate::supplier_plank::section(v)
            } else if v["kind"] == "devriesPost" {
                crate::supplier_post::devries_post(v)
            } else if v["kind"] == "aaPost" {
                crate::supplier_post::aa_shell(v)
            } else if v["kind"] == "plank" {
                crate::supplier_plank::plank(v)
            } else if v["aa"] == true {
                crate::supplier_survey::aa(v)
            } else {
                crate::supplier_survey::devries(v)
            } {
                Ok(model) => model,
                Err(issue) => json!({"issue":issue}),
            },
        )
    })
}
pub(super) fn aa_layout(v: &Value) -> Result<Value, String> {
    let s = &v["stair"];
    let planes = list(&v["planes"])?;
    let rows = list(&v["rows"])?;
    if planes.len() != 16 || rows.len() != 15 {
        return Err("Expected fifteen surveyed AA treads".into());
    }
    let right = s["turnDirection"] == "right";
    let rise = number(s, "floorHeight") / 16.0;
    let thick = number(s, "treadThickness");
    let wel = number(s, "wel");
    let depth = number(s, "aaHousingDepth");
    let mut treads = vec![];
    let mut walk = vec![];
    let mut cap = vec![];
    let mut closure = Value::Null;
    for (i, row) in rows.iter().enumerate() {
        let step = i + 1;
        let front = &planes[i];
        let next = &planes[step];
        let n = &front["n"];
        let back = json!({"n":next["n"],"c":number(next,"c")+wel});
        let projected = tread_contours(
            &json!({"kind":"aa","source":row["source"],"mapped":row["mapped"],"reference":row["reference"],"live":[front,back],"faces":v["faces"],"depth":depth}),
        )?;
        let p = list(&projected)?;
        if p.len() < 5 {
            return Err(format!("Ongeldige zaagcontour bij AA-trede {step}."));
        }
        let (outline, edge) = p.split_at(p.len() - 2);
        let cleaned = contour_boolean(&json!({"op":"union","groups":[group(outline)]}))?;
        let mut contour = vec![];
        if list(&cleaned)?.len() == 1 && list(&cleaned[0])?.len() == 1 {
            contour = outer(&cleaned[0])?;
            if area(&contour) < 0.0 {
                contour.reverse();
            }
        }
        if contour.len() < 3 || area(&contour) < 50.0 {
            return Err(format!("Ongeldige zaagcontour bij AA-trede {step}."));
        }
        let start = midpoint(&edge[0], &edge[1]);
        let dims = tread_contours(
            &json!({"kind":"aaDepths","origin":start,"normal":n,"edge":edge,"next":next,"back":back}),
        )?;
        let stop = number(&dims, "going");
        if stop <= 0.0
            || number(&dims, "depth") <= 0.0
            || edge
                .iter()
                .any(|p| dot(p, &next["n"]) > number(next, "c") + 0.1)
        {
            return Err(format!("De neuslijnen kruisen bij AA-trede {step}. Controleer de verschuivingen en draaihoeken."));
        }
        let end = point(x(&start) + stop * x(n), y(&start) + stop * y(n));
        let mut tread = build_tread(
            &json!({"aa":true,"mark":s["mark"],"step":step,"rise":rise,"thickness":thick,"right":right,"profile":contour,"start":start,"end":end,"normal":n,"rearNormal":back["n"],"edge":edge,"opening":edge,"goingContour":contour,"going":stop,"depth":dims["depth"],"narrow":dims["narrow"]}),
        )?;
        walk.push(hand(&start, right));
        if i == 14 {
            walk.push(hand(&end, right));
            let dx = depth - 12.0;
            let x0 = number(v, "riserLeft") - dx;
            let x1 = number(v, "riserRight") + dx;
            let ny = y(&back["n"]);
            if ny.abs() < 0.5 {
                return Err(
                    "De sluitbordlijn moet de beide oplegzijden van het welstuk snijden.".into(),
                );
            }
            let at = |xv: f64, offset: f64, plane: &Value| {
                point(
                    xv,
                    (number(plane, "c") - xv * x(&plane["n"])) / y(&plane["n"]) + offset,
                )
            };
            let rt = number(s, "riserThickness") / ny;
            let seat = [
                at(x0, 0.0, &back),
                at(x1, 0.0, &back),
                at(x1, rt, &back),
                at(x0, rt, &back),
            ];
            let cap_rect = list(&v["capRect"])?;
            if cap_rect.len() != 4 {
                return Err("Missing AA cap stock".into());
            }
            cap = cap_rect
                .iter()
                .map(|p| {
                    let xv = x(p) - if x(p) == x(&cap_rect[0]) { dx } else { 0.0 };
                    if y(p) == number(v, "frontY") {
                        at(xv, 0.0, next)
                    } else {
                        point(xv, y(p))
                    }
                })
                .collect();
            let limit = y(&cap_rect[2]);
            if cap.iter().all(|p| y(p) >= limit) || seat.iter().any(|p| y(p) > limit + 0.01) {
                return Err("Het sluitbord verlaat de ondergroef van het welstuk.".into());
            }
            cap = mirror(&cap, right);
            closure = json!({"points":mirror(&seat,right),"direction":hand(&back["n"],right),"lowerZ":15.0*rise-thick,"upperZ":number(s,"floorHeight")-thick+7.0});
            tread["exitRiserSeat"] = closure.clone();
        }
        treads.push(tread);
    }
    Ok(json!({"treads":treads,"walkline":walk,"floorNosingPlan":cap,"exitRiserSeat":closure}))
}
