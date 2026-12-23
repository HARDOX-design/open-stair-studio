import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as IFC from 'web-ifc';
import { glassStair } from '../../../src/components/glass-stair.js';
import { emptyWell, newInstance, readWell } from '../../../src/stairwell.js';
import { createStairwellIfc } from '../../../src/stairwell-ifc.js';
import { createIfcxWithApi } from '../../../src/ifcx-export.js';
import { readProject } from '../../../src/project.js';

const rows = JSON.parse(readFileSync(new URL('./records.json', import.meta.url)));
const { width, going, rise } = rows.find(row => row.id === 'ipn-sekrety-can03').dimensionsMm;
const sourceTreads = 8;
// The app includes the upper floor in its riser count. Only the eight numbered
// treads, their upper surfaces and the spacing between their noses are observed.
const stair = glassStair.build({ height: rise * (sourceTreads + 1), risers: sourceTreads + 1,
  width, going, guard: 'none', finish: 'plain' });
const panes = stair.parts.filter(part => part.kind === 'tread' && part.material === 'glass');
assert.equal(panes.length, sourceTreads);
let prior;
for (const pane of panes) {
  const vertices = pane.faces.flat();
  const front = Math.min(...vertices.map(p => p.x));
  const top = Math.max(...vertices.map(p => p.z));
  const y = vertices.map(p => p.y);
  assert.equal(Math.max(...y) - Math.min(...y), width);
  if (prior) {
    assert.ok(Math.abs(front - prior.front - going) < .001);
    assert.ok(Math.abs(top - prior.top - rise) < .001);
  }
  prior = {front, top};
}
console.log(`IPN CAN-03 · ${sourceTreads} glasplaten · breedte ${width} mm, aantrede ${going} mm en optrede ${rise} mm in de mesh.`);

const extra = JSON.parse(readFileSync(new URL('../extra/records.json',import.meta.url)));
const observed = extra.find(row => row.id === 'sketchfab-d0e2f691f2934a88acd851272632d29d').treads;
const xMin=outline=>Math.min(...outline.map(([x])=>x));
const delta=outline=>Math.max(...outline.map(([x])=>x))-xMin(outline);
const first=observed[0], last=observed.at(-1);
const intervals=observed.length-1;
const sourceGoing=(xMin(last.outlineMm)-xMin(first.outlineMm))/intervals;
const sourceRise=(last.elevationMm-first.elevationMm)/intervals;
const sourceWidth=Math.max(...first.outlineMm.map(p=>p[1]))-Math.min(...first.outlineMm.map(p=>p[1]));
const settings={height:sourceRise*(observed.length+1),risers:observed.length+1,
  width:sourceWidth,going:sourceGoing,glassPlateDepth:+delta(first.outlineMm).toFixed(2),guard:'none',finish:'plain'};
const equivalent=glassStair.build(settings);
const near=(a,b,tol=.001)=>assert.ok(Math.abs(a-b)<=tol,`${a} vs ${b}`);
const example=readProject(JSON.parse(readFileSync(new URL('../../../examples/glasplaat-staircon.oss.json',import.meta.url))));
assert.equal(example.stairEnabled,false);
const selected=example.stairwell.instances.find(i=>i.id===example.designSelection);
assert.equal(selected?.type,'glass');
near(example.stairwell.storeyHeight,settings.height,.02);
for(const key of ['width','going','risers','glassPlateDepth']) near(selected.params[key],settings[key]);
const tops=equivalent.parts.filter(p=>p.kind==='tread' && p.material==='glass');
assert.equal(tops.length,observed.length);
let largestDepthDifference=0;
for(const [index,tread] of observed.entries()){
  const points=tops[index].faces.flat();
  const x=points.map(p=>p.x), front=Math.min(...x);
  near(front,xMin(tread.outlineMm)-xMin(first.outlineMm));
  near(Math.max(...points.map(p=>p.z)),tread.elevationMm,.02);
  near(Math.max(...x)-front,delta(tread.outlineMm));
  near(Math.max(...points.map(p=>p.y))-Math.min(...points.map(p=>p.y)),sourceWidth);
  largestDepthDifference=Math.max(largestDepthDifference,Math.abs(Math.max(...x)-front-delta(tread.outlineMm)));
}
// The vertical riser face of the stringer must clear the actual rear edge of
// each pane. Inspect the faces themselves, including the last cut at the landing.
for(const side of ['L','R']) {
  const wang=equivalent.parts.find(p=>p.id==='wang-'+side+'-glas-1');
  for(const [i,pane] of tops.entries()) {
    const rear=Math.max(...pane.faces.flat().map(p=>p.x));
    const face=wang.faces.find(f=>f.every(p=>Math.abs(p.x-(rear+5))<.001));
    assert.ok(face,side+' missing vertical saw cut '+i);
    const bottom=Math.min(...pane.faces.flat().map(p=>p.z));
    assert(Math.min(...face.map(p=>p.z))<bottom && Math.max(...face.map(p=>p.z))>bottom);
    const id='trede-'+String(i+1).padStart(2,'0')+'-'+side;
    const pad=equivalent.parts.find(p=>p.id===id+'-glasband');
    const xs=pad.faces.flat().map(p=>p.x);
    near(Math.max(...xs)-Math.min(...xs),sourceGoing-5-4);
    near(Math.max(...xs),rear-2);
    near(Math.max(...pad.faces.flat().map(p=>p.z)),Math.min(...equivalent.parts.find(p=>p.id===pane.id.replace('glas-3','glas-1')).faces.flat().map(p=>p.z)));
  }
}
const well=structuredClone(emptyWell);
well.uid='atlas-glas';well.storeyHeight=settings.height;
const instance=newInstance('glass',well);
const {height,...params}=settings;
Object.assign(instance,{x:0,y:0});Object.assign(instance.params,params);well.instances.push(instance);
const reopened=readWell(JSON.parse(JSON.stringify(well)));
near(reopened.instances[0].params.glassPlateDepth,266.99);
const legacy=structuredClone(well);
delete legacy.instances[0].params.glassPlateDepth;
for(const going of [210.5,254,315]){
  legacy.instances[0].params.going=going;
  const data=readWell(legacy).instances[0].params;
  near(glassStair.build(data).metrics.find(m=>m.label==='Glasplaatdiepte treden').value,going-5);
}
for(const glassPlateDepth of [190,249,266.99]) {
  const geometry=glassStair.build({...settings,glassPlateDepth});
  const pad=geometry.parts.find(p=>p.id==='trede-01-L-glasband').faces.flat();
  near(Math.max(...pad.map(p=>p.x))-Math.min(...pad.map(p=>p.x)),Math.min(glassPlateDepth,sourceGoing-5)-4);
  near(Math.min(...geometry.parts.find(p=>p.id==='trede-02-glas-1').faces.flat().map(p=>p.x)),sourceGoing);
  assert.ok(geometry.structural.connections.find(c=>c.id==='trede-01-L-oplegging').note.includes('Glasplaat'));
}
for(const glassPlateDepth of [-2,2,12,2*sourceGoing,1200,NaN]){
  const invalid=glassStair.build({...settings,glassPlateDepth,guard:'both',finish:'frit'});
  assert.equal(invalid.parts.length,0);
  assert(invalid.issues.some(i=>i.level==='error'));
}

const api=new IFC.IfcAPI();await api.Init();
const bytes=await createStairwellIfc({number:'GL-01',name:'Staircon-bronvergelijking',revision:'A'},reopened);
const layers=equivalent.parts.filter(part=>part.panelSize);
function checkSize(points,size,toMm){
  for(const [j,key] of ['depth','width','thickness'].entries()) {
    const vals=points.map(pt=>pt[j]*toMm);
    near(Math.max(...vals)-Math.min(...vals),size[key]);
  }
}
const id=api.OpenModel(bytes);
try{
  const read=ref=>api.GetLine(id,ref.value);
  const objects=new Map();
  for(const cls of [IFC.IFCPLATE,IFC.IFCSLAB]){
    const ids=api.GetLineIDsWithType(id,cls);
    for(let i=0;i<ids.size();i++){const line=api.GetLine(id,ids.get(i));objects.set(line.Tag.value,line);}
  }
  for(const layer of layers){
    const line=objects.get(instance.mark+'/'+layer.id);
    const shape=read(read(line.Representation).Representations[0]);
    const points=read(read(shape.Items[0]).Coordinates).CoordList.map(p=>p.map(v=>v.value));
    checkSize(points,layer.panelSize,1);
  }
}finally{api.CloseModel(id);}
const ifcx=createIfcxWithApi(api,bytes);
for(const layer of layers){
  const node=ifcx.data.find(n=>n.attributes['openaec::ifc4::element']?.Tag===instance.mark+'/'+layer.id);
  checkSize(node.attributes['usd::usdgeom::mesh'].points,layer.panelSize,1000);
  const sheet=node.attributes['openaec::ifc4::element'].propertySets.OSS_Plaatmaat;
  near(sheet.Plaatdiepte.value,layer.panelSize.depth);
  near(sheet.Plaatbreedte.value,layer.panelSize.width);
  near(sheet.Laagdikte.value,layer.panelSize.thickness);
}
console.log('Staircon GLB · 15 treden op 254 mm steek, glasplaat',settings.glassPlateDepth,'×',sourceWidth,
  'mm. Grootste verschil plaatdiepte',largestDepthDifference.toFixed(3),'mm. Alle',layers.length,'glas- en folielagen teruggelezen uit IFC4 en IFCX.');
