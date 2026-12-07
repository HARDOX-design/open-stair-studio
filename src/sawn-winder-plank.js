import {supplierLayout} from './supplier-model.js';
import earcut from './triangulate-plan.js';
import {signedMeshVolume} from './components/solids.js';

export function interpolate(pairs,x) {
  const next=pairs.findIndex(p=>p[0]>=x);
  if(next<0)return pairs.at(-1)[1];
  if(!next)return pairs[0][1];
  const [a,b]=pairs[next-1],[c,d]=pairs[next];
  return b+(x-a)*(d-b)/(c-a);
}

// A tread plane can move partway along one long straight facet. Split it
// wherever its station mapping changes slope enough to affect the saw line.
export function includeMovedNoses(line,knots) {
  const stations=line.map(p=>p[0]);
  for(let i=1;i<knots.length-1;i++){
    const [s,t]=knots[i];
    if(Math.abs(t-interpolate([knots[i-1],knots[i+1]],s))>.001)stations.push(s);
  }
  return [...new Set(stations)].sort((a,b)=>a-b).map(s=>[s,interpolate(line,s)]);
}
const dot=(p,q)=>p.x*q.x+p.y*q.y+p.z*q.z;
const project=(points,axis)=>points.map(p=>dot(p,axis));
const extent=(points,axis)=>Math.max(...project(points,axis))-Math.min(...project(points,axis));
const normalise=(x,y,z)=>{const n=Math.hypot(x,y,z);return {x:x/n,y:y/n,z:z/n};};
const reversed=a=>a.toReversed();

// Intersect a saw line with a finished floor. Add the true intersection
// of a sloping facet and retain only the ends of each level bearing face.
export function floorCut(line,level,upper) {
  const limit=upper?Math.min:Math.max, clipped=[];
  for(const [i,[s,z]] of line.entries()){
    if(i){
      const [last,previous]=line[i-1];
      if((previous-level)*(z-level)<0)clipped.push([last+(s-last)*(level-previous)/(z-previous),level]);
    }
    clipped.push([s,limit(z,level)]);
  }
  return clipped.filter((p,i)=>i===0||i===clipped.length-1||
    p[1]!==level||clipped[i-1][1]!==level||clipped[i+1][1]!==level);
}

// Saw one vertical plank. The two transverse members have a through rebate
// on their inside face; the longitudinal member runs into both shoulders.
export function sawnWinderPlank(stair, {role, name, side, number, reverse=false},
    upper,lower,world,shoulderAt,rebate) {
  const thickness=stair.stringerThickness;
  if(supplierLayout){
    const beam=supplierLayout({kind:'plank',role,name,side,number,reverse,upper,lower,shoulder:shoulderAt,
      thickness,rebate,mark:stair.mark,origin:world(0,0,0),along:world(1,0,0),across:world(0,0,1)});
    if(beam.issue)throw new Error(beam.issue);
    beam.svgPoints=beam.points.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ');
    return beam;
  }
  const shape=[...upper,...reversed(lower)];
  const tail=reverse,tab=shoulderAt!=null;
  const at0=world(0,0,0),at1=world(tail?-1:1,0,0);
  const along=normalise(at1.x-at0.x,at1.y-at0.y,0);
  const a=world(0,0,0), b=world(0,0,1);
  const normal={x:a.x-b.x,y:a.y-b.y,z:0};
  const start=world(...(tail?upper.at(-1):upper[0]),0);
  const end=world(...(tail?upper[0]:upper.at(-1)),0);
  const grain=normalise(end.x-start.x,end.y-start.y,end.z-start.z);
  const down={x:along.x*grain.z,y:along.y*grain.z,z:-Math.hypot(grain.x,grain.y)};
  const contactTop=upper.at(-1),contactBottom=lower.at(-1);
  const extension=tab?[[shoulderAt,contactTop[1]],[shoulderAt+thickness,contactTop[1]],
    [shoulderAt+thickness,contactBottom[1]],[shoulderAt,contactBottom[1]]]:null;
  const full=tab?[...upper,...extension.slice(1,3),...reversed(lower)]:shape;
  const vertices=[], map=new Map(), shell=new Map();
  const index=p=>{
    const key=[p.x,p.y,p.z].map(n=>n.toFixed(7)).join(',');
    if(!map.has(key)){map.set(key,vertices.length);vertices.push(p);}
    return map.get(key);
  };
  // Legacy consumers use 0..3 for the sockets of the sawn part in plan.
  const startOuter=tail&&tab?extension[1]:tail?upper.at(-1):upper[0];
  const endOuter=!tail&&tab?extension[1]:tail?upper[0]:upper.at(-1);
  [start,end,world(...endOuter,thickness),world(...startOuter,thickness)].forEach(index);
  function boundary(face) {
    const key=face.toSorted((l,r)=>l-r).join(',');
    if(shell.has(key))shell.delete(key);
    else shell.set(key,face);
  }
  function layer(section,from,to) {
    const first=section.map(p=>index(world(...p,from))), last=section.map(p=>index(world(...p,to)));
    boundary(reversed(first));boundary(last);
    for(const [i,k] of first.entries()){
      const j=(i+1)%first.length;
      boundary([k,first[j],last[j],last[i]]);
    }
  }
  if(tab){
    layer(shape,0,rebate);layer(shape,rebate,thickness);layer(extension,rebate,thickness);
  } else layer(shape,0,thickness);
  const faces=[];
  for(const face of shell.values()) {
    if(face.length<=4){faces.push(face);continue;}
    const uv=face.flatMap(i=>[dot(vertices[i],along),vertices[i].z]);
    const signed=uv.reduce((sum,v,i)=>i%2?sum:
      sum+v*uv[(i+3)%uv.length]-uv[i+1]*uv[(i+2)%uv.length],0);
    const indices=earcut(uv);
    for(let j=0;j<indices.length;j+=3){
      const tri=indices.slice(j,j+3).map(i=>face[i]);
      faces.push(signed>0?tri:reversed(tri));
    }
  }
  let volume=signedMeshVolume(vertices,faces);
  if(volume<0){faces.forEach(face=>face.reverse());volume=-volume;}
  const length=extent(vertices,grain),width=extent(vertices,down);
  const plan=[world(upper[0][0],0,0),world(upper.at(-1)[0],0,0)];
  if(tab)plan.push(world(shoulderAt,0,rebate),world(shoulderAt+thickness,0,rebate));
  plan.push(world(tab?shoulderAt+thickness:upper.at(-1)[0],0,thickness),
    world(upper[0][0],0,thickness));
  const points=plan.map(({x,y})=>({x,y}));
  const ccw=points.reduce((sum,p,i)=>{const q=points[(i+1)%points.length];return sum+p.x*q.y-q.x*p.y;},0);
  if(ccw<0)points.reverse();
  const towardEnd=tail?{x:-along.x,y:-along.y,z:0}:along;
  const axis=Math.abs(along.x)>.5?'x':'y';
  const upperPath=upper.map(([s,z])=>({x:world(s,z,0)[axis],y:z})).sort((a,b)=>a.x-b.x);
  const sawnProfile={role,normal,outline:full.map(p=>world(...p,0)),rebates:tab?[{
    depthMm:rebate,outline:extension.map(p=>world(...p,0)),shoulderPoint:world(shoulderAt,contactTop[1],0),towardEnd
  }]:[]};
  return {id:stair.mark+'-WG-'+(side>0?'L':'R')+number,name,
    flightIndex:0,side,vertices,faces,meshFaces:faces.map(f=>f.map(i=>vertices[i])),
    housingOutline:shape.map(p=>index(world(...p,0))),sawnProfile,points,
    svgPoints:points.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' '),
    grainDirection:grain,stockDepthDirection:down,stockThicknessDirection:normal,
    railSurface:{axis,zero:0,path:upperPath},
    topEdge:[start,end].map(p=>({x:p.x-normal.x*thickness/2,y:p.y-normal.y*thickness/2,z:p.z})),
    length,width,thickness,stockLength:length,stockWidth:width,
    volume:volume/1e9,blankVolume:length*width*thickness/1e9};
}
