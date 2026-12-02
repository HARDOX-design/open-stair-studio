import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {compileSawnStringerJob,writeSawnStringerNc,writeSawnStringerDxf} from '../src/sawn-stringer-cam.js';

const model=readProject(JSON.parse(readFileSync(new URL('../examples/open-tweekwart-praktijk.oss.json',import.meta.url))));
const near=(actual,expected,tolerance=1e-6)=>assert(Math.abs(actual-expected)<tolerance,`${actual} ≠ ${expected}`);
for(const turnDirection of ['left','right']){
  const geometry=generateStairGeometry({...model.stair,turnDirection});
  const profiles=geometry.stringers.map(beam=>compileSawnStringerJob(beam,model.treadCam,model.project));
  assert.deepEqual(profiles.map(j=>j.rebates.length),[1,0,1,0]);
  for(const [index,job] of profiles.entries()){
    const {part}=job, {frame}=part;
    const beam=geometry.stringers[index];
    assert.equal(job.cam.toolDiameter,4);
    for(const [i,p] of part.contour.entries()) for(const axis of ['x','y','z']){
      near(frame.origin[axis]+p.x*frame.xAxis[axis]+p.y*frame.yAxis[axis],beam.sawnProfile.outline[i][axis]);
    }
    const nc=writeSawnStringerNc(job);
    const [prepare,through]=nc.split('(Outside profile)');
    assert.ok(through?.includes('M2'));
    assert.equal(prepare.includes('(Rebate '),part.rebates.length>0);
    const dxf=writeSawnStringerDxf(part);
    assert.ok(dxf.includes('OSS-WANG-EINDCONTOUR'));
    for(const rebate of job.rebates){
      assert.equal(rebate.depth,12);
      assert.equal(rebate.levels.at(-1),-12);
      assert.ok(prepare.includes('G1 Z-12 F'));
      assert.ok(dxf.includes('OSS-SPONNING-1-12mm'));
      const distanceToShoulder=p=>(p.x-rebate.shoulder.x)*rebate.towardEnd.x+(p.y-rebate.shoulder.y)*rebate.towardEnd.y;
      const width=Math.max(...rebate.contour.map(distanceToShoulder));
      // Centre line must reach the end plane. Ending one radius early leaves
      // a 0.002 mm lip at the compensated through-cut, on both mirrored ends.
      near(Math.max(...rebate.path.map(distanceToShoulder)),width);
      near(Math.min(...rebate.path.map(distanceToShoulder)),2);
      const last=rebate.path.at(-1);
      assert.ok(prepare.includes('X'+Number(last.x.toFixed(4))+' Y'+Number(last.y.toFixed(4))));
    }
  }
  assert.throws(()=>compileSawnStringerJob(geometry.stringers[1],{...model.treadCam,toolDiameter:6},model.project));
}
console.log('Alle acht CNC-wangprofielen gecontroleerd inclusief vier sponninguitlopen, G54 en gereedschapsgrens.');
