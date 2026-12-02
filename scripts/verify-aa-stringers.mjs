import assert from 'node:assert/strict';
import {aaQuarterCodes,aaQuarterSettings} from '../src/aa-quarter-settings.js';
import {generateStairGeometry,starterProject} from '../src/stair.js';
import {compileSawnStringerJob,writeSawnStringerDxf,writeSawnStringerNc} from '../src/sawn-stringer-cam.js';
import {tessellate} from '../src/ifc-tessellate.js';

function segmentDistance(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}

// Recover XY from the actual NC file. Check all four corners and a grid over
// each mortise floor, including tongue tips in the three-stringer assembly.
function inspectPocket(section,p,job){
  const paths=section.split(/^G0 Z.*$/m).filter(x=>/^G1 Z/m.test(x));
  assert(paths.length);
  const last=paths.at(-1);
  const z=Number(last.match(/^G1 Z(-?[\d.]+)/m)[1]);
  const depth=p.depth===job.part.thickness?p.depth+job.cam.breakthrough:p.depth;
  assert(Math.abs(-z-depth)<.0001);
  const centres=[...last.matchAll(/^G[01] X([-\d.]+) Y([-\d.]+)/gm)].map(([,x,y])=>({x:+x,y:+y}));
  const [a,b,,d]=p.contour;
  for(const u of [0,.02,.25,.5,.75,.98,1])for(const v of [0,.01,.125,.375,.625,.875,.99,1]){
    const test={x:a.x+u*(b.x-a.x)+v*(d.x-a.x),y:a.y+u*(b.y-a.y)+v*(d.y-a.y)};
    const distance=Math.min(...centres.slice(1).map((q,i)=>segmentDistance(test,centres[i],q)));
    assert(distance<=job.cam.toolDiameter/2+.0001,p.id+' resthout '+(distance-job.cam.toolDiameter/2));
  }
}

let beams=0,pockets=0;
for(const code of aaQuarterCodes)for(const hand of ['left','right']){
  const options={projectIsometric:false};
  const stair={...starterProject.stair,...aaQuarterSettings[code],mark:code,turnDirection:hand};
  const nominal=generateStairGeometry(stair,options);
  const three=['AA-BK-3110','AA-BK-3210'].includes(code);
  assert.equal(nominal.stringers.length,three?3:4);
  for(const beam of nominal.stringers){
    const job=compileSawnStringerJob(beam,{toolDiameter:4});
    const nc=writeSawnStringerNc(job),dxf=writeSawnStringerDxf(job.part);
    assert(beam.aaFinished?.volume>0 && beam.aaFinished.volume<beam.blankVolume);
    // Rebuild connectivity from coordinates, as receiving IFC readers do.
    // Adjacent TD15 and closure pockets must have a single shared opening.
    tessellate({label:beam.id,faces:beam.aaFinished.faces},p=>[p.x,p.y,p.z],{expectedVolumeMm3:beam.volume*1e9});
    assert.equal(job.rebates.length,beam.sawnProfile.role==='outer-entry'?1:0);
    assert.equal(job.housings.length,beam.sawnProfile.aaHousings.length);
    const sections=nc.split(/^\(Outside profile\)$/m)[0].split(/^\(Housing [^)]+\)$/m).slice(1);
    assert.equal(sections.length,job.housings.length);
    for(const [i,p] of job.housings.entries()){
      assert(Math.abs(p.depth-(p.kind==='floorNosing'?38:12))<.002,p.id+' '+p.depth);
      assert(dxf.includes('OSS-HUIS-'+(i+1)+'-'+p.partId+'-'));
      inspectPocket(sections[i],p,job);
      pockets++;
    }
    beams++;
  }
  const shifted={...stair,aaHousingDepth:8,nosing:-2};
  shifted.singleQuarterOffsets=stair.singleQuarterOffsets.map((x,i)=>i===7?x+2:x);
  const edited=generateStairGeometry(shifted,options);
  assert.equal(edited.stringers.length,nominal.stringers.length);
  for(const beam of edited.stringers)for(const p of beam.sawnProfile.aaHousings.filter(x=>x.kind==='tread'))
    assert(Math.abs(p.depth-8)<.002,p.partId+' '+p.depth);
}
console.log(beams+' AA-wangprogramma’s en '+pockets+' wanghuizen vanuit de geposte freesbanen gecontroleerd, inclusief beide draairichtingen en gewijzigde insteek.');
