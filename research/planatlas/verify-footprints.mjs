import {readFileSync, writeFileSync} from 'node:fs';
import {checkHostFit} from '../../src/host-ifc.js';
import {sectionArea} from '../../src/host-section.js';

const data = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const size = points => points.reduce((sum, p, i) => {
  const q=points[(i+1)%points.length];
  return sum+p[0]*q[1]-p[1]*q[0];
},0)/2;
const perimeter = points => points.reduce((sum,p,i)=>{
  const q=points[(i+1)%points.length];
  return sum+Math.hypot(q[0]-p[0],q[1]-p[1]);
},0);

// All observations are 2D. The 10 mm extrusion is only the fixture used to
// exercise the same horizontal section and placement checks as a BIM import.
function walls(rings) {
  return rings.flatMap(loop=>loop.flatMap((a,i)=>{
    const b=loop[(i+1)%loop.length];
    return [[[...a,0],[...b,0],[...b,10]],[[...a,0],[...b,10],[...a,10]]];
  }));
}
function fixture(record) {
  const {outlineMm,stairPolygonsMm}=record;
  const pts=[...outlineMm.flat(),...stairPolygonsMm.flat(2)];
  const x=pts.map(p=>p[0]), y=pts.map(p=>p[1]);
  const x0=Math.min(...x)-2000,x1=Math.max(...x)+2000,y0=Math.min(...y)-2000,y1=Math.max(...y)+2000;
  const slab={id:1,name:record.id,bounds:{min:[x0,y0,0],max:[x1,y1,10]},
    triangles:walls([[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]])};
  const host={slabs:[slab],openings:[{id:2,triangles:walls(outlineMm)}],voids:[{slabId:1,openingId:2}]};
  const geometry={landings:[],treads:[],stringers:[],componentParts:stairPolygonsMm.map(rings=>({
    faces:walls(rings).map(tri=>tri.map(([x,y,z])=>({x,y,z})))
  }))};
  return {geometry,host};
}

const swiss={}, berlin={}, findings=[];
for(const record of data('swiss/records.json')){
  const {geometry,host}=fixture(record);
  for(const c of record.cases){
    const [originX,originY]=c.shiftMm;
    const actual=checkHostFit(geometry,host,{originX,originY}).status;
    const group=(originX || originY)?'verschoven':'bronligging';
    const key=[group,c.expected,actual].join('/');
    swiss[key]=(swiss[key]??0)+1;
    if(c.expected!=='grensgeval' && c.expected!==actual)
      findings.push({id:record.id,group,expected:c.expected,actual,outsideMm2:c.outsideAreaMm2});
  }
}
let worstAreaMm2=0,worstPerimeterMm=0;
for(const record of data('berlin/records.json')){
  const sections=record.stairPolygonsMm.map(rings=>sectionArea(walls(rings),5));
  if(sections.some(s=>!s?.length)){
    berlin.unresolved=(berlin.unresolved??0)+1;
    findings.push({id:record.id,expected:'gesloten contour',actual:'geen doorsnede'}); continue;
  }
  const rings=sections.flat();
  const area=rings.reduce((n,part)=>n+Math.abs(size(part[0]))-part.slice(1).reduce((v,h)=>v+Math.abs(size(h)),0),0);
  const length=rings.flat().reduce((v,loop)=>v+perimeter(loop),0);
  const areaDelta=Math.abs(area-record.sourceAreaM2*1e6);
  const lengthDelta=Math.abs(length-record.sourcePerimeterM*1000);
  const grossLimit=Math.max(50,record.sourcePerimeterM*1000*.25);
  worstAreaMm2=Math.max(areaDelta,worstAreaMm2);worstPerimeterMm=Math.max(lengthDelta,worstPerimeterMm);
  if(areaDelta>grossLimit || lengthDelta>5) findings.push({id:record.id,areaDeltaMm2:areaDelta,perimeterDeltaMm:lengthDelta});
  else berlin.matched=(berlin.matched??0)+1;
}
const results={swiss,berlin,worstAreaMm2,worstPerimeterMm,findings};
if(process.argv.includes('--write'))writeFileSync(new URL('footprint-results.json',import.meta.url), JSON.stringify(results,null,2)+'\n');
console.log(JSON.stringify({...results,findings:findings.length},null,2));
if(findings.length)process.exitCode=1;
