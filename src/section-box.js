// World and box coordinates use metres. The renderer uses a Z-up world and
// the same column-major view-projection matrix as the on-screen handles.
export const MIN_SECTION_SIZE = 0.0001;
const axes = [0, 1, 2];
export const boxEdges = Array.from({ length: 8 }, (_, i) =>
  axes.filter(axis => !(i & (1 << axis))).map(axis => [i, i | (1 << axis)])).flat();

export function sectionAround(bounds) {
  if (bounds?.length !== 6 || !Array.from(bounds).every(Number.isFinite)) return null;
  const min = Array.from(bounds.slice(0, 3)), max = Array.from(bounds.slice(3));
  if (axes.some(i => max[i] < min[i]) || axes.every(i => max[i] === min[i])) return null;
  const pivot = axes.map(i => (min[i] + max[i]) / 2);
  for (const i of axes) {
    const pad = Math.max((max[i] - min[i]) * .01, MIN_SECTION_SIZE);
    min[i] = Math.floor((min[i] - pad) * 10000) / 10000;
    max[i] = Math.ceil((max[i] + pad) * 10000) / 10000;
  }
  return { min, max, pivot, turn: 0 };
}

function rotate(point, pivot, angle) {
  const dx = point[0] - pivot[0], dy = point[1] - pivot[1];
  const c = Math.cos(angle), s = Math.sin(angle);
  return [pivot[0] + c * dx - s * dy, pivot[1] + s * dx + c * dy, point[2]];
}
export const sectionToWorld = (box, point) => rotate(point, box.pivot, box.turn);
export const sectionToLocal = (box, point) => rotate(point, box.pivot, -box.turn);
export const sectionCentre = box => axes.map(i => (box.min[i] + box.max[i]) / 2);
export const sectionCorners = box => Array.from({ length: 8 }, (_, corner) =>
  sectionToWorld(box, axes.map(i => corner & (1 << i) ? box.max[i] : box.min[i])));

export function sectionSetFace(box, axis, side, value) {
  if (!Number.isFinite(value)) return box;
  const next = [...box[side]];
  next[axis] = side === 'min' ? Math.min(value, box.max[axis] - MIN_SECTION_SIZE)
                              : Math.max(value, box.min[axis] + MIN_SECTION_SIZE);
  return { ...box, [side]: next };
}

export function sectionSetTurn(box, turn) {
  if (!Number.isFinite(turn)) return box;
  const local = sectionCentre(box), world = sectionToWorld(box, local);
  const next = { ...box, turn };
  const centre = sectionToLocal(next, world);
  // Keep the world midpoint stationary after the user moved just one face.
  for (const side of ['min', 'max']) next[side] = axes.map(i => box[side][i] + centre[i] - local[i]);
  return next;
}

export function sectionLimits(box, model) {
  const points = sectionCorners(model).map(p => sectionToLocal(box, p));
  return axes.map(i => [
    Math.min(box.min[i], ...points.map(p => p[i])),
    Math.max(box.max[i], ...points.map(p => p[i]))
  ]);
}

function clipCoords(matrix, p, w) {
  return [0, 1, 3].map(i => matrix[i]*p[0] + matrix[i+4]*p[1] + matrix[i+8]*p[2] + matrix[i+12]*w);
}
export function projectSectionPoint(matrix, world, width, height) {
  if (!matrix || !width || !height) return null;
  const [x,y,w] = clipCoords(matrix, world, 1);
  if (!(w > 1e-6)) return null;
  return {x:(1 + x/w)*width/2, y:(1 - y/w)*height/2};
}

export function sectionGrips(box) {
  const grips = [];
  for (const axis of axes) for (const side of ['min','max']) {
    const p = sectionCentre(box);
    p[axis] = box[side][axis];
    const unit = axes.map(i => Number(i === axis));
    grips.push({axis, side, world:sectionToWorld(box,p), direction:rotate(unit,[0,0,0],box.turn),
      name:'XYZ'[axis] + (side === 'min' ? '−' : '+')});
  }
  const turn = sectionCentre(box);
  turn[1] = box.max[1];
  turn[2] = box.max[2];
  grips.push({name:'Draaien', world:sectionToWorld(box,turn)});
  return grips;
}

// On a thin stringer (or in a side view), several face centres can project to
// one pixel. Fan out those buttons and keep their true positions for dragging.
export function projectSectionGrips(box, matrix, width, height) {
  const occupied = [];
  return sectionGrips(box).map(grip => {
    const anchor = projectSectionPoint(matrix,grip.world,width,height);
    if (!anchor) return {...grip,anchor,screen:null};
    let screen = anchor;
    const clear = p => occupied.every(q => Math.hypot(q.x-p.x,q.y-p.y) >= 26);
    if (!clear(anchor)) {
      // Start on the side of the model the grip belongs to.
      const centre = projectSectionPoint(matrix,sectionToWorld(box,sectionCentre(box)),width,height);
      const direction = centre ? Math.atan2(anchor.y-centre.y,anchor.x-centre.x) : 0;
      search: for (const radius of [28,45,65,85]) {
        for (let k=0; k<8; k++) {
          const angle = direction + Math.ceil(k/2)*(k%2 ? 1 : -1)*Math.PI/4;
          const p = {x:anchor.x+radius*Math.cos(angle),y:anchor.y+radius*Math.sin(angle)};
          if (clear(p)) { screen = p; break search; }
        }
      }
    }
    occupied.push(screen);
    return {...grip,anchor,screen};
  });
}

export function sectionDragDistance(matrix, grip, width, height, dx, dy) {
  const [x,y,w] = clipCoords(matrix,grip.world,1);
  if (!(w > 1e-6)) return 0;
  const [ax,ay,aw] = clipCoords(matrix,grip.direction,0);
  const vx = (ax - x*aw/w)*width/(2*w), vy = -(ay - y*aw/w)*height/(2*w);
  const speed2 = vx*vx + vy*vy;
  // In a plan or elevation view the normal can point directly at the eye.
  // The two grips remain separately usable: vertical dragging changes depth
  // at the view's current metres-per-pixel scale.
  const scale = Math.hypot(...[1,5,9].map(i => matrix[i]-y*matrix[i+2]/w))*height/(2*w);
  if (speed2 < (scale*.03)**2) return -dy / scale;
  if (speed2 < 1e-12) return 0;
  const linear = (dx*vx + dy*vy)/speed2;
  const perspective = 1 - linear*aw/w;
  return perspective > 1e-4 ? linear/perspective : 0;
}

// Intersect a pointer ray with a horizontal plane for the turn grip. This
// works with perspective and orthographic matrices without unprojecting Z.
export function sectionPointerOnPlane(matrix, z, width, height, x, y) {
  const sx = 2*x/width - 1, sy = 1 - 2*y/height;
  const a = matrix[0]-sx*matrix[3], b = matrix[4]-sx*matrix[7];
  const c = matrix[1]-sy*matrix[3], d = matrix[5]-sy*matrix[7];
  const w = z*matrix[11] + matrix[15];
  const u = sx*w - z*matrix[8] - matrix[12], v = sy*w - z*matrix[9] - matrix[13];
  const det = a*d-b*c;
  return Math.abs(det) > 1e-8 ? [(u*d-b*v)/det, (a*v-c*u)/det, z] : null;
}
