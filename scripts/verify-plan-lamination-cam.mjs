import assert from 'node:assert/strict';
import { readFileSync,mkdirSync,writeFileSync,existsSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { readProject } from '../src/project.js';
import { starterProject,generateStairGeometry } from '../src/stair.js';
import { buildWorkshop } from '../src/workshop.js';
import { buildPlanLaminationShop,compilePlanLaminationJob,verifyPlanPocket,planPartFileStem,writePlanLaminationDxf,
  writePlanLaminationNc,writePlanLaminationFinishNc,writePlanPressDxf } from '../src/plan-lamination-cam.js';

const near=(a,b,tol=.0002)=>assert(Math.abs(a-b)<=tol,a+' vs '+b);
const gaps=(p,a,b)=>{
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.min(1,Math.max(0,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
};
function dxfLoops(dxf) {
  const records=dxf.trimEnd().split(/\r?\n/),loops=[];
  assert(records.some((v,i)=>v==='$INSUNITS' && records[i+2]==='4'));
  let active;
  for(let i=0;i<records.length-1;i+=2) {
    const group=records[i],value=records[i+1];
    if(group==='0'){active=value==='LWPOLYLINE'?{points:[]}:null;if(active)loops.push(active);}
    else if(active && group==='8')active.layer=value;
    else if(active && group==='70')active.closed=!!(Number(value)&1);
    else if(active && group==='10')active.points.push({x:Number(value)});
    else if(active && group==='20')active.points.at(-1).y=Number(value);
    else if(active && group==='42')active.points.at(-1).bulge=Number(value);
  }
  return loops;
}
function readNc(nc,cam) {
  const ops=new Map();
  let op,pass,prev,z,spindle=false;
  assert(nc.includes('G21 G17 G90 G94 G97 G40 G49 G80 G61 G54') && nc.endsWith('M5\nM2\n'));
  for(const line of nc.trim().split('\n')) {
    if(line.startsWith('M3 S'))spindle=true;
    if(line==='M5'){spindle=false;near(z,cam.safeZ);}
    if(line.startsWith('(Pocket ') || line.startsWith('(Outside profile ')){
      const name=line.startsWith('(Pocket ')?line.slice(8).split(' depth ')[0]:'profile';
      op=[];ops.set(name,op);
    }
    if(!/^G[01] /.test(line))continue;
    const words=Object.fromEntries(Array.from(line.matchAll(/([XYZF])(-?[\d.]+)/g),m=>[m[1],Number(m[2])]));
    if('Z' in words) {
      z=words.Z;
      if(line.startsWith('G0'))near(z,cam.safeZ);
      else {
        assert(spindle && prev && z<0 && (!op.length || op.at(-1).z>z));
        assert(Math.abs((op.at(-1)?.z??0)-z)<=cam.stepDown+.0001);
        near(words.F,cam.plungeFeed);
        pass={z,moves:[prev]};op.push(pass);
      }
    } else if('X' in words) {
      const p={x:words.X,y:words.Y};
      if(line.startsWith('G0'))near(z,cam.safeZ);
      else {assert(spindle && z<0);pass.moves.push(p);}
      prev=p;
    }
  }
  return ops;
}

let parts=0,houses=0,testedWideCutter=false;
function visiblePrograms(nc,part,dxf) {
  assert(nc.includes('G61.1 G54') && nc.endsWith('M5\nM2\n'));
  const angle=Number(nc.match(/included angle ([\d.]+) deg/)[1]);
  const slope=Math.tan(angle*Math.PI/360),ops=new Map();
  let op,path,current,spindle=false;
  for(const line of nc.trim().split('\n')) {
    if(line.startsWith('M3 S')) spindle=true;
    if(line==='M5'){assert(current.z>0);spindle=false;}
    if(line.startsWith('(V window ')){op=[];ops.set(line.slice(10,-1),op);}
    if(!/^G[01] /.test(line))continue;
    const p={...current};
    for(const [,axis,v] of line.matchAll(/([XYZ])(-?[\d.]+)/g)) p[axis.toLowerCase()]=Number(v);
    if(line.startsWith('G0')) {
      assert(p.z>0);path=null;
    } else {
      assert(spindle && Number.isFinite(p.x) && Number.isFinite(p.y));
      if(!path){path=[];op.push(path);}
      path.push(p);
    }
    current=p;
  }
  let rear=0;
  const backside=dxf.filter(l=>l.layer==='OSS-V-RUGOPENING');
  for(const p of part.pockets) {
    const mouth=p.contour,toolpath=ops.get(p.id).at(-1);
    assert(toolpath.some(q=>q.z < -part.thickness-.004));
    const area=mouth.reduce((sum,v,i)=>sum+v.x*mouth[(i+1)%mouth.length].y-v.y*mouth[(i+1)%mouth.length].x,0);
    for(const [i,start] of toolpath.entries()) {
      const end=toolpath[(i+1)%toolpath.length];
      for(const fraction of [0,.125,.25,.375,.5,.625,.75,.875,1]) {
        const q={x:start.x+fraction*(end.x-start.x),y:start.y+fraction*(end.y-start.y),
          z:start.z+fraction*(end.z-start.z)};
        const d=Math.min(...mouth.map((a,j)=>gaps(q,a,mouth[(j+1)%mouth.length])));
        const r=Math.max(0,-q.z-part.thickness)*slope;
        let inside=false;
        for(const [j,a] of mouth.entries()) {
          const b=mouth[(j+1)%mouth.length];
          if((a.y>q.y)!==(b.y>q.y) && q.x<a.x+(b.x-a.x)*(q.y-a.y)/(b.y-a.y))inside=!inside;
        }
        assert((inside?d:-d)>=r-.0004,'Zichtlijn doorbroken '+p.id);
      }
    }
    for(const [i,a] of mouth.entries()) {
      const b=mouth[(i+1)%mouth.length],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      const inward=p=>Math.sign(area)*(dx*(p.y-a.y)-dy*(p.x-a.x))/len;
      assert(toolpath.some(v=>Math.hypot(v.x-a.x,v.y-a.y,v.z+part.thickness)<.0002),'Hoek mist puntcontact');
      const deepest=toolpath.filter(q=>q.z <= -part.thickness+.0001);
      assert(deepest.some(q=>Math.abs(inward(q)-(-part.thickness-q.z)*slope)<.0003),'Geen doorgaande snede op flank');
    }
    const back=backside[rear++];
    const turns=back.points.reduce((n,p)=>n+4*Math.atan(p.bulge??0),0);
    assert(turns>=2*Math.PI-.00001);
    const r=part.thickness*slope;
    for(const v of back.points) {
      const distance=Math.min(...mouth.map((p,i)=>gaps(v,p,mouth[(i+1)%mouth.length])));
      assert(Math.abs(distance-r)<.0002,p.id+' · rug-DXF op '+v.x+', '+v.y+' meet '+distance+' mm in plaats van '+r+' mm.');
    }
  }
  assert.equal(ops.size,part.pockets.length);
}

function verifyModel(m,deliver=(name,data)=>data) {
  const g=buildWorkshop(generateStairGeometry(m.stair),m);
  const beams=g.stringers.filter(b=>b.planLamination);assert.equal(beams.length,2);
  const mirrored=[];
  for(const beam of beams) {
    const housing=g.housings.planBeams.find(h=>h.id===beam.id);
    assert.deepEqual(housing.issues,[]);assert(housing.pockets.some(p=>p.riserId));
    const plan=buildPlanLaminationShop(beam,m.stair,housing);
    const assembly=dxfLoops(deliver(planPartFileStem(beam,m.project)+'_persopstelling.dxf',writePlanPressDxf(plan)));
    const origins=plan.ribs.map(r=>r.assemblyOrigin.x);
    const developedDepths=new Map(),mirror=[];
    mirrored.push({origins,mirror});
    for(const part of plan.parts) {
      const stem=planPartFileStem(part,m.project);
      const dxf=dxfLoops(deliver(stem+'.dxf',writePlanLaminationDxf(part,m.project)));
      const profile=dxf.find(p=>p.layer===(part.key==='rib'?'OSS-MALRIB':'OSS-LAMEL-NETTO'));
      assert(profile.closed);
      const job=compilePlanLaminationJob(part,m.treadCam);
      const suffix=part.visibleFinish?'_02-buitencontour.ngc':'.ngc';
      const ops=readNc(deliver(stem+suffix,writePlanLaminationNc(job)),job.cam);
      near(-ops.get('profile').at(-1).z,part.thickness+m.treadCam.breakthrough);
      const routed=ops.get('profile').at(-1).moves,radius=m.treadCam.toolDiameter/2;
      for(const p of profile.points) {
        const d=Math.min(...routed.slice(1).map((q,i)=>gaps(p,routed[i],q)));
        assert(Math.abs(d-radius)<.028,part.id+' ('+p.x+', '+p.y+'), afstand freesbaan '+d);
      }
      if(part.key==='rib') {
        const expected=assembly.filter(l=>l.layer===(part.label==='Binnenmal'?'OSS-BINNENMAL':'OSS-TEGENMAL'))[part.bay-1];
        assert(expected.closed);
        profile.points.forEach((p,i)=>{near(expected.points[i].x,p.x+part.assemblyOrigin.x);near(expected.points[i].y,p.y+part.assemblyOrigin.y);});
        near(part.z1-part.z0,part.quantity*part.thickness);
      } else {
        mirror.push(profile.points);
        const cuts=dxf.filter(loop=>loop.layer.startsWith(part.visibleFinish?'OSS-ZICHTMOND-':'OSS-HUIS-'));
        assert.equal(cuts.length,part.pockets.length);
        if(part.visibleFinish) {
          assert.equal(ops.size,1,'Het rechte gereedschap mag de zichtvensters niet nabewerken.');
          visiblePrograms(deliver(stem+'_01-zichtvensters-V.ngc',writePlanLaminationFinishNc(job)),part,dxf);
          if(!destination && !testedWideCutter) {
            const wide=structuredClone(part);
            wide.visibleFinish.includedAngleDeg=120;
            for(const p of wide.pockets)p.visibleFinish.includedAngleDeg=120;
            const trial=compilePlanLaminationJob(wide,m.treadCam);
            near(trial.visibleFinish.minimumCutterDiameterMm,2*trial.visibleFinish.cuttingDepthMm*Math.sqrt(3));
            visiblePrograms(writePlanLaminationFinishNc(trial),wide,dxfLoops(writePlanLaminationDxf(wide)));
            testedWideCutter=true;
          }
        }
        for(const pocket of part.pockets) {
          const matching=cuts.find(loop=>Math.hypot(loop.points[0].x-pocket.contour[0].x,loop.points[0].y-pocket.contour[0].y)<.0001);
          assert(matching?.closed && matching.layer.includes(pocket.riserId?'STOOTBORD':'TREDE'));
          const op=ops.get(pocket.id)?.at(-1);
          const depth=part.visibleFinish?part.thickness:-op.z-(pocket.through?job.cam.breakthrough:0);
          near(depth,Number(matching.layer.split('-D').at(-1)));
          developedDepths.set(pocket.id,(developedDepths.get(pocket.id)??0)+depth);
          // Inspect the deepest actual cutter sweep at all four corners,
          // edge midpoints and a grid across the pocket, including relief.
          const [a,b,,d]=matching.points;
          const raw=housing.pockets.find(p=>p.id===pocket.id).layerCuts.find(c=>c.index===part.index);
          const curve=beam.planLamination;
          // Recover the arc length independently. Straight tails keep
          // their length; the neutral layer consumes its own radius.
          const unroll=s=>{
            const onArc=Math.max(0,Math.min(s-curve.entryLengthMm,curve.faceRadiusMm*curve.angleRad));
            return s-onArc+onArc*part.radius/curve.faceRadiusMm;
          };
          for(const [i,p] of raw.contour.entries()) {
            const j=(i+1)%raw.contour.length,q=raw.contour[j],l=matching.points[i],r=matching.points[j];
            near(Math.hypot(r.x-l.x,r.y-l.y),Math.hypot(unroll(q.x)-unroll(p.x),q.y-p.y));
          }
          if(!part.visibleFinish) for(const u of [0,.25,.5,.75,1])for(const v of [0,.25,.5,.75,1]) {
            const p={x:a.x+(b.x-a.x)*u+(d.x-a.x)*v,y:a.y+(b.y-a.y)*u+(d.y-a.y)*v};
            assert(op.moves.slice(1).some((q,i)=>gaps(p,op.moves[i],q)<=radius+.002),pocket.id+' resthout in huis');
          }
          houses++;
        }
      }
      parts++;
    }
    for(const p of housing.pockets) near(developedDepths.get(p.id),p.depth,.001);
    assert.throws(()=>compilePlanLaminationJob(plan.lamellas[0],{fluteLength:1}));
    assert.throws(()=>compilePlanLaminationJob(buildPlanLaminationShop(beam,m.stair).lamellas[0]),/ontbreken/);
    const fit=verifyPlanPocket(beam,housing,housing.pockets[3].id,m.treadCam);
    const machinedLayers=plan.lamellas.filter(layer=>layer.fromDepth<housing.pockets[3].depth-1e-6);
    assert.equal(fit.layers,machinedLayers.length);
  }
  return mirrored;
}

const destination=process.argv[2];
if(destination) {
  const model=readProject(JSON.parse(readFileSync(new URL('../examples/halfslag-gebogen-trapbomen.oss.json',import.meta.url),'utf8')));
  if(process.argv.includes('--right')) model.stair.turnDirection='right';
  const files=new Set();
  const folder=resolve(destination);
  mkdirSync(folder,{recursive:true});
  verifyModel(model,(name,data)=>{
    assert(!files.has(name.toLowerCase()),'Dubbel merk '+name);
    files.add(name.toLowerCase());
    const file=join(folder,name);
    if(existsSync(file)) assert.equal(readFileSync(file,'utf8'),data,'Afwijkend bestaand bestand '+name);
    else writeFileSync(file,data,{flag:'wx'});
    return readFileSync(file,'utf8');
  });
  console.log(parts+' CNC/DXF-onderdelen en '+houses+' huisbewerkingen teruggelezen uit '+files.size+' bestanden in '+folder);
} else {
  for(const type of ['quarter_winder','half_winder']) for(const nosing of [-15,35]) {
    const paired=[];
    for(const turnDirection of ['left','right']) {
      const m=structuredClone(starterProject);
      Object.assign(m.stair,{type,turnDirection,nosing,wel:25,riserBoards:'closed',riserJoint:'full-contour',
        noseProfile:nosing<0?'round':'bevel',noseSize:8,
        laneGap:480,stringerDepth:440,stringerUpstand:105,winderCurveSide:'both',landingLamellaThickness:5.5});
      Object.assign(m.joinery,{type:'full-contour',depth:12.4});
      paired.push(verifyModel(m));
    }
    for(let b=0;b<2;b++) {
      const [left,right]=paired.map(a=>a[b]);
      assert.deepEqual(left.origins,right.origins);
      left.mirror.forEach((points,i)=>{
        const opposite=right.mirror[i],width=Math.max(...opposite.map(q=>q.y));
        points.forEach((p,j)=>{near(p.x,opposite[j].x);near(p.y+opposite[j].y,width);});
      });
    }
  }
  console.log(parts+' CNC/DXF-onderdelen, '+houses+' huisbewerkingen: beide draairichtingen, 90°/180°, neus -15/+35 mm.');
}
