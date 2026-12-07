import {handedTread} from './tread-contours.js';
import {goingBandWidth} from './going-band.js';

export let supplierLayout;
export function registerSupplierLayoutCore(build) {
  supplierLayout=build&&((v)=>{
    const model=build(v);
    for(const t of model.treads??[])t.svgPoints=t.points.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ');
    return model;
  });
}

export function supplierTread(v) {
  const part=referenceTread(v);
  part.svgPoints=part.points.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ');
  return part;
}

function referenceTread(v) {
  const {step,normal,rearNormal,start,end}=v;
  const reflect=p=>({x:p.x,y:v.right?-p.y:p.y});
  const stock=handedTread(v.profile,v.right);
  const part={id:v.mark+'-TD-'+String(step).padStart(2,'0'),flightIndex:0,step,level:step,
    ...stock,elevation:v.rise*step,thickness:v.thickness,volume:stock.area*v.thickness/1e9,
    center:reflect({x:(start.x+end.x)/2,y:(start.y+end.y)/2}),direction:reflect(normal),
    frontEdge:v.edge.map(reflect),isWinder:Math.abs(normal.x*rearNormal.y-normal.y*rearNormal.x)>(v.aa ? .001 : 1e-5),
    depthAtWalkline:v.depth,goingAtWalkline:v.going,narrowDepth:v.narrow,
    eligibleAt170Mm:goingBandWidth(v.opening,normal,v.goingContour,170)};
  for(const key of ['riserSeat','exitRiserSeat','windingDistribution'])if(v[key])part[key]=v[key];
  return part;
}
