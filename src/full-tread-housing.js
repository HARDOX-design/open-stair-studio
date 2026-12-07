import clipping from './contour-boolean.js';
import { noseSection } from './timber-tread-profile.js';
import { combine, CT, integerPath, millimetres } from './clipper-paths.js';
import { insideFinishedContour } from './housing-cam.js';

const eps=1e-6;
const cross=(a,b)=>a.x*b.y-a.y*b.x;
const difference=(a,b)=>({x:a.x-b.x,y:a.y-b.y});
const dot=(a,b)=>a.x*b.x+a.y*b.y;
const offset=(p,d,s)=>({x:p.x+d.x*s,y:p.y+d.y*s});
// Independent rail and mitre intersections can differ by a few ulps.
// Snap well below NC resolution before union to avoid zero-width slivers.
const coordinate=n=>Math.round(n*1e7)/1e7;
const ring=points=>[points.map(p=>[coordinate(p.x),coordinate(p.y)])];
const unring=polygon=>polygon[0].slice(0,-1).map(([x,y])=>({x,y}));
const signedArea=points=>points.reduce((sum,p,i)=>sum+cross(p,points[(i+1)%points.length]),0)/2;
const unit=d=>{const len=Math.hypot(d.x,d.y); return {x:d.x/len,y:d.y/len};};

// Remove a seam or an out-and-back sliver left by nearly coincident mitres.
// A genuinely angled winder nose is retained at the machining tolerance.
function cleanBoundary(loop) {
  const points=loop.slice();
  for(let i=0;i<points.length && points.length>3;) {
    const count=points.length,prev=points[(i+count-1)%count],p=points[i],next=points[(i+1)%count];
    const a=difference(p,prev),b=difference(next,p);
    if(Math.hypot(a.x+b.x,a.y+b.y)<=eps ||
        Math.abs(cross(a,b))<=eps*Math.max(Math.hypot(a.x,a.y),Math.hypot(b.x,b.y))) {
      points.splice(i,1);
      i=Math.max(0,i-1);
    } else i++;
  }
  return points;
}

function corner(prev,p,next,leftOffset,rightOffset) {
  const a=difference(p,prev),b=difference(next,p);
  const n=unit({x:a.y,y:-a.x}),m=unit({x:b.y,y:-b.x});
  const u=offset(p,n,leftOffset),v=offset(p,m,rightOffset);
  const determinant=cross(a,b);
  return Math.abs(determinant)<eps ? u : offset(u,a,cross(difference(v,u),b)/determinant);
}

function hull(points) {
  const ranked=points.toSorted((a,b)=>a.x-b.x||a.y-b.y);
  const chain=list=>{
    const side=[];
    for(const p of list) {
      while(side.length>=2 && cross(difference(side.at(-1),side.at(-2)),difference(p,side.at(-1)))<=1e-8) side.pop();
      side.push(p);
    }
    return side.slice(0,-1);
  };
  return [...chain(ranked),...chain(ranked.toReversed())];
}

// Project both ends of every profiled arris of the buried piece. At a
// bevelled winder head the furthest point can be on the bottom of the pocket,
// not on the exposed face of the cheek.
function headProfile(plan,tread,setup,stair) {
  const {start,along}=setup;
  const u=p=>dot(difference(p,start),along);
  const [a,b]=tread.frontEdge,normal=unit({x:b.y-a.y,y:a.x-b.x});
  const sign=dot(normal,tread.direction)<0?-1:1;
  const fromNose=p=>sign*dot(difference(p,a),normal);
  const section=noseSection(stair?.noseProfile,stair?.noseSize??0);
  const at=d=>{
    if(d<=0) return section[0].depth;
    const i=section.findIndex(s=>s.inset>=d);
    if(i<=0) return 0;
    const p=section[i-1],q=section[i];
    return p.depth+(q.depth-p.depth)*(d-p.inset)/(q.inset-p.inset);
  };
  const samples=plan.flatMap((p,i)=>{
    const q=plan[(i+1)%plan.length],d=fromNose(p),end=fromNose(q);
    const points=[p];
    for(const {inset} of section)
      if((d<inset && end>inset)||(d>inset && end<inset)) points.push(offset(p,difference(q,p),(inset-d)/(end-d)));
    return points;
  });
  const top=tread.elevation,foot=top-tread.thickness;
  return hull([...samples.map(p=>({x:u(p),y:top-at(fromNose(p))})),
    ...plan.map(p=>({x:u(p),y:foot}))]);
}

function matches(a,b,s) {
  const inward=s.job.frame.zAxis,edge=difference(b,a);
  if(dot(unit({x:-edge.y,y:edge.x}),inward)<1-1e-7) return false;
  if([a,b].some(p=>Math.abs(dot(difference(p,s.start),inward))>eps)) return false;
  const stations=[a,b].map(p=>dot(difference(p,s.start),s.along));
  const run=dot(difference(s.plan[1],s.start),s.along);
  return Math.min(run,Math.max(...stations))-Math.max(0,Math.min(...stations))>eps;
}

export function fullTreadHousings(tread,setups,settings,stair) {
  const base=tread.points,depth=settings.depth,count=base.length;
  const supported=base.map((a,i)=>setups.filter(s=>matches(a,base[(i+1)%count],s)));
  const seat=base.map((p,i)=>corner(base[(i+count-1)%count],p,base[(i+1)%count],
    supported[(i+count-1)%count].length?depth:0,supported[i].length?depth:0));
  const tongues=[],unsupported=[],byCheek=new Map();
  for(const [i,jobs] of supported.entries()) {
    if(!jobs.length) continue;
    const j=(i+1)%count;
    const strip=ring([base[i],seat[i],seat[j],base[j]]);
    // Form the complete offset perimeter first. Subtract only the part of
    // a head beyond the actual plank end; adjoining mitres share their edge.
    for(const piece of clipping.difference(strip,...jobs.map(s=>ring(s.plan))))
      if(Math.abs(signedArea(unring(piece)))>eps) unsupported.push(piece);
    for(const s of jobs) {
      const cut=clipping.intersection(strip,ring(s.plan));
      for(const item of cut) {
        const plan=unring(item);
        if(Math.abs(signedArea(plan))<=eps) continue;
        const pieces=byCheek.get(s)??[];
        pieces.push(item);
        byCheek.set(s,pieces);
      }
    }
  }
  for(const [s,pieces] of byCheek) {
    const {job,start,along}=s,frame=job.frame;
    for(const [idx,shape] of clipping.union(...pieces).entries()) {
      const plan=unring(shape),head=headProfile(plan,tread,s,stair);
      const toWorld=p=>({...offset(start,along,p.x),z:p.y});
      const toLocal=p=>{
        const dx=p.x-frame.origin.x,dy=p.y-frame.origin.y,dz=p.z-frame.origin.z;
        const project=d=>dx*d.x+dy*d.y+dz*d.z;
        return {x:project(frame.xAxis),y:project(frame.yAxis)};
      };
      const contactWorldContour=head.map(toWorld);
      const contact=combine([integerPath(contactWorldContour.map(toLocal))],[integerPath(job.outline)],CT.ctIntersection);
      if(!contact.some(path=>Math.abs(signedArea(millimetres(path)))>.001)) {
        // At a compact newel the end of a cheek can be wholly below the
        // tread. Only the post takes this side of that tread.
        unsupported.push(shape);
        continue;
      }
      const clearance=settings.clearance/2;
      const envelope=head.map((p,i)=>corner(head[(i+head.length-1)%head.length],p,head[(i+1)%head.length],clearance,clearance));
      const worldContour=envelope.map(toWorld), contour=worldContour.map(toLocal);
      if(signedArea(contour)<0) {worldContour.reverse();contour.reverse();}
      const openEdge=job.laminated || job.sawn ? !insideFinishedContour(contour,job.outline) : job.stockPlanes.some(({a,b,c,d})=>Math.hypot(a,b)>eps &&
        contour.some(p=>a*p.x+b*p.y+Math.max(0,-c*depth)>=d-eps));
      const id=job.id+'__'+tread.id+(idx?'__'+(idx+1):'');
      job.pockets.push({id,beamId:job.id,treadId:tread.id,depth,fullContour:true,openEdge,contour,worldContour,contactWorldContour});
      tongues.push({pocketId:id,beamId:job.id,side:job.side,depth,fullContour:true,points:plan,contactWorldContour});
    }
  }
  // Union in plan removes old tongue roots. The cut includes the sloping
  // end grain at a winder and a shared mitre between consecutive cheeks.
  const blank=clipping.union(ring(base),ring(seat));
  const boards=unsupported.length?clipping.difference(blank,...unsupported):blank;
  const main=boards.map(unring).sort((a,b)=>Math.abs(signedArea(b))-Math.abs(signedArea(a)))[0];
  const shape=cleanBoundary(main);
  const area=Math.abs(signedArea(shape));
  const [a,b]=tread.frontEdge,axis=unit(difference(b,a));
  const ends=shape.filter(p=>Math.abs(cross(difference(p,a),axis))<=eps)
    .sort((p,q)=>dot(difference(p,q),axis));
  const frontEdge=ends.length>=2?[ends[0],ends.at(-1)]:tread.frontEdge;
  return {...tread,fullContour:true,points:shape,frontEdge,svgPoints:shape.map(p=>p.x+','+p.y).join(' '),
    tongues,area,volume:area*tread.thickness/1e9};
}
