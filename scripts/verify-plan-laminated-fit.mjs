import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as IFC from 'web-ifc';
import initialize from 'manifold-3d';
import {freshDesign,readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {tessellate} from '../src/ifc-tessellate.js';
import {buildPlanLaminationShop,compilePlanLaminationJob,writePlanLaminationNc,writePlanLaminationFinishNc} from '../src/plan-lamination-cam.js';

const kernel=await initialize();
kernel.setup();
const api=new IFC.IfcAPI();
await api.Init();
const counts={cases:0,beams:0,heads:0,probes:0,cornerProbes:0,noseProbes:0,visibleNcWindows:0};
const measurements=new Map();
const near=(actual,expected,tolerance,label)=>assert(Math.abs(actual-expected)<=tolerance,
  label+' (gemeten '+actual+', verwacht '+expected+' ± '+tolerance+')');
const mm=points=>points.map(p=>p.map(n=>n*1000));

function solid(points,indices,label) {
  const mesh=new kernel.Mesh({numProp:3,vertProperties:Float32Array.from(points.flat()),triVerts:Uint32Array.from(indices)});
  mesh.merge();
  const shape=new kernel.Manifold(mesh);
  assert.equal(shape.status(),'NoError',label+' gesloten, orienteerbaar lichaam');
  assert(shape.volume()>0,label+' positief volume');
  return shape;
}

function overlap(a,b) {
  const common=a.intersect(b);
  try {return common.volume();} finally {common.delete();}
}

function readIfcMembers(bytes) {
  const id=api.OpenModel(bytes),bodies=new Map();
  try {
    const read=h=>api.GetLine(id,h.value);
    const ids=api.GetLineIDsWithType(id,IFC.IFCMEMBER);
    for(let i=0;i<ids.size();i++) {
      const obj=api.GetLine(id,ids.get(i));
      if(obj.PredefinedType?.value!=='STRINGER') continue;
      const shape=read(read(obj.Representation).Representations[0]);
      const item=read(shape.Items[0]);
      if(item.type!==IFC.IFCTRIANGULATEDFACESET) continue;
      const matrix=api.GetWorldTransformMatrix(id,obj.ObjectPlacement.value);
      const points=read(item.Coordinates).CoordList.map(row=>{
        const [x,y,z]=row.map(v=>v.value);
        return [0,1,2].map(j=>x*matrix[j]+y*matrix[j+4]+z*matrix[j+8]+matrix[j+12]);
      });
      bodies.set(obj.Tag.value,solid(mm(points),item.CoordIndex.flatMap(row=>row.map(v=>v.value-1)),obj.Tag.value+' IFC4'));
    }
    return bodies;
  } finally {api.CloseModel(id);}
}

function path(stair,role) {
  const theta=stair.type==='quarter_winder'?Math.PI/2:Math.PI;
  const turns=stair.windersPerQuarter*theta/(Math.PI/2);
  const entry=(stair.entrySteps===-1?Math.floor((stair.risers-1-turns)/2):stair.entrySteps)*stair.going;
  const radius=2*stair.windersPerQuarter*stair.going/Math.PI;
  const hand=stair.turnDirection==='left'?1:-1;
  const outward=role==='outer'?1:-1;
  const face=radius+outward*(stair.width/2-stair.stringerThickness);
  // Chainage is on the walking line. All radii have a common straight-to-arc junction.
  function point(s,inset) {
    const a=Math.max(0,Math.min(theta,(s-entry)/radius)),r=face+outward*inset;
    const extra=s<entry?s-entry:Math.max(0,s-entry-radius*theta);
    return [entry+r*Math.sin(a)+extra*Math.cos(a),hand*(radius-r*Math.cos(a)+extra*Math.sin(a))];
  }
  return {theta,entry,radius,hand,face,outward,point};
}

function checkCurve(mesh,stair,track,lamination) {
  const {entry,radius,hand,theta,face,outward}=track;
  const samples=new Map();
  for(const [x,y] of mesh.coordinates) {
    const a=Math.atan2(x-entry,radius-hand*y);
    if(a<1e-7 || a>theta-1e-7) continue;
    // On a quarter turn points on the exit tangent lie past the arc.
    const r=Math.hypot(x-entry,radius-hand*y);
    for(const expected of [face,face+outward*stair.stringerThickness]) {
      if(Math.abs(r-expected)<.03) {
        const angles=samples.get(expected)??new Set();
        angles.add(a);samples.set(expected,angles);
      }
    }
  }
  for(const expected of [face,face+outward*stair.stringerThickness]) {
    const angles=[0,...(samples.get(expected)??[]),theta].sort((a,b)=>a-b);
    const maxAngle=Math.max(...angles.slice(1).map((a,i)=>a-angles[i]));
    assert(expected*(1-Math.cos(maxAngle/2))<.04,'fysieke koordafwijking '+expected+' mm');
    for(const s of [entry,entry+radius*theta]) {
      const [x,y]=track.point(s,(expected-face)/outward);
      assert(mesh.coordinates.some(([px,py])=>Math.hypot(x-px,y-py)<.05),'raakpunt op beide contouren');
    }
    for(const s of [entry-100,entry+radius*theta+100]) {
      const at=track.point(s,(expected-face)/outward);
      const tangent=s<entry?[1,0]:[Math.cos(theta),hand*Math.sin(theta)];
      const along=p=>(p[0]-at[0])*tangent[0]+(p[1]-at[1])*tangent[1];
      const dist=p=>(p[0]-at[0])*tangent[1]-(p[1]-at[1])*tangent[0];
      assert(mesh.triangles.some(ids=>{
        const p=ids.map(i=>mesh.coordinates[i-1]);
        return p.some((a,i)=>{
          const b=p[(i+1)%3];
          return Math.abs(dist(a))<.05 && Math.abs(dist(b))<.05 && along(a)*along(b)<=0;
        });
      }),'rechte aanloop of uitloop sluit tangentieel aan');
    }
  }
  const straight=[0,theta].map((angle,i)=>{
    const joint=track.point(entry+i*radius*theta,0);
    const dx=Math.cos(angle),dy=hand*Math.sin(angle);
    const offsets=mesh.coordinates.filter(([x,y])=>Math.abs((x-joint[0])*dy-(y-joint[1])*dx)<.001)
      .map(([x,y])=>((x-joint[0])*dx+(y-joint[1])*dy)*(i===0?-1:1));
    return Math.max(...offsets);
  });
  const n=Math.ceil(stair.stringerThickness/stair.landingLamellaThickness);
  assert.equal(lamination.layers.length,n);
  for(const [i,layer] of lamination.layers.entries()) {
    const r=face+outward*(i+.5)*stair.stringerThickness/n;
    const developed=straight[0]+theta*r+straight[1];
    near(layer.radiusMm,r,.001,'hartlijnstraal lamel '+(i+1));
    near(layer.lengthMm,developed,.005,'ontwikkelde lengte lamel '+(i+1));
    const nStations=layer.section.length/2,half=layer.section;
    const dz=(half[nStations-1].y+half[nStations].y-half[0].y-half.at(-1).y)/2;
    const alpha=Math.atan2(dz,developed);
    const projections=half.map(p=>p.x*Math.cos(alpha)+p.y*Math.sin(alpha));
    const sawn=Math.max(...projections)-Math.min(...projections)+2*stair.landingLamellaTrim;
    near(layer.stockLengthMm,Math.ceil(sawn),0,'ruwe lengte lamel '+(i+1));
  }
}

function section(shape,z) {
  const cut=shape.slice(z);
  try {return cut.toPolygons();} finally {cut.delete();}
}
function inside(loops,[x,y]) {
  let hit=false;
  for(const loop of loops) for(const [i,[ax,ay]] of loop.entries()) {
    const [bx,by]=loop[(i+1)%loop.length];
    if((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax) hit=!hit;
  }
  return hit;
}

// Extend the visible nose and rear saw planes into the bent cheek. These planes
// come from the bare step/board, independently of any tongue, pocket or CAM path.
function sawPlanes(points,width) {
  const center=points.reduce((p,q)=>[p[0]+q.x/points.length,p[1]+q.y/points.length],[0,0]);
  const planes=[];
  for(const [i,a] of points.entries()) {
    const b=points[(i+1)%points.length],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
    if(len<width*.75) continue;
    const dist=([x,y])=>((x-a.x)*dy-(y-a.y)*dx)/len;
    const sign=Math.sign(dist(center));
    planes.push(p=>sign*dist(p));
  }
  assert.equal(planes.length,2,'voor- en achterzaagvlak van de volle kop');
  return planes;
}

function checkHead({label,outline,width,z,head,gross,net,track,stair,depth,assembly,clearance,ply,facePly,coneRatio,programs}) {
  const planes=sawPlanes(outline,width);
  const shape=section(head,z),blank=section(gross,z),finished=section(net,z);
  const neighbours=assembly.filter(part=>part!==head && part.boundingBox().min[2]<z && part.boundingBox().max[2]>z)
    .map(part=>section(part,z));
  // Intervals are found from the actual planes at each separate penetration
  // depth. Near-edge probes catch stopped or square-cut heads on skewed steps.
  // Avoid sampling on a radial layer interface itself. Its flat chords can
  // lie on either side of the ideal circular boundary by up to 0.035 mm.
  const samples=[0,.1,facePly/2,facePly-.1,ply+.10,depth/2,depth-.42]
    .map(d=>d>0 && Math.abs(d-Math.round(d/ply)*ply)<.06?d+.10:d);
  const {min,max}=head.boundingBox();
  // A square corner requires material immediately beyond each wall and a
  // clear pocket immediately inside their intersection. A dogbone and a
  // rounded inside corner fail on opposite sides of these paired probes.
  const corners=[min[2]-clearance/2,max[2]+clearance/2].map((wallZ,i)=>{
    const sign=i===0?1:-1;
    return [-1,1].map(zSide=>{
      const height=wallZ+sign*zSide*.06;
      return {upper:i===1,zSide,net:section(net,height),gross:section(gross,height),height,
        neighbours:assembly.filter(p=>p!==head && p.boundingBox().min[2]<height+.6 && p.boundingBox().max[2]>height-.6)
          .flatMap(p=>[-.6,0,.6].map(d=>section(p,height+d)))};
    });
  });
  for(const inset of new Set(samples)) {
    const total=(stair.risers-1)*stair.going;
    function point(s) {
      if(inset>0)return track.point(s,inset);
      // Locate the exported faceted face, which can lie on either side of
      // the analytic arc. Measure two microns into its actual surface.
      let lo=-.1,hi=.1;
      for(let i=0;i<15;i++) {
        const mid=(lo+hi)/2;
        if(inside(blank,track.point(s,mid))) hi=mid; else lo=mid;
      }
      return track.point(s,hi+.002);
    }
    const clears=(s,d=inset)=>Math.min(...planes.map(f=>f(track.point(s,d))));
    const stations=[];
    for(let s=-stair.going;s<=total+stair.going;s+=1) if(clears(s)>.65) stations.push(s);
    const groups=[];
    for(const s of stations) {
      if(!groups.length || groups.at(-1).at(-1)+1!==s) groups.push([]);
      groups.at(-1).push(s);
    }
    // A half turn can meet the infinite saw planes twice. Select the
    // interval whose midpoint lies closest to the actual board outline.
    const dist=group=>{
      const [x,y]=track.point(group[Math.floor(group.length/2)],inset);
      return Math.min(...outline.map(p=>Math.hypot(p.x-x,p.y-y)));
    };
    const group=groups.sort((a,b)=>dist(a)-dist(b))[0];
    assert(group?.length>1,label+' fysieke kopbreedte');
    for(const f of [0,.25,.5,.75,1]) {
      const s=group[Math.round((group.length-1)*f)],p=point(s);
      assert(inside(blank,p),label+' ontbrekend hout rondom kop bij '+[s,inset,z]);
      assert(inside(shape,p),label+' ingekorte kop bij '+[s,inset,z]);
      assert(!inside(finished,p),label+' massief hout in infrezing bij '+[s,inset,z]);
      counts.probes++;
    }
    const mid=group[Math.floor(group.length/2)],back=track.point(mid,depth+1);
    assert(inside(finished,back) && !inside(shape,back),label+' gemeten achterwand van blinde zak');
    // A rear-fixed board can start at the underside of the preceding step.
    // Account for that board and its specified mounting clearance.
    for(const [start,direction] of [[group[0],-1],[group.at(-1),1]]) {
      const faceRate=s=>s<track.entry || s>track.entry+track.radius*track.theta?1:track.face/track.radius;
      function endStation(d,offset=0) {
        let s=start;
        for(let i=0;i<8;i++){
          const nominal=clears(s,d),at=nominal+offset,slope=(clears(s+.01,d)-nominal)/.01;
          if(Math.abs(at)<1e-8) return s;
          s-=at/slope;
        }
        return s;
      }
      const base=Math.floor(inset/ply)*ply;
      const deep=Math.min(base+ply,depth-clearance/2);
      const a=endStation(base),b=endStation(deep),limit=direction<0?Math.min(a,b):Math.max(a,b);
      const mouth=endStation(0);
      const expected=inset<facePly ? mouth+direction*(clearance/2+coneRatio*inset*(faceRate(mouth)===1?1:track.face/(track.face+track.outward*facePly/2)))/faceRate(mouth)
        :limit+direction*clearance/(2*faceRate(limit));
      // Exclude intersecting grooves, sawn ends and stock edges even when
      // they would hide a nominal shoulder in the horizontal section.
      const outside=expected+direction*4/faceRate(expected);
      const nearOther=s=>{
        const [x,y]=track.point(s,inset);
        return neighbours.some(loops=>[-.45,0,.45].some(dx=>[-.45,0,.45].some(dy=>inside(loops,[x+dx,y+dy]))));
      };
      if([start,expected,outside].some(s=>nearOther(s) || !inside(blank,point(s))))continue;
      assert(inside(finished,point(outside)),label+' buitensporige zijspeling');
      let lo=start,hi=outside;
      for(let i=0;i<20;i++){
        const s=(lo+hi)/2;
        if(inside(finished,point(s)))hi=s;else lo=s;
      }
      const measured=-clears((lo+hi)/2),theory=-clears(expected);
      near(measured,theory,inset<facePly && inset>0 ? .06 : .01,label+' spleet haaks op zaagvlak bij diepte '+inset+' mm / lamel '+ply+' mm');
      if(inset===0) {
        const gap=((lo+hi)/2-mouth)*direction*faceRate(mouth);
        near(gap,clearance/2,.015,label+' afgewikkelde zichtmond');
        if(direction<0 && !label.endsWith('-SB') && ['round','bevel'].includes(stair.noseProfile)) {
          // Read the installed head itself at three heights through the
          // upper arris. A centred difference gives its outward normal
          // in the developed (walking station, elevation) section.
          const rate=faceRate(mouth);
          function headEdge(h) {
            const loop=section(head,h);
            let l=mouth-2/rate,r=mouth+(stair.noseSize*5+3)/rate;
            assert(!inside(loop,point(l)) && inside(loop,point(r)),label+' meetbereik neus');
            for(let n=0;n<26;n++){
              const m=(l+r)/2;
              if(inside(loop,point(m)))r=m;else l=m;
            }
            return (l+r)/2;
          }
          for(const fraction of [.25,.5,.75]) {
            const h=max[2]-fraction*stair.noseSize,s=headEdge(h);
            const slope=rate*(headEdge(h+.02)-headEdge(h-.02))/.04,norm=Math.hypot(1,slope);
            const inPlane=d=>[s-d/(rate*norm),h+slope*d/norm];
            const open=d=>{
              const [q,height]=inPlane(d),probe=point(q);
              return !inside(section(net,height),probe);
            };
            const nearPart=assembly.some(p=>p!==head && p.boundingBox().min[2]<h+1 && p.boundingBox().max[2]>h-1 &&
              [-1,0,1].some(d=>inside(section(p,h+d),point(s))));
            if(nearPart)continue;
            assert(open(0) && !open(clearance/2+.1),label+' vrije neus past strak tegen de zichtrand bij hoogte '+h);
            let low=0,high=clearance/2+.1;
            for(let n=0;n<13;n++){
              const d=(low+high)/2;
              if(open(d))low=d;else high=d;
            }
            const measuredGap=(low+high)/2;
            near(measuredGap,clearance/2,.025,label+' haakse spleet aan '+stair.noseProfile+' neusvlak');
            const key='Maximale afwijking neusprofiel per flank (mm)';
            measurements.set(key,Math.max(measurements.get(key)??0,Math.abs(measuredGap-clearance/2)));
            const nc=programs?.get(1);
            if(nc)for(const offset of [-.04,.04]) {
              const [q,height]=inPlane(clearance/2+offset);
              assert.equal(nc.cuts(q,height,0),offset<0,label+' gesimuleerde NC-opening aan neusprofiel');
            }
            counts.noseProbes++;
          }
        }
        const key='Maximale afwijking zichtmond per flank (mm)';
        measurements.set(key,Math.max(measurements.get(key)??0,Math.abs(gap-clearance/2)));
        for(const tests of corners) for(const test of tests) for(const wallSide of [-1,1]) {
          if(test.upper && direction<0 && !label.endsWith('-SB') && ['round','bevel'].includes(stair.noseProfile))continue;
          const probe=point(expected+direction*wallSide*.06/faceRate(expected));
          if(!inside(test.gross,probe) || test.neighbours.some(loop=>[-1,0,1].some(dx=>[-1,0,1].some(dy=>inside(loop,[probe[0]+dx,probe[1]+dy])))))continue;
          assert.equal(inside(test.net,probe),wallSide>0 || test.zSide<0,
            label+' netto IFC-zichthoek op '+[...probe,test.height]+' mm');
          counts.cornerProbes++;
        }
      }
      const residual='Maximale afwijking sleuf t.o.v. theorie (mm)';
      measurements.set(residual,Math.max(measurements.get(residual)??0,Math.abs(measured-theory)));
      const program=programs?.get(Math.floor(inset/ply)+1);
      if(program){
        const margin=.16/faceRate(expected);
        assert(program.cuts(expected-direction*margin,z,inset),label+' NC laat materiaal in de lagenveloppe staan');
        assert(!program.cuts(expected+direction*margin,z,inset),label+' NC overschrijdt de lagenveloppe');
      }
      const key=ply.toFixed(3)+' mm lamel / '+Number(inset.toFixed(3))+' mm achter mond';
      measurements.set(key,Math.max(measurements.get(key)??0,measured));
    }
  }
  counts.heads++;
}

// Replay modal XYZ moves from the delivered ISO program. At a horizontal
// section, a moving cone sweeps discs with a linearly changing radius.
function ncSegments(program) {
  let position=[NaN,NaN,NaN];
  const segments=[];
  for(const line of program.split(/\r?\n/)) {
    const motion=line.match(/^G([01])\s/);
    if(!motion)continue;
    const next=[...position];
    for(const [,axis,value] of line.matchAll(/([XYZ])([-+\d.]+)/g))next['XYZ'.indexOf(axis)]=Number(value);
    if(motion[1]==='1' && position.every(Number.isFinite))segments.push([position,next]);
    position=next;
  }
  return segments;
}
function coneTouches(segments,x,y,z,tan) {
  return segments.some(([a,b])=>{
    const [dx,dy,dz]=b.map((v,i)=>v-a[i]);
    let lo=0,hi=1;
    if(a[2]>z && b[2]>z)return false;
    if(a[2]>z)lo=(z-a[2])/dz;
    if(b[2]>z)hi=(z-a[2])/dz;
    const u=a[0]-x,v=a[1]-y,r=(z-a[2])*tan,dr=-dz*tan;
    const A=dx*dx+dy*dy-dr*dr,B=2*(u*dx+v*dy-r*dr);
    const at=t=>(u+t*dx)**2+(v+t*dy)**2-(r+t*dr)**2;
    return Math.min(at(lo),at(hi),A>0?at(Math.max(lo,Math.min(hi,-B/(2*A)))):Infinity)<=1e-10;
  });
}
function checkCornerMilling(beam,job,stair,tread,track) {
  const sampleIds=[tread.id,tread.id+'-SB'];
  assert.equal(job.pockets.filter(p=>sampleIds.includes(p.treadId)).length,2,'trede- en stootbordkamers voor gereedschapsproef');
  const shop=buildPlanLaminationShop(beam,stair,job);
  const programsByPart=new Map();
  for(const layer of shop.lamellas.filter(p=>p.pockets.length)) {
    const ply=layer.index===1?layer:{...layer,pockets:layer.pockets.filter(p=>sampleIds.includes(p.treadId))};
    const cnc=compilePlanLaminationJob(ply,{toolDiameter:4,stockMargin:20});
    const nc=writePlanLaminationNc(cnc);
    const foot=ply.marks[0],up={x:foot.b.x-foot.a.x,y:foot.b.y-foot.a.y};
    const mag=Math.hypot(up.x,up.y);
    const uy=[up.x/mag,up.y/mag];
    const sign=track.hand*(beam.planLamination.sideRole==='inner'?1:-1)*(ply.index===1?-1:1);
    const ux=[sign*uy[1],-sign*uy[0]];
    const origin=beam.planLamination.stations[0];
    const radius=track.face+track.outward*(ply.fromDepth+ply.thickness/2);
    const fixturePoint=(s,z)=>{
      const turn=Math.max(0,Math.min(track.theta,(s-track.entry)/track.radius));
      const run=track.entry-origin.face.x+Math.min(0,s-track.entry)+radius*turn+
        Math.max(0,s-track.entry-track.radius*track.theta);
      const x=foot.a.x+ux[0]*run+uy[0]*(z-origin.bottom);
      const y=foot.a.y+ux[1]*run+uy[1]*(z-origin.bottom);
      return [x,y];
    };
    if(ply.index===1) {
      assert(!nc.includes('(Pocket '),'gewoon freesprogramma moet L01-zichtwand vrij houden');
      const finish=writePlanLaminationFinishNc(cnc);
      assert(finish.includes('G61'),'exacte gereedschapsbaan op mondhoeken');
      const blocks=finish.split(/^\(V window [^\r\n]+$/m).slice(1);
      assert.equal(blocks.length,ply.pockets.length);
      const declared=finish.match(/included angle\s+([\d.]+)\s*deg/i);
      assert(declared,'opgegeven V-gereedschapshoek in programma');
      const tangent=Math.tan(Number(declared[1])*Math.PI/360);
      assert(tangent>0,'expliciete punthoek van V-frees');
      programsByPart.coneRatio=tangent;
      const stock=nc.match(/Material ([-\d.]+) mm/i);
      assert(stock,'zichtlameldikte in buitencontourprogramma');
      programsByPart.stockThickness=Number(stock[1]);
      programsByPart.visibleExcess=0;
      programsByPart.backRelief=0;
      const z=-ply.thickness;
      for(const [pocketIndex,pocket] of ply.pockets.entries()) {
        const cuts=ncSegments('G0 Z'+cnc.cam.safeZ+'\n'+blocks[pocketIndex]);
        counts.visibleNcWindows++;
        const submerged=cuts.flatMap(([a,b])=>{
          const ends=[a,b].filter(v=>v[2]<=z);
          if((a[2]<z && b[2]>z) || (b[2]<z && a[2]>z)) {
            const t=(z-a[2])/(b[2]-a[2]);
            ends.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,z]);
          }
          return ends;
        });
        const loop=pocket.contour,center=loop.reduce((a,p)=>[a[0]+p.x/loop.length,a[1]+p.y/loop.length],[0,0]);
        for(const [i,p] of loop.entries()) {
          const q=loop[(i+1)%loop.length],prev=loop.at(i-1);
          const size=Math.hypot(q.x-p.x,q.y-p.y),dx=(q.x-p.x)/size,dy=(q.y-p.y)/size;
          const sign=Math.sign((center[0]-p.x)*dy-(center[1]-p.y)*dx);
          // For a straight programmed motion the projected overcut of
          // the cone on any one support line is affine in the path
          // parameter. Its maximum is at a submerged endpoint.
          let excess=0;
          for(const [x,y,height] of submerged) {
            const disc=(z-height)*tangent;
            excess=Math.max(excess,disc-sign*((x-p.x)*dy-(y-p.y)*dx));
          }
          // At a re-entrant change in the developed nose, the extension
          // of this edge can pass through the polygon. Intersect the
          // moving cutter with the finite edge there.
          const support=loop.every(v=>sign*((v.x-p.x)*dy-(v.y-p.y)*dx)>=-.0001);
          if(!support) {
            excess=0;
            for(const [a,b] of cuts) {
              if(Math.min(a[2],b[2])>z)continue;
              let lo=0,hi=1;
              if(a[2]>z)lo=(z-a[2])/(b[2]-a[2]);
              if(b[2]>z)hi=(z-a[2])/(b[2]-a[2]);
              const clearanceAt=t=>{
                const x=a[0]+t*(b[0]-a[0])-p.x,y=a[1]+t*(b[1]-a[1])-p.y;
                const along=Math.max(0,Math.min(size,x*dx+y*dy));
                const disc=(z-a[2]-t*(b[2]-a[2]))*tangent;
                return Math.hypot(x-along*dx,y-along*dy)-disc;
              };
              // Point-to-segment distance is convex. Subtracting a
              // linearly growing radius preserves its single minimum.
              excess=Math.max(excess,-clearanceAt(lo),-clearanceAt(hi));
              for(let n=0;n<36;n++) {
                const u=(2*lo+hi)/3,v=(lo+2*hi)/3;
                if(clearanceAt(u)<=clearanceAt(v))hi=v;else lo=u;
              }
              excess=Math.max(excess,-clearanceAt((hi+lo)/2));
            }
          }
          near(excess,0,.001,pocket.id+' maximale V-freesoverloop op zichtvlak');
          programsByPart.visibleExcess=Math.max(programsByPart.visibleExcess,excess);
          if(support)for(const [x,y,height] of submerged) {
            const backDisc=-height*tangent;
            const distance=sign*((x-p.x)*dy-(y-p.y)*dx);
            programsByPart.backRelief=Math.max(programsByPart.backRelief,backDisc-distance);
          }
          const reliefKey='NC maximale overloop op zichtvlak (mm)';
          measurements.set(reliefKey,Math.max(measurements.get(reliefKey)??0,excess));
          const mx=(p.x+q.x)/2,my=(p.y+q.y)/2;
          assert(coneTouches(cuts,mx,my,z+.001,tangent),pocket.id+' frees bereikt nominale zichtflank');
          assert(!coneTouches(cuts,mx-.015*dy*sign,my+.015*dx*sign,z,tangent),pocket.id+' frees overschrijdt zichtflank');
          const prevSize=Math.hypot(prev.x-p.x,prev.y-p.y);
          const ax=(prev.x-p.x)/prevSize,ay=(prev.y-p.y)/prevSize;
          assert(coneTouches(cuts,p.x,p.y,z+.001,tangent),pocket.id+' onbereikte scherpe zichthoek');
          const inward=[dx+ax,dy+ay],norm=Math.hypot(...inward);
          for(const [nx,ny] of [[-dy*sign,dx*sign],[-inward[0]/norm,-inward[1]/norm]]) {
            const probe=[p.x+.015*nx,p.y+.015*ny];
            if(inside([loop.map(q=>[q.x,q.y])],probe))continue;
            assert(!coneTouches(cuts,...probe,z,tangent),
              pocket.id+' V-frees overschrijdt een zichtbare hoek');
          }
        }
        const contains=(s,height,inset)=>{
          const [x,y]=fixturePoint(s,height);
          return inside([loop.map(p=>[p.x,p.y])],[x,y]) || coneTouches(cuts,x,y,z+inset,tangent);
        };
        programsByPart.set(pocket.treadId,new Map([[1,{cuts:contains}]]));
      }
      continue;
    }
    const programs=nc.split(/^\(Pocket .+$/m).slice(1).map(block=>block.split('(Outside profile')[0]);
    assert.equal(programs.length,2);
    for(const [index,program] of programs.entries()) {
      const segments=[];
      let last=null;
      for(const line of program.split('\n')) {
        const move=line.match(/^G([01]) X([-\d.]+) Y([-\d.]+)/);
        if(!move) continue;
        const p=[Number(move[2]),Number(move[3])];
        if(move[1]==='1' && last)segments.push([last,p]);
        last=p;
      }
      const pocket=ply.pockets[index],loop=pocket.contour,r=cnc.cam.toolDiameter/2;
      const center=loop.reduce((c,p)=>[c[0]+p.x/loop.length,c[1]+p.y/loop.length],[0,0]);
      let excess=0;
      for(const [i,p] of loop.entries()) {
        // Distance from a square inside corner to every real programmed
        // cutter segment. This includes the relief excursion on the last pass.
        const reaches=Math.min(...segments.map(([[x,y],[u,v]])=>{
          const dx=u-x,dy=v-y,t=Math.min(1,Math.max(0,((p.x-x)*dx+(p.y-y)*dy)/(dx*dx+dy*dy)||0));
          return Math.hypot(p.x-x-t*dx,p.y-y-t*dy);
        }));
        assert(reaches<=r+.002,pocket.id+' frees mist de binnenhoek');
        const q=loop[(i+1)%loop.length],dx=q.x-p.x,dy=q.y-p.y;
        const dist=([x,y])=>((x-p.x)*dy-(y-p.y)*dx)/Math.hypot(dx,dy);
        const sign=Math.sign(dist(center));
        excess=Math.max(excess,...segments.flatMap(pair=>pair.map(pt=>r-sign*dist(pt))));
      }
      near(excess,r*(1-1/Math.sqrt(2)),.022,pocket.id+' NC-hoekontlasting buiten de kamer');
      const reliefKey='NC hoekontlasting verborgen lagen, frees Ø4 mm';
      measurements.set(reliefKey,Math.max(measurements.get(reliefKey)??0,excess));
      // Infer stock axes from the two actual registration marks on the
      // sheet, then unfold an independently solved world-space saw plane
      // onto the loose ply and intersect it with the round NC cutter.
      const cuts=(s,z)=>{
        const [x,y]=fixturePoint(s,z);
        return segments.some(([[ax,ay],[bx,by]])=>{
          const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)||0));
          return Math.hypot(ax+t*dx-x,ay+t*dy-y)<=r;
        });
      };
      if(!programsByPart.has(pocket.treadId))programsByPart.set(pocket.treadId,new Map());
      programsByPart.get(pocket.treadId).set(ply.index,{cuts});
    }
  }
  return programsByPart;
}

function run(type,turnDirection,side,options={}) {
  const model=freshDesign();
  Object.assign(model.stair,{type,turnDirection,winderCurveSide:side,outerShape:'faceted',
    stringerDepth:430,noseProfile:'square',nosing:0,wel:12,...options});
  const stair=model.stair;
  Object.assign(model.joinery,{type:'full-contour',depth:options.stringerThickness?15:12,clearance:options.clearance??.4});
  const label=[type,turnDirection,side].join('/');
  const geometry=generateStairGeometry(stair);
  const roles=side==='both'?['inner','outer']:[side];
  const beams=geometry.stringers.filter(b=>b.planLamination);
  assert.equal(beams.length,roles.length,label+' doorlopende boom per gekozen zijde');
  const grossMeshes=new Map();
  for(const beam of beams) {
    const mesh=tessellate({faces:beam.meshFaces,label:beam.id},p=>[p.x,p.y,p.z]);
    checkCurve(mesh,stair,path(stair,beam.planLamination.sideRole),beam.planLamination);
    grossMeshes.set(beam.id,mesh);
  }
  if(process.argv.includes('--gross')) return new Map();
  const work=buildWorkshop(geometry,model);
  assert.deepEqual(work.housings.issues.filter(i=>i.level==='error'),[],label);
  assert.deepEqual(work.riserJoinery.issues.filter(i=>i.level==='error'),[],label);
  let bytes;
  try {bytes=createIfc4WithApi(api,model,geometry).bytes;}
  catch(error) {throw new Error(label+' IFC4: '+error.message,{cause:error});}
  const layer=JSON.parse(JSON.stringify(createIfcxWithApi(api,bytes)));
  const nodes=new Map(layer.data.map(n=>[n.attributes['openaec::ifc4::element']?.Tag,n.attributes]));
  const ifc=readIfcMembers(bytes),parts=new Map(),mirrors=new Map();
  try {
    function exchanged(id) {
      if(!parts.has(id)) {
        const mesh=nodes.get(id)?.['usd::usdgeom::mesh'];
        assert(mesh,label+' '+id+' IFCX-mesh');
        parts.set(id,solid(mm(mesh.points),mesh.faceVertexIndices,id+' IFCX'));
      }
      return parts.get(id);
    }
    const assembly=[...geometry.treads,...work.detailParts.filter(p=>p.role==='riser')].map(p=>exchanged(p.id));
    for(const role of roles) {
      const beam=beams.find(b=>b.planLamination.sideRole===role);
      assert(beam,label+' '+role);
      const track=path(stair,role),job=work.housings.planBeams.find(b=>b.id===beam.id);
      assert(job,label+' ruimtelijke zakken '+beam.id);
      const sampledPrograms=checkCornerMilling(beam,job,stair,geometry.treads[Math.floor(geometry.treads.length/2)],track);
      const grossMesh=grossMeshes.get(beam.id);
      const gross=solid(grossMesh.coordinates,grossMesh.triangles.flat().map(v=>v-1),beam.id);
      const net=exchanged(beam.id),direct=ifc.get(beam.id);
      assert(direct,label+' heropend IFC4-lichaam');
      const pset=nodes.get(beam.id)['openaec::ifc4::element'].propertySets?.OSS_PlatgebogenTrapboom;
      assert(pset,label+' IFCX-buiggegevens');
      near(pset.ZichtspelingPerFlank_mm.value,model.joinery.clearance/2,.00001,label+' IFC-passpeling per flank');
      near(pset.MaxExtraRuimteZichtzijde_mm.value,sampledPrograms.visibleExcess,.001,label+' IFC-extra ruimte versus NC-freesvoetafdruk');
      near(pset.PunthoekZichtfrees_rad.value,2*Math.atan(sampledPrograms.coneRatio),.000001,label+' IFC-punthoek versus NC-gereedschap');
      near(pset.DikteZichtlamel_mm.value,sampledPrograms.stockThickness,.0001,label+' IFC-zichtlamel versus NC-materiaal');
      near(pset.VrijloopRugZichtlamel_mm.value,sampledPrograms.backRelief,.001,label+' IFC-rugvrijloop versus NC-freesvoetafdruk');
      near(pset.Binnenstraal_mm.value,Math.min(track.face,track.face+track.outward*stair.stringerThickness),.001,label+' binnenstraal IFC');
      near(pset.Buitenstraal_mm.value,Math.max(track.face,track.face+track.outward*stair.stringerThickness),.001,label+' buitenstraal IFC');
      assert.equal(pset.AantalLamellen.value,Math.ceil(stair.stringerThickness/stair.landingLamellaThickness));
      try {
        near(overlap(net,direct),net.volume(),4,label+' IFC4/IFCX doorsnede');
        near(net.volume(),direct.volume(),4,label+' IFC4/IFCX volume');
        let installed=0;
        for(const tread of geometry.treads) {
          const boardId=tread.id+'-SB',board=exchanged(boardId),step=exchanged(tread.id);
          const config={width:stair.width-2*stair.stringerThickness,gross,net,track,stair,assembly,
            depth:model.joinery.depth,clearance:model.joinery.clearance,facePly:beam.planLamination.layers[0].depthMm*2,coneRatio:sampledPrograms.coneRatio,ply:stair.stringerThickness/Math.ceil(stair.stringerThickness/stair.landingLamellaThickness)};
          for(const [id,head,outline,z] of [
            [tread.id,step,tread.points,tread.elevation-tread.thickness/2],
            [boardId,board,tread.riserSeat.points,tread.elevation-(geometry.dimensions.rise+tread.thickness)/2]
          ]) {
            const mark=label+'/'+role+'/'+id;
            const interference=overlap(net,head);
            near(interference,0,2,mark+' botsingsvolume mm³');
            const collision='Maximaal gemeten botsingsvolume per kop (mm³)';
            measurements.set(collision,Math.max(measurements.get(collision)??0,interference));
            installed+=overlap(gross,head);
            checkHead({...config,label:mark,head,outline,z,programs:sampledPrograms.get(id)});
          }
        }
        // The final exit board can reach the top cheek.
        for(const board of work.detailParts.filter(p=>p.role==='riser' && !geometry.treads.some(t=>t.id+'-SB'===p.id))) {
          const part=exchanged(board.id);
          installed+=overlap(gross,part);
          near(overlap(net,part),0,2,label+' botsing '+board.id);
        }
        const removed=gross.volume()-net.volume();
        assert(installed>1000 && removed>=installed-10,label+' netto zakvolume');
        const t=beam.planLamination.layers[0].depthMm*2,k=sampledPrograms.coneRatio;
        // Integrate the outward conical offset of each visible opening.
        // At depth d the envelope gains perimeter*k*d + pi*(k*d)^2.
        const coneAllowance=job.pockets.reduce((sum,pocket)=>{
          const loop=pocket.layerCuts[0].contour;
          const perimeter=loop.reduce((sum,p,i)=>sum+Math.hypot(p.x-loop.at(i-1).x,p.y-loop.at(i-1).y),0);
          return sum+perimeter*k*t*t/2+Math.PI*k*k*t*t*t/3;
        },0);
        assert(removed<installed*1.10+coneAllowance,label+' te ruime gaten '+removed+' / '+installed);
        mirrors.set(role,nodes.get(beam.id)['usd::usdgeom::mesh']);
        counts.beams++;
      } finally {gross.delete();}
    }
    counts.cases++;
    return mirrors;
  } finally {for(const s of [...ifc.values(),...parts.values()]) s.delete();}
}

function compareHands(left,right) {
  for(const [role,mesh] of left) {
    const mirror=solid(mm(mesh.points).map(([x,y,z])=>[x,-y,z]),
      mesh.faceVertexIndices.map((_,i,a)=>a[i-i%3+2-i%3]),'gespiegelde '+role);
    const other=right.get(role),actual=solid(mm(other.points),other.faceVertexIndices,'rechter '+role);
    try {
      near(mirror.volume(),actual.volume(),15,'spiegelvolume '+role);
      near(overlap(mirror,actual),actual.volume(),15,'gespiegelde infrezingen '+role);
    } finally {mirror.delete();actual.delete();}
  }
}
function profileCases() {
  for(const [type,profile] of [['quarter_winder','bevel'],['half_winder','round']]) {
    const options={noseProfile:profile,noseSize:7,nosing:8,clearance:.55};
    compareHands(run(type,'left','both',options),run(type,'right','both',options));
  }
}
function checkHousedShoulders() {
  const example=JSON.parse(readFileSync(new URL('../examples/halfslag-gebogen-trapbomen.oss.json',import.meta.url),'utf8'));
  let maximum=0,pairs=0;
  for(const hand of ['left','right']) for(const endMargin of [0,12]) {
    const model=readProject(structuredClone(example));
    Object.assign(model.stair,{turnDirection:hand,noseProfile:'round',noseSize:8});
    Object.assign(model.joinery,{type:'housed',endMargin});
    const w=buildWorkshop(generateStairGeometry(model.stair),model);
    const beams=w.stringers.filter(b=>b.planLamination);
    assert.equal(beams.length,2);
    const readNet=id=>{
      const mesh=w.finishedTimber.get(id);
      assert(mesh,'Netto timmerwerk '+id);
      return solid(mesh.coordinates,mesh.triangles.flat().map(i=>i-1),id);
    };
    const steps=w.treads.map(t=>({id:t.id,body:readNet(t.id)}));
    try {
      for(const beam of beams) {
        const cheek=readNet(beam.id);
        try {
          for(const tread of steps) {
            const volume=overlap(cheek,tread.body);
            near(volume,0,.05,hand+' schouder '+endMargin+' mm '+beam.id+' / '+tread.id+' botsingsvolume mm³');
            maximum=Math.max(maximum,volume);
            pairs++;
          }
        } finally {cheek.delete();}
      }
    } finally {for(const tread of steps)tread.body.delete();}
  }
  console.log(pairs+' trede-wangaansluitingen met gedeeltelijke insteek en 0/12 mm schouder. Grootste doorsnijding '+maximum.toFixed(4)+' mm³.');
}
if(process.argv.includes('--shoulders'))checkHousedShoulders();
else if(process.argv.includes('--round'))run('half_winder','left','outer',{noseProfile:'round',noseSize:7,nosing:8,clearance:.55});
else if(process.argv.includes('--nose'))profileCases();
else if(process.argv.includes('--single'))run('quarter_winder','left','both');
else if(process.argv.includes('--thin')){
  for(const thickness of [1,1.5,2,3]) run('quarter_winder','left','both',{landingLamellaThickness:thickness});
} else {
  for(const type of ['quarter_winder','half_winder']) {
    compareHands(run(type,'left','both'),run(type,'right','both'));
  }
  for(const [type,side] of [['quarter_winder','outer'],['half_winder','inner']]) {
    const options={going:265,width:980,stringerThickness:58,landingLamellaThickness:5,nosing:10,clearance:.7,windersPerQuarter:5};
    compareHands(run(type,'left',side,options),run(type,'right',side,options));
  }
}
if(!['--gross','--single','--thin','--nose','--round','--square','--shoulders'].some(flag=>process.argv.includes(flag))) {
  profileCases();
  checkHousedShoulders();
}
if(process.argv.includes('--gross')) console.log('Brutocontouren, rechte aansluitingen en lamellengten voor acht varianten gemeten.');
else if(!process.argv.includes('--shoulders')) {
  console.log('Gemeten platgebogen trapbomen, koppen, zakken en heropende IFC4/IFCX-lichamen',counts);
  console.table(Object.fromEntries([...measurements].map(([key,mm])=>[key,Number(mm.toFixed(key.startsWith('Maximale afwijking') || key.startsWith('NC maximale')?6:3))])));
}
