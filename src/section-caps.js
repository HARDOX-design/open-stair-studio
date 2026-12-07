import { integerBoolean } from './contour-boolean.js';
import Clipper from 'clipper-lib';
import earcut from './triangulate-plan.js';

// Coordinates in the renderer are metres. One clipping grid unit is 0.001 mm.
const grid = 1e6;
const stride = 8;
const {ptSubject, ptClip} = Clipper.PolyType;
const {pftEvenOdd} = Clipper.PolyFillType;

function sectionFrame({pivot, turn}) {
  const c = Math.cos(turn), s = Math.sin(turn);
  function transform(x, y, z, sin) {
    const dx = x - pivot[0], dy = y - pivot[1];
    return [pivot[0] + c*dx - sin*dy, pivot[1] + sin*dx + c*dy, z];
  }
  return {
    local: (x,y,z) => transform(x,y,z,-s),
    world: (x,y,z) => transform(x,y,z,s),
    normal: ([x,y,z]) => [c*x - s*y, s*x + c*y, z]
  };
}

function localBounds(bounds, frame) {
  const corners = [0,1,2,3].map(i => frame.local(bounds[(i&1) ? 3 : 0], bounds[(i&2) ? 4 : 1], 0));
  const x = corners.map(p => p[0]), y = corners.map(p => p[1]);
  return [Math.min(...x), Math.min(...y), bounds[2], Math.max(...x), Math.max(...y), bounds[5]];
}

// Every triangle that crosses the plane contributes one segment. The parity
// fill of their trapezoids is the solid's cross-section, including inner loops.
// This also accepts a long triangle edge meeting several shorter ones.
function cutLoops(points, axis, position, upper, u, v, crop, baseline) {
  const paths = [];
  const openEnds = new Set();
  const mark = (p) => {
    const key = p.X + ',' + p.Y;
    if (openEnds.has(key)) openEnds.delete(key);
    else openEnds.add(key);
  };
  for (let i = 0; i < points.length; i += 3) {
    const tri = [points[i], points[i+1], points[i+2]];
    const side = tri.map(p => upper ? p[axis] < position : p[axis] > position);
    if (side[0] === side[1] && side[1] === side[2]) continue;
    const hits = [];
    for (let j = 0; j < 3; j++) {
      const k = (j+1)%3;
      if (side[j] === side[k]) continue;
      const a = tri[side[j] ? j : k], b = tri[side[j] ? k : j];
      const t = (position-a[axis]) / (b[axis]-a[axis]);
      hits.push({X: Math.round((a[u]+t*(b[u]-a[u]))*grid), Y: Math.round((a[v]+t*(b[v]-a[v]))*grid)});
    }
    const [a,b] = hits;
    mark(a); mark(b);
    if (a.X !== b.X) paths.push([a,b,{X:b.X,Y:baseline},{X:a.X,Y:baseline}]);
  }
  // Open surface models have no material interior to colour.
  if (openEnds.size) return [];
  return integerBoolean({paths,other:[crop],evenOddTree:true},()=>{
    const clip = new Clipper.Clipper();
    clip.AddPaths(paths, ptSubject, true);
    clip.AddPath(crop, ptClip, true);
    const tree = new Clipper.PolyTree();
    clip.Execute(Clipper.ClipType.ctIntersection, tree, pftEvenOdd, pftEvenOdd);
    return Clipper.JS.PolyTreeToExPolygons(tree);
  });
}

export function sectionCaps(mesh, box) {
  const frame = sectionFrame(box);
  const data = new Float32Array(mesh.bytes.buffer, mesh.bytes.byteOffset, mesh.bytes.byteLength/4);
  const triangles = [], lines = [];
  for (const part of mesh.parts) {
    const bounds = localBounds(part.bounds,frame);
    if (box.min.some((v,i) => v > bounds[i+3] || box.max[i] < bounds[i])) continue;
    let points;
    for (let side = 0; side < 6; side++) {
      const axis = side%3, upper = side >= 3, position = (upper ? box.max : box.min)[axis];
      if (position <= bounds[axis]+1e-8 || position >= bounds[axis+3]-1e-8) continue;
      if (!points) {
        points = [];
        for (let i = part.start*stride; i < part.end*stride; i += stride)
          points.push(frame.local(data[i],data[i+1],data[i+2]));
      }
      const u = (axis+1)%3, v = (axis+2)%3;
      const left = Math.round(box.min[u]*grid), right = Math.round(box.max[u]*grid);
      const bottom = Math.round(box.min[v]*grid), top = Math.round(box.max[v]*grid);
      const crop = [{X:left,Y:bottom},{X:right,Y:bottom},{X:right,Y:top},{X:left,Y:top}];
      const baseline = Math.floor(Math.min(bounds[v],box.min[v])*grid)-2;
      const filled = cutLoops(points,axis,position,upper,u,v,crop,baseline);
      const localNormal = [0,0,0];
      localNormal[axis] = upper ? 1 : -1;
      const normal = frame.normal(localNormal);
      const color = part.color.map(channel => Math.round(0.82*channel+0.18*255));
      color[3] = 255;
      for (const {outer,holes} of filled) {
        const vertices = [], flat = [], holeStarts = [];
        for (const loop of [outer,...holes]) {
          if (vertices.length) holeStarts.push(vertices.length);
          const start = vertices.length;
          for (const {X,Y} of loop) {
            const p = [0,0,0];
            p[axis] = position; p[u] = X/grid; p[v] = Y/grid;
            flat.push(X,Y);
            vertices.push({p:frame.world(...p),normal,color});
          }
          for (let j = 0; j < loop.length; j++) {
            lines.push(vertices[start+j], vertices[start+(j+1)%loop.length]);
          }
        }
        for (const index of earcut(flat,holeStarts)) triangles.push(vertices[index]);
      }
    }
  }
  const triangleVertices = triangles.length;
  const bytes = new Uint8Array((triangles.length+lines.length)*stride*4);
  const floats = new Float32Array(bytes.buffer);
  function write(vertices, start, ink) {
    for (let i = 0; i < vertices.length; i++) {
      const {p,normal,color} = vertices[i], offset = (start+i)*stride;
      floats.set(p,offset);
      floats.set(normal,offset+3);
      bytes.set(ink ?? color,(offset+6)*4);
    }
  }
  write(triangles,0);
  write(lines,triangleVertices,[74,64,52,255]);
  return {bytes,triangleVertices};
}
