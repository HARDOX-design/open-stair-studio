use crate::{
    number, point,
    supplier_stations::{map_supplier_stations, supplier_planes},
};
use serde_json::{json, Value};

fn list(v: &Value) -> Result<&Vec<Value>, String> {
    v.as_array()
        .ok_or_else(|| "Missing supplier survey stations".into())
}
fn coord(v: &Value, i: usize) -> f64 {
    v[i].as_f64().unwrap_or_default()
}
struct Map {
    knots: [Vec<f64>; 2],
    aa: bool,
}
impl Map {
    fn new(v: &Value, aa: bool) -> Result<Self, String> {
        let pairs = |key| -> Result<Vec<f64>, String> {
            Ok(list(&v[key])?
                .iter()
                .flat_map(|p| [coord(p, 0), coord(p, 1)])
                .collect())
        };
        Ok(Self {
            knots: [pairs("x")?, pairs("y")?],
            aa,
        })
    }
    fn at(&self, i: usize, p: f64) -> f64 {
        map_supplier_stations(self.aa, &self.knots[i], &[p])[0]
    }
    fn xy(&self, p: &Value) -> Value {
        point(self.at(0, number(p, "x")), self.at(1, number(p, "y")))
    }
}
fn plane(row: &[f64; 6]) -> Value {
    let p = supplier_planes(row);
    json!({"n":point(p[0],p[1]),"c":p[2]})
}
pub fn devries_newel(s: &Value, reference: &Value) -> Result<Value, String> {
    let corner = s["singleQuarterModel"].as_str().ok_or("Missing corner")?;
    let prefix = format!("{corner}Newel");
    let field = |s: &Value, key: &str| number(s, &format!("{prefix}{key}"));
    let length = field(s, "Width");
    let width = field(s, "Depth");
    let t = number(s, "stringerThickness");
    let inside = number(s, "outerLength") - number(s, "width") + t;
    let side = number(s, "width") - t;
    let cx = inside + 14.0 - field(reference, "Depth") / 2.0 + field(s, "OffsetAcross");
    let cy = side - 14.0 + field(reference, "Width") / 2.0 + field(s, "OffsetAlong");
    let (xmin, xmax, ymin, ymax) = (
        cx - width / 2.0,
        cx + width / 2.0,
        cy - length / 2.0,
        cy + length / 2.0,
    );
    let low = field(s, "Base");
    let high = field(s, "Top");
    let mark = s["mark"].as_str().unwrap_or("undefined");
    Ok(
        json!({"corner":corner,"id":format!("{mark}-SP-01"),"name":"Hoekspil","length":length,"width":width,"height":high-low,"lowerZ":low,"upperZ":high,
        "xMin":xmin,"xMax":xmax,"yMin":ymin,"yMax":ymax,"points":[point(xmin,ymin),point(xmax,ymin),point(xmax,ymax),point(xmin,ymax)],"housing":field(s,"Housing"),"clearance":field(s,"Clearance")}),
    )
}
pub fn devries(v: &Value) -> Result<Value, String> {
    let s = &v["stair"];
    let map = Map::new(&v["knots"], false)?;
    let mut planes = vec![];
    for (i, p) in list(&v["stations"])?.iter().enumerate() {
        let mut ax = map.at(0, coord(p, 0));
        let mut ay = map.at(1, coord(p, 1));
        let mut bx = map.at(0, coord(p, 2));
        let mut by = map.at(1, coord(p, 3));
        if i < 5 || s["singleQuarterModel"] == "upper" && i == 5 {
            ax = 65.0 + i as f64 * number(s, "going");
            bx = ax;
        }
        if i >= 11 {
            ay = number(s, "outerDepth")
                - number(s, "riserThickness")
                - (15.0 - i as f64) * number(s, "going");
            by = ay;
        }
        planes.push(plane(&[
            ax,
            ay,
            bx,
            by,
            coord(&s["singleQuarterRotations"], i),
            coord(&s["singleQuarterOffsets"], i) - number(s, "nosing") + number(s, "wel")
                - number(v, "wel"),
        ]));
    }
    let mut args = v.clone();
    args["planes"] = json!(planes);
    super::supplier_model::devries(&args)
}

pub fn aa(v: &Value) -> Result<Value, String> {
    let s = &v["stair"];
    let src = &v["source"];
    let map = Map::new(&v["knots"], true)?;
    let hand = if s["turnDirection"] == "right" {
        -1.0
    } else {
        1.0
    };
    let mirror = |x, y| point(map.at(0, x), hand * map.at(1, y));
    let mut faces: [Vec<Value>; 2] = [vec![], vec![]];
    let mut newels = vec![];
    let mut add = |axis: usize, face: f64, inward: f64| {
        faces[axis].push(json!({"face":face,"liveMouth":map.at(axis,face),"inward":inward}))
    };
    for b in list(&src["beams"])? {
        let data = &b[1];
        match b[0].as_str() {
            Some("Boom 1 Rechts") => add(1, coord(data, 4), -1.0),
            Some("Boom 1 Links") => add(1, coord(data, 1), 1.0),
            Some("Boom 2 Rechts") => add(0, coord(data, 0), 1.0),
            Some("Boom 2 Links") => add(0, coord(data, 3), -1.0),
            _ => {}
        }
    }
    let mark = s["mark"].as_str().unwrap_or_default();
    for p in list(&src["posts"])? {
        let name = p[0].as_str().unwrap_or_default();
        let post = &p[1];
        let plan = list(&post["plan"])?;
        for axis in 0..2 {
            let coords = plan.iter().map(|q| coord(q, axis));
            add(axis, coords.clone().fold(f64::INFINITY, f64::min), 1.0);
            add(axis, coords.fold(f64::NEG_INFINITY, f64::max), -1.0);
        }
        let low = number(post, "bottom") * number(s, "floorHeight") / 2960.0;
        let high = number(post, "top") * number(s, "floorHeight") / 2960.0;
        let points = plan
            .iter()
            .map(|q| mirror(coord(q, 0), coord(q, 1)))
            .collect::<Vec<_>>();
        let mut stock = crate::post_contours(
            &json!({"kind":"stock","points":points,"lowerZ":low,"upperZ":high}),
        )?;
        let fields = json!({"id":format!("{mark}-SP-{name}"),"corner":name,"name":format!("Spil {name}"),"lowerZ":low,"upperZ":high,"housing":s["aaHousingDepth"],"clearance":0,"connectedTreadIds":[],"pockets":[]});
        for (k, v) in fields.as_object().unwrap() {
            stock[k] = v.clone();
        }
        newels.push(stock);
    }
    let mut raw = vec![];
    let mut fronts = vec![];
    for outline in list(&src["outlines"])? {
        let cleaned =
            crate::contour_boolean::contour_boolean(&json!({"op":"union","groups":[[[outline]]]}))?;
        let ring = list(&cleaned[0][0])?;
        let contour = ring
            .iter()
            .take(ring.len().saturating_sub(1))
            .map(|p| point(coord(p, 0), coord(p, 1)))
            .collect::<Vec<_>>();
        if contour.len() < 3 {
            return Err("Ongeldige AA-broncontour".into());
        }
        let mut edges = contour
            .iter()
            .zip(contour.iter().cycle().skip(1))
            .map(|(a, b)| {
                let (ax, ay, bx, by) = (
                    number(a, "x"),
                    number(a, "y"),
                    number(b, "x"),
                    number(b, "y"),
                );
                (
                    (bx - ax).hypot(by - ay),
                    (ax + bx) / 2.0 + (ay + by) / 2.0,
                    [ax, ay, bx, by, 0.0, 0.0],
                )
            })
            .collect::<Vec<_>>();
        edges.sort_by(|a, b| b.0.total_cmp(&a.0));
        fronts.push(if edges[0].1 < edges[1].1 {
            edges[0].2
        } else {
            edges[1].2
        });
        raw.push(contour);
    }
    let cap = &src["cap"];
    let riser = &src["riser"];
    fronts.push([
        coord(cap, 0),
        coord(cap, 1),
        coord(cap, 3),
        coord(cap, 1),
        0.0,
        0.0,
    ]);
    let diagonal = list(&src["diagonal"])?;
    let first = coord(&src["diagonal"], 0) - 1.0;
    let last = diagonal.last().and_then(Value::as_f64).unwrap_or_default();
    let mut rows = vec![];
    let mut planes = vec![];
    for (i, f) in fronts.iter().enumerate() {
        let index = i as f64;
        let shift = if index < first {
            index * (number(s, "going") - 220.0)
        } else if index >= last {
            (index - 15.0) * (number(s, "going") - 220.0)
        } else {
            0.0
        };
        planes.push(plane(&[
            map.at(0, f[0]),
            map.at(1, f[1]),
            map.at(0, f[2]),
            map.at(1, f[3]),
            coord(&s["singleQuarterRotations"], i),
            coord(&s["singleQuarterOffsets"], i) - number(s, "nosing") + shift,
        ]));
        if i == raw.len() {
            break;
        }
        let mut path = raw[i].clone();
        path.extend([point(f[0], f[1]), point(f[2], f[3])]);
        let mut rear = plane(&fronts[i + 1]);
        rear["c"] = json!(number(&rear, "c") + 40.0);
        rows.push(json!({"reference":[plane(f),rear],"mapped":path.iter().map(|p|map.xy(p)).collect::<Vec<_>>(),"source":path}));
    }
    let (a, b, c, d) = (
        map.at(0, coord(cap, 0)),
        map.at(1, coord(cap, 1)),
        map.at(0, coord(cap, 3)),
        map.at(1, coord(cap, 4)),
    );
    let args = json!({"stair":s,"planes":planes,"rows":rows,"faces":{"x":faces[0],"y":faces[1]},"capRect":[point(a,b),point(c,b),point(c,d),point(a,d)],"frontY":b,"riserLeft":map.at(0,coord(riser,0)),"riserRight":map.at(0,coord(riser,3))});
    let mut model = super::supplier_model::aa_layout(&args)?;
    let beam = |name| {
        list(&src["beams"])
            .unwrap()
            .iter()
            .find(|row| row[0] == name)
            .map(|p| &p[1])
    };
    let inside = coord(beam("Boom 1 Links").ok_or("Missing AA inner cheek")?, 1);
    let outer = coord(beam("Boom 2 Rechts").ok_or("Missing AA outer cheek")?, 0);
    let corner = beam("Boom 2 Links")
        .map(|b| coord(b, 3))
        .unwrap_or_else(|| coord(cap, 0) + 12.0);
    let end = coord(&src["size"], 1);
    model["newels"] = json!(newels);
    model["rails"] = json!([
        [mirror(0.0, 38.0), mirror(outer, 38.0), mirror(outer, end)],
        [
            mirror(0.0, inside),
            mirror(corner, inside),
            mirror(corner, end)
        ]
    ]);
    Ok(model)
}
