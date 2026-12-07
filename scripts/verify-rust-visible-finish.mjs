import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {registerRustCore} from '../src/stair-core-register.js';
import {buildPlanLaminationShop,compilePlanLaminationJob,writePlanLaminationFinishNc} from '../src/plan-lamination-cam.js';

const project=readProject(JSON.parse(readFileSync(new URL('../examples/halfslag-gebogen-trapbomen.oss.json',import.meta.url))));
const cases=[];
for (const hand of ['left','right']) {
  project.stair.turnDirection=hand;
  const shop=buildWorkshop(generateStairGeometry(project.stair),project);
  for (const beam of shop.stringers.filter(part=>part.planLamination)) {
    const housing=shop.housings.planBeams.find(h=>h.id===beam.id);
    const ply=buildPlanLaminationShop(beam,project.stair,housing).lamellas[0];
    for (const angle of [90,120]) {
      const part=structuredClone(ply);
      part.visibleFinish.includedAngleDeg=angle;
      for (const p of part.pockets) p.visibleFinish.includedAngleDeg=angle;
      const expected=writePlanLaminationFinishNc(compilePlanLaminationJob(part,project.treadCam));
      cases.push({part,expected});
    }
  }
}
assert.equal(cases.length,8);
const invalid=[];
for (const modify of [
  part=>{delete part.visibleFinish.includedAngleDeg;},
  part=>{part.pockets[0].through=false;},
  part=>{part.pockets[0].contour=[{x:0,y:0},{x:1,y:0},{x:2,y:0}];},
  part=>{part.pockets[0].contour=part.pockets[0].contour.map(p=>({x:p.x-10000,y:p.y}));}
]) {
  const part=structuredClone(cases[0].part);
  modify(part);
  let reason;
  try {compilePlanLaminationJob(part,project.treadCam);}
  catch (error) {reason=error.message;}
  assert(reason);
  invalid.push({part,reason});
}
await registerRustCore(readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url)));
for (const {part,expected} of cases) assert.equal(writePlanLaminationFinishNc(compilePlanLaminationJob(part,project.treadCam)),expected);
for (const {part,reason} of invalid) assert.throws(()=>compilePlanLaminationJob(part,project.treadCam),{message:reason});
console.log('8 V-freesprogramma’s voor de zichtlamel, binnen- en buitenwang, links/rechts en 90°/120°, zijn volledig tekstgelijk aan de referentie.');
