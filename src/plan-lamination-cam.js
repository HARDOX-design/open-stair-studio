import { hasPocketCamCore, pocketCam } from './pocket-core.js';
import { machiningProgram, variableDepthProgram } from './machining-program.js';
import Drawing from './workshop-dxf.js';
import { profileBounds, compileLaminationJob } from './lamination-cam.js';
import { cncIdentifier } from './housing-cam.js';
import { planFullPocket } from './full-contour-cam.js';
import { planDevelopedStation, planHeight, planSurfacePoint } from './plan-laminated-stringer.js';
import { planLayerFixture } from './plan-layer-fixture.js';

const f=n=>String(Number(n.toFixed(4)));
const xy=p=>'X'+f(p.x)+' Y'+f(p.y);
const unique=values=>Array.from(new Set(values)).sort((a,b)=>a-b);
const pad=n=>String(n).padStart(2,'0');
function setting(value,min,max,label) {
  if(!Number.isFinite(value)||value<min||value>max) throw new Error(label+' moet tussen '+min+' en '+max+' mm liggen.');
  return value;
}

function ribsFor(beam,plate,back,trim) {
  const curve=beam.planLamination,E=curve.entryLengthMm,R=curve.faceRadiusMm,A=curve.angleRad;
  if(back>=curve.innerRadiusMm) throw new Error('De malrug moet smaller zijn dan de binnenstraal van '+f(curve.innerRadiusMm)+' mm.');
  const first=-trim,last=curve.stations.at(-1).s+trim;
  // Short sections mount at different Z levels on a stepped support.
  // Include the tangent stations so no chord spans a straight/arc joint.
  const breaks=unique([first,E,E+R*A,last]);
  const ribs=[];
  for(let k=1;k<breaks.length;k++) {
    const span=breaks[k]-breaks[k-1];
    if(span<1e-6) continue;
    const arc=breaks[k-1]===E && breaks[k]===E+R*A;
    const maxRadius=curve.outerRadiusMm+back;
    const bays=Math.max(1,Math.ceil(span*(arc?maxRadius/R:1)/320));
    for(let j=0;j<bays;j++) {
      const low=breaks[k-1]+span*j/bays,high=breaks[k-1]+span*(j+1)/bays;
      const intermediate=curve.stations.filter(row=>row.s>low&&row.s<high);
      const vertical=[planHeight(curve,low),...intermediate,planHeight(curve,high)];
      const z0=Math.floor(Math.min(...vertical.map(row=>row.bottom))/plate)*plate;
      const z1=Math.ceil(Math.max(...vertical.map(row=>row.top))/plate)*plate;
      const quantity=Math.max(1,Math.round((z1-z0)/plate));
      const count=arc?Math.max(1,Math.ceil((high-low)/R/(2*Math.acos(1-.012/maxRadius)))):1;
      const stations=Array.from({length:count+1},(_,i)=>low+(high-low)*i/count);
      const bay=ribs.length/2+1;
      for(const inner of [true,false]) {
        const faceDepth=(curve.sideRole==='inner')===inner ? curve.thicknessMm : 0;
        const reliefDepth=faceDepth+(faceDepth===0?-back:back);
        const face=stations.map(s=>planSurfacePoint(curve,s,faceDepth));
        const outline=[...face,...stations.toReversed().map(s=>planSurfacePoint(curve,s,reliefDepth))];
        const bounds=profileBounds(outline);
        const place=p=>({x:p.x-bounds.minX,y:p.y-bounds.minY});
        const label=inner?'Binnenmal':'Tegenmal';
        ribs.push({key:'rib',bay,id:beam.id+'-'+(inner?'M':'T')+pad(bay),beamId:beam.id,label,hand:curve.hand,
          start:low,end:high,z0,z1:z0+quantity*plate,quantity,thickness:plate,contour:outline.map(place),
          pressureFace:face.map(place),assemblyOutline:outline,assemblyOrigin:{x:bounds.minX,y:bounds.minY},pockets:[]});
      }
    }
  }
  return ribs;
}

function layerPart(beam,layer,housing) {
  const curve=beam.planLamination;
  const thickness=layer.thicknessMm,fromDepth=layer.fromDepthMm;
  const mount=planLayerFixture(curve,layer.section);
  const id=beam.id+'-L'+pad(layer.index);
  const all=housing?.pockets??[];
  const reverse=layer.index===1 && all.length>0;
  const fixture=p=>{
    const q=mount.toLocal(p);
    return reverse?{x:q.x,y:mount.widthMm-q.y}:q;
  };
  const place=p=>fixture({x:planDevelopedStation(curve,p.x,layer.depthMm),y:p.y});
  const pockets=[];
  for(const source of all) {
    if(!source.planCurved || !Number.isFinite(source.depth) || source.depth<=0 || source.depth>=curve.thicknessMm ||
      !source.contour?.length || source.contour.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))
      throw new Error(source.id+' heeft geen geldig radiaal huis op de gekromde wang.');
    const expectedDepth=Math.min(thickness,source.depth-fromDepth);
    if(expectedDepth<=1e-6) continue;
    const cut=source.layerCuts?.find(c=>c.index===layer.index);
    if(!cut || !Number.isFinite(cut.fromDepthMm) || !Number.isFinite(cut.toDepthMm) ||
      Math.abs(cut.fromDepthMm-fromDepth)>1e-6 || Math.abs(cut.toDepthMm-fromDepth-expectedDepth)>1e-6 ||
      cut.contour?.length<3 || !cut.contour?.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))
      throw new Error(source.id+' mist de snijcontour of diepte voor lamel '+layer.index+'.');
    const depth=cut.toDepthMm-cut.fromDepthMm;
    if(reverse && (!cut.visibleFinish || depth<thickness-1e-6))
      throw new Error(source.id+' mist een doorlopend V-venster op de rug van de zichtlamel.');
    pockets.push({id:source.id,treadId:source.treadId,riserId:source.riserId,depth,totalHousingDepth:source.depth,through:depth>=thickness-1e-7,
      openEdge:source.openEdge,contour:cut.contour.map(place),maxPlay:cut.maxAdditionalPlayMm,
      mouthPlay:source.mouthAdditionalPlayMm,...(reverse?{visibleFinish:cut.visibleFinish}:{})});
  }
  const foot=curve.stations[0],head=curve.stations.at(-1);
  const marks=unique([0,curve.entryLengthMm,curve.entryLengthMm+curve.faceRadiusMm*curve.angleRad,head.s])
    .map(s=>{const h=planHeight(curve,s);return {s,a:place({x:s,y:h.bottom}),b:place({x:s,y:h.top})};});
  return {id,key:'lamella',beamId:beam.id,label:'Lamel '+layer.index,index:layer.index,quantity:1,thickness,hand:curve.hand,
    radius:layer.radiusMm,fromDepth,developedLength:layer.lengthMm,section:layer.section,
    foot:place({x:0,y:(foot.bottom+foot.top)/2}),marks,contour:layer.section.map(fixture),pockets,
    ...(reverse?{visibleFinish:{includedAngleDeg:pockets[0].visibleFinish.includedAngleDeg,stockFace:'back'}}:{}),
    issues:housing ? (housing.issues??[]).filter(i=>i.level==='error').map(i=>i.message) : ['De freesgegevens van de gebogen wang ontbreken.']};
}

export function buildPlanLaminationShop(beam,stair={},housing=null) {
  if(!beam?.planLamination) throw new Error('Selecteer een gelamineerde verdreven wang.');
  if(housing && housing.id!==beam.id) throw new Error('De huisgegevens horen bij een andere wang.');
  const curve=beam.planLamination;
  const plate=setting(stair.landingMouldPlate??18,6,50,'Plaatdikte malrib');
  const back=setting(stair.landingMouldBack??55,15,250,'Rugbreedte malrib');
  const trim=setting(stair.landingLamellaTrim??30,0,200,'Zaagtoeslag per kop');
  const ribs=ribsFor(beam,plate,back,trim);
  const lamellas=curve.layers.map(layer=>layerPart(beam,layer,housing));
  return {beamId:beam.id,curve,plate,back,trim,ribs,lamellas,parts:[...ribs,...lamellas]};
}

function cutPocket(pocket,part,profile) {
  const {stock,cam}=profile;
  const frame={origin:{x:0,y:0,z:0},xAxis:{x:1,y:0,z:0},yAxis:{x:0,y:1,z:0},zAxis:{x:0,y:0,z:1}};
  const stockPlanes=[{a:-1,b:0,c:0,d:-stock.minX},{a:1,b:0,c:0,d:stock.maxX},
    {a:0,b:-1,c:0,d:-stock.minY},{a:0,b:1,c:0,d:stock.maxY}];
  const depth=pocket.depth+(pocket.through?cam.breakthrough:0);
  // The kernel describes a station-constant radial cut. Before pressing,
  // every fibre across this ply thickness shares the neutral layer's XY.
  // Edge-open slots are milled while the oversize plank is still whole.
  // Finish the nominal rectangle, including the little portion in waste.
  const target={...pocket,depth,openEdge:false,contactWorldContour:pocket.contour.map(p=>({...p,z:0}))};
  const stockOutline=[{x:stock.minX,y:stock.minY},{x:stock.maxX,y:stock.minY},
    {x:stock.maxX,y:stock.maxY},{x:stock.minX,y:stock.maxY}];
  const op=planFullPocket(target,{frame,stockPlanes,partContour:pocket.openEdge?stockOutline:part.contour},
    {...cam,stepoverPercent:45,cornerMode:'dogbone'});
  const radius=cam.toolDiameter/2;
  if([...op.ring,...op.relief].some(p=>p.x-radius<stock.minX || p.x+radius>stock.maxX ||
    p.y-radius<stock.minY || p.y+radius>stock.maxY)) throw new Error(pocket.id+' · vergroot de opspanrand voor de uitloop van de frees.');
  return {...op,levels:Array.from({length:op.passes},(_,i)=>-depth*(i+1)/op.passes)};
}

export function compilePlanLaminationJob(part,settings={},metadata={}) {
  if(part.issues?.length) throw new Error(part.issues.join(' '));
  const profile=compileLaminationJob(part,settings,metadata);
  const visibleFinish=part.visibleFinish?compileVisibleFinish(part,profile):null;
  const pockets=visibleFinish?[]:part.pockets.map(p=>cutPocket(p,part,profile));
  const blocks=profile.path.length*profile.levels.length+
    pockets.reduce((n,p)=>n+p.levels.length*(p.raster.length+p.finish.length+3),0);
  if(blocks>100000) throw new Error('Deze instelling genereert meer dan 100.000 freesregels per onderdeel.');
  return {...profile,pockets,...(visibleFinish?{visibleFinish}:{})};
}

// On the back of the ply the point cutter projects a disk about its tip.
// First cut a narrow through-kerf inside the sight lines. At each
// corner move the tip diagonally up to touch the exact arris at Z=-t and
// return to the inset path. No round cutter disk ever crosses a sight line.
function compileVisibleFinish(part,{cam,stock}) {
  const includedAngleDeg=part.visibleFinish.includedAngleDeg;
  if (hasPocketCamCore()) return pocketCam({kind:'visibleFinish',angle:includedAngleDeg,
    thickness:part.thickness,cam:{breakthrough:cam.breakthrough,stepDown:cam.stepDown},stock,
    pockets:part.pockets.map(({id,contour,through,visibleFinish})=>({id,contour,through,visibleFinish}))});
  if(![90,120].includes(includedAngleDeg) || !part.pockets.length ||
      part.pockets.some(p=>p.visibleFinish?.includedAngleDeg!==includedAngleDeg || !p.through))
    throw new Error('Alle vensters in deze opspanning vragen dezelfde scherpe V-punt en een doorlopende snede.');
  const slope=Math.tan(includedAngleDeg*Math.PI/360);
  const t=part.thickness,maxKerfRadius=Math.min(cam.breakthrough,.3)*slope;
  let maxRadius=0,minRadius=Infinity;
  const operations=part.pockets.map(pocket=>{
    const mouth=ccwWindow(pocket.contour),n=mouth.length;
    const flanks=mouth.map((a,i)=>{
      const b=mouth[(i+1)%n],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      if(len<.00001) throw new Error(pocket.id+' · te korte zichtkant voor het freesnulpunt.');
      return {a,x:-dy/len,y:dx/len,len};
    });
    const offsets=mouth.map((corner,i)=>{
      const a=flanks.at(i-1),b=flanks[i],cos=a.x*b.x+a.y*b.y;
      if(1+cos<=1e-9) throw new Error(pocket.id+' · teruglopende contourkant op het zichtvlak.');
      const dx=(a.x+b.x)/(1+cos),dy=(a.y+b.y)/(1+cos);
      // A disk about P+r*(dx,dy) touches both flanks. Let its radius
      // shrink at very short profile edges and where a third edge is near.
      const tangentRun=Math.abs(dx*b.y-dy*b.x);
      const reflex=a.x*b.y-a.y*b.x < -1e-10;
      return {dx,dy,r:reflex?0:Math.min(maxKerfRadius,.45*Math.min(a.len,b.len)/Math.max(1e-12,tangentRun))};
    });
    const node=i=>{
      const {dx,dy,r}=offsets[i],p=mouth[i];
      return {x:p.x+r*dx,y:p.y+r*dy,z:-t-r/slope,r};
    };
    // Developing a bevel across a tangent can introduce a small reflex.
    // An infinite extension of its short chord is not a physical flank.
    // At such a crossing, test the finite swept kerf against the finite
    // segments. Where needed a point-contact score preserves that flank.
    let changed;
    do {
      changed=false;
      for(let i=0;i<n;i++) {
        const j=(i+1)%n,a=node(i),b=node(j);
        if(a.r+b.r===0) continue;
        for(const [k,flank] of flanks.entries()) {
          if(k===i) continue;
          const margin=p=>(p.x-flank.a.x)*flank.x+(p.y-flank.a.y)*flank.y-p.r;
          if(margin(a)>=-.000001 && margin(b)>=-.000001) continue;
          if(sweptGap(a,b,flank.a,mouth[(k+1)%n])<-.000001) {
            offsets[i].r=0;offsets[j].r=0;changed=true;break;
          }
        }
      }
    } while(changed);
    const inner=mouth.map((_,i)=>node(i));
    if(inner.every(p=>p.r/slope<.0001))
      throw new Error(pocket.id+' · het profiel is te smal voor een doorlopende snede met deze V-punt.');
    maxRadius=Math.max(maxRadius,...inner.map(p=>p.r));minRadius=Math.min(minRadius,...inner.map(p=>p.r));
    const start={x:(inner[0].x+inner[1].x)/2,y:(inner[0].y+inner[1].y)/2,z:(inner[0].z+inner[1].z)/2};
    const path=[start];
    for(let j=1;j<=n;j++) {
      const i=j%n;
      path.push(inner[i],{...mouth[i],z:-t},inner[i]);
    }
    path.push(start);
    for(const p of path) {
      const radius=-p.z*slope;
      if(p.x-radius<stock.minX-.0001 || p.x+radius>stock.maxX+.0001 ||
        p.y-radius<stock.minY-.0001 || p.y+radius>stock.maxY+.0001)
        throw new Error(pocket.id+' · vergroot de opspanrand voor de V-frees en de rugvrijloop.');
    }
    return {id:pocket.id,path};
  });
  const actualBreakthroughMm=maxRadius/slope, cuttingDepthMm=t+actualBreakthroughMm;
  const minimumCutterDiameterMm=2*cuttingDepthMm*slope;
  const passes=Math.ceil(cuttingDepthMm/cam.stepDown);
  if(operations.reduce((n,op)=>n+op.path.length+3,0)*passes>100000)
    throw new Error('De diepte per gang genereert meer dan 100.000 regels voor het V-programma.');
  return {includedAngleDeg,minimumCutterDiameterMm,cuttingDepthMm,actualBreakthroughMm,
    minimumCornerBreakthroughMm:minRadius/slope,passes,operations};
}

function ccwWindow(mouth) {
  const area=mouth.reduce((n,p,i)=>{const q=mouth[(i+1)%mouth.length];return n+p.x*q.y-p.y*q.x;},0);
  if(mouth.length<3 || Math.abs(area)<.000001) throw new Error('De zichtopening heeft geen oppervlak.');
  return area>0?mouth:mouth.toReversed();
}

function sweptGap(a,b,q,w) {
  const dx=w.x-q.x,dy=w.y-q.y,den=dx*dx+dy*dy;
  function gap(t) {
    const x=a.x+t*(b.x-a.x)-q.x,y=a.y+t*(b.y-a.y)-q.y;
    const u=Math.max(0,Math.min(1,(x*dx+y*dy)/den));
    return Math.hypot(x-u*dx,y-u*dy)-(a.r+t*(b.r-a.r));
  }
  // Distance to a segment is convex along a straight line, also after
  // subtracting a linear radius. Retain the endpoints for tangent moves.
  let lo=0,hi=1;
  for(let i=0;i<58;i++) {
    const p=(2*lo+hi)/3,s=(lo+2*hi)/3;
    if(gap(p)<gap(s))hi=s;else lo=p;
  }
  return Math.min(gap(0),gap(1),gap((lo+hi)/2));
}

export function writePlanLaminationFinishNc(job) {
  if(!job.visibleFinish) throw new Error('Selecteer de zichtlamel met V-vensters.');
  const {part,cam,visibleFinish:v}=job;
  const lines=['(Open Stair Studio - LinuxCNC - operation 1 - back-cut sharp visible windows)',
    '(Part '+cncIdentifier(part.id)+' - '+handLabel(part)+' - sharp point V cutter, included angle '+f(v.includedAngleDeg)+' deg, tip flat 0 mm.)',
    '(Required effective conical cutting depth '+f(v.cuttingDepthMm)+' mm and diameter at least '+f(v.minimumCutterDiameterMm)+' mm.)',
    '(Visible side DOWN. G54 XY lower left of net envelope, Z0 back surface. Touch off actual cutter point.)',
    '(Verify actual ply thickness. Secure all isolated plugs, ply and waste on the spoilboard. No holding tabs.)',
    '(After these cuts keep the same setup for operation 2 with the straight end mill.)',
    'G21 G17 G90 G94 G97 G40 G49 G80 G61.1 G54','G0 Z'+f(cam.safeZ),'M3 S'+f(cam.spindleSpeed)];
  const nativeProgram = variableDepthProgram(lines, cam, v, v.operations.map(({id, path}) => ({
    id: cncIdentifier(id), path
  })), f);
  if (nativeProgram !== undefined) return nativeProgram;
  for(const op of v.operations) {
    lines.push('(V window '+cncIdentifier(op.id)+')');
    for(let i=1;i<=v.passes;i++) {
      const lift=v.cuttingDepthMm*(1-i/v.passes);
      const [start,...moves]=op.path;
      lines.push('G0 Z'+f(cam.safeZ),'G0 '+xy(start),'G1 Z'+f(start.z+lift)+' F'+f(cam.plungeFeed));
      for(const [index,p] of moves.entries()) lines.push('G1 '+xy(p)+' Z'+f(p.z+lift)+(index===0?' F'+f(cam.cutFeed):''));
    }
  }
  lines.push('G0 Z'+f(cam.safeZ),'M5','M2');
  return lines.join('\n')+'\n';
}

export function verifyPlanPocket(beam,housing,pocketId,settings={}) {
  const curve=beam?.planLamination,pocket=housing?.pockets?.find(p=>p.id===pocketId);
  if(!curve || !pocket || beam.id!==housing.id) throw new Error('Het gebogen huis ontbreekt op het lamineerblad.');
  if(!(pocket.depth>0 && pocket.depth<curve.thicknessMm)) throw new Error('De infreesdiepte valt buiten de wang.');
  let layers=0;
  for(const layer of curve.layers) {
    if(layer.fromDepthMm>=pocket.depth-1e-6) break;
    const part=layerPart(beam,layer,{...housing,pockets:[pocket]});
    compilePlanLaminationJob(part,settings);
    layers++;
  }
  return {fits:true,layers,depth:pocket.depth};
}

function handLabel(part) {
  return (part.hand??part.planLamination.hand)>0?'linksom':'rechtsom';
}

export function planPartFileStem(part,meta={}) {
  return [meta.number,meta.revision&&'rev-'+meta.revision,handLabel(part),part.id].filter(Boolean).map(v=>cncIdentifier(v,56,true)).join('_');
}

export function writePlanLaminationNc(job) {
  const {part,stock,cam}=job;
  const lines=['(Open Stair Studio - LinuxCNC 3-axis - '+(part.key==='rib'?'horizontal press rib':'flat ply before pressing')+')',
    '(Part '+cncIdentifier(part.id)+' - '+handLabel(part)+' - quantity '+part.quantity+' - one piece per run)',
    '(G54 XY lower left of NET profile envelope. Z0 stock top. Clear local offsets. Tool length offset off.)',
    '(Fixture X '+f(stock.minX)+' to '+f(stock.maxX)+' Y '+f(stock.minY)+' to '+f(stock.maxY)+' mm.)',
    '(Centre-cut tool D'+f(cam.toolDiameter)+' mm, flute '+f(cam.fluteLength)+' mm. Material '+f(part.thickness)+' mm.)',
    '(Secure stock, all islands and waste independently to spoilboard throughout. No holding tabs.)'];
  if(job.visibleFinish) lines.push('(Operation 2. First run the matching V-window program. Keep visible side DOWN and XY datum. Touch off end mill Z0 on back.)');
  else if(part.key==='lamella') lines.push('(Unformed ply. Stair-facing surface UP. X+ uphill on blank chord. Pockets first, net profile last.)');
  else lines.push('(Horizontal setup. Machine X and Y parallel to project X and Y. Stack bottom at Z'+f(part.z0)+' mm.)');
  const blocks=job.pockets.map(p=>({caption:'(Pocket '+cncIdentifier(p.id)+' depth '+f(p.depth)+' mm)',
    start:p.raster[0],moves:[...p.raster.slice(1),...p.finish],levels:p.levels}));
  blocks.push({caption:'(Outside profile '+cncIdentifier(part.id)+')',start:job.path[0],moves:job.path.slice(1),levels:job.levels});
  return machiningProgram(lines,cam,blocks,f);
}

function layer(d,name,color) {d.addLayer(name,color,'CONTINUOUS');d.setActiveLayer(name);}
const poly=(d,points,closed=true)=>d.drawPolyline(points.map(p=>[p.x,p.y]),closed);
export function writePlanLaminationDxf(part,meta={}) {
  if(part.issues?.length) throw new Error(part.issues.join(' '));
  const d=new Drawing();d.setUnits('Millimeters');
  layer(d,part.key==='rib'?'OSS-MALRIB':'OSS-LAMEL-NETTO',7);poly(d,part.contour);
  if(part.pressureFace) {layer(d,'OSS-PERSVLAK',3);poly(d,part.pressureFace,false);}
  const groups=new Map();
  for(const p of part.pockets) {
    const key=(p.visibleFinish?'OSS-ZICHTMOND-':'OSS-HUIS-')+(p.riserId?'STOOTBORD':'TREDE')+'-D'+f(p.depth);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(p);
  }
  for(const [key,pockets] of groups) {layer(d,key,2);for(const p of pockets)poly(d,p.contour);}
  if(part.visibleFinish) {
    layer(d,'OSS-V-RUGOPENING',6);
    // Bulges encode the exact circular offsets of convex profile corners
    // at the back of the plank, in the G54 shared by both NC programs.
    for(const pocket of part.pockets) {
      const mouth=pocket.contour,r=part.thickness*Math.tan(part.visibleFinish.includedAngleDeg*Math.PI/360);
      const ring=ccwWindow(mouth);
      const norm=(p,q)=>{const dx=q.x-p.x,dy=q.y-p.y,l=Math.hypot(dx,dy);return {x:dy/l,y:-dx/l};};
      const outer=ring.flatMap((p,i)=>{
        const a=norm(ring.at(i-1),p),b=norm(p,ring[(i+1)%ring.length]);
        const angle=Math.atan2(a.x*b.y-a.y*b.x,a.x*b.x+a.y*b.y);
        if(angle < -1e-8) {
          const scale=r/(1+a.x*b.x+a.y*b.y);
          return [[p.x+scale*(a.x+b.x),p.y+scale*(a.y+b.y)]];
        }
        return Math.abs(angle)<1e-8?[[p.x+r*b.x,p.y+r*b.y]]:
          [[p.x+r*a.x,p.y+r*a.y,Math.tan(angle/4)],[p.x+r*b.x,p.y+r*b.y]];
      });
      d.drawPolyline(outer,true);
    }
  }
  if(part.marks) {
    layer(d,'OSS-UITZETSTATIONS-REFERENTIE',4);
    for(const {a,b,s} of part.marks) {poly(d,[a,b],false);d.drawText(b.x,b.y+3,4,0,'S '+f(s));}
  }
  layer(d,'OSS-MERK',3);d.drawText(0,-16,6,0,[meta.number,meta.revision,handLabel(part),part.id,part.quantity+' x '+f(part.thickness)+' mm'].filter(Boolean).map(s=>cncIdentifier(s)).join(' / '));
  return d.toDxfString();
}

export function writePlanPressDxf(plan) {
  const d=new Drawing();d.setUnits('Millimeters');
  for(const [label,name,color] of [['Binnenmal','OSS-BINNENMAL',3],['Tegenmal','OSS-TEGENMAL',5]]) {
    layer(d,name,color);
    for(const rib of plan.ribs.filter(r=>r.label===label)) poly(d,rib.assemblyOutline);
  }
  const curve=plan.curve;
  layer(d,'OSS-WANG-NETTO',7);poly(d,[...curve.stations.map(r=>r.face),...curve.stations.toReversed().map(r=>r.back)]);
  layer(d,'OSS-STAPELS-EN-HOOGTEN',2);
  for(const rib of plan.ribs) {
    const p=rib.assemblyOutline[Math.floor(rib.assemblyOutline.length/4)];
    d.drawText(p.x,p.y,5,0,rib.id+' Z '+f(rib.z0)+'..'+f(rib.z1)+' / '+rib.quantity+'x'+f(rib.thickness));
  }
  layer(d,'OSS-MIDDELPUNT',4);const {x,y}=curve.center;
  d.drawLine(x-12,y,x+12,y);d.drawLine(x,y-12,x,y+12);
  return d.toDxfString();
}
