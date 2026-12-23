import assert from 'node:assert/strict';
import * as IFC from 'web-ifc';
import {freshDesign} from '../src/project.js';
import {generateStairGeometry,starterProject} from '../src/stair.js';
import {devriesDistributedSettings, devriesIfcDepth} from '../src/two-quarter-settings.js';
import {buildWorkshop} from '../src/workshop.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {checkRiserBoardFit} from '../src/riser-board-fit.js';
import {winderIssues} from '../src/winder.js';
import {buildStairDetails} from '../src/stair-details.js';

// Vertical ray at the physical end of the tread nose. Use the actual faces
// after the foot and floor cuts, independent of the stringer setting-out.
function topAt(triangles,p) {
  let high=-Infinity;
  for(const [a,b,c] of triangles) {
    const dx=b.x-a.x,dy=b.y-a.y,ex=c.x-a.x,ey=c.y-a.y,det=dx*ey-dy*ex;
    if(Math.abs(det)<1e-7)continue;
    const x=p.x-a.x,y=p.y-a.y;
    const u=(x*ey-y*ex)/det,v=(dx*y-dy*x)/det;
    if(Math.min(u,v,1-u-v)>=-1e-7)high=Math.max(high,a.z+u*(b.z-a.z)+v*(c.z-a.z));
  }
  return high;
}

function coverages(triangles,geometry) {
  const values=[];
  for(const tread of geometry.treads)for(const end of tread.frontEdge) {
    const high=topAt(triangles,end);
    if(high===-Infinity) {
      assert(geometry.newels.some(post=>{
        const xs=post.points.map(p=>p.x),ys=post.points.map(p=>p.y);
        return end.x>=Math.min(...xs)-.001 && end.x<=Math.max(...xs)+.001 &&
          end.y>=Math.min(...ys)-.001 && end.y<=Math.max(...ys)+.001;
      }),tread.id+' heeft geen aansluitende wang of spil');
      continue;
    }
    values.push(high-tread.elevation);
  }
  return values;
}

function actualStock(geometry) {
  return geometry.stringers.flatMap(beam=>beam.meshFaces.flatMap(face=>
    face.slice(1,-1).map((b,i)=>[face[0],b,face[i+2]])));
}

function exchangeStock(api,model,geometry) {
  const bytes=createIfc4WithApi(api,model,buildWorkshop(geometry,model)).bytes;
  const exchange=createIfcxWithApi(api,bytes);
  const marks=new Set(geometry.stringers.map(beam=>beam.id));
  return exchange.data.filter(n=>marks.has(n.attributes['openaec::ifc4::element']?.Tag)).flatMap(n=>{
    const mesh=n.attributes['usd::usdgeom::mesh'];
    const points=mesh.points.map(([x,y,z])=>({x:x*1000,y:y*1000,z:z*1000}));
    const faces=[];
    for(let i=0;i<mesh.faceVertexIndices.length;i+=3)
      faces.push(mesh.faceVertexIndices.slice(i,i+3).map(index=>points[index]));
    return faces;
  });
}

const api=new IFC.IfcAPI();
await api.Init();
let locations=0,exchanges=0;
for(const type of ['quarter_winder','half_winder','two_quarter_winder','compact']) {
  for(const outerShape of (type==='compact'?['square']:['faceted','square'])) {
    for(const move of (type==='compact'?[0]:[-20,0,25])) {
      let mirrored;
      for(const turnDirection of ['left','right']) {
        const model=freshDesign(),s=model.stair;
        Object.assign(s,type==='compact'?{...devriesDistributedSettings,outerDepth:devriesIfcDepth}:{type},
          {turnDirection,nosing:move,outerShape,stringerUpstand:30});
        if(type==='compact')model.joinery.type='none'; // manufacturer shows butted ends
        const geometry=generateStairGeometry(s);
        assert.equal(geometry.treads.length,s.risers-1);
        const values=coverages(actualStock(geometry),geometry);
        assert(values.length>0);
        for(const head of values) assert(head>=s.stringerUpstand-.005,
          [type,turnDirection,outerShape,move,head].join(' '));
        const sorted=values.toSorted((a,b)=>a-b);
        if(mirrored) {
          assert.equal(sorted.length,mirrored.length);
          sorted.forEach((v,i)=>assert(Math.abs(v-mirrored[i])<.001));
        }
        mirrored=sorted;
        locations+=values.length;
        if(outerShape==='square' && (move===25 || type==='compact')) {
          const exchange=coverages(exchangeStock(api,model,geometry),geometry);
          assert.equal(exchange.length,values.length);
          exchange.forEach((n,i)=>assert(Math.abs(n-values[i])<.01,
            [type,turnDirection,n,values[i]].join(' ')));
          exchanges++;
        }
      }
    }
  }
}
for(const type of ['quarter_winder','half_winder']) {
  for(const turnDirection of ['left','right']) {
    const model=freshDesign(),s=model.stair;
    Object.assign(s,{type,turnDirection,nosing:25,winderCurveSide:'both',stringerUpstand:30});
    const geometry=generateStairGeometry(s);
    const values=coverages(actualStock(geometry),geometry);
    assert.equal(geometry.stringers.filter(b=>b.planLamination).length,2);
    assert.equal(values.length,(s.risers-1)*2);
    for(const head of values)assert(Math.abs(head-s.stringerUpstand)<.005);
    locations+=values.length;
  }
}
// A raised inner mitre at TD10 once lifted the underside through the riser
// tongue. Measure the raised upper edge and prove the CNC joint in the same
// stock with a 45 mm wel on both hands and either side of the tread station.
let fittedModels=0;
for(const type of ['quarter_winder','half_winder','two_quarter_winder']) {
  for(const turnDirection of ['left','right']) for(const nosing of [-15,15]) {
    const model=structuredClone(starterProject),s=model.stair;
    Object.assign(s,{type,turnDirection,nosing,wel:45,stringerUpstand:30,riserBoards:'closed',
      riserJoint:'housed',wellatType:'chamfered',wellatWidth:8,noseProfile:'round'});
    model.treadCam.toolDiameter=4;
    const geometry=generateStairGeometry(s),work=buildWorkshop(geometry,model);
    const covers=coverages(actualStock(geometry),geometry);
    assert.equal(covers.length,2*(s.risers-1));
    assert(Math.min(...covers)>=s.stringerUpstand-.005);
    assert.deepEqual(work.riserJoinery.issues,[]);
    for(const board of work.detailParts.filter(p=>p.role==='riser'))
      assert.deepEqual(checkRiserBoardFit(board,work,model).problems,[],board.id);
    fittedModels++;
  }
}
let openLayouts=0;
for(const turnDirection of ['left','right']) for(const nosing of [-15,0,15]) for(const wel of [35,45]) {
  const model=freshDesign(),s=model.stair;
  Object.assign(s,devriesDistributedSettings,{turnDirection,nosing,wel,outerDepth:devriesIfcDepth,riserBoards:'none'});
  model.joinery.type='none';
  assert.deepEqual(winderIssues(s),[]);
  const geometry=generateStairGeometry(s);
  assert.equal(geometry.treads.length,15);
  assert.equal(buildStairDetails(s,geometry).filter(p=>p.role==='riser').length,0);
  assert.equal(geometry.newels.length,2);
  assert(Math.abs(geometry.footprint.width-s.outerDepth)<.001);
  const middle=geometry.treads[7].points.map(p=>p.y);
  assert(Math.abs(Math.max(...middle)-Math.min(...middle)-s.going-wel)<.001);
  if(nosing===0 && wel===45) {
    const marks=coverages(actualStock(geometry),geometry);
    const transferred=coverages(exchangeStock(api,model,geometry),geometry);
    assert.equal(transferred.length,marks.length);
    transferred.forEach((v,i)=>assert(Math.abs(v-marks[i])<.01));
    // A genuine crossing between two walkable noses still blocks the cut.
    const firstQuarterOffsets=s.firstQuarterOffsets.map((v,i)=>i===1?v+20:v);
    assert(winderIssues({...s,firstQuarterOffsets}).length);
  }
  openLayouts++;
}
console.log(`Verdreven houten trappen: voorhout op ${locations} fysieke neuseinden, ${exchanges} heropende IFC4/IFCX-overdrachten en ${fittedModels} combinaties met stootbordlippen en 45 mm wel gecontroleerd. Open maatvaste tweekwart: ${openLayouts} combinaties en twee aanvullende IFC4/IFCX-overdrachten.`);
