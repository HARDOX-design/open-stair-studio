import { signedMeshVolume } from './components/solids.js';
import { planDevelopedStation } from './plan-laminated-stringer.js';

const eps=1e-7;

// Bending stretches only the circular part of a loose ply. On a sloping
// nose edge, each change of scale therefore adds a vertex in the flat blank.
export function splitSightTangencies(plan,contour) {
  const junctions=[plan.entryLengthMm,plan.entryLengthMm+plan.faceRadiusMm*plan.angleRad];
  const vertices=contour.filter((p,i)=>Math.hypot(p.x-contour.at(i-1).x,p.y-contour.at(i-1).y)>=.0001);
  return vertices.flatMap((a,i)=>{
    const b=vertices[(i+1)%vertices.length],dx=b.x-a.x,dy=b.y-a.y;
    if(Math.abs(dx)<eps || Math.abs(dy)<eps)return [a];
    const length=Math.hypot(dx,dy);
    const fractions=junctions.map(x=>(x-a.x)/dx).filter(t=>t*length>.0001 && (1-t)*length>.0001).sort((u,v)=>u-v);
    return [a,...fractions.map(t=>({x:a.x+t*dx,y:a.y+t*dy}))];
  });
}

// Inverse neutral-axis development: a circular fibre stretches in proportion
// to its radius, while both straight lengths keep their original chainage.
function faceStation(plan,u,depth) {
  const entry=plan.entryLengthMm,face=plan.faceRadiusMm;
  const radius=face+(plan.sideRole==='inner'?-depth:depth);
  const arc=radius*plan.angleRad;
  return u<=entry?u:u<entry+arc?entry+(u-entry)*face/radius:u-arc+face*plan.angleRad;
}

// The mesh cheek uses chords. Any added machining station on that cheek or
// on a glue line must use the same chord, including after mirroring.
export function stockSurfacePoint(plan,s,d) {
  const rows=plan.stations;
  let lo=0,hi=rows.length-1;
  while(hi>lo+1) {const mid=(lo+hi)>>1;if(rows[mid].s<s)lo=mid;else hi=mid;}
  const a=rows[lo],b=rows[hi],f=(s-a.s)/(b.s-a.s),v=d/plan.thicknessMm;
  const axis=key=>{
    const first=a.face[key]+v*(a.back[key]-a.face[key]),last=b.face[key]+v*(b.back[key]-b.face[key]);
    return first+(last-first)*f;
  };
  return {x:axis('x'),y:axis('y')};
}

// Swept volume of the pointed V tool traced around the profiled head, combined
// with its released centre plug. At depth d the offset in the loose blank is
// d*tan(includedAngle/2). Convex corner radii collapse to points at the mouth.
export function sightPocketMesh(plan,cut) {
  const {includedAngleDeg,targetDepthMm}=cut.visibleFinish;
  const neutral=plan.layers[0].depthMm;
  const base=cut.contour.map(p=>({u:planDevelopedStation(plan,p.x,neutral),z:p.y}));
  const slope=Math.tan(includedAngleDeg*Math.PI/360);
  const maxRadius=targetDepthMm*slope;
  const chordAngle=2*Math.acos(1-Math.min(.001/maxRadius,1));
  const stations=plan.stations.map(row=>planDevelopedStation(plan,row.s,neutral));
  const corners=base.flatMap((p,i)=>{
    const a=base.at(i-1),b=base[(i+1)%base.length];
    const first=Math.atan2(-(p.u-a.u),p.z-a.z),last=Math.atan2(-(b.u-p.u),b.z-p.z);
    const turn=Math.atan2(Math.sin(last-first),Math.cos(last-first));
    if(turn < -eps) {
      const mid=first+turn/2;
      return [{...p,vx:Math.cos(mid)/Math.cos(turn/2),vz:Math.sin(mid)/Math.cos(turn/2)}];
    }
    const n=Math.max(1,Math.ceil(turn/chordAngle));
    return Array.from({length:n+1},(_,j)=>({...p,vx:Math.cos(first+turn*j/n),vz:Math.sin(first+turn*j/n)}));
  });
  const vertices=[],triangles=[],indices=new Map();
  const vertex=p=>{
    const point=stockSurfacePoint(plan,faceStation(plan,p.u,neutral),p.d);
    const key=[point.x,point.y,p.z].map(v=>Math.round(v*1e7)).join(',');
    if(!indices.has(key))indices.set(key,vertices.push({...point,z:p.z})-1);
    return indices.get(key);
  };
  const tri=(a,b,c)=>{if(a!==b && a!==c && b!==c)triangles.push([a,b,c]);};
  const bisect=(a,b,u)=>{
    const f=(u-a.u)/(b.u-a.u);
    return {u,z:a.z+f*(b.z-a.z),d:a.d+f*(b.d-a.d)};
  };
  function emit(strip) {
    if(strip.length<3)return;
    const ids=strip.map(vertex);
    for(let i=1;i<ids.length-1;i++)tri(ids[0],ids[i],ids[i+1]);
  }
  // Partition on the actual beam chords before wrapping this flat cut onto
  // the press. A single triangulated cap across a curved cheek would leave
  // pockets bridged by long straight edges inside the finished material.
  function face(points) {
    let strip=points;
    const mn=Math.min(...points.map(p=>p.u)),mx=Math.max(...points.map(p=>p.u));
    for(const u of stations) {
      if(u<=mn+eps)continue;
      if(u>=mx-eps)break;
      const low=[],high=[];
      for(let i=0;i<strip.length;i++) {
        const a=strip[i],b=strip[(i+1)%strip.length];
        if(a.u<=u+eps)low.push(a);
        if(a.u>=u-eps)high.push(a);
        if((a.u<u-eps && b.u>u+eps)||(b.u<u-eps && a.u>u+eps)) {
          const q=bisect(a,b,u);low.push(q);high.push(q);
        }
      }
      emit(low);strip=high;
    }
    emit(strip);
  }
  const ring=(d,r)=>corners.map(p=>({u:p.u+r*p.vx,z:p.z+r*p.vz,d}));
  function cap(points,reverse) {
    const center={u:base.reduce((v,p)=>v+p.u/base.length,0),z:base.reduce((v,p)=>v+p.z/base.length,0),d:points[0].d};
    for(let i=0;i<points.length;i++) {
      const a=points[i],b=points[(i+1)%points.length];
      if(Math.hypot(a.u-b.u,a.z-b.z)>eps)face(reverse?[center,b,a]:[center,a,b]);
    }
  }
  // Extend beyond the gross cheek with the exact unrelieved opening.
  let previous=ring(-.1,0);
  cap(previous,false);
  const stages=Math.max(1,Math.ceil(maxRadius/3));
  for(let i=0;i<=stages;i++) {
    const d=targetDepthMm*i/stages,current=ring(d,d*slope);
    for(let j=0;j<current.length;j++) {
      const next=(j+1)%current.length;
      face([previous[j],current[j],current[next],previous[next]]);
    }
    previous=current;
  }
  cap(previous,true);
  if(signedMeshVolume(vertices,triangles)<0)for(const f of triangles)f.reverse();
  return {vertices,triangles};
}
