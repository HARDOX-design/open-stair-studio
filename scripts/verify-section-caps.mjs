import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {box} from '../src/components/solids.js';
import {buildViewportMesh} from '../src/viewport-mesh.js';
import {sectionCaps} from '../src/section-caps.js';
import {sectionToLocal} from '../src/section-box.js';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';

const solidMesh = faces => buildViewportMesh({componentParts:[{faces,material:'timber'}]});
const broad = {min:[-10,-10,-10],max:[10,10,10],pivot:[0,0,0],turn:0};
function triangles(caps) {
  const floats = new Float32Array(caps.bytes.buffer);
  return Array.from({length:caps.triangleVertices / 3},(_,i) =>
    [0,1,2].map(j => Array.from(floats.subarray((3*i+j)*8,(3*i+j)*8+3))));
}
function areaXY(tris) {
  return tris.reduce((sum,[[ax,ay],[bx,by],[cx,cy]]) =>
    sum+Math.abs((bx-ax)*(cy-ay)-(by-ay)*(cx-ax))/2,0);
}
function covers(tris,x,y) {
  return tris.some(tri=>{
    const signs=tri.map(([a,b],i)=>{
      const [c,d]=tri[(i+1)%3];
      return (c-a)*(y-b)-(d-b)*(x-a);
    });
    return signs.every(v=>v>=-1e-12)||signs.every(v=>v<=1e-12);
  });
}
const stock = box(0,0,0,1000,1000,1000);
const height = {...broad,max:[10,10,.5]};
const hollow = solidMesh([...stock,...box(200,200,200,800,800,800).map(face=>face.toReversed())]);
const caps = triangles(sectionCaps(hollow,height));
assert(Math.abs(areaXY(caps)-.64)<1e-6);
assert(!covers(caps,.5,.5) && covers(caps,.05,.5));
assert.equal(sectionCaps(hollow,broad).bytes.length,0);
assert.equal(sectionCaps(solidMesh([stock[2]]),height).bytes.length,0);
for(const turn of [0,Math.PI/4,-Math.PI/2]) {
  const crop={min:[.3,.35,.4],max:[.7,.65,.6],pivot:[.5,.5,.5],turn};
  const faces=triangles(sectionCaps(solidMesh(stock),crop));
  assert.equal(faces.length,12);
  for(const tri of faces) for(const p of tri) {
    const local=sectionToLocal(crop,p);
    assert(local.every((v,i)=>v>=crop.min[i]-1e-6 && v<=crop.max[i]+1e-6),'cap outside box');
    assert(local.some((v,i)=>Math.min(Math.abs(v-crop.min[i]),Math.abs(v-crop.max[i]))<1e-6),'cap off plane');
  }
}

// The full-width groove below the first tread after the landing must stay
// empty on a cut through it, then close exactly above its pocket floor.
const project=readProject(JSON.parse(readFileSync(new URL('../examples/kwartslag-bordes-achterrand.oss.json',import.meta.url))));
const shop=buildWorkshop(generateStairGeometry(project.stair),project);
const tread=shop.treads.find(t=>t.id==='HT-01-TD-08');
const pocket=shop.riserJoinery.pockets.find(p=>p.hostId===tread.id);
const centre=axis=>pocket.worldContour.reduce((s,p)=>s+p[axis],0)/pocket.worldContour.length/1000;
const treadMesh=solidMesh(shop.finishedTimber.get(tread.id).faces);
for(const [delta,solid] of [[-0.1,false],[0.1,true]]) {
  const cutHeight=(tread.elevation-tread.thickness+pocket.depth+delta)/1000;
  const tris=triangles(sectionCaps(treadMesh,{...broad,max:[10,10,cutHeight]}));
  assert(tris.length>0 && covers(tris,centre('x'),centre('y'))===solid,'groove floor '+delta);
}
console.log('Zes gesneden vlakken, rotatie, uitsparingen en de werkelijke groefbodem van HT-01-TD-08 gecontroleerd.');
