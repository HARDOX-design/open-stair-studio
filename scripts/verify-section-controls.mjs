import assert from 'node:assert/strict';
import {boxEdges, sectionAround, sectionCentre, sectionToWorld, sectionToLocal, sectionSetTurn,
  sectionSetFace, sectionCorners, sectionGrips, sectionLimits, sectionDragDistance, sectionPointerOnPlane,
  projectSectionPoint, projectSectionGrips, MIN_SECTION_SIZE} from '../src/section-box.js';

const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-8, a+' verschilt van '+b);
const samePoint = (a,b) => a.forEach((v,i) => close(v,b[i]));
const bounds = [-1.7,-3.4,-.035,.84,2.07,3.14];
const initial = sectionAround(bounds);
assert.equal(sectionAround([0,0,0,0,0,0]),null);
assert.equal(sectionAround([0,0,0,NaN,1,1]),null);
for (let i = 0; i < 3; i++) {
  assert(initial.min[i] < bounds[i] && initial.max[i] > bounds[i+3]);
  close(sectionSetFace(initial,i,'min',20).min[i],initial.max[i]-MIN_SECTION_SIZE);
  close(sectionSetFace(initial,i,'max',-20).max[i],initial.min[i]+MIN_SECTION_SIZE);
}
assert.equal(boxEdges.length,12);
const cropped = sectionSetFace(initial,0,'min',-.25);
const centre = sectionToWorld(cropped,sectionCentre(cropped));
// Column-major world -> clip. The nonzero last row exercises the nonlinear
// perspective division; the second matrix has an orthographic last row.
const perspective = [1.2,.3,0,.12, -.38,.9,0,.14, .28,-.56,1,-.1, .3,-.1,0,3];
const orthographic = perspective.map((v,i) => [3,7,11].includes(i) ? 0 : v);
for (const angle of [-Math.PI/2,-.2,0,.7,Math.PI]) {
  const box = sectionSetTurn(cropped,angle);
  samePoint(sectionToWorld(box,sectionCentre(box)),centre);
  samePoint(sectionToWorld(box,sectionToLocal(box,bounds.slice(0,3))),bounds.slice(0,3));
  const limit = sectionLimits(box,initial);
  for (const local of sectionCorners(initial).map(p=>sectionToLocal(box,p))) {
    for (let i = 0; i < 3; i++) assert(local[i] >= limit[i][0] && local[i] <= limit[i][1]);
  }
  for (const matrix of [perspective,orthographic]) {
    const project = p => projectSectionPoint(matrix,p,960,720);
    for (const grip of sectionGrips(box)) {
      const at = project(grip.world);
      samePoint(sectionPointerOnPlane(matrix,grip.world[2],960,720,at.x,at.y),grip.world);
      if (!grip.side) continue;
      for (const wanted of [-.2,.018,1.4]) {
        const moved = project(grip.world.map((v,i)=>v+wanted*grip.direction[i]));
        close(sectionDragDistance(matrix,grip,960,720,moved.x-at.x,moved.y-at.y),wanted);
      }
    }
  }
}
// Top view of a narrow cheek: both depth grips occupy the same true pixel.
const thin = sectionAround([0,0,0,2,.05,1.6]);
const plan = [1,0,0,0, 0,1,0,0, 0,0,1,0, -1,0,0,1];
const grips = projectSectionGrips(thin,plan,800,600);
const z = grips.filter(g=>g.axis===2);
for (const grip of z) close(sectionDragDistance(plan,grip,800,600,0,-30),.1);
assert.deepEqual(z[0].anchor,z[1].anchor);
for (const [i,a] of grips.entries()) {
  for (const b of grips.slice(i+1)) assert(Math.hypot(a.screen.x-b.screen.x,a.screen.y-b.screen.y) >= 25.999);
}
console.log('Zes snijvlakken, dunne doorsneden, lokale grenzen, rotatie om het midden en slepen in perspectief en orthografisch gecontroleerd.');
