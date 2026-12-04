import assert from 'node:assert/strict';
import {nouveau} from '../src/components/architectural.js';
import {makeIronPanels,ironDxf,nouveauRails} from '../src/components/nouveau-iron.js';

const defaults=Object.fromEntries(nouveau.fields.map(f=>[f.key,f.default]));
let pieces=0,drawings=0;
function volume(faces){
 let six=0;
 for(const [a,...rest] of faces){
  for(let i=1;i<rest.length;i++){
   const b=rest[i-1],c=rest[i];
   six+=a.x*(b.y*c.z-b.z*c.y)+a.y*(b.z*c.x-b.x*c.z)+a.z*(b.x*c.y-b.y*c.x);
  }
 }
 return six/6;
}
const area=loop=>Math.abs(loop.reduce((sum,[x,y],i)=>{const [u,v]=loop[(i+1)%loop.length];return sum+x*v-y*u;},0)/2);
for(const plan of ['arc','reverse','ellipse'])for(const turn of ['left','right'])for(const fabrication of ['forged','laser','mixed']){
 const p={...defaults,plan,turn,fabrication,height:2880,flare:300,piercing:plan==='ellipse'?'rosette':plan==='reverse'?'iris':'leaves',borderMark:'ribbon',motif:plan==='ellipse'?'leaf':'scroll'};
 const model=nouveau.build(p);
 assert.ok(!model.issues.some(q=>q.level==='error'));
 const panels=makeIronPanels(p);
 const rails=nouveauRails(p);
 assert.equal(model.parts.filter(part=>part.id.endsWith('-handregel')).length,2);
 for(const {side,path} of rails){
  assert.ok(volume(model.parts.find(part=>part.id===side+'-handregel').faces)>0);
  for(const panel of panels.filter(x=>x.id.startsWith(side))){
   const top=path[panel.start*8];
   assert.ok(Math.hypot(top.x-panel.a.x,top.y-panel.a.y,top.z-panel.a.z-p.guardHeight)<1e-8);
  }
 }
 for(const panel of panels){
  const dxf=ironDxf(panel);
  const object=model.parts.find(q=>q.id===panel.id+'-plaat');
  if(fabrication!=='forged'){
   const expected=(area(panel.rim)-panel.holes.reduce((s,h)=>s+area(h),0))*p.panelThickness;
   assert.ok(Math.abs(volume(object.faces)-expected)<1e-4);
   assert.match(dxf,/LASER_INNER/);
  }else assert.equal(object,undefined);
  if(fabrication!=='laser'){
   const rod=model.parts.find(q=>q.id===panel.id+'-rank-0');
   assert.ok(volume(rod.faces)>0);
   assert.match(dxf,/FORGE_CENTRELINE/);
  }
  drawings++;
 }
 pieces+=model.parts.length;
}
console.log(pieces+' modelonderdelen, '+drawings+' DXF-vakken, links/rechts, plaatvolumes en drie werkmethoden gecontroleerd.');
const irisParams={...defaults,height:2880,piercing:'iris',borderMark:'ribbon',fabrication:'laser'};
const iris=makeIronPanels(irisParams)[0];
assert.equal(iris.holes.length,7*iris.p.cutRepeats);
assert.equal(iris.marks.length,4);
assert.ok(iris.web>=irisParams.minimumWeb);
assert.match(ironDxf(iris),/MARK_ENGRAVE/);
const tooNarrow=makeIronPanels({...irisParams,minimumWeb:Math.ceil(iris.web)+1})[0];
assert.throws(()=>ironDxf(tooNarrow),/Dam tussen snijcontouren/);
