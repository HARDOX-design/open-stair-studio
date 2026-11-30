// Same Z-up camera, bevel dimensions and fixed world directions as the
// Open BIM Suite ViewCube (src/view_cube.rs). Distances here are SVG pixels.
const size = 25;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const normalise = v => v.map(coordinate => coordinate / Math.hypot(...v));

const faceNames = [
  ['Links', 'Rechts'],
  ['Voor', 'Achter'],
  ['Onder', 'Boven']
];

function buildFacets() {
  // All vertices of the bevelled cube are signed permutations of these three
  // lengths. Each support plane selects one complete face, edge or corner.
  const vertices = [];
  for (const a of [1, .85, .57]) for (const b of [1, .85, .57]) {
    if (a === b) continue;
    const c = [1, .85, .57].find(value => value !== a && value !== b);
    for (const x of [-a, a]) for (const y of [-b, b]) for (const z of [-c, c]) {
      vertices.push([x, y, z]);
    }
  }
  const facets = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    const direction = [x, y, z];
    const steps = direction.filter(Boolean).length;
    if (!steps) continue;
    const normal = normalise(direction);
    const right = x || y ? normalise([-y, x, 0]) : [1, 0, 0];
    const up = cross(normal, right);
    const height = Math.max(...vertices.map(v => dot(v, normal)));
    const angle = v => Math.atan2(dot(v, up), dot(v, right));
    const outline = vertices.filter(v => height - dot(v, normal) < 1e-8)
      .sort((a, b) => angle(a) - angle(b));
    const label = [2, 1, 0].filter(axis => direction[axis])
      .map(axis => faceNames[axis][Number(direction[axis] > 0)]).join(' · ');
    facets.push({ id: direction.join(','), direction, normal, right, up, outline, steps, label });
  }
  return facets;
}

export const cubeFacets = buildFacets();

export function orientationFromCube([x, y, z]) {
  const horizontal = Math.hypot(x, y);
  if (!horizontal) return [-Math.PI / 2, Math.sign(z) * 89.9 * Math.PI / 180];
  return [Math.atan2(y, x), Math.atan2(z, horizontal)];
}

export function projectCube(yaw, pitch) {
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const right = [-sy, cy, 0], up = [-sp * cy, -sp * sy, cp], eye = [cp * cy, cp * sy, sp];
  const project = v => [73 + size * dot(v, right), 69 - size * dot(v, up)];
  const visible = [];
  for (const facet of cubeFacets) {
    const facing = dot(facet.normal, eye);
    if (facing <= .03) continue;
    const light = .66 + .50 * Math.max(0, -.38 * dot(facet.normal, right) + .55 * dot(facet.normal, up) + .74 * facing);
    const top = facet.direction[2];
    const upperTint = top > 0 ? [158, 115, 64] : [112, 102, 92];
    const sideTint = [92, 97, 112];
    const color = sideTint.map((v, i) => Math.round(light * (v + Math.abs(top) * (upperTint[i] - v) / facet.steps)));
    const [cx, cy] = project(facet.normal);
    visible.push({
      ...facet, points: facet.outline.map(project).join(' '), color: 'rgb(' + color.join(',') + ')',
      textMatrix: facet.steps === 1 && facing > .12
        ? [dot(facet.right, right), -dot(facet.right, up), -dot(facet.up, right), dot(facet.up, up), cx, cy] : null
    });
  }
  const ground = (a, radius) => project([radius * Math.sin(a), radius * Math.cos(a), -1]);
  const ring = Array.from({length: 60}, (_, i) => ground(i * Math.PI / 30, 1.72)).join(' ');
  const marks = ['N', 'O', 'Z', 'W'].map((label, i) => {
    const angle = i * Math.PI / 2;
    return {label, text: ground(angle, 2.14), inner: ground(angle, 1.60), outer: ground(angle, 1.84)};
  });
  return {visible, ring, marks, above: pitch >= 0};
}
