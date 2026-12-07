import { integerBoolean } from './contour-boolean.js';
import ClipperLib from 'clipper-lib';

// One working grid for both the sawn outline and its cutter compensation.
const scale=1e5;
let grid, winding, compensated, lineRange;
export function registerContourGridCore(convert, orientation, profile, range) {
  grid=convert; winding=orientation; compensated=profile; lineRange=range;
}
const packed=(points,x,y)=>points.flatMap(p=>[p[x],p[y]]);
export function integerPath(points) {
  if (!grid) return points.map(p=>({X:Math.round(p.x*scale),Y:Math.round(p.y*scale)}));
  const v=grid(packed(points,'x','y'),true);
  return points.map((_,i)=>({X:v[2*i],Y:v[2*i+1]}));
}
export function millimetres(path) {
  if (!grid) return path.map(p=>({x:p.X/scale,y:p.Y/scale}));
  const v=grid(packed(path,'X','Y'),false);
  return path.map((_,i)=>({x:v[2*i],y:v[2*i+1]}));
}
export const isCcw=path=>winding ? winding(packed(path,'X','Y')) : ClipperLib.Clipper.Orientation(path);
export const ccw=path=>isCcw(path)?path:[...path].reverse();
export const CT=ClipperLib.ClipType;

export function combine(subject,other,operation) {
  const op=['intersection','union','difference','xor'][operation];
  return integerBoolean({paths:subject,other,op},()=>{
    const clip=new ClipperLib.Clipper(),result=[];
    clip.AddPaths(subject,ClipperLib.PolyType.ptSubject,true);
    clip.AddPaths(other,ClipperLib.PolyType.ptClip,true);
    clip.Execute(operation,result,ClipperLib.PolyFillType.pftNonZero,ClipperLib.PolyFillType.pftNonZero);
    return result;
  });
}
export function offset(paths,mm) {
  return integerBoolean({paths,delta:mm*scale},()=>{
    const tool=new ClipperLib.ClipperOffset(),result=[];
    tool.AddPaths(paths,ClipperLib.JoinType.jtMiter,ClipperLib.EndType.etClosedPolygon);
    tool.Execute(result,mm*scale);
    return result;
  });
}

// Interval of a line inside an inset, monotone cheek profile. Curved cheeks
// are concave; intersecting all their infinite tangent half-planes would
// discard sound wood well away from the tangent's actual station.
export function insetLineRange(polygon,origin,direction,margin) {
  const rings=margin>0 ? offset([ccw(integerPath(polygon))],-margin).map(millimetres) : [polygon];
  if (lineRange) {
    const hits=lineRange(rings.flatMap(ring=>packed(ring,'x','y')),rings.map(r=>r.length),origin.x,origin.y,direction.x,direction.y);
    return hits.length===2 ? Array.from(hits) : null;
  }
  const hits=[];
  for(const ring of rings) for(const [i,p] of ring.entries()) {
    const q=ring[(i+1)%ring.length];
    const side=a=>direction.x*(a.y-origin.y)-direction.y*(a.x-origin.x);
    const a=side(p),b=side(q);
    if((a>0)===(b>0)) continue;
    const t=a/(a-b);
    hits.push((p.x+t*(q.x-p.x)-origin.x)*direction.x+(p.y+t*(q.y-p.y)-origin.y)*direction.y);
  }
  if(hits.length!==2) return null;
  return hits.sort((a,b)=>a-b);
}

function edgeDistance(p,a,b) {
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}

export function compensatedProfilePath(contour,radius,reliefCentres=[],maxCornerStock=.025) {
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  // Rounded offset joins preserve sharp external corners without dogbones
  // in the nominal pressure faces. Clipper rounds the number of arc
  // subdivisions. Allow for its longer closing chord and NC rounding.

  // Rounding a long run of collinear vertices to the integer grid can
  // create alternating microscopic reflex corners. ClipperOffset may
  // generate a full tool-radius spike back into the board at such a point.
  const nominal=integerPath(contour);
  const paths=integerBoolean({paths:[nominal],delta:(radius+.002)*scale,round:true},()=>{
    const clean=ClipperLib.Clipper.CleanPolygon(nominal,.0002*scale);
    const off=new ClipperLib.ClipperOffset(2,.0005*scale),result=[];
    off.AddPath(ccw(clean),ClipperLib.JoinType.jtRound,ClipperLib.EndType.etClosedPolygon);
    off.Execute(result,(radius+.002)*scale);
    return result;
  });
  if(paths.length!==1) throw new Error('De freesbaan vormt geen enkele gesloten contour.');
  const loop=millimetres(paths[0]);
  if (compensated) {
    let vertices;
    try { vertices=compensated(packed(contour,'x','y'),packed(loop,'x','y'),packed(reliefCentres,'x','y'),radius,maxCornerStock); }
    catch (error) { throw error instanceof Error ? error : new Error(String(error)); }
    return Array.from({length:vertices.length/2},(_,i)=>({x:vertices[2*i],y:vertices[2*i+1]}));
  }
  const nearest=p=>Math.min(...loop.map((q,i)=>edgeDistance(p,q,loop[(i+1)%loop.length])),
    ...reliefCentres.map(q=>distance(p,q)));
  for(const [i,p] of contour.entries()) {
    const q=contour[(i+1)%contour.length];
    if(Math.max(nearest(p),nearest({x:(p.x+q.x)/2,y:(p.y+q.y)/2}))>radius+maxCornerStock)
      throw new Error('De frees bereikt een binnenhoek van deze contour onvoldoende. Kies een kleinere diameter.');
    for(let j=0;j<loop.length;j++) {
      const a=loop[j],b=loop[(j+1)%loop.length];
      if(Math.max(a.x,b.x)<Math.min(p.x,q.x)-radius || Math.min(a.x,b.x)>Math.max(p.x,q.x)+radius ||
        Math.max(a.y,b.y)<Math.min(p.y,q.y)-radius || Math.min(a.y,b.y)>Math.max(p.y,q.y)+radius)continue;
      const side=(u,v,w)=>(v.x-u.x)*(w.y-u.y)-(v.y-u.y)*(w.x-u.x);
      if((side(a,b,p)*side(a,b,q)<0 && side(p,q,a)*side(p,q,b)<0) ||
        Math.min(edgeDistance(p,a,b),edgeDistance(q,a,b),edgeDistance(a,p,q),edgeDistance(b,p,q))<radius-.0003)
        throw new Error('De gecompenseerde freesbaan snijdt in de netto contour. Controleer de detailmaat en freesdiameter.');
    }
  }
  // Start in the waste next to a long straight segment. Each depth starts
  // and ends at this same XY; rapids never move laterally through stock.
  let first=0;
  for(let i=1;i<loop.length;i++)
    if(distance(loop[i],loop[(i+1)%loop.length])>distance(loop[first],loop[(first+1)%loop.length])) first=i;
  const p=loop[first],q=loop[(first+1)%loop.length];
  const start={x:(p.x+q.x)/2,y:(p.y+q.y)/2};
  const path=[start,...loop.slice(first+1),...loop.slice(0,first+1),start];
  return path;
}
