import clip from './contour-boolean.js';

let kernel;
export function registerPostContourCore(transform) { kernel = transform; }

const signedArea = points => points.reduce((sum, a, i) => {
  const b = points[(i + 1) % points.length];
  return sum + a.x*b.y - a.y*b.x;
}, 0)/2;

export function rectangularPost(xMin,yMin,xMax,yMax) {
  if (kernel) return kernel({kind:'rectangle',xMin,yMin,xMax,yMax});
  return [{x:xMin,y:yMin},{x:xMax,y:yMin},{x:xMax,y:yMax},{x:xMin,y:yMax}];
}

// The surveyed AA stock may have small chamfers or skew faces. Keep every
// measured vertex in its original station order after reflecting the hand.
export function postStock(points,lowerZ,upperZ) {
  if (kernel) return kernel({kind:'stock',points,lowerZ,upperZ});
  const axes = key => points.map(p=>p[key]);
  const xMin=Math.min(...axes('x')), xMax=Math.max(...axes('x'));
  const yMin=Math.min(...axes('y')), yMax=Math.max(...axes('y'));
  const width=xMax-xMin, length=yMax-yMin, height=upperZ-lowerZ;
  return {points:signedArea(points)>0?points:points.toReversed(),
    xMin,xMax,yMin,yMax,width,length,height,blankVolume:length*width*height/1e9};
}

// The boolean library resolves disconnected overlaps and returns closed
// rings. De Vries omits collinear vertices while AA retains its surveyed
// edge stations and rejects sub-0.01 mm² fragments.
export function postHousingContours(stock,partner,surveyed=false) {
  const ring = points => [points.map(p=>[p.x,p.y])];
  const polygons = clip.intersection(ring(stock),ring(partner));
  if (!polygons.length) return [];
  const rings = polygons.map(poly=>poly[0]);
  if (kernel) return kernel({kind:'houses',rings,surveyed});
  const profiles=[];
  for (const ring of rings) {
    const points=ring.slice(0,-1).map(([x,y])=>({x,y}));
    if (surveyed) {
      if (Math.abs(signedArea(points))>.01) profiles.push(points);
    } else {
      profiles.push(points.filter((b,i)=>{
        const a=points[(i+points.length-1)%points.length], c=points[(i+1)%points.length];
        return Math.abs((b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x))>
          1e-6*(Math.hypot(b.x-a.x,b.y-a.y)+Math.hypot(c.x-b.x,c.y-b.y));
      }));
    }
  }
  return profiles;
}

export function clipPostPlane(points,plane,sign) {
  if (kernel) return kernel({kind:'plane',points,plane,sign});
  const distance=p=>sign*((p.x-plane.at.x)*plane.forward.x+(p.y-plane.at.y)*plane.forward.y);
  const result=[];
  for(let i=0;i<points.length;i++){
    const a=points[i], b=points[(i+1)%points.length], da=distance(a), db=distance(b);
    if(da>=0) result.push(a);
    if((da<0)!==(db<0)){
      const t=da/(da-db);
      result.push({x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y)});
    }
  }
  return result;
}
