import { ccw, integerPath, millimetres, combine, CT } from './clipper-paths.js';
import { planSurfacePoint, planSection, planHeight, uniqueStations } from './plan-laminated-stringer.js';
import { sightPocketMesh,stockSurfacePoint,splitSightTangencies } from './sight-lamination.js';
import { cutFullContourStock } from './full-contour-solid.js';
import { prism } from './components/solids.js';
import { profiledSightMouth } from './plan-nosing-mouth.js';
import { riserStock } from './timber-riser.js';

const eps=1e-6;
const up={x:0,y:0,z:1};
const ring=ps=>[ccw(integerPath(ps))];
const area=ps=>Math.abs(ps.reduce((n,p,i)=>{const q=ps[(i+1)%ps.length];return n+p.x*q.y-p.y*q.x;},0))/2;
const lastS=plan=>plan.stations.at(-1).s;
const limit=(x,lo,hi)=>Math.min(hi,Math.max(x,lo));
export function planHousingJob(beam) {
  return {id:beam.id,side:beam.side>0?'left':'right',flightIndex:beam.flightIndex,face:'inside',laminated:true,
    planCurved:true,planLamination:beam.planLamination,length:beam.length,width:beam.width,thickness:beam.thickness,
    outline:planSection(beam.planLamination),pockets:[],issues:[]};
}

function arc(plan,a,b,d) {
  // Interpolate the actual cheek and pocket-bottom chords at each saw edge.
  // An analytic circle at a newly inserted endpoint would project the tip
  // beyond the bottom of a zero-clearance housing.
  return [a,...plan.stations.map(r=>r.s).filter(s=>s>a+eps && s<b-eps),b].map(s=>stockSurfacePoint(plan,s,d));
}
function window(plan,a,b,d,c,e,f) {
  return [...arc(plan,a,b,d),...arc(plan,c,e,f).reverse()];
}
function mouth(plan,a,b,low,high,depth=0) {
  const path=arc(plan,a,b,depth);
  return [...path.map(p=>({...p,z:low})),...path.reverse().map(p=>({...p,z:high}))];
}
function skinContour(plan,contour) {
  return contour.flatMap((a,i)=>{
    const b=contour[(i+1)%contour.length];
    const x0=Math.min(a.x,b.x),x1=Math.max(a.x,b.x);
    const inside=plan.stations.filter(r=>r.s>x0+eps && r.s<x1-eps).map(r=>r.s);
    if(a.x>b.x)inside.reverse();
    return [a.x,...inside].map(s=>({...stockSurfacePoint(plan,s,0),
      z:Math.abs(b.x-a.x)<eps?a.y:a.y+(s-a.x)*(b.y-a.y)/(b.x-a.x)}));
  });
}

// The front/back saw planes of the board keep their direction through
// the cheek. Solve against each buried radius; a parallel shift of a
// winder head would change the bevel at both ends.
function atDepth(plan,cut,d) {
  let s=cut.s;
  for(let i=0;i<14;i++) {
    const p=planSurfacePoint(plan,s,d),q=planSurfacePoint(plan,s+.001,d);
    const v=(p.x-cut.point.x)*cut.normal.x+(p.y-cut.point.y)*cut.normal.y;
    if(Math.abs(v)<1e-9)break;
    const slope=((q.x-p.x)*cut.normal.x+(q.y-p.y)*cut.normal.y)/.001;
    if(slope<=.0001)return NaN;
    s-=v/slope;
  }
  return s;
}

// Required horizontal relief per millimetre behind the mouth of the
// reverse-mounted face ply. On a circle, intersecting a fixed saw plane
// gives |du/dd| = r_neutral/r * |n.radial| / |n.tangent|. Over one ply
// its maximum is attained at an endpoint or at a straight/arc tangency.
function requiredFlankSlope(plan,cut,thickness) {
  const e=plan.entryLengthMm,end=e+plan.faceRadiusMm*plan.angleRad;
  const distances=[0,thickness];
  for(const s of [e,end]) {
    const a=planSurfacePoint(plan,s),b=planSurfacePoint(plan,s,1);
    const num=(cut.point.x-a.x)*cut.normal.x+(cut.point.y-a.y)*cut.normal.y;
    const den=(b.x-a.x)*cut.normal.x+(b.y-a.y)*cut.normal.y;
    const d=num/den;
    if(d>0 && d<thickness)distances.push(d);
  }
  return Math.max(...distances.map(d=>{
    const s=atDepth(plan,cut,d),theta=limit((s-e)/plan.faceRadiusMm,0,plan.angleRad);
    const along=Math.abs(cut.normal.x*Math.cos(theta)+cut.normal.y*Math.sin(theta)*plan.hand);
    const radial=Math.abs(cut.normal.x*Math.sin(theta)-cut.normal.y*Math.cos(theta)*plan.hand);
    const sign=plan.sideRole==='inner'?-1:1;
    const scale=(plan.faceRadiusMm+sign*plan.layers[0].depthMm)/(plan.faceRadiusMm+sign*d);
    return radial/Math.max(1e-9,along)*(s>=e-eps && s<=end+eps?Math.max(scale,1):1);
  }));
}

function fittedHead(job,bounds,id,z0,z1,settings,full,riser,stair) {
  const plan=job.planLamination,total=lastS(plan);
  const issue=message=>{job.issues.push({level:'error',code:'plan-housing-fit',beamId:job.id,treadId:id,
    message:id+' · '+job.id+' · '+message});return null;};
  const {depth,clearance,endMargin}=settings;
  if(!(depth>0 && depth<plan.thicknessMm && clearance>=0 && endMargin>=0))
    return issue('De infrezing vraagt een geldige diepte binnen de wangdikte en een niet-negatieve speling en schoudermaat.');
  const travel=depth-Math.min(depth*.25,clearance/2);
  const fa=bounds.front.s,ba=bounds.back.s;
  // The terminal riser is immediately beyond the plumb head cut.
  if(fa>=total-eps || ba<=eps)return null;
  let a=limit(fa,0,total),b=limit(ba,0,total);
  let u=limit(atDepth(plan,bounds.front,travel),0,total),v=limit(atDepth(plan,bounds.back,travel),0,total);
  if(!full) {
    const pad=endMargin+Math.max(Math.abs(a-u),Math.abs(b-v));
    a+=pad;b-=pad;u=a;v=b;
  }
  if(!(b>a+eps && v>u+eps))return issue('Het kopse aansluitvlak is te kort. Verklein de schoudermaat of vergroot de verdrijving.');
  const s0=Math.min(a,u),s1=Math.max(b,v);
  // Slots are radial-sided envelopes of the entire head, including the
  // oblique end grain. A loose ply can therefore be cut at its *own*
  // neutral-axis stations and pressed to exactly the programmed window.
  const allow=clearance/2;
  const low=z0-allow,high=z1+allow;
  const layerCuts=[];
  let maxAdditionalPlayMm=0;
  for(const layer of plan.layers) {
    const fromDepthMm=layer.fromDepthMm;
    const toDepthMm=Math.min(depth,fromDepthMm+layer.thicknessMm);
    if(toDepthMm<=fromDepthMm+eps)break;
    // Match the mortise ends to the saw planes independently for each
    // ply. A vertical cutter can clear the extrema across that one ply.
    const cutsAt=d=>full?[bounds.front,bounds.back].map(p=>limit(atDepth(plan,p,Math.min(d,travel)),0,total)):[a,b];
    const front=cutsAt(fromDepthMm),rear=cutsAt(toDepthMm);
    const visible=layer.index===1;
    const left=Math.max(0,(visible?a:Math.min(front[0],rear[0]))-allow);
    const right=Math.min(total,(visible?b:Math.max(front[1],rear[1]))+allow);
    const contour=[{x:left,y:low},{x:right,y:low},{x:right,y:high},{x:left,y:high}];
    const extra=Math.max(Math.abs(front[0]-rear[0]),Math.abs(front[1]-rear[1]));
    maxAdditionalPlayMm=Math.max(extra,maxAdditionalPlayMm);
    const layerCut={index:layer.index,fromDepthMm,toDepthMm,contour,maxAdditionalPlayMm:extra};
    if(visible) {
      const flankSlopeRequired=full?Math.max(...[bounds.front,bounds.back].map(c=>requiredFlankSlope(plan,c,toDepthMm))):0;
      layerCut.visibleFinish={flankSlopeRequired,includedAngleDeg:90,targetDepthMm:toDepthMm,
        tipDiameterMm:0,maxBackReliefMm:toDepthMm};
    }
    layerCuts.push(layerCut);
  }
  const from=Math.min(...layerCuts.map(c=>c.contour[0].x)),to=Math.max(...layerCuts.map(c=>c.contour[1].x));
  const stations=uniqueStations([s0,s1,...plan.stations.map(r=>r.s).filter(s=>s>s0 && s<s1)]);
  // The clearance cut may break out at the floor, the crest or the plumb end.
  // Report missing core timber using the *contact* interval (the tip of
  // a skew end can project beyond the face at the first/last station).
  if(stations.some(s=>{const {top,bottom}=planHeight(plan,s);return z0<bottom-.1 || z1>top+.1;}))
    issue('De kop wordt niet helemaal door de wang omvat. Vergroot voorhout of wanghoogte.');
  const points=window(plan,a,b,0,u,v,travel);
  let sightHead=[{x:a,y:z0},{x:b,y:z0},{x:b,y:z1},{x:a,y:z1}];
  const profiled=!riser && ['round','bevel'].includes(stair?.noseProfile) && stair.noseSize>0 && stair.noseSize<z1-z0;
  if(profiled) {
    const profile=profiledSightMouth(plan,bounds.front,a,b,z0,z1,stair,allow);
    layerCuts[0].contour=splitSightTangencies(plan,profile.mouth);
    sightHead=profile.head;
  }
  const contactWorldContour=profiled?skinContour(plan,sightHead):mouth(plan,a,b,z0,z1);
  const contour=[{x:from,y:low},{x:to,y:low},{x:to,y:high},{x:from,y:high}];
  const pocketId=job.id+'__'+id;
  const pocket={id:pocketId,beamId:job.id,hostId:job.id,hostKind:'stringer',face:'inside',treadId:id,
    ...(riser?{riserId:id}:{}),deepStationStart:u,deepStationEnd:v,
    depth,tongueDepth:travel,fullContour:true,planCurved:true,openEdge:from===0 || to===total ||
      stations.some(s=>{const q=planHeight(plan,s);return q.top<high || q.bottom>low;}),
    contour,layerCuts,sightHead,maxAdditionalPlayMm,mouthAdditionalPlayMm:0,visibleSideClearanceMm:allow,
    worldContour:skinContour(plan,layerCuts[0].contour),contactWorldContour,tongueWorldContour:contactWorldContour,
    tipWorldContour:mouth(plan,u,v,z0,z1,travel)};
  job.pockets.push(pocket);
  // Extend the Boolean union just into the original board, to bridge the
  // integer-grid seam at a coincident curved shoulder. Clip the bridge at
  // the saw planes to preserve the exact nosing and back edge.
  const lead=.05;
  const left=full?limit(atDepth(plan,bounds.front,-lead),0,total):a;
  const right=full?limit(atDepth(plan,bounds.back,-lead),0,total):b;
  return {strip:window(plan,left,right,-lead,u,v,travel),tongue:{pocketId,beamId:job.id,side:job.side,depth:travel,
    fullContour:true,planCurved:true,points,contactWorldContour}};
}

export function finishPlanSightPockets(job) {
  if(!job.pockets.length)return;
  const cuts=job.pockets.map(p=>p.layerCuts[0].visibleFinish);
  const limitSlope=Math.max(...cuts.map(c=>c.flankSlopeRequired));
  const angle=[90,120].find(a=>Math.tan(a*Math.PI/360)>=limitSlope-1e-7);
  if(!angle || cuts.some(c=>c.targetDepthMm+eps<job.planLamination.layers[0].thicknessMm))
    job.issues.push({level:'error',code:'sight-tool-reach',beamId:job.id,message:!angle?
      job.id+' · De flank van de kop is steiler dan de vrije ruimte van een V-frees van 120°. Pas de verdrijving aan.':
      job.id+' · De V-punt moet de hele zichtlamel doorsteken. Verklein de lameldikte tot de huisdiepte.'});
  for(const p of job.pockets) {
    const face=p.layerCuts[0],finish=face.visibleFinish;
    finish.includedAngleDeg=angle??120;
    finish.maxBackReliefMm=finish.targetDepthMm*Math.tan(finish.includedAngleDeg*Math.PI/360);
    face.maxAdditionalPlayMm=finish.maxBackReliefMm;
    p.maxAdditionalPlayMm=Math.max(...p.layerCuts.map(c=>c.maxAdditionalPlayMm));
  }
}

function extend(part,planEnds,jobs,settings,z0,z1,full,riser,stair) {
  let polygon=ring(part.points),changed=false;
  const tongues=[];
  for(const end of planEnds??[]) {
    const job=jobs.find(j=>j.planLamination.sideRole===end.sideRole);
    if(!job)continue;
    const head=fittedHead(job,end,part.id,z0,z1,settings,full,riser,stair);
    if(!head)continue;
    // A partial tongue leaves the bare board shoulder on the timber cheek.
    // The finished cheek has extra pitch and trim stations inside the route
    // chords. Trim the shoulder to those actual faces before adding its lip.
    let shoulder=polygon;
    if(!full) {
      const rows=job.planLamination.stations;
      const cheek=[...rows.map(r=>r.face),...rows.toReversed().map(r=>r.back)];
      shoulder=combine(polygon,ring(cheek),CT.ctDifference);
    }
    const cut=combine(shoulder,ring(head.strip),CT.ctUnion);
    if(cut.length!==1) {
      job.issues.push({level:'error',code:'plan-head-contour',beamId:job.id,treadId:part.id,message:'De zaagcontour van '+part.id+' sluit niet doorlopend aan bij '+job.id+'.'});
      continue;
    }
    changed=true;polygon=cut;tongues.push(head.tongue);
  }
  const traced=(part.tongues??[]).filter(t=>!t.fullContour && !t.planCurved).flatMap(t=>t.points);
  let points=changed?millimetres(ccw(polygon[0])):part.points;
  if(changed && traced.length) {
    // Only these four traced vertices per conventional lip serve as
    // machine datums. Snapping other union points back onto an old
    // shoulder could collapse two individual vertices of a curved head.
    points=points.map(p=>traced.find(q=>Math.hypot(q.x-p.x,q.y-p.y)<.00001)??p);
    points=points.filter((p,i)=>Math.hypot(p.x-points.at(i-1).x,p.y-points.at(i-1).y)>eps);
  }
  return {points,tongues};
}

export function applyPlanTreadHousings(tread,originalTread,jobs,settings,stair) {
  if(settings.type==='none' || !jobs.length)return tread;
  const {points,tongues}=extend(tread,originalTread.planEnds,jobs,settings,tread.elevation-tread.thickness,
    tread.elevation,settings.type==='full-contour',false,stair);
  if(!tongues.length)return tread;
  const a=originalTread.frontEdge[0],n=originalTread.direction;
  const nose=points.filter(p=>Math.abs((p.x-a.x)*n.x+(p.y-a.y)*n.y)<.0001)
    .sort((p,q)=>(p.y-q.y)*n.x-(p.x-q.x)*n.y);
  const frontEdge=nose.length>=2?[nose[0],nose.at(-1)]:tread.frontEdge;
  const boardArea=area(points);
  return {...tread,points,frontEdge,fullContour:settings.type==='full-contour',area:boardArea,volume:boardArea*tread.thickness/1e9,
    svgPoints:points.map(p=>p.x+','+p.y).join(' '),tongues:[...(tread.tongues??[]),...tongues]};
}

export function applyPlanRiserEnds(geometry,jobs,settings,stair,parts) {
  if(!jobs.length)return parts;
  const seats=new Map(geometry.treads.map(t=>[t.id+'-SB',t.riserSeat]));
  seats.set(stair.mark+'-V1-UIT-SB',geometry.treads.at(-1)?.exitRiserSeat);
  return parts.map(part=>{
    const ends=seats.get(part.id)?.planEnds;
    if(!ends?.length || !part.planPoints)return part;
    const bottom=part.riserFrame.origin.z,top=bottom+part.heightMm;
    const housedTop=stair.riserJoint==='full-contour' && part.id!==stair.mark+'-V1-UIT-SB';
    const groove=Number(stair.riserGrooveDepth??8),clearance=settings.clearance;
    const h=top+(housedTop?groove-Math.min(groove*.25,clearance/2):0);
    const {points,tongues}=extend({...part,points:part.planPoints},ends,jobs,settings,bottom,h,true,true);
    if(!tongues.length)return part;
    return {...part,...riserStock(points,part.direction,part.heightMm,part.thicknessMm,bottom),
      ...(stair.riserJoint==='rear-butt'?{buttContactPlan:part.planPoints}:{}),
      planTongues:tongues,faces:prism(points,bottom,top),volumeM3:area(points)*part.heightMm/1e9};
  });
}

// Each radial slot is a vertical extrusion of a short curved plan sector.
// Cut the union of sectors once: tread and riser pockets share real timber.
export function buildPlanFinishedSolid(beam,pockets) {
  const plan=beam.planLamination;
  const edges=pockets.flatMap(p=>p.layerCuts.flatMap(c=>[c.contour[0].x,c.contour[1].x]));
  const grid=uniqueStations([...plan.stations.map(r=>r.s),...edges]);
  function path(a,b,d) {
    if(a>b)return path(b,a,d).reverse();
    return [a,...grid.filter(s=>s>a+eps && s<b-eps),b].map(s=>stockSurfacePoint(plan,s,d));
  }
  const cuts=pockets.flatMap(p=>{
    const faceCut={mesh:sightPocketMesh(plan,p.layerCuts[0])};
    if(p.layerCuts.length===1)return [faceCut];
    const layers=p.layerCuts.slice(1).map((c,i)=>({left:c.contour[0].x<=eps?-.2:c.contour[0].x,
      right:c.contour[1].x>=lastS(plan)-eps?lastS(plan)+.2:c.contour[1].x,
      // Lead into the adjacent V cut to remove coplanar cutter faces.
      d:c.fromDepthMm-(i===0?.02:0),end:c.toDepthMm}));
    const front=layers[0],back=layers.at(-1);
    // Outline the complete stepped cutter in plan. Separate Boolean cuts
    // per ply can leave zero-thickness seams at the shared cylindrical face.
    function flank(side) {
      return layers.flatMap((row,i)=>i+1<layers.length?path(row[side],layers[i+1][side],row.end):[stockSurfacePoint(plan,row[side],row.end)]);
    }
    const footprint=[...path(front.left,front.right,front.d),...flank('right'),...path(back.right,back.left,back.end),
      ...flank('left').reverse()];
    const outline=footprint.filter((v,i)=>Math.hypot(v.x-footprint.at(i-1).x,v.y-footprint.at(i-1).y)>eps);
    const low=p.contour[0].y,depth=p.contour[2].y-low;
    return [faceCut,{inward:up,pocket:{depth,worldContour:outline.map(v=>({...v,z:low}))}}];
  });
  if(plan.hand>0)return cutFullContourStock(beam,cuts);
  // Use the same local shop setup for either hand. A reflection after the
  // cut preserves every mesh vertex and cutter interface, including small
  // uncut shoulders that Float32 simplification otherwise treats differently.
  const reflect=p=>({...p,y:-p.y});
  const canonical={...beam,meshFaces:beam.meshFaces.map(f=>f.map(reflect).reverse())};
  const prepared=cuts.map(({inward,pocket,mesh})=>mesh?
    {mesh:{vertices:mesh.vertices.map(reflect),triangles:mesh.triangles.map(t=>t.toReversed())}}:
    {inward,pocket:{...pocket,worldContour:pocket.worldContour.map(reflect)}});
  const solid=cutFullContourStock(canonical,prepared);
  const coordinates=solid.coordinates.map(([x,y,z])=>[x,-y,z]);
  const triangles=solid.triangles.map(t=>t.toReversed());
  const vertices=coordinates.map(([x,y,z])=>({x,y,z}));
  return {...solid,coordinates,triangles,faces:triangles.map(f=>f.map(i=>vertices[i-1]))};
}
