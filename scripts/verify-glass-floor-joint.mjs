import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import initManifold from 'manifold-3d';
import {readProject} from '../src/project.js';
import {assembleWell, floorParts} from '../src/stairwell.js';
import {glassStair} from '../src/components/glass-stair.js';
import {glassEdgeEvidenceKey} from '../src/components/glass-edge-design.js';
import {boundsOf} from '../src/components/solids.js';
import {tessellate} from '../src/ifc-tessellate.js';

const example=readProject(JSON.parse(readFileSync(new URL('../examples/glasplaat-staircon.oss.json',import.meta.url)))).stairwell;
const params=example.instances[0].params;
const kernel=await initManifold();
kernel.setup();

function solid(part){
  const {coordinates,triangles}=tessellate(part,p=>[p.x,p.y,p.z]);
  const mesh=new kernel.Mesh({numProp:3,vertProperties:Float32Array.from(coordinates.flat()),triVerts:Uint32Array.from(triangles.flat().map(i=>i-1))});
  mesh.merge();
  const result=new kernel.Manifold(mesh);
  assert.equal(result.status(),'NoError',part.id);
  assert(result.volume()>0,part.id);
  return result;
}
function volume(a,b) {
  const intersection=a.intersect(b);
  try{return intersection.volume();}finally{intersection.delete();}
}
function contact(a,b,delta,requiredArea) {
  const shifted=a.translate(delta);
  try{
    assert(volume(a,b)<.25,'positive interference before contact test');
    const area=volume(shifted,b)/Math.hypot(...delta);
    assert(area>=requiredArea,'contact area '+area+' < '+requiredArea);
  }finally{shifted.delete();}
}
const near=(a,b,tol=.001)=>assert(Math.abs(a-b)<=tol,a+' vs '+b);
for(const carrier of ['steel','glass']) for(const guard of ['both','none']) {
  const well=structuredClone(example);
  Object.assign(well.instances[0].params,{carrier,guard});
  const a=assembleWell(well)[0],parts=Object.fromEntries(a.parts.map(p=>[p.id,p]));
  assert(a.issues.every(i=>i.level==='info'),JSON.stringify(a.issues));
  const solids=new Map();
  const get=id=>{if(!solids.has(id)) solids.set(id,solid(parts[id]));return solids.get(id);};
  const floor=kernelsUnion(floorParts(well,[1]));
  try {
    const pane=get('eindplaat-glas-1');
    const glassBounds=boundsOf([parts['eindplaat-glas-1'],parts['eindplaat-glas-3']]);
    near(glassBounds.zmin,3009.90);
    near(glassBounds.zmax,3073.40);
    near(glassBounds.xmax-glassBounds.xmin,79.52);
    near(glassBounds.xmax-well.length,38.1);
    for(const [id,p] of Object.entries(parts).filter(([id])=>/^(eindplaat|kop|ankerkop)/.test(id))){
      const overlap=volume(get(id),floor);
      if(id.startsWith('kopanker')) assert(overlap>10000,id+' missing embedment');
      else assert(overlap<.5,id+' intersects reference floor: '+overlap);
    }
    const boxes=a.parts.map(part=>boundsOf([part]));
    for(const [i,part] of a.parts.entries()) for(let j=0;j<i;j++){
      const other=a.parts[j];
      if(![part,other].some(p=>/^(eindplaat-|kop|ankerkop|hek-[LR]-voet-16)/.test(p.id)))continue;
      if(!['x','y','z'].every(k=>Math.min(boxes[i][k+'max'],boxes[j][k+'max'])>Math.max(boxes[i][k+'min'],boxes[j][k+'min'])+.001))continue;
      assert(volume(get(part.id),get(other.id))<.5,part.id+' intersects '+other.id);
    }
    for(const side of ['R','L']) {
      const prefix='eindplaat-'+side;
      const pad=get(prefix+'-glasband'),chair=get(prefix+'-stoel'),lower=get(prefix+'-onderband');
      const flange=get('kopflens-'+side);
      const b=boundsOf([parts[prefix+'-glasband']]);
      near(b.xmin-glassBounds.xmin,19.99);
      near(b.xmax-glassBounds.xmin,69.42);
      assert(b.xmin<(glassBounds.xmin+glassBounds.xmax)/2 && (glassBounds.xmin+glassBounds.xmax)/2<b.xmax);
      const area=(b.xmax-b.xmin)*(b.ymax-b.ymin);
      contact(pane,pad,[0,0,-.5],area-.5);
      contact(pad,chair,[0,0,-.5],area-.5);
      contact(chair,flange,[0,0,-.5],2*28*10-1);
      contact(lower,chair,[0,0,.5],400);
      for(const ears of [1,2]) {
        const weld=get(prefix+'-oorlas-'+ears);
        contact(weld,flange,[.25,0,0],70);
        contact(weld,chair,[0,0,.25],70);
      }
      if(guard==='both'){
        const foot=get('hek-'+side+'-voet-16');
        contact(foot,chair,[0,0,-.25],200);
        assert(volume(foot,floor)<.1);
      }
    }
  } finally {floor.delete();for(const s of solids.values())s.delete();}
}
function kernelsUnion(parts){
  const pieces=parts.map(solid);
  try{return kernel.Manifold.union(pieces);}finally{for(const part of pieces)part.delete();}
}
// The same detail works on each of the four sides of the rectangular shaft.
for(const [rotation,x,y,length,width,edge] of [[180,3851.42,1400,4100,1600,'xmin'],[90,1400,180,1600,4031.42,'ymax'],[-90,180,3851.42,1600,4100,'ymin']]){
  const well=structuredClone(example);
  Object.assign(well,{length,width}); Object.assign(well.instances[0],{rotation,x,y});
  assert.equal(assembleWell(well)[0].floorJoint.edge,edge);
  assert(floorParts(well,[1]).length>4);
}
const misplaced=structuredClone(example);
misplaced.instances[0].rotation=5;
assert.equal(assembleWell(misplaced)[0].floorJoint,null);
assert.equal(floorParts(misplaced,[1]).length,4);
const testReport=structuredClone(example);
const documented=testReport.instances[0].params;
Object.assign(documented,{designBasis:'Geometrische regressieproef',designG:1,designQ:1,designP:.1,
  glassResidualBasis:'Geometrische regressieproef na breuk',designLimit:3,glassResidualLimit:4,
  glassEdgeArrivalReport:'Test voor de status van de vloersponning',glassEdgeArrivalRd:1,glassEdgeArrivalResidualRd:1,
  glassEdgeArrivalMovement:.2,glassEdgeArrivalResidualMovement:.4});
testReport.instances[0].glassEdgeEvidence={arrival:glassEdgeEvidenceKey({...documented,height:testReport.storeyHeight},'arrival')};
for(const [rotation,slabThickness,status] of [[0,317.5,'pass'],[1,317.5,'open'],[0,120,'open'],[0,75,'open']]){
  const trial=structuredClone(testReport);
  trial.instances[0].rotation=rotation;trial.slabThickness=slabThickness;
  const checks=assembleWell(trial)[0].structural.checks.filter(c=>c.id.endsWith('-vloervrijloop'));
  assert.equal(checks.length,2);
  assert(checks.every(c=>c.status===status),JSON.stringify(checks));
}
for(const [depth,overlap] of [[95,50],[125,0],[79.52,38.1]]){
  const m=glassStair.build({...params,glassEndDepth:depth,glassFloorOverlap:overlap});
  const p=m.parts.find(p=>p.id==='eindplaat-glas-3');
  near(p.panelSize.depth,depth);near(p.floorEdgeStationMm,3810+depth-overlap);
}
for(const opts of [{glassEndDepth:30,glassFloorOverlap:38.1},{glassEndDepth:70,glassFloorOverlap:60},
    {glassEndDepth:32,glassFloorOverlap:0,finish:'frit'}]){
  const bad=glassStair.build({...params,...opts});
  assert(!bad.parts.length && bad.issues.some(i=>i.level==='error'));
}
const legacy=glassStair.build({landingDepth:955});
assert(legacy.parts.some(p=>p.id==='bordes-glas-3' && p.panelSize.depth===955));
assert(legacy.parts.every(p=>p.panelRole!=='floorPlate'));
console.log('Eindplaat: 4 wang/hekuitvoeringen, 4 sparingsranden, oplegcontacten, lassen, ankering, sponning en materiaaldikte gecontroleerd.');
