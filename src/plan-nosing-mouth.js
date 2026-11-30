import { ccw, integerPath, millimetres, offset } from './clipper-paths.js';
import { stockSurfacePoint } from './sight-lamination.js';
import { noseSection } from './timber-tread-profile.js';

// A profile station can coincide with a beam chord to within a few integer
// grid units. Such an edge has no reliable normal for a cutter offset.
function stableEdges(points) {
  const far=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)>.0001;
  const loop=[];
  for(const p of points) if(!loop.length || far(p,loop.at(-1)))loop.push(p);
  if(loop.length>1 && !far(loop[0],loop.at(-1)))loop.pop();
  return loop;
}

// Intersect the finished nose with the tread-facing cheek. In this drawing
// x is developed chainage on the visible face and y is absolute height.
export function profiledSightMouth(plan,cut,left,right,bottom,top,stair,sideClearance) {
  const section=noseSection(stair.noseProfile,stair.noseSize);
  const lastInset=section.at(-1).inset;
  const inset=s=>{
    const p=stockSurfacePoint(plan,s,0);
    return (p.x-cut.point.x)*cut.normal.x+(p.y-cut.point.y)*cut.normal.y;
  };
  const depthAt=value=>{
    if(value<=0) return section[0].depth;
    const i=section.findIndex(row=>row.inset>=value);
    if(i<1) return 0;
    const a=section[i-1],b=section[i];
    return a.depth+(b.depth-a.depth)*(value-a.inset)/(b.inset-a.inset);
  };
  const ends=[left,...plan.stations.filter(r=>r.s>left && r.s<right).map(r=>r.s),right];
  const roof=[];
  function add(s,depth) {
    const q={x:s,y:top-depth},prev=roof.at(-1);
    if(prev && Math.hypot(q.x-prev.x,q.y-prev.y)<1e-6) return;
    // Omit subdivision stations on a common flat or straight profile edge.
    const a=roof.at(-2);
    if(a && Math.abs((prev.x-a.x)*(q.y-a.y)-(prev.y-a.y)*(q.x-a.x))<1e-7*Math.hypot(q.x-a.x,q.y-a.y)) roof.pop();
    roof.push(q);
  }
  add(left,depthAt(inset(left)));
  for(let i=1;i<ends.length;i++) {
    const lo=ends[i-1],hi=ends[i],u=inset(lo),v=inset(hi);
    if(u<lastInset && v>u) for(const row of section) {
      if(row.inset>u && row.inset<v) add(lo+(hi-lo)*(row.inset-u)/(v-u),row.depth);
    }
    add(hi,depthAt(v));
  }
  const head=stableEdges([{x:left,y:bottom},{x:right,y:bottom},...roof.reverse()]);
  const ring=ccw(integerPath(head));
  const mouth=stableEdges(millimetres(sideClearance?offset([ring],sideClearance)[0]:ring));
  return {head,mouth};
}
