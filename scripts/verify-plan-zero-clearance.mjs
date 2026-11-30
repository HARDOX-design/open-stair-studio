import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';

// The lamella faces and the bottom of a housing bend along matching chords
// in the triangulated timber. A zero-clearance tread tip must lie on that
// polyline even where a skewed saw plane inserts a vertex between stations.
function distanceToChord(point,a,b) {
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy)));
  return Math.hypot(point.x-a.x-t*dx,point.y-a.y-t*dy);
}
const example=new URL('../examples/halfslag-gebogen-trapbomen.oss.json',import.meta.url);
let heads=0,maxDeviation=0;
for(const hand of ['left','right']) {
  const model=readProject(JSON.parse(readFileSync(example,'utf8')));
  Object.assign(model.stair,{turnDirection:hand,noseProfile:'round',noseSize:8});
  Object.assign(model.joinery,{type:'full-contour',clearance:0,depth:12});
  const geometry=generateStairGeometry(model.stair);
  const work=buildWorkshop(geometry,model);
  for(const beam of work.stringers.filter(b=>b.planLamination)) {
    const plan=beam.planLamination,f=model.joinery.depth/plan.thicknessMm;
    const back=plan.stations.map(({face,back})=>({
      x:face.x+f*(back.x-face.x),y:face.y+f*(back.y-face.y)
    }));
    for(const tread of work.treads) {
      const deviations=tread.points.map(p=>Math.min(...back.slice(1).map((b,i)=>distanceToChord(p,back[i],b))));
      const tip=deviations.filter(d=>d<model.joinery.depth/2);
      assert(tip.length>=2,tread.id+' heeft twee gezaagde kophoeken in '+beam.id);
      const worst=Math.max(...tip);
      assert(worst<.00002,tread.id+' / '+beam.id+' / '+hand+' wijkt '+worst+' mm van de huisbodem af');
      maxDeviation=Math.max(worst,maxDeviation);
      heads++;
    }
  }
}
assert.equal(heads,68);
console.log('HT-03 bij nulspeling: '+heads+' gezaagde tredekoppen, grootste bodemafwijking '+maxDeviation.toFixed(6)+' mm.');
