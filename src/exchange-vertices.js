// web-ifc exposes IFC placement matrices column-major. Display meshes use Y up
// and have interleaved normals; explicit IFC tessellations already use Z up.
let transform;
export function registerExchangeTransformCore(fn) { transform = fn; }
export function exchangeVertices(vertices, matrix, displayMesh) {
  const stride = displayMesh ? 6 : 3;

  const points = [];
  if (transform) {
    let xyz;
    try { xyz = transform(vertices, matrix, displayMesh); }
    catch (error) { throw error instanceof Error ? error : new Error(String(error)); }
    for (let i=0; i<xyz.length; i+=3) points.push([xyz[i],xyz[i+1],xyz[i+2]]);
    return points;
  }
  for (let i=0; i<vertices.length; i+=stride) {
    const x=vertices[i], y=vertices[i+1], z=vertices[i+2];
    const p=[0,1,2].map(j=>matrix[j]*x+matrix[j+4]*y+matrix[j+8]*z+matrix[j+12]);
    if (!p.every(Number.isFinite)) throw new Error('Ongeldige IFCX-meshcoördinaat.');
    points.push(displayMesh ? [p[0],-p[2],p[1]] : p);
  }
  return points;
}
