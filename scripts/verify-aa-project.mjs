import assert from 'node:assert/strict';
import {aaQuarterCodes} from '../src/aa-quarter-settings.js';
import {aaQuarterExample,applySingleQuarterReference,editSession,parseInput,readProject,startSession,undoSession} from '../src/project.js';
import {generateStairGeometry,stairForSystem} from '../src/stair.js';
import {buildWorkshop,individualTreads} from '../src/workshop.js';
import {compileTreadJob} from '../src/tread-cam.js';
import {verifyTreadFit} from '../src/tread-fit.js';
import {buildStairDetails} from '../src/stair-details.js';
import {aaArrivalCam} from '../src/aa-arrival-cam.js';
import {timberSheetParts,timberViews} from '../src/timber-sheet.js';

assert.throws(()=>parseInput('stair','singleQuarterModel','AA-BK-0000'));
assert.throws(()=>parseInput('stair','aaHousingDepth',25));
let count=0;
for(const code of aaQuarterCodes)for(const hand of ['left','right']){
  const initial=readProject(aaQuarterExample(code));
  const original=startSession(initial);
  const mirrored=editSession(original,'stair','turnDirection',hand);
  const edited=editSession(mirrored,'stair','aaHousingDepth',8);
  const transferred=readProject(JSON.parse(JSON.stringify(edited.model)));
  assert.equal(transferred.stair.aaHousingDepth,8);
  const other=applySingleQuarterReference(edited,'lower');
  assert.equal(other.model.bim.modelId,initial.bim.modelId);
  const back=applySingleQuarterReference(other,code);
  assert.equal(back.model.stair.turnDirection,hand);
  assert.equal(back.model.stair.aaHousingDepth,12);
  assert.equal(undoSession(other).model,edited.model);
  assert.equal(stairForSystem(transferred.stair,'steel').singleQuarterModel,'automatic');
  const g=generateStairGeometry(transferred.stair);
  const details=buildStairDetails(transferred.stair,g),shop=buildWorkshop(g,transferred,details);
  const parts=individualTreads(shop);
  assert.equal(parts.length,15);
  for(const part of parts){
    const job=compileTreadJob(part,transferred.treadCam);
    const fit=verifyTreadFit(part,shop,transferred.cam,job);
    assert.equal(fit.status,'pass',code+' '+hand+' '+part.id+' '+fit.message);
    count+=fit.connections.length;
    assert(fit.connections.every(r=>r.kind==='aaSeat' && Math.abs(r.depth-8)<.003));
    if(part.level===8){
      // A shallower receiving bottom must invalidate a previously fitting program.
      const wrong={...shop,stringers:shop.stringers.map(b=>({...b,sawnProfile:{...b.sawnProfile,
        aaHousings:b.sawnProfile.aaHousings.map(p=>p.partId===part.id?{...p,depth:p.depth-1}:p)}}))};
      assert.equal(verifyTreadFit(part,wrong,transferred.cam,job).status,'blocked');
    }
  }
  const cap=details.find(p=>p.role==='floorNosing'),arrival=aaArrivalCam(cap,transferred);
  assert.equal(arrival.grooves.length,1);
  assert.equal(arrival.grooves[0].job.operations[0].depth,7);
  const sheet=timberSheetParts(shop,details).find(p=>p.id===cap.id);
  assert(timberViews(sheet)[0].paths.some(p=>p.mode==='joint'));
}
assert.equal(count,380);
console.log('14 bewerkte AA-projecten herlezen: 380 koppen bij 8 mm insteek, te ondiepe wanghuizen geweigerd en 14 welstukondergroeven gecontroleerd.');
