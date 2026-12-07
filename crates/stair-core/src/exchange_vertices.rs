use wasm_bindgen::prelude::*;

pub fn transform(
    vertices: &[f64],
    matrix: &[f64],
    display_mesh: bool,
) -> Result<Vec<f64>, &'static str> {
    let stride = if display_mesh { 6 } else { 3 };
    if matrix.len() != 16 || vertices.len() % stride != 0 {
        return Err("Ongeldige IFCX-meshindeling.");
    }
    let mut result = Vec::with_capacity(vertices.len() / stride * 3);
    for v in vertices.chunks_exact(stride) {
        let world = |i: usize| {
            matrix[i] * v[0] + matrix[i + 4] * v[1] + matrix[i + 8] * v[2] + matrix[i + 12]
        };
        let p = if display_mesh {
            [world(0), -world(2), world(1)]
        } else {
            [world(0), world(1), world(2)]
        };
        if !p.iter().all(|n| n.is_finite()) {
            return Err("Ongeldige IFCX-meshcoördinaat.");
        }
        result.extend(p);
    }
    Ok(result)
}

#[wasm_bindgen]
pub fn exchange_vertices(
    vertices: &[f64],
    matrix: &[f64],
    display_mesh: bool,
) -> Result<Vec<f64>, JsValue> {
    transform(vertices, matrix, display_mesh).map_err(JsValue::from_str)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rotation_translation_normals_and_axis_convention() {
        let m = [
            0., 1., 0., 0., -1., 0., 0., 0., 0., 0., 1., 0., 5., 6., 7., 1.,
        ];
        assert_eq!(transform(&[1., 2., 3.], &m, false).unwrap(), [3., 7., 10.]);
        assert_eq!(
            transform(&[1., 2., 3., 1., 0., 0.], &m, true).unwrap(),
            [3., -10., 7.]
        );
    }
}
