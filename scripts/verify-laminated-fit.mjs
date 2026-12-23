import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as IFC from 'web-ifc';
import initialize from 'manifold-3d';
import {readProject} from '../src/project.js';
import {generateStairGeometry,inspectStair} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {compileHousingJob} from '../src/housing-cam.js';
import {tessellate} from '../src/ifc-tessellate.js';

const kernel=await initialize();
kernel.setup();
const api=new IFC.IfcAPI();
await api.Init();
const source=readProject(JSON.parse(readFileSync(new URL('../examples/kwartslag-gelamineerde-bordesboom.oss.json',import.meta.url))));
const near=(a,b,eps,label)=>assert(Math.abs(a-b)<=eps,label+' ('+a+' versus '+b+')');
const counts={parts:0,contacts:0,routes:0,stations:0};
function body(points,indices,label) {
  const mesh=new kernel.Mesh({numProp:3,vertProperties:Float32Array.from(points.flat()),triVerts:Uint32Array.from(indices)});
  mesh.merge();
  const result=new kernel.Manifold(mesh);
  assert.equal(result.status(),'NoError',label);
  assert(result.volume()>1,label+' empty or inverted solid');
  return result;
}
function commonVolume(a,b) {
  const cut=a.intersect(b);
  try{return Math.abs(cut.volume());}finally{cut.delete();}
}

// Derive circle and tangent lines from the fixed ends and requested dimensions.
// Read elevations through the gross mesh at both radii, independently of the
// annotations, master path and schedule used to build it.
function checkSection(beam,stair) {
  const points=beam.vertices;
  const x0=Math.min(...points.map(p=>p.x)),x1=Math.max(...points.map(p=>p.x));
  const top=x=>Math.max(...points.filter(p=>Math.abs(p.x-x)<1e-5).map(p=>p.z));
  const endZ=top(x1),cx=x1-stair.landingCurveTail;
  const outer=stair.landingCurveRadius+beam.width,cy=endZ-outer;
  const startZ=top(x0);
  let lo=0,hi=Math.PI/2;
  for(let i=0;i<65;i++) {
    const angle=(lo+hi)/2;
    const intercept=cy+outer/Math.cos(angle)+(x0-cx)*Math.tan(angle);
    if(intercept>startZ) lo=angle; else hi=angle;
  }
  const angle=(lo+hi)/2;
  assert(angle>0.1 && angle<1.4,'nondegenerate pitch');
  const layers=beam.lamination.layers;
  const ply=beam.width/layers.length;
  near(layers.length,Math.ceil(beam.width/stair.landingLamellaThickness),0,'lamella count');
  layers.forEach((layer,i)=>{
    const r=stair.landingCurveRadius+(i+.5)*ply;
    const length=(cx-x0-r*Math.sin(angle))/Math.cos(angle)+r*angle+stair.landingCurveTail;
    near(layer.lengthMm,length,.001,'developed neutral line, lamella '+(i+1));
  });
  const sideY=Math.min(...points.map(p=>p.y));
  const edges=beam.meshFaces.flatMap(face=>face.map((a,i)=>[a,face[(i+1)%face.length]]))
    .filter(([a,b])=>Math.abs(a.y-sideY)<1e-6 && Math.abs(b.y-sideY)<1e-6 && Math.abs(a.x-b.x)>1e-6);
  for(const radius of [outer,stair.landingCurveRadius]) {
    const upper=radius===outer,join=cx-radius*Math.sin(angle);
    const heightAt=x=>{
      const z=edges.filter(([a,b])=>x>=Math.min(a.x,b.x)-1e-7 && x<=Math.max(a.x,b.x)+1e-7)
        .map(([a,b])=>a.z+(b.z-a.z)*(x-a.x)/(b.x-a.x));
      assert(z.length,'mesh section at '+x);
      return upper?Math.max(...z):Math.min(...z);
    };
    for(const x of [join-15,join,cx,cx+stair.landingCurveTail/2,
      ...Array.from({length:33},(_,i)=>cx-radius*Math.sin(angle*(i+.5)/33))]) {
      const expected=x<join?cy+radius*Math.cos(angle)+(x-join)*Math.tan(angle):
        x<cx?cy+Math.sqrt(radius**2-(cx-x)**2):cy+radius;
      near(heightAt(x),expected,.05,beam.id+' physical section x='+x);
      counts.stations++;
    }
    near((heightAt(join)-heightAt(join-15))/15,Math.tan(angle),.002,'slope into bend');
    if(stair.landingCurveTail>=10) near((heightAt(cx+10)-heightAt(cx))/10,0,.002,'slope leaving bend');
    else near((heightAt(cx)-heightAt(cx-1)),0,.015,'terminal tangent at plumb cut');
  }
}

function solidFromPart(p) {
  const mesh=p.coordinates?p:tessellate({faces:p.meshFaces??p.faces,label:p.id},v=>[v.x,v.y,v.z],{splitTJunctions:true});
  return body(mesh.coordinates,mesh.triangles.flat().map(v=>v-1),p.id);
}

// Build the same unshortened profiles on a straight, sufficiently deep cheek.
// Intersect with the entire width slab so that clipping a routed head at the
// underside of the bent cheek cannot pass by merely retaining some embedment.
function nominalEnds(stair,b) {
  const straight={...stair,landingCurveSide:'none',stringerDepth:460};
  const w=buildWorkshop(generateStairGeometry(straight),{...source,stair:straight});
  const xs=b.vertices.map(p=>p.x),ys=b.vertices.map(p=>p.y);
  const cube=kernel.Manifold.cube([Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys),stair.floorHeight]);
  const slab=cube.translate([Math.min(...xs),Math.min(...ys),0]);
  const parts=[...w.treads.filter(t=>t.flightIndex===0),...w.detailParts.filter(p=>p.role==='riser' && p.joineryFeatures.some(f=>f.hostId===b.id))];
  const result=new Map();
  try {
    for(const part of parts) {
      const full=solidFromPart(w.finishedTimber.get(part.id)??part);
      try{result.set(part.id,full.intersect(slab));}finally{full.delete();}
    }
  }finally{slab.delete();cube.delete();}
  const blank=solidFromPart(w.stringers.find(s=>s.id===b.id)),cut=solidFromPart(w.finishedTimber.get(b.id));
  try{return {heads:result,pockets:blank.subtract(cut)};}finally{blank.delete();cut.delete();}
}

function checkRoute(head,operation,job,diameter) {
  const mesh=head.getMesh(),v=mesh.vertProperties;
  const segments=[operation.raster,operation.finish].flatMap(path=>path.slice(1).map((b,i)=>[path[i],b]));
  for(let i=0;i<v.length;i+=mesh.numProp) {
    const x=v[i]-job.frame.origin.x,y=v[i+1]-job.frame.origin.y,z=v[i+2]-job.frame.origin.z;
    const project=axis=>axis.x*x+axis.y*y+axis.z*z;
    const u=project(job.frame.xAxis),w=project(job.frame.yAxis);
    const depth=-project(job.frame.zAxis);
    assert(depth<=-operation.levels.at(-1)+.002,'short tool depth '+operation.id);
    const swept=segments.some(([a,b])=>{
      const dx=b.x-a.x,dy=b.y-a.y;
      const t=Math.min(1,Math.max(0,((u-a.x)*dx+(w-a.y)*dy)/(dx*dx+dy*dy)||0));
      return Math.hypot(u-a.x-t*dx,w-a.y-t*dy)<=diameter/2+.015;
    });
    assert(swept,'cutter misses nominal solid vertex '+operation.id+' at '+[u,w]);
  }
}

function checkCase(turnDirection=source.stair.turnDirection,landingCurveSide=source.stair.landingCurveSide,radius=source.stair.landingCurveRadius,tail=source.stair.landingCurveTail,nosing=source.stair.nosing,landingElevationMm=0) {
  const stair={...source.stair,nosing,turnDirection,landingCurveSide,landingElevationMm,landingCurveRadius:radius,landingCurveTail:tail,landingLamellaThickness:6};
  const model={...source,stair},g=generateStairGeometry(stair),w=buildWorkshop(g,model);
  const expected=g.stringers.filter(b=>b.flightIndex===0 && (landingCurveSide==='both' || b.id.endsWith(landingCurveSide==='left'?'-L':'-R')));
  assert.deepEqual(g.stringers.filter(b=>b.lamination).map(b=>b.id),expected.map(b=>b.id));
  assert.deepEqual(inspectStair(model,g).filter(i=>i.level==='error' && i.reference==='Geometrische invoer'),[]);
  assert.deepEqual(w.housings.issues,[]);
  assert.deepEqual(w.riserJoinery.issues,[]);
  const bytes=createIfc4WithApi(api,model,g).bytes;
  const layer=createIfcxWithApi(api,bytes);
  const nodes=new Map(layer.data.map(n=>[n.attributes['openaec::ifc4::element']?.Tag,n]));
  const sid=api.OpenModel(bytes),bodies=new Map();
  const read=h=>api.GetLine(sid,h.value);
  try {
    const products=api.GetLineIDsWithType(sid,IFC.IFCMEMBER);
    const members=Array.from({length:products.size()},(_,i)=>api.GetLine(sid,products.get(i)));
    for(const p of [...g.stringers,...g.landings,...g.landingFrame,...w.treads,...w.detailParts.filter(p=>p.role==='riser')]) {
      const mesh=nodes.get(p.id)?.attributes['usd::usdgeom::mesh'];
      assert(mesh,p.id+' IFCX mesh missing');
      bodies.set(p.id,body(mesh.points.map(row=>row.map(v=>1000*v)),mesh.faceVertexIndices,p.id));
      counts.parts++;
    }
    for(const b of expected) {
      checkSection(b,stair);
      const obj=members.find(m=>m.Tag?.value===b.id);
      assert(obj,b.id+' IFC4 member missing');
      const shape=read(read(obj.Representation).Representations[0]);
      const item=read(shape.Items[0]);
      assert.equal(item.type,IFC.IFCTRIANGULATEDFACESET);
      const actual=body(read(item.Coordinates).CoordList.map(v=>v.map(c=>1000*c.value)),item.CoordIndex.flatMap(t=>t.map(i=>i.value-1)),b.id+' IFC4');
      const grossMesh=tessellate({faces:b.meshFaces,label:b.id},p=>[p.x,p.y,p.z],{splitTJunctions:true});
      const gross=body(grossMesh.coordinates,grossMesh.triangles.flat().map(v=>v-1),b.id+' gross');
      const cut=bodies.get(b.id),{heads:nominal,pockets}=nominalEnds(stair,b);
      try {
        const removed=gross.subtract(cut);
        try {
          near(commonVolume(removed,pockets),pockets.volume(),5,b.id+' blind groove too short');
          near(removed.volume(),pockets.volume(),5,b.id+' oversized groove or excess clearance');
        }finally{removed.delete();}
        near(actual.volume(),w.finishedTimber.get(b.id).volume*1e9,20,b.id+' net IFC4 volume');
        near(commonVolume(actual,cut),actual.volume(),20,b.id+' IFCX/IFC4 common volume');
        for(const [other,part] of bodies) {
          if(other===b.id) continue;
          near(commonVolume(cut,part),0,1,b.id+' collides with '+other);
        }
        const job=w.housings.beams.find(job=>job.id===b.id);
        const cnc=compileHousingJob(job,model.cam);
        for(const [id,head] of nominal) {
          const pocket=job.pockets.find(p=>p.treadId===id);
          checkRoute(head,cnc.operations.find(op=>op.id===pocket.id),job,cnc.cam.toolDiameter);
          near(commonVolume(gross,head),head.volume(),2,b.id+' stock missing at nominal head '+id);
          near(commonVolume(bodies.get(id),head),head.volume(),2,b.id+' shortened end '+id);
        }
        const treads=w.treads.filter(t=>t.flightIndex===0);
        for(const tread of treads) {
          assert(job.pockets.some(p=>p.treadId===tread.id),'missing route for '+tread.id);
          assert(commonVolume(gross,bodies.get(tread.id))>100,b.id+' no tongue in gross stock '+tread.id);
          counts.routes++;
        }
        const boards=w.detailParts.filter(p=>p.role==='riser' && p.joineryFeatures?.some(f=>f.hostId===b.id));
        assert(boards.length>=treads.length,'missing riser grooves');
        for(const board of boards) {
          assert(job.pockets.some(p=>p.treadId===board.id),'missing groove '+board.id);
          assert(commonVolume(gross,bodies.get(board.id))>100,'riser has no embedment '+board.id);
          counts.routes++;
        }
        const bed=kernel.Manifold.cube([2*stair.floorHeight,2*stair.floorHeight,5]);
        const floor=bed.translate([-stair.floorHeight/2,-stair.floorHeight,-5]);
        const lowered=cut.translate([0,0,-.1]);
        try {
          near(commonVolume(cut,floor),0,1,b.id+' projects below floor');
          assert(commonVolume(lowered,floor)>.1*b.thickness*10,b.id+' lacks a floor sole');
        }finally{bed.delete();floor.delete();lowered.delete();}
        const rim=g.landingFrame.filter(m=>cut.minGap(bodies.get(m.id),2)<.02);
        assert(rim.length,b.id+' no bearing against landing frame');
        const shifted=cut.translate([.1,0,0]);
        try {
          const contact=rim.reduce((sum,m)=>sum+commonVolume(shifted,bodies.get(m.id))/.1,0);
          assert(contact>500,b.id+' lacks an end-bearing face');
          counts.contacts++;
        }finally{shifted.delete();}
      }finally{actual.delete();gross.delete();pockets.delete();for(const head of nominal.values()) head.delete();}
    }
    return expected.map(b=>({vertices:b.vertices,mesh:nodes.get(b.id).attributes['usd::usdgeom::mesh']}));
  } finally {for(const value of bodies.values())value.delete();api.CloseModel(sid);}
}

function checkUndersized() {
  const stair={...source.stair,landingCurveSide:'left',landingCurveRadius:900,landingCurveTail:60,landingLamellaThickness:6,stringerDepth:280};
  const model={...source,stair},g=generateStairGeometry(stair);
  const beam=g.stringers.find(b=>b.flightIndex===0 && b.side===1);
  const gross=solidFromPart(beam),{heads,pockets}=nominalEnds(stair,beam);
  const missing=[];
  try {
    for(const [id,head] of heads) {
      const loss=head.volume()-commonVolume(gross,head);
      if(loss>2) missing.push([id,Math.round(loss)]);
    }
  }finally{gross.delete();pockets.delete();for(const head of heads.values()) head.delete();}
  assert(missing.some(([id])=>id.endsWith('-SB')),'280-mm cheek should leave a nominal riser end exposed');
  assert(missing.some(([id])=>!id.endsWith('-SB')),'280-mm cheek should leave a nominal tread end exposed');
  console.log('Undersized 280-mm stock, exposed nominal head volume in mm³',Object.fromEntries(missing));
  const workshop=buildWorkshop(g,model);
  const issues=[...inspectStair(model,g),...workshop.housings.issues,...workshop.riserJoinery.issues];
  assert(issues.some(i=>i.level==='error' && (i.hostId===beam.id || i.detail?.includes(beam.id) || i.message?.includes(beam.id))),'undersized bend needs a production error');
}

const left=checkCase('left','left',900,60)[0];
const right=checkCase('right','right',900,60)[0];
assert.equal(left.vertices.length,right.vertices.length);
for(const a of left.vertices) assert(right.vertices.some(b=>Math.hypot(b.x-a.x,b.y+a.y,b.z-a.z)<1e-5),'mirror mismatch');
const mirrorMesh=({mesh},hand)=>body(mesh.points.map(([x,y,z])=>[1000*x,hand*1000*y,1000*z]),
  hand===1?mesh.faceVertexIndices:Array.from({length:mesh.faceVertexIndices.length/3},(_,i)=>mesh.faceVertexIndices.slice(3*i,3*i+3).reverse()).flat(),'mirrored finished stock');
const reflected=mirrorMesh(left,-1),finishedRight=mirrorMesh(right,1);
try {
  near(commonVolume(reflected,finishedRight),reflected.volume(),3,'mirrored finished left stock');
  near(reflected.volume(),finishedRight.volume(),3,'mirror volume');
}finally{reflected.delete();finishedRight.delete();}
checkCase('left','both',700,40,10);
checkCase('right','left',800,0,0);
for (const hand of ['left','right']) checkCase(hand,hand,800,60,source.stair.nosing,1350);
checkCase();
checkUndersized();
console.log('Laminated stringers, verified against actual sections and reopened BIM solids',counts);
