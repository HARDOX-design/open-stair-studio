import assert from 'node:assert/strict';
import * as IFC from 'web-ifc';
import {aaQuarterPlans,aaQuarterSettings} from '../src/aa-quarter-settings.js';
import {aaQuarterLayout} from '../src/aa-quarter-layout.js';
import {starterProject,generateStairGeometry} from '../src/stair.js';
import {buildStairDetails} from '../src/stair-details.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {compileTreadJob,writeTreadLinuxCnc} from '../src/tread-cam.js';
import {compileSawnStringerJob,writeSawnStringerNc} from '../src/sawn-stringer-cam.js';

const api=new IFC.IfcAPI();
await api.Init();
const close=(v,w,tol,part)=>assert(Math.abs(v-w)<tol,part+' '+v+' / '+w);
const segmentDistance=(p,a,b)=>{
  const dx=b[0]-a[0],dy=b[1]-a[1],f=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(p[0]-a[0]-f*dx,p[1]-a[1]-f*dy);
};
function cncPoints(text){
  return [...text.matchAll(/^G[01] X(-?[\d.]+) Y(-?[\d.]+)/gm)].map(m=>[Number(m[1]),Number(m[2])]);
}
// Intersect a horizontal ray with the actual exchanged triangles. USD mesh
// points use metres. Geometry has already passed through IFC4 serialization.
function sectionY(mesh,x,z,hand){
  const points=mesh.points.map(([px,py,pz])=>[1000*px,1000*py*hand,1000*pz]),hits=[];
  for(let i=0;i<mesh.faceVertexIndices.length;i+=3){
    const [a,b,c]=mesh.faceVertexIndices.slice(i,i+3).map(j=>points[j]);
    const ux=b[0]-a[0],uz=b[2]-a[2],vx=c[0]-a[0],vz=c[2]-a[2],det=ux*vz-uz*vx;
    if(Math.abs(det)<1e-7)continue;
    const u=((x-a[0])*vz-(z-a[2])*vx)/det,v=(ux*(z-a[2])-uz*(x-a[0]))/det;
    if(u>=-1e-9 && v>=-1e-9 && u+v<=1+1e-9)hits.push(a[1]+u*(b[1]-a[1])+v*(c[1]-a[1]));
  }
  return hits.sort((a,b)=>a-b);
}

let nominal=0,maxtread=0,sections=0,edits=0;
for(const [code,base] of Object.entries(aaQuarterSettings)){
  const src=aaQuarterPlans[code];
  for(const [hand,sign] of [['left',1],['right',-1]]){
    const project=structuredClone(starterProject);
    Object.assign(project.stair,base,{turnDirection:hand});
    project.joinery.type='none';
    const g=generateStairGeometry(project.stair);
    assert.equal(g.treads.length,15);
    assert.equal(g.stringers.length,src.stringers);
    assert.equal(g.newels.length,Object.keys(src.posts).length);
    for(const [i,tr] of g.treads.entries()){
      const ref=src.outlines[i];
      for(const p of tr.points)maxtread=Math.max(maxtread,Math.min(...ref.map((a,j)=>
        segmentDistance([p.x,sign*p.y],a,ref[(j+1)%ref.length]))));
      const nc=writeTreadLinuxCnc(compileTreadJob(g.parts[i],{toolDiameter:4},project.project));
      assert(nc.endsWith('M2\n'));nominal++;
    }
    const details=buildStairDetails(project.stair,g),cap=details.find(p=>p.role==='floorNosing'),board=details.find(p=>p.role==='riser');
    assert.equal(details.length,2);assert.equal(cap.grooveDepthMm,7);
    close(Math.max(...board.faces.flat().map(p=>p.z)),src.riser[5],.001,code);
    close(cap.stockWidthMm,80,.001,code);

    if(!['AA-BK-3110','AA-OK-3010'].includes(code))continue;
    for(const depth of [8,16]){
      const s={...project.stair,aaHousingDepth:depth,outerLength:base.outerLength+32,outerDepth:base.outerDepth+28,
        singleQuarterOffsets:Array.from({length:16},(_,i)=>i===7?2:0),singleQuarterRotations:Array.from({length:16},(_,i)=>i===7?.1:0)};
      const design={...project,stair:s},geo=generateStairGeometry(s),td=geo.treads[1],outer=geo.stringers[0];
      const {bytes}=createIfc4WithApi(api,design,geo),{data}=createIfcxWithApi(api,bytes);
      const mesh=id=>data.find(n=>n.attributes['openaec::ifc4::element']?.Tag===id).attributes['usd::usdgeom::mesh'];
      const pocket=outer.sawnProfile.aaHousings.find(h=>h.partId===td.id);
      const xs=pocket.seatedPlan.map(p=>p.x),x=(Math.max(...xs)+Math.min(...xs))/2,z=td.elevation-.47*td.thickness;
      const slab=sectionY(mesh(td.id),x,z,sign),cheek=sectionY(mesh(outer.id),x,z,sign);
      close(slab[0],38-depth,.001,code);close(cheek.at(-1),38-depth,.001,code);

      const job=compileTreadJob(geo.parts[1],{toolDiameter:4},design.project);
      const {origin,xAxis,yAxis}=job.boardFrame;
      const path=cncPoints(writeTreadLinuxCnc(job)).map(([u,v])=>{
        u-=job.offset.x;v-=job.offset.y;
        return [origin.x+u*xAxis.x+v*yAxis.x,sign*(origin.y+u*xAxis.y+v*yAxis.y)];
      });
      const ys=path.slice(1).flatMap((b,j)=>{
        const a=path[j];return (a[0]<x)===(b[0]<x)?[]:[a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0])];
      });
      close(Math.min(...ys)+job.parameters.toolDiameter/2,38-depth,.001,code);

      const wang=compileSawnStringerJob(outer,{toolDiameter:4},design.project);
      const text=writeSawnStringerNc(wang).split('(Housing '+td.id+' depth ')[1].split('(')[0];
      const plunges=[...text.matchAll(/^G1 Z(-?[\d.]+)/gm)].map(m=>Number(m[1]));
      close(Math.min(...plunges),-depth,.001,code);
      const floor=text.slice(text.lastIndexOf('G1 Z')).split('G0 Z')[0],moves=cncPoints(floor);
      const point={x,y:sign*38,z},frame=wang.part.frame;
      const projectAxis=axis=>(point.x-frame.origin.x)*axis.x+(point.y-frame.origin.y)*axis.y+(point.z-frame.origin.z)*axis.z;
      const target=[projectAxis(frame.xAxis),projectAxis(frame.yAxis)];
      assert(moves.slice(1).some((b,j)=>segmentDistance(target,moves[j],b)<wang.cam.toolDiameter/2),code+' pocket coverage');
      sections++;
    }
  }
  assert(aaQuarterLayout({...base,aaHousingDepth:25}).issue);
  // Fractional depths can place the mortise directly on the slightly
  // skewed factory arris, notably at 14.35 mm on AA-OK-3210.
  for(const edit of [{aaHousingDepth:0},{aaHousingDepth:10.4},{aaHousingDepth:14.35},
    {outerLength:base.outerLength+25},{outerDepth:base.outerDepth-24},{width:base.width+20},
    {nosing:3},{nosing:-3},{wel:50},{floorHeight:3000},{treadThickness:36},
    {riserThickness:12},{going:221},{singleQuarterRotations:Array.from({length:16},(_,i)=>i===8?.5:0)}]){
    const g=generateStairGeometry({...starterProject.stair,...base,...edit});
    assert.equal(g.treads.length,15);
    assert(g.newels.every(p=>p.aaFinished.triangles.length && p.volume<p.blankVolume));
    edits++;
  }
}
assert(maxtread<.009,'AA tredekoppen wijken te ver af van de fabrikant: '+maxtread);
console.log(nominal+' AA-tredecontouren en CNC-profielen links/rechts, maximaal '+maxtread.toFixed(5)+' mm tot de bronrand. '+sections+' gewijzigde trappen met 3/4 wangen en 8/16 mm insteek op gelijke doorsneden in gefreesde trede, wang, IFC4 en IFCX. '+edits+' maatwijzigingen met gesloten spilhuizen.');
