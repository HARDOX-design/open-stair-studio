import { pocketCam } from './pocket-core.js';
import { isCcw, integerPath, millimetres, ccw, CT, combine, offset } from './clipper-paths.js';

// Integer offsets preserve short nose facets when a larger end mill consumes
// one of their offset edges. All public coordinates and feeds remain in mm.
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);

function closest(p,a,b) {
  const dx=b.x-a.x,dy=b.y-a.y,div=dx*dx+dy*dy;
  const t=div ? Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/div)) : 0;
  return {x:a.x+t*dx,y:a.y+t*dy};
}
function nearest(p,loop) {
  let best=Infinity,projection;
  loop.forEach((a,i)=>{
    const q=closest(p,a,loop[(i+1)%loop.length]),d=distance(p,q);
    if(d<best){best=d;projection={...q,edge:i};}
  });
  return {p:projection,d:best};
}
function inside(p,loop) {
  let result=false;
  for(let i=0;i<loop.length;i++) {
    const a=loop[i],b=loop[(i+1)%loop.length];
    if((a.y>p.y)!==(b.y>p.y) && p.x<a.x+(b.x-a.x)*(p.y-a.y)/(b.y-a.y)) result=!result;
  }
  return result;
}
export function cutterReachesPoint(op,p,radius) {
  if(inside(p,op.ring) || nearest(p,op.ring).d<=radius+.001) return true;
  return op.relief.some((end,i)=>distance(p,closest(p,op.reliefRoots?.[i]??op.ring[i],end))<=radius+.001);
}

// Return the projection of the entire final piece across the pocket depth.
// An oblique mitre may leave wood behind an apparently open mouth.
function finishedEnvelope(stock,depth,radius) {
  if(stock.rebateGuards?.some(r=>depth>r.depth+.000001)) return stock.grossContour;
  if(stock.partContour) return stock.partContour;
  const pad=stock.thickness+2*radius;
  let points=[{x:-pad,y:-pad},{x:stock.length+pad,y:-pad},
    {x:stock.length+pad,y:stock.width+pad},{x:-pad,y:stock.width+pad}];
  for(const {a,b,c,d} of stock.stockPlanes) {
    if(Math.hypot(a,b)<1e-7) continue;
    const limit=d+Math.max(0,c*depth);
    const next=[];
    points.forEach((p,i)=>{
      const q=points[(i+1)%points.length],u=a*p.x+b*p.y-limit,v=a*q.x+b*q.y-limit;
      if(u<=0) next.push(p);
      if((u<0 && v>0)||(u>0 && v<0)) next.push({x:p.x+(q.x-p.x)*u/(u-v),y:p.y+(q.y-p.y)*u/(u-v)});
    });
    points=next;
  }
  return points;
}

// Connect interrupted raster spans along the pocket boundary. Every move
// stays in the offset polygon, including across notches in a landing.
function boundaryWalk(ring,a,b) {
  if(a.edge===b.edge) return [b];
  const forward=[],back=[];
  for(let i=(a.edge+1)%ring.length;i!==(b.edge+1)%ring.length;i=(i+1)%ring.length) forward.push(ring[i]);
  for(let i=a.edge;i!==b.edge;i=(i-1+ring.length)%ring.length) back.push(ring[i]);
  const length=via=>via.reduce((s,p,i)=>s+distance(i?via[i-1]:a,p),0)+distance(via.at(-1)??a,b);
  return [...(length(forward)<=length(back)?forward:back),b];
}
function rasterPath(ring,step) {
  const migrated = pocketCam({kind:'fullRaster',ring,step});
  if (migrated) return migrated;
  const ys=ring.map(p=>p.y),lo=Math.min(...ys),hi=Math.max(...ys);
  const rows=Math.max(1,Math.ceil((hi-lo)/step));
  if(rows*2>100000) throw new Error('De baanstap vraagt meer dan 100.000 NC-regels voor één huis.');
  const convex=ring.every((a,i)=>cross(a,ring[(i+1)%ring.length],ring[(i+2)%ring.length])>=-1e-7);
  const path=[];
  for(let i=0;i<rows;i++) {
    const y=lo+(i+.5)*(hi-lo)/rows,hits=[];
    ring.forEach((a,j)=>{
      const b=ring[(j+1)%ring.length];
      if((a.y>y)!==(b.y>y)) hits.push({x:a.x+(y-a.y)*(b.x-a.x)/(b.y-a.y),y,edge:j});
    });
    hits.sort((a,b)=>i%2?b.x-a.x:a.x-b.x);
    for(let j=0;j<hits.length;j+=2) {
      if(!hits[j+1]) throw new Error('De freesbaan heeft een open dwarsdoorsnede.');
      if(path.length && !convex) path.push(...boundaryWalk(ring,path.at(-1),hits[j]));
      else path.push(hits[j]);
      path.push(hits[j+1]);
    }
    if(path.length>100000) throw new Error('De contour vraagt meer dan 100.000 NC-regels voor één huis.');
  }
  if(!path.length) throw new Error('Lege freesbaan voor de volledige contour.');
  if(!convex) path.push(...boundaryWalk(ring,path.at(-1),{...ring[0],edge:0}));
  return {path,rows};
}

export function planFullPocket(pocket,stock,cam) {
  const radius=cam.toolDiameter/2,depth=pocket.depth;
  if(!pocket.contour?.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)) || !stock.stockPlanes?.length)
    throw new Error(pocket.id+' heeft geen geldige frees- of plankgegevens.');
  const nominal=ccw(integerPath(pocket.contour));
  const carrier=ccw(integerPath(finishedEnvelope(stock,depth,radius)));
  const face=stock.sawn?ccw(integerPath(stock.partContour)):carrier;
  if(!combine([nominal],[face],CT.ctIntersection).length) throw new Error(pocket.id+' raakt de drager niet.');
  let shape=[nominal];
  if(pocket.openEdge) {
    // The extra runout exists only in waste or in air. The mill can leave a
    // square end at the finished boundary without cutting beyond either cheek.
    const waste=combine(offset(shape,2*radius+.01),[carrier],CT.ctDifference);
    shape=combine(shape,waste,CT.ctUnion);
  }
  const inset=offset(shape,-radius-.00012);
  // A small piece of waste alongside a mitre can form a disconnected
  // runout lobe. Only keep the connected cutter domain containing the
  // nominal pocket's own machinable interior.
  const core=offset([nominal],-radius-.00012);
  let relevant=inset.length>1 && core.length
    ? inset.filter(path=>isCcw(path) && combine([path],core,CT.ctIntersection).length)
    : inset;
  // A closed island belongs to the finished part. Milling the outer ring
  // alone would remove it. Fall back to the unextended pocket in this case.
  if(inset.some(path=>!isCcw(path))) relevant=core;
  if(relevant.length!==1 || !isCcw(relevant[0]))
    throw new Error(pocket.id+' · de frees past niet in de volledige contour. Kies een kleinere diameter.');
  const ring=millimetres(ccw(relevant[0])),points=millimetres(nominal);
  const cornerRing=core.length===1 ? millimetres(ccw(core[0])) : ring;
  const op={id:pocket.id,treadId:pocket.treadId,riserId:pocket.riserId,fullContour:true,openEdge:pocket.openEdge,
    sharedWithTreads:pocket.sharedWithTreads??[],ring,loop:{points},relief:[],reliefRoots:[],reliefEntries:[],
    depth,passes:Math.ceil(depth/cam.stepDown)};
  const frame=stock.frame;
  function onFace(p) {
    const v={x:p.x-frame.origin.x,y:p.y-frame.origin.y,z:p.z-frame.origin.z};
    const at=axis=>v.x*axis.x+v.y*axis.y+v.z*axis.z;
    return {x:at(frame.xAxis),y:at(frame.yAxis),z:at(frame.zAxis)};
  }
  const contact=pocket.contactWorldContour??pocket.tongueWorldContour;
  const finite=p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z);
  if(!contact?.length || !contact.every(finite) || (pocket.tipWorldContour && !pocket.tipWorldContour.every(finite)))
    throw new Error(pocket.id+' mist een geldige insteekcontour van het bijbehorende onderdeel.');
  if(contact.some(p=>Math.abs(onFace(p).z)>.001) ||
    pocket.tipWorldContour?.some(p=>{const z=onFace(p).z;return z>=.001 || -z>depth+.001;}))
    throw new Error(pocket.id+' · insteekvlak of einddiepte komt niet overeen met de opspanning.');
  const finishPlan = pocketCam({kind:'fullFinish',id:pocket.id,radius,depth,ring,points,cornerRing,
    contacts:[contact,pocket.tipWorldContour].filter(Boolean).map(outline=>outline.map(onFace)),
    dogbone:cam.cornerMode==='dogbone',openEdge:Boolean(pocket.openEdge),stockPlanes:stock.stockPlanes,partContour:stock.partContour});
  if (finishPlan) {
    const {path,rows}=rasterPath(ring,cam.toolDiameter*cam.stepoverPercent/100);
    return {...op,...finishPlan,raster:path,rows};
  }
  const joins=(pocket.tipWorldContour?[...contact,...pocket.tipWorldContour]:contact).map(onFace);
  // Relief centres come from the actual mating contour. Facets already
  // cleared by the rounded tool do not need a relief excursion.
  if(cam.cornerMode==='dogbone') for(const corner of joins) {
    if(cutterReachesPoint(op,corner,radius)) continue;
    // Approach along the original pocket's corner bisector. A nearby
    // runout lobe in waste can touch the tip from the other side while
    // leaving a scallop on one of the actual bearing edges.
    const {p,d}=nearest(corner,cornerRing);
    const t=(radius-.001)/d;
    const end={x:corner.x+(p.x-corner.x)*t,y:corner.y+(p.y-corner.y)*t};
    // A dogbone is a local relief at a corner; it cannot stand in for a
    // disconnected channel or for a mating piece displaced from its groove.
    if(!inside(corner,points) && nearest(corner,points).d>.001)
      throw new Error(pocket.id+' · de insteekcontour valt buiten de geprogrammeerde kamer.');
    op.reliefEntries.push(nearest(p,ring).p); op.reliefRoots.push(p); op.relief.push(end);
  }
  for(const polygon of [contact,pocket.tipWorldContour].filter(Boolean)) {
    const face=polygon.map(onFace);
    face.forEach((a,i)=>{
      const b=face[(i+1)%face.length],n=Math.max(1,Math.ceil(distance(a,b)/radius));
      for(let j=0;j<n;j++) {
        const p={x:a.x+(b.x-a.x)*j/n,y:a.y+(b.y-a.y)*j/n};
        if(!cutterReachesPoint(op,p,radius)) throw new Error(pocket.id+
          ' · de frees laat hout staan in de insteekcontour. Kies hoekontlasting of een kleinere frees.');
      }
    });
  }
  if(!pocket.openEdge) {
    const centres=[...ring,...op.relief];
    for(const {a,b,c,d} of stock.stockPlanes) {
      const limit=d-Math.max(0,-c*depth)-radius*Math.hypot(a,b);
      if(centres.some(p=>a*p.x+b*p.y>limit+.001))
        throw new Error(pocket.id+' · de frees doorbreekt een gesloten plankrand. Kies een kleinere frees of pas de insteek aan.');
    }
    if(stock.partContour && centres.some(p=>!inside(p,stock.partContour) || nearest(p,stock.partContour).d<radius-.001))
      throw new Error(pocket.id+' · de frees doorbreekt een gesloten rand van het afgewerkte onderdeel.');
  }
  const {path,rows}=rasterPath(ring,cam.toolDiameter*cam.stepoverPercent/100);
  op.rows=rows; op.raster=path;
  const finish=[ring[0]];
  for(let i=0;i<ring.length;i++) {
    const excursions=op.reliefEntries.map((p,j)=>({p,j})).filter(({p})=>p.edge===i)
      .sort((a,b)=>distance(ring[i],a.p)-distance(ring[i],b.p));
    for(const {p,j} of excursions) finish.push(p,op.reliefRoots[j],op.relief[j],op.reliefRoots[j],p);
    finish.push(ring[(i+1)%ring.length]);
  }
  op.finish=finish;
  return op;
}
