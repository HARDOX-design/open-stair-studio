/// Open BIM Suite's section box. Min and max are world metres expressed in
/// the frame rotated about the vertical through the pivot.
#[derive(Clone, Copy, PartialEq)]
pub struct SectionBox {
    min: [f32; 3],
    max: [f32; 3],
    pivot: [f32; 3],
    turn: f32,
}

impl SectionBox {
    pub fn new(bounds: &[f32], pivot: &[f32], turn: f32) -> Option<Self> {
        let &[x0, y0, z0, x1, y1, z1] = bounds else { return None };
        let min = [x0, y0, z0];
        let max = [x1, y1, z1];
        if !turn.is_finite() || !bounds.iter().chain(pivot).all(|v| v.is_finite())
            || min.iter().zip(max).any(|(&lo, hi)| lo >= hi)
        {
            return None;
        }
        Some(Self { min, max, pivot: pivot.try_into().ok()?, turn })
    }

    pub fn uniforms(section: Option<&Self>) -> [[f32; 4]; 3] {
        let Some(s) = section else { return [[0.0, 0.0, 0.0, 1.0], [0.0; 4], [0.0; 4]] };
        let (sin, cos) = s.turn.sin_cos();
        [[s.pivot[0], s.pivot[1], s.pivot[2], cos],
         [s.min[0], s.min[1], s.min[2], sin],
         [s.max[0], s.max[1], s.max[2], 1.0]]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turned_box_uses_the_suite_shader_layout() {
        let s = SectionBox::new(&[2., 3., 4., 7., 8., 9.], &[5., 6., 7.],
                                std::f32::consts::FRAC_PI_2).unwrap();
        let [a, b, c] = SectionBox::uniforms(Some(&s));
        assert_eq!(&a[..3], &[5., 6., 7.]);
        assert!(a[3].abs() < 1e-6);
        assert_eq!(b, [2., 3., 4., 1.]);
        assert_eq!(c, [7., 8., 9., 1.]);
        assert_eq!(SectionBox::uniforms(None)[2][3], 0.);
    }

    #[test]
    fn invalid_box_never_reaches_the_uniform_buffer() {
        let bounds = [0., 0., 0., 1., 1., 1.];
        assert!(SectionBox::new(&bounds, &[0.; 3], 0.).is_some());
        assert!(SectionBox::new(&bounds[..5], &[0.; 3], 0.).is_none());
        assert!(SectionBox::new(&bounds, &[0.; 2], 0.).is_none());
        assert!(SectionBox::new(&bounds, &[f32::NAN; 3], 0.).is_none());
        assert!(SectionBox::new(&bounds, &[0.; 3], f32::INFINITY).is_none());
        assert!(SectionBox::new(&[1.,0.,0.,0.,1.,1.], &[0.; 3], 0.).is_none());
    }
}
