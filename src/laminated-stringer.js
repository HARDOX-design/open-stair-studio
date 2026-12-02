// Elevation of a vertically laminated cheek. X is horizontal distance from
// the plumb foot, Y is height above the project floor, in millimetres.
const eps=1e-7;
const chordTolerance=.04;
const area=path=>Math.abs(path.reduce((s,p,i)=>{
  const q=path[(i+1)%path.length];return s+p.x*q.y-p.y*q.x;
},0))/2;

export function usesLaminatedSide(stair,side) {
  return stair.landingCurveSide==='both' || stair.landingCurveSide===(side>0?'left':'right');
}

// Clip the concave face at the finished floor, keeping the actual horizontal
// bearing and the plumb front cut in the same perimeter as the bend.
function trimFoot(path) {
  const result=[];
  for(const [i,a] of path.entries()) {
    const b=path[(i+1)%path.length];
    if(a.y>=-eps) result.push(a);
    if((a.y < -eps && b.y > eps)||(a.y > eps && b.y < -eps)) {
      const t=-a.y/(b.y-a.y);
      result.push({x:a.x+t*(b.x-a.x),y:0});
    }
  }
  return result;
}

export function laminatedBeam(beam,stair) {
  const invalid=message=>({...beam,laminationError:message});
  const start=beam.vertices[0],end=beam.vertices[1],outside=beam.vertices[3];
  const endX=Math.hypot(end.x-start.x,end.y-start.y);
  const innerRadiusMm=Number(stair.landingCurveRadius),flatLengthMm=Number(stair.landingCurveTail);
  const maxPly=Number(stair.landingLamellaThickness),depthMm=beam.width;
  if(![innerRadiusMm,flatLengthMm,maxPly,endX].every(Number.isFinite) ||
      innerRadiusMm<=0 || flatLengthMm<0 || maxPly<1 || maxPly>depthMm)
    return invalid('Controleer binnenstraal, horizontale uitloop en lameldikte.');
  const outerRadiusMm=innerRadiusMm+depthMm;
  const center={x:endX-flatLengthMm,y:end.z-outerRadiusMm};
  // Tangent from the original upper foot vertex to the outer circle. Both
  // original end stations and their elevations are fixed design datums.
  const dy=center.y-start.z, distance=Math.hypot(center.x,dy);
  if(center.x<=0 || distance<=outerRadiusMm+eps)
    return invalid('Binnenstraal en horizontale uitloop laten geen rechte aanloop naar deze boog toe. Verklein de straal of de uitloop.');
  const angleRad=Math.atan2(dy,center.x)+Math.asin(outerRadiusMm/distance);
  const cos=Math.cos(angleRad),sin=Math.sin(angleRad),grade=Math.tan(angleRad);
  const straightTangentX=center.x-outerRadiusMm*sin;
  if(straightTangentX<=eps || !(angleRad>eps && angleRad<Math.PI/2-eps))
    return invalid('De raaklijn begint buiten de wangvoet. Verklein de binnenstraal of de horizontale uitloop.');
  const count=Math.max(2,Math.ceil(angleRad/(2*Math.acos(1-chordTolerance/outerRadiusMm))));
  function path(radius) {
    const arc=Array.from({length:count+1},(_,i)=>{
      const a=angleRad*(1-i/count);
      return {x:center.x-radius*Math.sin(a),y:center.y+radius*Math.cos(a)};
    });
    if(flatLengthMm>eps) arc.push({x:endX,y:center.y+radius});
    return [{x:0,y:arc[0].y-(center.x-radius*sin)*grade},...arc];
  }
  const outerPath=path(outerRadiusMm),innerPath=path(innerRadiusMm);
  const section=trimFoot([...outerPath,...innerPath.toReversed()]);
  const floorXs=section.filter(p=>Math.abs(p.y)<eps).map(p=>p.x);
  if(floorXs.length<2 || end.z-depthMm<=0)
    return invalid('De gelamineerde boom heeft geen vlakke zool op de vloer. Vergroot de wanghoogte of wijzig de voetuitloop.');
  const layerCount=Math.ceil(depthMm/maxPly),layerThicknessMm=depthMm/layerCount;
  const trim=Number(stair.landingLamellaTrim??30);
  const layers=Array.from({length:layerCount},(_,i)=>{
    const radiusMm=innerRadiusMm+(i+.5)*layerThicknessMm;
    const lengthMm=(center.x-radiusMm*sin)/cos+radiusMm*angleRad+flatLengthMm;
    const blankLengthMm=lengthMm+.5*layerThicknessMm*grade;
    return {index:i+1,radiusMm,lengthMm,blankLengthMm,stockLengthMm:Math.ceil(blankLengthMm+2*trim)};
  });
  const direction={x:(end.x-start.x)/endX,y:(end.y-start.y)/endX};
  const world=(p,edge)=>({x:edge.x+p.x*direction.x,y:edge.y+p.x*direction.y,z:p.y});
  const mid={x:(start.x+outside.x)/2,y:(start.y+outside.y)/2};
  // Preserve the first four plan corners for existing tread/riser frame
  // projections. The resolved contour is one closed face on each side.
  const vertices=[start,end,beam.vertices[2],outside];
  function index(p,edge,outer) {
    if(p===outerPath[0])return outer?3:0;
    if(p===outerPath.at(-1))return outer?2:1;
    vertices.push(world(p,edge));return vertices.length-1;
  }
  const inner=section.map(p=>index(p,start,false)),outer=section.map(p=>index(p,outside,true));
  const polygons=[inner.toReversed(),outer,...inner.map((a,i)=>{
    const j=(i+1)%inner.length;return [a,inner[j],outer[j],outer[i]];
  })];
  const faces=beam.side>0?polygons:polygons.map(p=>p.toReversed());
  const volume=area(section)*beam.thickness/1e9;
  const blankVolume=layers.reduce((v,layer)=>v+layer.stockLengthMm*layerThicknessMm*beam.thickness,0)/1e9;
  const xAxis=beam.frame.axis;
  const inclX=Math.hypot(xAxis.x,xAxis.y);
  const extent=values=>Math.max(...values)-Math.min(...values);
  const stockLength=extent(section.map(p=>p.x*inclX+p.y*xAxis.z));
  const stockWidth=extent(section.map(p=>p.y*inclX-p.x*xAxis.z));
  return {...beam,name:'Gelamineerde bordesboom '+(beam.side>0?'links':'rechts'),
    vertices,faces,meshFaces:faces.map(f=>f.map(i=>vertices[i])),housingOutline:inner,
    grainDirection:xAxis,stockLength,stockWidth,volume,blankVolume,
    endTreatment:{...beam.endTreatment,foot:{...beam.endTreatment.foot,bearingLengthMm:extent(floorXs)}},
    lamination:{innerRadiusMm,outerRadiusMm,depthMm,thicknessMm:beam.thickness,angleRad,flatLengthMm,
      layerCount,layerThicknessMm,start:{x:0,y:start.z},center,endX,straightTangentX,feetLevelMm:0,
      sagittaMm:outerRadiusMm*(1-Math.cos(angleRad/(2*count))),layers,innerPath,outerPath,section},
    upperLaminationEdge:outerPath.map(p=>world(p,mid))};
}

export function heightOnLamination(path,x) {
  const i=path.findIndex(p=>p.x>=x);
  if(i<0) return path.at(-1).y;
  if(!i) return path[0].y;
  const a=path[i-1],b=path[i];
  return a.y+(x-a.x)*(b.y-a.y)/(b.x-a.x);
}

// Scribe the underside of a vertical post to the same facets as the member
// that receives it. Include each crossed station in the lower side edges, so
// a square or turned post has a closed solid with actual face contact.
export function scribeLaminationFoot(faces,surface) {
  const cap=faces[0],corners=new Set(cap);
  const axis=surface.axis??'x',other=axis==='x'?'y':'x';
  const lo=Math.min(...cap.map(p=>p[axis])),hi=Math.max(...cap.map(p=>p[axis]));
  const breaks=surface.path.map(p=>p.x+surface.zero).filter(x=>x>lo+eps && x<hi-eps);
  const onTop=p=>({...p,z:heightOnLamination(surface.path,p[axis]-surface.zero)});
  const interpolate=(a,b,x)=>({[axis]:x,[other]:a[other]+(b[other]-a[other])*(x-a[axis])/(b[axis]-a[axis])});
  function split(polygon,x,below) {
    const loop=[];
    for(const [i,a] of polygon.entries()) {
      const b=polygon[(i+1)%polygon.length],u=a[axis]-x,v=b[axis]-x;
      if(below?u<=eps:u>=-eps) loop.push(a);
      if((u>eps&&v< -eps)||(u< -eps&&v>eps)) loop.push(interpolate(a,b,x));
    }
    return loop;
  }
  let remainder=cap;
  const foot=[];
  for(const x of breaks) {
    const slab=split(remainder,x,true);
    if(slab.length>=3)foot.push(...postCapFaces(slab.map(onTop)));
    remainder=split(remainder,x,false);
  }
  if(remainder.length>=3)foot.push(...postCapFaces(remainder.map(onTop)));
  foot.push(...postCapFaces(faces[1]));
  for(const face of faces.slice(2)) foot.push(face.flatMap((a,i)=>{
    if(!corners.has(a)) return [a];
    const b=face[(i+1)%face.length];
    if(!corners.has(b)) return [onTop(a)];
    const cuts=breaks.filter(x=>x>Math.min(a[axis],b[axis])+eps && x<Math.max(a[axis],b[axis])-eps);
    if(a[axis]>b[axis])cuts.reverse();
    return [onTop(a),...cuts.map(x=>onTop(interpolate(a,b,x)))];
  }));
  return foot;
}

// Square turning blanks retain intermediate vertices along each arris.
// A fan keeps those edges explicit when IFC rounds rotated cap coordinates.
export function postCapFaces(face) {
  const mid={x:0,y:0,z:0};
  for(const p of face) for(const key of ['x','y','z'])mid[key]+=p[key]/face.length;
  return face.map((p,i)=>[mid,p,face[(i+1)%face.length]]);
}

// On the arrival flight, station is always +X. Test the physical tread and
// riser edges, also where the faceted inner or outer curve changes slope.
// Clip at the two plumb cuts: the terminal riser can legitimately end there.
export function unsupportedLaminationPart(beam,geometry,riserParts,mark) {
  const {endX,innerPath,outerPath}=beam.lamination, zero=beam.vertices[0].x;
  const knots=[...innerPath,...outerPath].map(p=>p.x);
  function outsideEdge(a,b) {
    const u=a.x-zero,v=b.x-zero;
    const inside=x=>x>=-eps && x<=endX+eps;
    const beyond=(x,z)=>z < Math.max(0,heightOnLamination(innerPath,x))-.01 || z>heightOnLamination(outerPath,x)+.01;
    if(inside(u) && beyond(u,a.z)) return true;
    if(Math.abs(v-u)<eps) return false;
    return knots.some(x=>x>Math.min(u,v) && x<Math.max(u,v) && beyond(x,a.z+(b.z-a.z)*(x-u)/(v-u)));
  }
  const incoming=geometry.treads.filter(t=>t.flightIndex===0);
  for(const t of incoming) {
    const lo=Math.min(...t.points.map(p=>p.x)),hi=Math.max(...t.points.map(p=>p.x));
    const section=[{x:lo,z:t.elevation},{x:hi,z:t.elevation},{x:hi,z:t.elevation-t.thickness},{x:lo,z:t.elevation-t.thickness}];
    if(section.some((p,i)=>outsideEdge(p,section[(i+1)%4]))) return t.id;
  }
  const ids=new Set(incoming.map(t=>t.id+'-SB'));
  ids.add(mark+'-V1-UIT-SB');
  return riserParts.find(p=>ids.has(p.id) && p.faces.some(face=>face.some((v,i)=>outsideEdge(v,face[(i+1)%face.length]))))?.id;
}
