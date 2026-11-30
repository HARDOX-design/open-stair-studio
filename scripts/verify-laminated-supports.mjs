import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readProject} from '../src/project.js';
import {generateStairGeometry,inspectStair} from '../src/stair.js';
import {buildStairDetails} from '../src/stair-details.js';
import {buildWorkshop} from '../src/workshop.js';
import {compileHousingJob,writeHousingDxf} from '../src/housing-cam.js';
import {tessellate} from '../src/ifc-tessellate.js';

const read=()=>readProject(JSON.parse(readFileSync(new URL('../examples/kwartslag-bordes-raamoplegging.oss.json',import.meta.url))));
function at(edge,x) {
  const i=edge.findIndex(p=>p.x>=x);
  if(i<0)return edge.at(-1).z;
  if(!i)return edge[0].z;
  const a=edge[i-1],b=edge[i];
  return a.z+(x-a.x)*(b.z-a.z)/(b.x-a.x);
}
let posts=0,pockets=0;
for(const turnDirection of ['left','right']) for(const timberDetail of ['basic','classic','modern']) {
  const m=read();
  Object.assign(m.stair,{turnDirection,timberDetail,railSide:'both',landingCurveSide:'both',landingCurveRadius:900,
    landingCurveTail:60,landingLamellaThickness:6,stringerDepth:460});
  const g=generateStairGeometry(m.stair);
  assert(!inspectStair(m,g).some(i=>i.level==='error'));
  const d=buildStairDetails(m.stair,g);
  const supports=d.filter(p=>p.supportBeamId);
  assert(supports.length>10);
  for(const post of supports) {
    const beam=g.stringers.find(b=>b.id===post.supportBeamId);
    const edge=beam.upperLaminationEdge;
    const faces=post.faces.filter(f=>f.every(p=>Math.abs(at(edge,p.x)-p.z)<1e-6));
    assert(faces.length,post.id+' heeft geen afgeschreven voetvlak');
    for(const p of post.faces.flat()) assert(p.z>=at(edge,p.x)-1e-6);
    for(const f of faces) {
      const x=f.reduce((s,p)=>s+p.x/f.length,0),z=f.reduce((s,p)=>s+p.z/f.length,0);
      assert(Math.abs(at(edge,x)-z)<1e-5,'steunvoet doorsnijdt een koorde: '+post.id);
    }
    tessellate(post,p=>[p.x,p.y,p.z]);
    posts++;
  }
  // Closed concave solids support the older shoulder-and-tongue path as
  // well as through-edge full-profile pockets. Read the real setup.
  for(const joint of ['housed','full-contour']) {
    m.joinery.type=joint;
    m.stair.riserJoint=joint==='housed'?'rear-fixed':'full-contour';
    const w=buildWorkshop(generateStairGeometry(m.stair),m);
    assert(!w.housings.issues.some(i=>i.level==='error'));
    for(const job of w.housings.beams.filter(j=>j.laminated)) {
      const run=compileHousingJob(job);
      assert.equal(run.operations.length,job.pockets.length);
      assert(writeHousingDxf(job).includes('OSS-FACE'));
      assert(job.pockets.some(p=>!p.openEdge));
      if(joint==='full-contour')assert(job.pockets.some(p=>p.openEdge));
      pockets+=run.operations.length;
    }
  }
}
console.log(posts+' afgeschreven stijlvoeten op de boog en '+pockets+' freesbewerkingen op geperste bomen gecontroleerd.');
