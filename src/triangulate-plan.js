import reference from 'earcut';

let triangulate;
export function registerTriangulationCore(calculate) { triangulate = calculate; }

export default function earcut(vertices, holes = []) {
  return triangulate ? Array.from(triangulate(vertices, holes)) : reference(vertices, holes);
}
