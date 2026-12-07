import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {generateStairGeometry,starterProject} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {compileTreadJob,writeTreadLinuxCnc} from '../src/tread-cam.js';
import {registerPocketCamCore} from '../src/pocket-core.js';
import init,{pocket_cam_json} from '../src/stair-core-wasm/stair_core.js';
const reference=[];
for(const type of ['quarter_winder','half_winder']) for(const turnDirection of ['left','right'])
  for(const winderCurveSide of ['outer','both']) {
    const model=structuredClone(starterProject);
    Object.assign(model.stair,{type,turnDirection,winderCurveSide,stringerDepth:420,stringerUpstand:35});
    const shop=buildWorkshop(generateStairGeometry(model.stair,{projectIsometric:false}),model);
    for(const part of shop.parts.filter(p=>p.isWinder && p.tongues?.some(t=>t.planCurved))) {
      const job=compileTreadJob(part);
      reference.push({part,job,nc:writeTreadLinuxCnc(job),label:[type,turnDirection,winderCurveSide,part.id].join('/')});
    }
  }
assert.ok(reference.length);
await init({module_or_path:readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url))});
registerPocketCamCore(data=>JSON.parse(pocket_cam_json(JSON.stringify(data))));
let shoulders=0;
for(const {part,job,nc,label} of reference) {
  const migrated=compileTreadJob(part);
  assert.equal(writeTreadLinuxCnc(migrated),nc,label);
  assert.equal(migrated.reliefs.length,job.reliefs.length,label);
  for(const [i,r] of job.reliefs.entries()) {
    assert.equal(r.pocketId,migrated.reliefs[i].pocketId,label);
    if(r.pocketId) {
      assert.ok(Math.abs(r.remainingShoulderLength-migrated.reliefs[i].remainingShoulderLength)<1e-8,label);
      shoulders++;
    }
  }
}
console.log(reference.length+' curved tongue programs byte-identical; '+shoulders+' residual shoulders verified.');
