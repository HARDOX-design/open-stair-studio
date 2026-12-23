import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as IFC from 'web-ifc';
import {readProject} from '../../../src/project.js';
import {createStairwellIfc} from '../../../src/stairwell-ifc.js';
import {createIfcxWithApi} from '../../../src/ifcx-export.js';

const readJson = path => JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
const ref = readJson('../extra/records.json').find(r=>r.id==='sketchfab-d0e2f691f2934a88acd851272632d29d');
const example = readProject(readJson('../../../examples/glasplaat-staircon.oss.json'));
const instance = example.stairwell.instances.find(i=>i.id===example.designSelection);
assert.equal(instance.params.glassArrival,'floorPlate');
assert.equal(instance.rotation,0);
const x0 = Math.min(...ref.treads[0].outlineMm.map(p=>p[0]));
const y0 = Math.min(...ref.treads[0].outlineMm.map(p=>p[1]));
const outline = ref.floorPlate.outlineMm.map(([x,y])=>[x-x0,y-y0]);
assert.equal(outline.length,8);
const near=(a,b,tol=.002)=>assert(Math.abs(a-b)<=tol,`${a} differs from ${b}`);
const area=(a,b,c)=>Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;
const expectedArea = Math.abs(outline.reduce((s,a,i)=>{
  const b=outline[(i+1)%outline.length];
  return s+a[0]*b[1]-b[0]*a[1];
},0))/2;

function checkTop(points,indices) {
  const top=Math.max(...points.map(p=>p[2]));
  near(top,ref.floorPlate.elevationMm);
  let areaSum=0;
  const topVertices=new Set();
  for(let i=0;i<indices.length;i+=3){
    const ix=indices.slice(i,i+3), triangle=ix.map(j=>points[j]);
    if(triangle.every(p=>Math.abs(p[2]-top)<.002)){
      areaSum+=area(...triangle);
      ix.forEach(v=>topVertices.add(v));
    }
  }
  assert(topVertices.size>=outline.length);
  for(const [x,y] of outline){
    assert([...topVertices].some(i=>Math.hypot(points[i][0]-x,points[i][1]-y)<.002),
      'Missing source floor-edge corner '+[x,y]);
  }
  near(areaSum,expectedArea,.15);
}

const bytes=await createStairwellIfc(example.project,example.stairwell,example.bim);
const api=new IFC.IfcAPI();await api.Init();
const id=api.OpenModel(bytes);
const topTag=instance.mark+'/eindplaat-glas-'+instance.params.layers;
try {
  const read=h=>api.GetLine(id,h.value);
  const objects=type=>{
    const list=api.GetLineIDsWithType(id,type);
    return Array.from({length:list.size()},(_,i)=>api.GetLine(id,list.get(i)));
  };
  const plates=objects(IFC.IFCPLATE);
  const top=plates.find(p=>p.Tag?.value===topTag);
  assert(top);
  assert.equal(plates.filter(p=>/\/eindplaat-(glas|folie)-/.test(p.Tag?.value)).length,instance.params.layers*2-1);
  assert.equal(objects(IFC.IFCSLAB).filter(p=>p.PredefinedType?.value==='LANDING').length,0);
  const [flight]=objects(IFC.IFCSTAIRFLIGHT);
  assert.equal(flight.NumberOfTreads.value,15);
  near(flight.TreadLength.value,254);
  const body=read(read(read(top.Representation).Representations[0]).Items[0]);
  checkTop(read(body.Coordinates).CoordList.map(row=>row.map(n=>n.value)),body.CoordIndex.flatMap(row=>row.map(i=>i.value-1)));
} finally { api.CloseModel(id); }
const exchange=createIfcxWithApi(api,bytes).data;
const top=exchange.find(n=>n.attributes['openaec::ifc4::element']?.Tag===topTag);
const mesh=top.attributes['usd::usdgeom::mesh'];
checkTop(mesh.points.map(([x,y,z])=>[x*1000-instance.x,y*1000-instance.y,z*1000]),mesh.faceVertexIndices);
const sets=top.attributes['openaec::ifc4::element'].propertySets;
near(sets.OSS_Eindplaat['Overlap met vloer'].value,Math.max(...ref.floorPlate.outlineMm.map(p=>p[0]))-ref.floorPlate.floorEdgeMm);
near(sets.OSS_Eindplaat['Lengte boven sparing'].value,ref.floorPlate.floorEdgeMm-Math.min(...ref.floorPlate.outlineMm.map(p=>p[0])));
near(sets.OSS_Eindplaat['Vloerrand vanaf eerste tredeneus'].value,ref.floorPlate.floorEdgeMm-x0);
for(const suffix of ['neusoplegging','rand-doorbuiging','rand-rest-buiging','kantelen-neus','kantelen-achter','kantelen-zij','rand-plaatwerking']){
  const check=sets['OSS_ConstructieveToets_eindplaat-'+suffix];
  assert.equal(check.Status.value,'Open','Source geometry alone must leave '+suffix+' open');
  assert(check.Deeltoets.value.includes(' · '),'Check label lost its UTF-8 separator');
}
const input=sets['OSS_ConstructieveToets_eindplaat-neusoplegging'];
near(input['Vooroverstek tot glasband'].value,19.99);
near(input['Achteroverstek tot glasband'].value,10.10);
console.log('Staircon-eindplaat: acht bronhoeken en bovenvlak in IFC4 en IFCX, vijftien treden, vloerreferentie en de open randtoetsen bevestigd.');
