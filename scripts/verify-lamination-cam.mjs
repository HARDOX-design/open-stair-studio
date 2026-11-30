import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readProject } from '../src/project.js';
import { generateStairGeometry } from '../src/stair.js';
import { buildWorkshop } from '../src/workshop.js';
import { pointOnHousingFrame } from '../src/housings.js';
import { buildLaminationPlan,compileLaminationJob,writeLaminationDxf,writeLaminationAssemblyDxf,writeLaminationNc } from '../src/lamination-cam.js';

const fixture=JSON.parse(readFileSync(new URL('../examples/kwartslag-gelamineerde-bordesboom.oss.json',import.meta.url)));
const close=(a,b,tol=.00015)=>assert(Math.abs(a-b)<=tol,`${a} vs ${b}`);
const closePoint=(p,q,tol)=>{close(p.x,q.x,tol);close(p.y,q.y,tol);};
const midpoint=(p,q)=>({x:(p.x+q.x)/2,y:(p.y+q.y)/2});
const segmentDistance=(p,a,b)=>{
  const dx=b.x-a.x,dy=b.y-a.y,along=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(p.x-a.x-along*dx,p.y-a.y-along*dy);
};
const toLoop=(p,path)=>Math.min(...path.map((q,i)=>segmentDistance(p,q,path[(i+1)%path.length])));

function polylines(dxf) {
  const lines=dxf.trimEnd().split(/\r?\n/),found=new Map();
  assert(lines.some((v,i)=>v==='$INSUNITS' && lines[i+2]==='4'),'DXF units millimetres');
  let item;
  for(let i=0;i<lines.length-1;i+=2) {
    const code=lines[i],v=lines[i+1];
    if(code==='0') item=v==='LWPOLYLINE'?{points:[]}:null;
    else if(item && code==='8') found.set(v,item);
    else if(item && code==='70') item.closed=Boolean(Number(v)&1);
    else if(item && code==='10') item.points.push({x:Number(v)});
    else if(item && code==='20') item.points.at(-1).y=Number(v);
  }
  return found;
}

// Read actual NC moves without accessing job.path. Measure the swept mill
// against the DXF at vertices and along every nominal side, in machine mm.
function readCut(nc,nominal,cam,thickness) {
  let z,spindle=false,last,pass;
  const passes=[];
  for(const line of nc.trimEnd().split('\n')) {
    if(line.startsWith('M3 S')) {spindle=true;close(Number(line.slice(4)),cam.spindleSpeed);continue;}
    if(line==='M5') {spindle=false;close(z,cam.safeZ);continue;}
    if(!/^G[01] /.test(line)) continue;
    const words=Object.fromEntries([...line.matchAll(/([XYZF])([-\d.]+)/g)].map(m=>[m[1],Number(m[2])]));
    if('Z' in words) {
      if(line.startsWith('G0 ')) close(words.Z,cam.safeZ);
      else {
        assert(spindle && last && words.Z<0 && (!pass || words.Z<pass.z));
        assert(Math.abs(words.Z-(pass?.z??0))<=cam.stepDown+.0001);
        close(words.F,cam.plungeFeed);
        pass={z:words.Z,points:[last]};passes.push(pass);
      }
      z=words.Z;
    }
    if('X' in words) {
      const p={x:words.X,y:words.Y};
      if(line.startsWith('G0 ')) close(z,cam.safeZ);
      else {
        assert(spindle && z<0 && pass);
        if(pass.points.length===1) close(words.F,cam.cutFeed);
        pass.points.push(p);
      }
      last=p;
    }
  }
  assert(!spindle && passes.length>0 && nc.endsWith('M5\nM2\n'));
  for(const {points} of passes) {assert.deepEqual(points,passes[0].points);closePoint(points[0],points.at(-1));}
  close(passes.at(-1).z,-thickness-cam.breakthrough);
  const path=passes[0].points.slice(0,-1),r=cam.toolDiameter/2;
  for(const [i,p] of nominal.entries()) for(const sample of [p,midpoint(p,nominal[(i+1)%nominal.length])])
    close(toLoop(sample,path),r,.025);
  for(const [i,p] of path.entries()) for(const sample of [p,midpoint(p,path[(i+1)%path.length])])
    assert(toLoop(sample,nominal)>=r-.001,'tool enters finished profile');
}

let pieces=0,forms=0;
for(const turnDirection of ['left','right']) for(const [radius,tail,trim] of [[550,15,0],[900,60,30],[1100,0,49]]) {
  const model=readProject(fixture);
  Object.assign(model.stair,{turnDirection, landingCurveRadius:radius,landingCurveTail:tail,landingLamellaTrim:trim});
  const geometry=buildWorkshop(generateStairGeometry(model.stair),model);
  const mirror=[];
  for(const beam of geometry.stringers.filter(b=>b.lamination)) {
    const housing=geometry.housings.beams.find(b=>b.id===beam.id);
    const plan=buildLaminationPlan(beam,model.stair,housing),curve=plan.curve;
    assert.deepEqual(plan.parts.stringer.contour,housing.outline);
    const dxf=polylines(writeLaminationAssemblyDxf(plan));
    assert.deepEqual(dxf.get('OSS-AFGEWERKTE-WANG').points,plan.parts.stringer.assemblyOutline);
    for(const [index,part] of Object.values(plan.parts).entries()) {
      const cuts=polylines(writeLaminationDxf(part)),isWood=index===2;
      const nominal=cuts.get(isWood?'OSS-WANG-EINDCONTOUR':'OSS-MALRIB');
      assert(nominal.closed);assert.deepEqual(nominal.points,part.contour);
      if(!isWood) {
        const reference=cuts.get('OSS-PERSVLAK-REFERENTIE');assert(!reference.closed);
        const inBed=reference.points.map(p=>({x:p.x+part.assemblyOrigin.x,y:p.y+part.assemblyOrigin.y}));
        const [first,last]=[curve.innerPath[0],curve.innerPath.at(-1)];
        const theta=Math.atan2(last.y-first.y,last.x-first.x),cos=Math.cos(theta),sin=Math.sin(theta);
        const installed=inBed.map(p=>({x:first.x+cos*p.x-sin*p.y,y:first.y+sin*p.x+cos*p.y}));
        const core=index===0 ? curve.innerPath : curve.outerPath;
        const radius=index===0 ? curve.innerRadiusMm : curve.outerRadiusMm;
        const profile=trim===0?installed:installed.slice(1,-1);
        for(let i=0;i<core.length;i++) closePoint(profile[i],core[i]);
        const arc=tail>0?profile.slice(1,-1):profile.slice(1);
        for(const [i,p] of arc.entries()) {
          close(Math.hypot(p.x-curve.center.x,p.y-curve.center.y),radius);
          if(i>0) {
            const m=midpoint(p,arc[i-1]);
            assert(radius-Math.hypot(m.x-curve.center.x,m.y-curve.center.y)<=.040001);
          }
        }
        assert.equal(part.quantity,Math.ceil(beam.thickness/model.stair.landingMouldPlate));
        assert.deepEqual(dxf.get(index===0?'OSS-BINNENMAL':'OSS-TEGENMAL').points,part.assemblyOutline);
      } else {
        // Machining XY must reconstitute the original sawn inside perimeter.
        const actual=nominal.points.map(p=>pointOnHousingFrame(housing.frame,p));
        for(const i of beam.housingOutline) {
          const v=beam.vertices[i];assert(actual.some(p=>Math.hypot(p.x-v.x,p.y-v.y,p.z-v.z)<.00001));
        }
      }
      const job=compileLaminationJob(part,model.treadCam),nc=writeLaminationNc(job);
      readCut(nc,nominal.points,job.cam,part.thickness);
      if(isWood) assert.throws(()=>compileLaminationJob(part,{...model.treadCam,fluteLength:22}),/snijlengte/);
      else assert(compileLaminationJob(part,{...model.treadCam,fluteLength:22}).levels.length>0);
      assert.throws(()=>compileLaminationJob(part,{...model.treadCam,stockMargin:1}),/opspanrand/);
      pieces++;
    }
    for(const [i,layer] of plan.layers.entries()) {
      const r=radius+(i+.5)*curve.layerThicknessMm;
      const developed=(curve.center.x-r*Math.sin(curve.angleRad))/Math.cos(curve.angleRad)+r*curve.angleRad+tail;
      close(layer.lengthMm,developed);close(layer.radiusMm,r);
      assert.equal(layer.stockLengthMm,Math.ceil(developed+.5*curve.layerThicknessMm*Math.tan(curve.angleRad)+2*trim));
    }
    mirror.push(plan.parts.former.assemblyOutline);
    forms++;
  }
  assert.equal(mirror.length,2);
  mirror[0].forEach((p,i)=>closePoint(p,mirror[1][i]));
}
console.log(forms+' lamineerbladen en '+pieces+' DXF-/LinuxCNC-profielen teruggelezen, binnen- en tegenmal, gereedschapscompensatie, laaglengten en wangnulpunt gecontroleerd.');
