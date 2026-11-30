import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readProject } from '../src/project.js';
import { generateStairGeometry } from '../src/stair.js';
import { buildStairDetails } from '../src/stair-details.js';
import { buildHousings } from '../src/housings.js';
import { buildRiserJoinery } from '../src/riser-joinery.js';

const example=readProject(JSON.parse(readFileSync(new URL('../examples/kwartslag-bordes-achterrand.oss.json',import.meta.url))));
const close=(actual,expected,id)=>assert(Math.abs(actual-expected)<.001,`${id}: ${actual} / ${expected}`);
const area=points=>Math.abs(points.reduce((a,p,i)=>{
  const q=points[(i+1)%points.length];
  return a+p.x*q.y-p.y*q.x;
},0))/2;
const span=(points,dir)=>{
  const values=points.map(p=>p.x*dir.x+p.y*dir.y);
  return Math.max(...values)-Math.min(...values);
};
let count=0,mitres=0,grooves=0;
for(const type of ['straight','landing','quarter_turn','half_turn','quarter_winder','half_winder','two_quarter_winder'])
  for(const turnDirection of ['left','right']) for(const [nosing,wel] of [[-35,0],[0,25],[40,45]]) {
    const stair={...example.stair,type,turnDirection,nosing,wel,riserJoint:'full-contour'};
    const geometry=generateStairGeometry(stair),details=buildStairDetails(stair,geometry);
    const settings={...example.joinery,type:'full-contour'};
    const housings=buildHousings(geometry,settings,true,stair);
    const result=buildRiserJoinery(geometry,stair,housings,details);
    assert.deepEqual(result.issues,[],type+' '+nosing);
    const boards=result.parts.filter(b=>b.role==='riser');
    assert.equal(boards.length,stair.risers);
    for(const b of boards) {
      const nominal=details.find(p=>p.id===b.id),frame=b.riserFrame;
      const base=nominal.riserFrame.origin.z,shoulder=base+nominal.heightMm;
      const upper=b.joineryFeatures.find(f=>f.face==='underside');
      const high=shoulder+(upper?stair.riserGrooveDepth-settings.clearance/2:0);
      const vertices=b.faces.flat(),lowers=vertices.filter(p=>Math.abs(p.z-base)<1e-6);
      const uppers=vertices.filter(p=>Math.abs(p.z-high)<1e-6);
      assert.equal(lowers.length+uppers.length,vertices.length,b.id+' has no tenon shoulders');
      assert(uppers.length>0 && lowers.length>0);
      for(const p of b.planPoints) {
        assert(lowers.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<1e-6));
        assert(uppers.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<1e-6));
      }
      close(span(vertices,frame.xAxis),stair.riserThickness,b.id+' full stock thickness');
      close(b.stockWidthMm,high-base,b.id+' stock height');
      close(b.volumeM3*1e6,area(b.planPoints)*(high-base)/1e3,b.id+' net volume in cubic centimetres');
      if(upper) {
        close(span(upper.tongueWorldContour,frame.xAxis),stair.riserThickness,b.id+' upper edge thickness');
        const coreArea=area(nominal.planPoints),contactArea=area(upper.tongueWorldContour);
        assert(contactArea>=coreArea-.01,b.id+' upper groove covers the entire visible board width');
        assert(upper.worldContour.every(p=>Math.abs(p.z-shoulder)<.001));
        assert(upper.tipWorldContour.every(p=>Math.abs(p.z-high)<.001));
        // The footprint of the inserter is preserved even at an oblique corner.
        if(b.planPoints.some((p,i)=>{
          const q=b.planPoints[(i+1)%b.planPoints.length];
          const v={x:q.x-p.x,y:q.y-p.y};
          return Math.abs(v.x*frame.xAxis.x+v.y*frame.xAxis.y)>1 && Math.abs(v.x*frame.yAxis.x+v.y*frame.yAxis.y)>1;
        })) mitres++;
      }
      for(const end of b.joineryFeatures.filter(f=>f.face==='inside')) {
        assert(end.fullContour && end.sharedWithTreads.length>0);
        close(Math.min(...end.tongueWorldContour.map(p=>p.z)),base,b.id+' heel reaches underside');
        close(Math.max(...end.tongueWorldContour.map(p=>p.z)),high,b.id+' head reaches finished top');
        grooves++;
      }
      const ends=b.joineryFeatures.filter(f=>f.face==='inside');
      if(!geometry.dimensions.family.winder && ends.length===2) {
        close(b.stockLengthMm,stair.width-2*stair.stringerThickness+2*settings.depth-settings.clearance,b.id+' full end engagement');
        for(const end of ends) {
          close(span(end.tongueWorldContour,frame.xAxis),stair.riserThickness,b.id+' full end thickness');
          close(span(end.tipWorldContour,frame.xAxis),stair.riserThickness,b.id+' full bed thickness');
        }
      }
      count++;
    }
  }
assert(mitres>0 && grooves>0);
console.log(`${count} volledige stootbordcontouren, ${grooves} wangaansluitingen en ${mitres} verdreven kopcontouren geometrisch nagemeten.`);

if(process.argv[2]) {
  const {IfcAPI}=await import('web-ifc');
  const {createIfc4WithApi}=await import('../src/ifc-export-core.js');
  const api=new IfcAPI();
  await api.Init();
  for(const type of ['quarter_turn','quarter_winder','half_winder','two_quarter_winder'])
    for(const [turnDirection,nosing] of [['left',25],['left',-35],['right',0],['right',40]]) {
      const model={...example,joinery:{...example.joinery,type:'full-contour'},
        stair:{...example.stair,type,turnDirection,nosing,wel:25,riserJoint:'full-contour'}};
      const {bytes}=createIfc4WithApi(api,model,generateStairGeometry(model.stair));
      writeFileSync(join(process.argv[2],[type,turnDirection,nosing].join('-')+'.ifc'),bytes);
    }
}
