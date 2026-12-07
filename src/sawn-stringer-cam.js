import Drawing from './workshop-dxf.js';
import {relievedStockProfile} from './tread-cam.js';
import {compileLaminationJob, profileBounds, writeLaminationNc} from './lamination-cam.js';

const dot=(p,q)=>p.x*q.x+p.y*q.y+p.z*q.z;
const cross=(p,q)=>({x:p.y*q.z-p.z*q.y,y:p.z*q.x-p.x*q.z,z:p.x*q.y-p.y*q.x});
const along=(p,d,n)=>({x:p.x+d.x*n,y:p.y+d.y*n,z:p.z+d.z*n});
const subtract=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const unit=p=>{const n=Math.hypot(p.x,p.y,p.z);return {x:p.x/n,y:p.y/n,z:p.z/n};};
const fmt=n=>String(Number(n.toFixed(4)));
const xy=p=>'X'+fmt(p.x)+' Y'+fmt(p.y);

// Mount the vertical board flat, with its stair face uppermost. The mirrored
// board gets its own right-handed machining frame and the grain stays along X.
export function sawnStringerPart(beam){
  const survey=beam.sawnProfile;
  if(!survey?.outline?.length) throw new Error('Het zaagprofiel van de wang ontbreekt.');
  const xAxis=unit(beam.grainDirection),zAxis=unit(survey.normal),yAxis=cross(zAxis,xAxis);
  if(Math.abs(dot(zAxis,xAxis))>1e-6) throw new Error('De nerfrichting ligt buiten het opspanvlak.');
  const start=survey.outline[0];
  const raw=survey.outline.map(p=>({x:dot(subtract(p,start),xAxis),y:dot(subtract(p,start),yAxis)}));
  const b=profileBounds(raw);
  const origin=along(along(start,xAxis,b.minX),yAxis,b.minY);
  const project=p=>({x:dot(subtract(p,origin),xAxis),y:dot(subtract(p,origin),yAxis)});
  return {key:'sawnStringer',id:beam.id,role:survey.role,label:beam.name??'Gezaagde houten wang',quantity:1,
    thickness:beam.thickness, contour:survey.outline.map(project), frame:{origin,xAxis,yAxis,zAxis},
    ...(survey.aaHousings?{housings:survey.aaHousings.map(({id,partId,kind,depth,worldContour})=>
      ({id,partId,kind,depth,contour:worldContour.map(project)}))}:{}),
    ...(survey.fitFace?{fitFace:{point:project(survey.fitFace.point),inward:{
      x:dot(survey.fitFace.inward,xAxis),y:dot(survey.fitFace.inward,yAxis)}}}:{}),
    rebates:survey.rebates.map(r=>{
      const end=unit(r.towardEnd);
      return {depth:r.depthMm,contour:r.outline.map(project),shoulder:project(r.shoulderPoint),
        towardEnd:{x:dot(end,xAxis),y:dot(end,yAxis)}};
    })};
}

// A corner rebate opens through the end, top and bottom of the sawn plate.
// Traverse parallel to the vertical shoulder. Keep the tool exactly tangent
// to that shoulder; extend each pass into the waste above and below its strip.
function rebatePlan(rebate,job) {
  const {cam,stock,part}=job;
  const {shoulder,towardEnd,depth}=rebate;
  if(!(depth>0 && depth<part.thickness && depth<=cam.fluteLength)) throw new Error('Ongeldige sponningdiepte.');
  const d=towardEnd,v={x:-d.y,y:d.x},radius=cam.toolDiameter/2;
  const coordinates=rebate.contour.map(p=>{
    const x=p.x-shoulder.x,y=p.y-shoulder.y;
    return {u:x*d.x+y*d.y,v:x*v.x+y*v.y};
  });
  const width=Math.max(...coordinates.map(p=>p.u));
  if(!(width>0) || Math.abs(Math.hypot(d.x,d.y)-1)>.00001 ||
      Math.abs(Math.min(...coordinates.map(p=>p.u)))>.003) throw new Error('De sponning sluit niet aan op de schouderlijn.');
  const at=(s,t)=>({x:shoulder.x+s*d.x+t*v.x,y:shoulder.y+s*d.y+t*v.y});
  // Run the final pass on the nominal end plane. The subsequent through-cut
  // leaves a small outward compensation allowance, all of which must already
  // be rebated; stopping one radius short would leave a thin standing lip.
  const travel=Math.max(0,width-radius), intervals=Math.ceil(travel/radius);
  const path=[];
  for(let i=0;i<=intervals;i++){
    const s=radius+(intervals?travel*i/intervals:0);
    const heights=[];
    for(const [j,a] of coordinates.entries()){
      const b=coordinates[(j+1)%coordinates.length];
      if(a.u>=s-radius-.00001 && a.u<=s+radius+.00001) heights.push(a.v);
      for(const u of [s-radius,s+radius]) if((a.u<u)!==(b.u<u))
        heights.push(a.v+(b.v-a.v)*(u-a.u)/(b.u-a.u));
    }
    if(!heights.length) throw new Error('Lege freesstrook in de kopsponning.');
    const ends=[at(s,Math.min(...heights)-radius),at(s,Math.max(...heights)+radius)];
    path.push(...(i%2?ends.reverse():ends));
  }
  if(path.some(p=>p.x-radius<stock.minX || p.x+radius>stock.maxX || p.y-radius<stock.minY || p.y+radius>stock.maxY))
    throw new Error('Vergroot de opspanrand voor de uitloop van de sponningfrees.');
  const passes=Math.ceil(depth/cam.stepDown);
  return {...rebate,path,levels:Array.from({length:passes},(_,i)=>-depth*(i+1)/passes)};
}
// The generic profile stands slightly outside the stock so rounded G1 chords
// cannot nick it. A butt face must instead seat against the actual post or
// rebate floor. Intersect just that end of the closed tool-centre polygon
// with its tangent plane; erosion by the cutter disc then gives a flat end.
function finishMatingFace(path,{point,inward},radius){
  // Each posted XY rounds to four decimals. The maximum shift along any
  // unit normal is sqrt(2) * 0.00005 mm.
  const rounding=.0001;
  const distance=p=>(p.x-point.x)*inward.x+(p.y-point.y)*inward.y+radius-rounding;
  const ring=path.slice(0,-1), clipped=[];
  for(const [i,b] of ring.entries()){
    const a=ring[(i+ring.length-1)%ring.length], da=distance(a), db=distance(b);
    if((da<0 && db>0)||(da>0 && db<0)){
      const t=da/(da-db);
      clipped.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
    }
    if(db>=0)clipped.push(b);
  }
  if(clipped.length<3)throw new Error('De freesbaan voor het aansluitvlak heeft geen gesloten omtrek.');
  return [...clipped,clipped[0]];
}

// Face-up rectangular mortise. Traverse the cutter-compensated boundary,
// relieve its four sharp corners and clear the full floor with parallel passes.
function housingPlan(pocket,{part,cam,stock}){
  const [a,b,,d]=pocket.contour;
  const width=Math.hypot(b.x-a.x,b.y-a.y),height=Math.hypot(d.x-a.x,d.y-a.y);
  const radius=cam.toolDiameter/2;
  if(Math.min(width,height)<cam.toolDiameter || !(pocket.depth>0 && pocket.depth<=part.thickness+.001))
    throw new Error('Controleer de freesdiameter en diepte voor '+pocket.partId+'.');
  const u={x:(b.x-a.x)/width,y:(b.y-a.y)/width},v={x:(d.x-a.x)/height,y:(d.y-a.y)/height};
  const at=(x,y)=>({x:a.x+x*u.x+y*v.x,y:a.y+x*u.y+y*v.y});
  // Account for XY rounding in the posted G1 coordinates.
  const r=radius-.00015,corner=r/Math.sqrt(2);
  const path=[];
  for(const [x,y,s,t] of [[0,0,1,1],[width,0,-1,1],[width,height,-1,-1],[0,height,1,-1]]){
    path.push(at(x+s*r,y+t*r),at(x+s*corner,y+t*corner),at(x+s*r,y+t*r));
  }
  path.push(path[0]);
  const rows=Math.max(1,Math.ceil((height-2*r)/radius));
  for(let i=0;i<=rows;i++){
    const y=r+(height-2*r)*i/rows;
    path.push(...(i%2?[at(width-r,y),at(r,y)]:[at(r,y),at(width-r,y)]));
  }
  if(path.some(p=>p.x-radius<stock.minX || p.x+radius>stock.maxX || p.y-radius<stock.minY || p.y+radius>stock.maxY))
    throw new Error('Vergroot de opspanrand voor het wanghuis van '+pocket.partId+'.');
  const depth=pocket.depth>=part.thickness-.0001?part.thickness+cam.breakthrough:pocket.depth;
  const count=Math.ceil(depth/cam.stepDown);
  return {...pocket,path,levels:Array.from({length:count},(_,i)=>-depth*(i+1)/count)};
}

export function compileSawnStringerJob(beam,settings,metadata){
  const part=sawnStringerPart(beam);
  const maxCornerStockMm=.05;
  const tenoned=part.housings && part.role.startsWith('inner');
  const job=compileLaminationJob(part,settings,metadata,maxCornerStockMm,tenoned?relievedStockProfile:undefined);
  if(part.fitFace)job.path=finishMatingFace(job.path,part.fitFace,job.cam.toolDiameter/2);
  return {...job,maxCornerStockMm,rebates:part.rebates.map(r=>rebatePlan(r,job)),
    ...(part.housings?{housings:part.housings.map(p=>housingPlan(p,job))}:{})};
}
export function writeSawnStringerNc(job){
  const lines=['(Inside face up. G54 projected net profile minimum. Cut corner rebates before profiling.)'];
  for(const [i,r] of [...job.rebates,...(job.housings??[])].entries()){
    lines.push(r.partId?'(Housing '+r.partId.replace(/[^a-z0-9_.-]/gi,'_')+' depth '+fmt(r.depth)+' mm)':
      '(Rebate '+(i+1)+' depth '+fmt(r.depth)+' mm)');
    for(const depth of r.levels){
      lines.push('G0 '+xy(r.path[0]),'G1 Z'+fmt(depth)+' F'+fmt(job.cam.plungeFeed));
      for(const [k,p] of r.path.slice(1).entries()) lines.push('G1 '+xy(p)+(k===0?' F'+fmt(job.cam.cutFeed):''));
      lines.push('G0 Z'+fmt(job.cam.safeZ));
    }
  }
  lines.push('(Outside profile)');
  return writeLaminationNc(job,lines);
}
export function writeSawnStringerDxf(part){
  const drawing=new Drawing();
  drawing.setUnits('Millimeters');
  function loop(name,color,points){
    drawing.addLayer(name,color,'CONTINUOUS');drawing.setActiveLayer(name);
    drawing.drawPolyline(points.map(p=>[p.x,p.y]),true);
  }
  loop('OSS-WANG-EINDCONTOUR',7,part.contour);
  for(const [i,r] of part.rebates.entries()) loop('OSS-SPONNING-'+(i+1)+'-'+fmt(r.depth)+'mm',3,r.contour);
  for(const [i,p] of (part.housings??[]).entries())
    loop('OSS-HUIS-'+(i+1)+'-'+p.partId.replace(/[^a-z0-9_.-]/gi,'_')+'-'+fmt(p.depth)+'mm',5,p.contour);
  return drawing.toDxfString();
}
