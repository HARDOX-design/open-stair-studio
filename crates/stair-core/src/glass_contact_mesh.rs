// MITC4 plate mesh with two finite compression-only Winkler supports. Units: N, mm.
use super::glass_plate::{glass_element, glass_factor, glass_solve};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap};

pub(super) struct Plate {
    pub width: f64,
    pub depth: f64,
    pub ply: f64,
    pub plies: f64,
    pub bedding: f64,
    pub patch: f64,
    pub pad_width: f64,
    pub inset: f64,
    pub start: f64,
    pub end: f64,
    pub dead: f64,
    pub point: f64,
    pub live: f64,
}

impl Plate {
    pub fn from_value(v: &Value) -> Option<Self> {
        let number = |key: &str| v.get(key)?.as_f64().filter(|x| x.is_finite());
        let p = Self {
            width: number("width")?,
            depth: number("depth")?,
            ply: number("ply")?,
            plies: number("plies")?,
            bedding: number("bedding")?,
            patch: number("patch")?,
            pad_width: number("padWidth")?,
            inset: number("padInset")?,
            start: number("padStart")?,
            end: number("padEnd")?,
            dead: number("areaLoad")?,
            point: number("pointLoad")?,
            live: if v.get("uniformLiveLoad").is_none() {
                0.
            } else {
                number("uniformLiveLoad")?
            },
        };
        ([
            p.width,
            p.depth,
            p.ply,
            p.plies,
            p.bedding,
            p.patch,
            p.pad_width,
        ]
        .iter()
        .all(|v| *v > 0.)
            && p.plies.fract() == 0.
            && p.plies <= 8.
            && p.patch <= p.width.min(p.depth)
            && p.inset >= 0.
            && p.inset + p.pad_width <= p.width / 2.
            && p.start >= 0.
            && p.end <= p.depth
            && p.start < p.end
            && p.dead >= 0.
            && p.point >= 0.
            && p.live >= 0.
            && p.dead + p.live > 0.
            && p.dead + p.point > 0.)
            .then_some(p)
    }
}

fn axis(length: f64, required: &[f64], target: f64, patch: f64) -> Vec<f64> {
    let mut cuts = vec![0., length];
    cuts.extend(required);
    cuts.sort_by(f64::total_cmp);
    cuts.dedup();
    for x in [
        patch,
        length - patch,
        (length - patch) / 2.,
        (length + patch) / 2.,
    ] {
        if x > 0.
            && x < length
            && cuts
                .iter()
                .all(|&v| (x - v).abs() > 2.0_f64.min(target / 8.))
        {
            cuts.push(x);
        }
    }
    cuts.sort_by(f64::total_cmp);
    let mut points = vec![0.];
    for pair in cuts.windows(2) {
        let start = pair[0];
        let span = pair[1] - start;
        let spacing = target
            * if span > length * 0.23 && length > 5. * patch {
                1.35
            } else {
                1.
            };
        let count = (span / spacing - 1e-10).ceil() as usize;
        for i in 1..=count {
            points.push(if i == count {
                pair[1]
            } else {
                start + span * i as f64 / count as f64
            });
        }
    }
    points
}

struct Cell {
    x: f64,
    y: f64,
    dx: f64,
    dy: f64,
    vertical: [usize; 4],
}
struct Support {
    x: f64,
    y: f64,
    area: f64,
    vertical: [usize; 4],
    shape: [f64; 4],
}
pub(super) struct Mesh {
    nx: usize,
    ny: usize,
    stride: usize,
    stiffness: Vec<f64>,
    pressure: Vec<f64>,
    cells: Vec<Cell>,
    supports: Vec<Support>,
    support_nodes: BTreeSet<usize>,
    cache: Vec<(Vec<bool>, Vec<f64>)>,
}

fn shape(u: f64, v: f64) -> [f64; 4] {
    [(1. - u) * (1. - v), u * (1. - v), u * v, (1. - u) * v]
}

impl Mesh {
    pub fn new(p: &Plate, target: f64) -> Option<Self> {
        let xs = axis(p.depth, &[p.start, p.end], target, p.patch);
        let ys = axis(
            p.width,
            &[
                p.inset,
                p.inset + p.pad_width,
                p.width - p.inset - p.pad_width,
                p.width - p.inset,
            ],
            target,
            p.patch,
        );
        let (nx, ny) = (xs.len(), ys.len());
        let nodes = nx * ny;
        let stride = 3 * nx.min(ny) + 6;
        if nodes > 5500 || 3 * nodes * stride > 2500000 {
            return None;
        }
        let index = |i: usize, j: usize| if nx <= ny { j * nx + i } else { i * ny + j };
        let mut mesh = Self {
            nx: nx - 1,
            ny: ny - 1,
            stride,
            stiffness: vec![0.; 3 * nodes * stride],
            pressure: vec![0.; 3 * nodes],
            cells: vec![],
            supports: vec![],
            support_nodes: BTreeSet::new(),
            cache: vec![],
        };
        let mut computed = HashMap::new();
        let spacing = 8.0_f64
            .min(target * 0.7)
            .min(p.pad_width / 5.)
            .min((p.end - p.start) / 5.);
        let gauss = 1. / 3.0_f64.sqrt();
        for i in 0..nx - 1 {
            for j in 0..ny - 1 {
                let (x, y) = (xs[i], ys[j]);
                let (dx, dy) = (xs[i + 1] - x, ys[j + 1] - y);
                let vertical = [
                    index(i, j),
                    index(i + 1, j),
                    index(i + 1, j + 1),
                    index(i, j + 1),
                ]
                .map(|n| 3 * n);
                let key = (format!("{dx:.8}"), format!("{dy:.8}"));
                let k = computed
                    .entry(key)
                    .or_insert_with(|| glass_element(dx, dy, p.plies, p.ply));
                for u in 0..12 {
                    for v in 0..12 {
                        let row = vertical[u / 3] + u % 3;
                        let col = vertical[v / 3] + v % 3;
                        if row >= col {
                            mesh.stiffness[row * stride + row - col] += k[u * 12 + v];
                        }
                    }
                }
                for dof in vertical {
                    mesh.pressure[dof] += dx * dy / 4.;
                }
                let (xm, ym) = (x + dx / 2., y + dy / 2.);
                if xm >= p.start
                    && xm <= p.end
                    && ((ym >= p.inset && ym <= p.inset + p.pad_width)
                        || (ym >= p.width - p.inset - p.pad_width && ym <= p.width - p.inset))
                {
                    mesh.support_nodes.extend(vertical);
                    let mx = (dx / spacing).ceil() as usize;
                    let my = (dy / spacing).ceil() as usize;
                    let area = dx * dy / (4 * mx * my) as f64;
                    for a in 0..mx {
                        for b in 0..my {
                            for gx in [-gauss, gauss] {
                                for gy in [-gauss, gauss] {
                                    let u = (a as f64 + (1. + gx) / 2.) / mx as f64;
                                    let v = (b as f64 + (1. + gy) / 2.) / my as f64;
                                    mesh.supports.push(Support {
                                        x: x + u * dx,
                                        y: y + v * dy,
                                        area,
                                        vertical,
                                        shape: shape(u, v),
                                    });
                                }
                            }
                        }
                    }
                }
                mesh.cells.push(Cell {
                    x,
                    y,
                    dx,
                    dy,
                    vertical,
                });
            }
        }
        Some(mesh)
    }

    pub fn dimensions(&self) -> Value {
        json!({"nx":self.nx,"ny":self.ny})
    }

    fn factored_solution(
        &mut self,
        active: &[bool],
        bedding: f64,
        rhs: &[f64],
    ) -> Option<Vec<f64>> {
        let cached = self.cache.iter().position(|(key, _)| key == active);
        let index = if let Some(index) = cached {
            index
        } else {
            let mut matrix = self.stiffness.clone();
            for (s, &supported) in self.supports.iter().zip(active) {
                if !supported {
                    continue;
                }
                let k = bedding * s.area;
                for (j, &row) in s.vertical.iter().enumerate() {
                    for (l, &col) in s.vertical.iter().enumerate() {
                        if row >= col {
                            matrix[row * self.stride + row - col] += k * s.shape[j] * s.shape[l];
                        }
                    }
                }
            }
            let factor = glass_factor(matrix, self.stride);
            if factor.is_empty() {
                return None;
            }
            // Retain full contact for reuse by all load placements.
            if self.cache.len() >= 3 {
                self.cache.remove(1);
            }
            self.cache.push((active.to_vec(), factor));
            self.cache.len() - 1
        };
        Some(glass_solve(&self.cache[index].1, rhs.to_vec(), self.stride))
    }

    fn patch_load(&self, p: &Plate, site: [f64; 2], rhs: &mut [f64]) {
        for c in &self.cells {
            let x0 = c.x.max(site[0]);
            let x1 = (c.x + c.dx).min(site[0] + p.patch);
            let y0 = c.y.max(site[1]);
            let y1 = (c.y + c.dy).min(site[1] + p.patch);
            if x0 >= x1 || y0 >= y1 {
                continue;
            }
            let weights = shape(
                (0.5 * (x0 + x1) - c.x) / c.dx,
                (0.5 * (y0 + y1) - c.y) / c.dy,
            );
            let f = p.point * (x1 - x0) * (y1 - y0) / (p.patch * p.patch);
            for (dof, weight) in c.vertical.into_iter().zip(weights) {
                rhs[dof] += f * weight;
            }
        }
    }

    fn response(&self, p: &Plate, u: &[f64]) -> Value {
        let mut peaks = [0.; 4];
        let mut locations = [None; 4];
        let nu: f64 = 0.23;
        for c in &self.cells {
            let a = c.vertical.map(|d| u[d + 1]);
            let b = c.vertical.map(|d| u[d + 2]);
            let w = c.vertical.map(|d| u[d]);
            // Affine stresses attain their extreme absolute principal value at a corner.
            for i in 0..4 {
                let (j, j2) = if i < 2 { (0, 1) } else { (3, 2) };
                let (k, k2) = if i == 0 || i == 3 { (0, 3) } else { (1, 2) };
                let xx = (a[j2] - a[j]) / c.dx;
                let yy = (b[k2] - b[k]) / c.dy;
                let xy = (a[k2] - a[k]) / c.dy + (b[j2] - b[j]) / c.dx;
                let f = 70000. * p.ply / (2. * (1. - nu.powi(2)));
                let sx = f * (xx + nu * yy);
                let sy = f * (yy + nu * xx);
                let t = f * (1. - nu) * xy / 2.;
                let principal = ((sx + sy) / 2.).abs() + ((sx - sy) / 2.).hypot(t);
                let gx = (w[j2] - w[j]) / c.dx - (a[j] + a[j2]) / 2.;
                let gy = (w[k2] - w[k]) / c.dy - (b[k] + b[k2]) / 2.;
                let tau = 1.5 * (5. / 6.) * 70000. / (2. * (1. + nu)) * gx.hypot(gy);
                let bound = principal / 2. + (principal / 2.).hypot(tau);
                let xy = [
                    if k == 0 { c.x } else { c.x + c.dx },
                    if j == 0 { c.y } else { c.y + c.dy },
                ];
                for (n, value) in [principal, w[i].abs(), tau, bound].into_iter().enumerate() {
                    if value > peaks[n] {
                        peaks[n] = value;
                        locations[n] = Some(xy);
                    }
                }
            }
        }
        let coords = locations.map(|v| v.map(|[x, y]| json!({"x":x,"y":y})));
        json!({"stressMPa":peaks[0],"deflectionMm":peaks[1],"shearMPa":peaks[2],"principalBoundMPa":peaks[3],
            "stressAt":coords[0],"movementAt":coords[1],"shearAt":coords[2],"boundAt":coords[3]})
    }

    pub fn load_case(&mut self, p: &Plate, site: Option<[f64; 2]>) -> Value {
        let q = p.dead + if site.is_none() { p.live } else { 0. };
        let point = if site.is_some() { p.point } else { 0. };
        let distributed = q * p.depth * p.width;
        let total = distributed + point;
        let cx =
            (distributed * p.depth / 2. + point * site.map_or(0., |s| s[0] + p.patch / 2.)) / total;
        let cy =
            (distributed * p.width / 2. + point * site.map_or(0., |s| s[1] + p.patch / 2.)) / total;
        let failure =
            |code: &str, reason: &str| json!({"stable":false,"failureCode":code,"reason":reason});
        if cx <= p.start || cx >= p.end || cy <= p.inset || cy >= p.width - p.inset {
            return failure(
                "tipping",
                "De lastresultante valt buiten het vlak tussen de uiterste druklijnen.",
            );
        }
        let mut rhs: Vec<_> = self.pressure.iter().map(|f| f * q).collect();
        if let Some(position) = site {
            self.patch_load(p, position, &mut rhs);
        }
        let mut active = vec![true; self.supports.len()];
        for iteration in 1..=35 {
            let Some(u) = self.factored_solution(&active, p.bedding, &rhs) else {
                return failure("contact", "Geen stabiel drukcontact op dit net.");
            };
            let (mut reaction, mut mx, mut my, mut peak, mut contact, mut area) =
                (0., 0., 0., 0.0_f64, 0., 0.);
            let mut changed = false;
            for (i, s) in self.supports.iter().enumerate() {
                let w = s
                    .vertical
                    .iter()
                    .zip(s.shape)
                    .map(|(&d, n)| u[d] * n)
                    .sum::<f64>();
                let pressure = 0.0_f64.max(w) * p.bedding;
                let force = pressure * s.area;
                if w.abs() > 1e-9 && active[i] != (w > 0.) {
                    active[i] = w > 0.;
                    changed = true;
                }
                reaction += force;
                mx += force * s.x;
                my += force * s.y;
                peak = peak.max(pressure);
                area += s.area;
                if w > 0. {
                    contact += s.area;
                }
            }
            if !changed {
                for &dof in &self.support_nodes {
                    peak = peak.max(u[dof] * p.bedding);
                }
                let error = (reaction / total - 1.)
                    .abs()
                    .max((mx - total * cx).abs() / (total * p.depth))
                    .max((my - total * cy).abs() / (total * p.width));
                if !error.is_finite() || error >= 1e-5 {
                    return failure(
                        "equilibrium",
                        "Kracht- of momentevenwicht haalt de numerieke tolerantie.",
                    );
                }
                let mut out = self.response(p, &u);
                out["stable"] = true.into();
                out["equilibriumError"] = error.into();
                out["contactPressureMPa"] = peak.into();
                out["contactFraction"] = (contact / area).into();
                out["reactionN"] = reaction.into();
                out["iterations"] = iteration.into();
                return out;
            }
        }
        failure("contact", "Drukcontact convergeert niet op dit net.")
    }
}
