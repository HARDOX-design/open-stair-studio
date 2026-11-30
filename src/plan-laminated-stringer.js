import { signedMeshVolume } from './components/solids.js';
import { planLayerFixture } from './plan-layer-fixture.js';
import { ccw, integerPath, millimetres, offset } from './clipper-paths.js';

const eps=1e-7;
export const planChordTolerance=.035; // maximum chord error in the outermost timber surface (mm)
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
export const uniqueStations=values=>values.sort((a,b)=>a-b).filter((v,i,a)=>!i || v-a[i-1]>eps);
const mix=(a,b,t)=>a+(b-a)*t;

export function planSideSelected(stair,index) {
  return ['quarter_winder','half_winder'].includes(stair.type) &&
    (stair.winderCurveSide==='both' || stair.winderCurveSide===(index===0?'inner':'outer'));
}

// s is horizontal chainage along the tread-facing cheek. Every sheet,
// pocket and lamella shares these radial or straight transverse sections.
export function planSurfacePoint(plan,s,depth=0) {
  const {entryLengthMm:E,faceRadiusMm:R,angleRad:A,center,hand}=plan;
  const radius=R+(plan.sideRole==='inner'?-depth:depth);
  const angle=clamp((s-E)/R,0,A),tail=s-E-angle*R;
  return {x:center.x+radius*Math.sin(angle)+tail*Math.cos(angle),
    y:center.y+hand*(-radius*Math.cos(angle)+tail*Math.sin(angle))};
}

export function planDevelopedStation(plan,s,depth) {
  const angle=clamp((s-plan.entryLengthMm)/plan.faceRadiusMm,0,plan.angleRad);
  return s+(plan.sideRole==='inner'?-depth:depth)*angle;
}

export function planHeight(plan,s) {
  const rows=plan.stations;
  let lo=0,hi=rows.length-1;
  while(hi>lo+1) {const mid=(lo+hi)>>1;if(rows[mid].s<s)lo=mid;else hi=mid;}
  const a=rows[lo],b=rows[hi],t=clamp((s-a.s)/(b.s-a.s),0,1);
  return {top:mix(a.top,b.top,t),bottom:mix(a.bottom,b.bottom,t)};
}

export function planSection(plan,depth=0) {
  const points=plan.stations.map(row=>({x:planDevelopedStation(plan,row.s,depth),y:row.top}));
  return points.concat(plan.stations.toReversed().map(row=>({x:planDevelopedStation(plan,row.s,depth),y:row.bottom})));
}

// Generate one closed swept member. At a change in pitch the ends of
// adjacent strips share their complete radial cross section. A centred
// diagonal fan on twisted top/bottom patches preserves mirror symmetry.
export function planBeam(stair,index,route,rise,radius,stations,hits,start,end) {
  const thickness=stair.stringerThickness;
  const sideRole=index===0?'inner':'outer',hand=stair.turnDirection==='right'?-1:1;
  const side=(index===0?1:-1)*hand;
  const foot=Number(stair.stringerFootExtension)||0;
  const entryLengthMm=route.start-start+foot;
  const exitLengthMm=end-route.end;
  const backRadiusMm=radius+(index===0?-thickness:thickness);
  const plan={sideRole,hand,faceRadiusMm:radius,backRadiusMm,innerRadiusMm:Math.min(radius,backRadiusMm),
    outerRadiusMm:Math.max(radius,backRadiusMm),angleRad:route.angle,
    center:{x:route.start,y:hand*route.radius},entryLengthMm,exitLengthMm,thicknessMm:thickness};
  const toS=v=>entryLengthMm+Math.min(0,v-route.start)+Math.max(0,v-route.end)+
    clamp((v-route.start)/route.radius,0,route.angle)*radius;
  const marks=hits.map(toS),length=toS(end);
  const upstand=Number(stair.stringerUpstand)||0,depth=stair.stringerDepth;
  function pitched(s) {
    let i=0;while(i<marks.length-2 && marks[i+1]<s)i++;
    return (i+1+(s-marks[i])/(marks[i+1]-marks[i]))*rise+upstand;
  }
  // A 280 mm plank is measured across its grain, perpendicular to its
  // pitch in development. A constant *vertical* subtraction would leave
  // the steep inside cheek too shallow around the winder risers. Offset
  // the complete piecewise top profile, then saw the plumb ends and foot.
  const xa=-2*depth,xb=length+2*depth,ceiling=pitched(xb)+2*depth;
  const pitchLine=uniqueStations([xa,...marks,xb]).map(x=>({x,y:pitched(x)}));
  const stockBoundary=millimetres(offset([ccw(integerPath([...pitchLine,{x:xb,y:ceiling},{x:xa,y:ceiling}]))],depth)[0]);
  const lower=s=>{
    let z=Infinity;
    for(const [i,a] of stockBoundary.entries()) {
      const b=stockBoundary[(i+1)%stockBoundary.length],dx=b.x-a.x;
      if(Math.abs(dx)>eps && s>=Math.min(a.x,b.x)-eps && s<=Math.max(a.x,b.x)+eps)
        z=Math.min(z,mix(a.y,b.y,clamp((s-a.x)/dx,0,1)));
    }
    return z;
  };
  const raw=uniqueStations([0,length,...marks,...stations.map(toS),...stockBoundary.map(p=>p.x)].filter(s=>s>=0 && s<=length));
  const knots=[...raw],flush=stair.stringerTopFinish==='floor-flush';
  for(let i=1;i<raw.length;i++) {
    const a=raw[i-1],b=raw[i],za=pitched(a),zb=pitched(b);
    const left=lower(a),right=lower(b);
    if(left<0 && right>0)knots.push(mix(a,b,-left/(right-left)));
    if(flush && za<stair.floorHeight && zb>stair.floorHeight)knots.push(mix(a,b,(stair.floorHeight-za)/(zb-za)));
  }
  plan.stations=uniqueStations(knots).map(s=>({s,top:Math.min(flush?stair.floorHeight:Infinity,pitched(s)),
    bottom:Math.max(0,lower(s)),face:planSurfacePoint(plan,s),back:planSurfacePoint(plan,s,thickness)}));
  const {stations:rows}=plan;
  const vertices=[],faces=[];
  const vertex=(p,z)=>{vertices.push({...p,z});return vertices.length-1;};
  const rings=rows.map(r=>[vertex(r.face,r.top),vertex(r.back,r.top),vertex(r.back,r.bottom),vertex(r.face,r.bottom)]);
  faces.push(rings[0],rings.at(-1).toReversed());
  for(let i=1;i<rings.length;i++) {
    const a=rings[i-1],b=rings[i];
    for(let j=0;j<4;j++) {
      const k=(j+1)%4,quad=[a[j],b[j],b[k],a[k]];
      // Ruled vertical sides are planar. The sloping circular top and
      // underside have the same twist on either hand.
      if(j%2===1 || Math.abs(vertices[a[j]].z-vertices[b[j]].z)<eps)faces.push(quad);
      else {const [v,w,x,y]=quad;faces.push([v,w,x],[v,x,y]);}
    }
  }
  if(signedMeshVolume(vertices,faces)<0)for(const f of faces)f.reverse();
  const volume=signedMeshVolume(vertices,faces)/1e9;
  const points=[...rows.map(r=>r.face),...rows.toReversed().map(r=>r.back)];
  plan.sagittaMm=rows.slice(1).reduce((max,r,i)=>{
    const a=s=>clamp((s-entryLengthMm)/radius,0,route.angle);
    return Math.max(max,plan.outerRadiusMm*(1-Math.cos((a(r.s)-a(rows[i].s))/2)));
  },0);
  const topEdge=[rows[0],rows.at(-1)].map(r=>({...planSurfacePoint(plan,r.s,thickness/2),z:r.top}));
  return {id:stair.mark+'-WG-'+(side>0?'L':'R')+'-GL',name:'Gelamineerde '+(index===0?'binnenwang':'buitenwang'),
    side,flightIndex:0,length,width:depth,thickness,planLamination:plan,topEdge,
    ...planLayerStock(plan,stair.landingLamellaThickness,stair.landingLamellaTrim??30),
    vertices,faces,meshFaces:faces.map(f=>f.map(i=>vertices[i])),points,svgPoints:points.map(p=>p.x+','+p.y).join(' '),
    volume,endTreatment:{foot:{extensionMm:foot,bearingLengthMm:rows.filter(r=>r.bottom<=eps).at(-1)?.s??0,
      frontHeightMm:rows[0].top},head:{finish:stair.stringerTopFinish??'plumb',levelMm:rows.at(-1).top,
      flatLengthMm:flush?length-(rows.find(r=>r.top>=stair.floorHeight-eps)?.s??length):0}}};
}

function planLayerStock(plan,maximumThickness,trimMm,sightThickness=null) {
  const thickness=plan.thicknessMm,length=plan.stations.at(-1).s;
  const remaining=thickness-(sightThickness??0);
  const backCount=Math.ceil(remaining/maximumThickness);
  const layerThicknessMm=remaining/backCount,trim=Number(trimMm);
  const layerCount=backCount+(sightThickness===null?0:1);
  plan.layerCount=layerCount;plan.layerThicknessMm=layerThicknessMm;
  plan.layers=Array.from({length:layerCount},(_,i)=>{
    const fromDepthMm=i===0?0:sightThickness===null?i*layerThicknessMm:sightThickness+(i-1)*layerThicknessMm;
    const thicknessMm=i===0?(sightThickness??layerThicknessMm):layerThicknessMm;
    const d=fromDepthMm+thicknessMm/2,section=planSection(plan,d);
    const lengthMm=planDevelopedStation(plan,length,d);
    const fixture=planLayerFixture(plan,section);
    const stockWidthMm=Math.ceil(fixture.widthMm);
    return {index:i+1,radiusMm:plan.faceRadiusMm+(plan.sideRole==='inner'?-d:d),fromDepthMm,thicknessMm,depthMm:d,lengthMm,
      stockLengthMm:Math.ceil(fixture.lengthMm+2*trim),stockWidthMm,section};
  });
  return {stockLength:Math.max(...plan.layers.map(l=>l.stockLengthMm)),stockWidth:Math.max(...plan.layers.map(l=>l.stockWidthMm)),
    blankVolume:plan.layers.reduce((sum,l)=>sum+l.stockWidthMm*l.stockLengthMm*l.thicknessMm/1e9,0)};
}

// The back-face V pass must reach the front of the complete first ply.
// For a shallow mortise, retain normal stock thickness on the back plies.
export function fitPlanLamellaDepth(beam,stair,housingDepth) {
  if(!beam.planLamination || !(housingDepth>0) || beam.planLamination.layerThicknessMm<=housingDepth+eps) return beam;
  const plan={...beam.planLamination};
  return {...beam,planLamination:plan,...planLayerStock(plan,stair.landingLamellaThickness,stair.landingLamellaTrim??30,housingDepth)};
}
