import Drawing from './workshop-dxf.js';
import {compileAaPostJob,writeAaPostNc,writeAaPostDxf} from './aa-post-cam.js';
import {compileTreadJob,relievedStockProfile} from './tread-cam.js';
import {cncIdentifier} from './housing-cam.js';

const modelCode='AA-BK-3110',endMarginMm=30,protrusionMm=140,eps=1e-6;
const vertical={x:0,y:0,z:1};
const f=n=>String(Number(n.toFixed(4)));
const dot=(a,b)=>a.x*b.x+a.y*b.y;
const pt=(x,y)=>({x,y});
const direction=(a,b)=>{const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);return {x:dx/len,y:dy/len,z:0};};
const size=(length,width,thickness)=>({length,width,thickness});
const range=(arr,fn)=>[Math.min(...arr.map(fn)),Math.max(...arr.map(fn))];
const edges=loop=>loop.map((a,i)=>[a,loop[(i+1)%loop.length]]);
const edgeLength=([a,b])=>Math.hypot(b.x-a.x,b.y-a.y);
const rect=(x0,y0,x1,y1)=>[pt(x0,y0),pt(x1,y0),pt(x1,y1),pt(x0,y1)];
const holding='Bevestig het blijvende proefdeel en het omringende afval elk over hun eigen vlak op een offerplaat met daarvoor geschikte CNC-opspantape. Houd de freesbaan vrij. Beide delen blijven vast tijdens de doorsteek.';

export function canAaPostCoupon(post,model){
  return model?.stair?.type==='quarter_winder' && model.stair.singleQuarterModel===modelCode && post?.corner==='B';
}

// Keep the full contact end. The only new edge is a saw plane in the clear
// span; vertices on the short factory taper at the mortise mouth stay put.
function cropPlan(plan,station,limit){
  const out=[];
  for(const [a,b] of edges(plan)){
    const av=station(a)-limit,bv=station(b)-limit;
    if(av<=0)out.push(a);
    if((av<0&&bv>0)||(av>0&&bv<0)){
      const t=av/(av-bv);
      out.push(pt(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t));
    }
  }
  if(out.length<3||!plan.some(p=>station(p)>limit+eps))
    throw new Error('De gewenste proeflengte past niet tussen de spil en het einde van het aansluitdeel.');
  return out;
}

function postBlock(post,model,houses){
  const lowerZ=Math.min(...houses.map(h=>h.lowerZ))-endMarginMm;
  const upperZ=Math.max(...houses.map(h=>h.upperZ))+endMarginMm;
  if(lowerZ<post.lowerZ || upperZ>post.upperZ)throw new Error('De spil biedt onvoldoende hout voor de kopse opspanranden van het proefblok.');
  for(const m of post.aaMortises)if(!houses.includes(m)&&m.upperZ>lowerZ&&m.lowerZ<upperZ)
    throw new Error('Een ander huis kruist de zaagsnede van dit proefblok.');
  const job=compileAaPostJob({...post,lowerZ,upperZ,aaMortises:houses},model);
  const setups=job.setups.map(s=>({...s,cam:{...job.cam,breakthrough:0},zero:'X0 is het nieuwe kopse vlak aan de voet van het proefblok. Y0 op de theoretische kant vóór de kantbreking; Z0 op het nominale zijvlak.',
    holding:'Zaag het profiel op proeflengte. Span de beide vrije kopse stroken van 30 mm; houd minimaal één freesdiameter vrij rond de huisopeningen en de uitloop.'}));
  const first=setups[0],stock=size(first.length,first.width,first.thickness);
  return {key:'spil-B',name:'Spil B',sourceId:post.id,stock,finished:stock,plan:post.points,lowerZ,upperZ,setups};
}

function treadHead(mortise,riser,limit,model){
  const {lowerZ,upperZ,partnerPlan}=mortise;
  const plan=cropPlan(partnerPlan,p=>p.x,limit);
  const riserEdge=edges(riser.partnerPlan).sort((a,b)=>edgeLength(b)-edgeLength(a))[0];
  const along=direction(...riserEdge);
  const distanceToRiser=([a,b])=>Math.abs(along.x*((a.y+b.y)/2-riserEdge[0].y)-along.y*((a.x+b.x)/2-riserEdge[0].x));
  const nose=edges(partnerPlan).sort((a,b)=>edgeLength(b)-edgeLength(a)).slice(0,2)
    .sort((a,b)=>distanceToRiser(b)-distanceToRiser(a))[0];
  let u=direction(...nose),v={x:-u.y,y:u.x,z:0};
  if(dot(riserEdge[0],v)<dot(nose[0],v)){u={x:-u.x,y:-u.y,z:0};v={x:-v.x,y:-v.y,z:0};}
  const [x0,x1]=range(plan,p=>dot(p,u)),[y0,y1]=range(plan,p=>dot(p,v));
  const finished=size(x1-x0,y1-y0,upperZ-lowerZ);
  const local=p=>pt(dot(p,u)-x0,dot(p,v)-y0);
  const clippedNose=nose.map((p,i)=>{
    if(p.x<=limit)return p;
    const q=nose[1-i],t=(limit-q.x)/(p.x-q.x);
    return pt(limit,q.y+(p.y-q.y)*t);
  });
  const job=compileTreadJob({...finished,id:mortise.partId,contour:plan.map(local),nose:clippedNose.map(local)},model.treadCam);
  const du=x0-job.offset.x,dv=y0-job.offset.y;
  const frame={origin:{x:u.x*du+v.x*dv,y:u.y*du+v.y*dv,z:upperZ},xAxis:u,yAxis:v,zAxis:vertical};
  const setup={id:'boven',label:'Bovenvlak tredekop',frame,cam:job.parameters,contour:job.contour,
    levels:job.levels.map(depth=>({depth,path:job.path})),holding,
    zero:'G54 op de linkeronderhoek van de overmaatplank, Z0 op het bovenvlak. X loopt langs de voorrand en de nerf; Y wijst naar de achterkant van de trede.'};
  return {key:'trede-15',name:'Kop trede 15',sourceId:mortise.partId,stock:job.stock,finished,plan,lowerZ,upperZ,setups:[setup]};
}

function closingBoard(mortise,limit,model){
  const {partnerPlan,lowerZ,upperZ}=mortise;
  // The uncut riser is a parallelogram seen from above. Its ends are
  // planes of constant world X even when the broad face rotates.
  const longEdge=edges(partnerPlan).sort((a,b)=>edgeLength(b)-edgeLength(a))[0];
  const u=direction(...(longEdge[0].x<longEdge[1].x?longEdge:longEdge.toReversed()));
  if(u.x<.5)throw new Error('De schuinte van het sluitbord valt buiten de opspanrichting van dit proefstuk.');
  let v={x:u.y,y:-u.x,z:0},sy=1;
  if(v.x>eps || (Math.abs(v.x)<=eps && model.stair.turnDirection==='right')){v={x:-v.x,y:-v.y,z:0};sy=-1;}
  const [back,face]=range(partnerPlan,p=>dot(p,v));
  const thickness=face-back,height=upperZ-lowerZ,near=Math.min(...partnerPlan.map(p=>p.x));
  const far=(limit-v.x*(back+face)/2)/u.x;
  const plan=cropPlan(partnerPlan,p=>dot(p,u),far);
  const start=d=>(near-v.x*(face-d))/u.x;
  const minStart=Math.min(start(0),start(thickness));
  const finished=size(far-minStart,height,thickness);
  const rawContour=rect(0,0,finished.length,height);
  // Use the ordinary plate CAM ranges and physical cutter-reach test, but
  // the actual riser cutter, feed, speed and step down from this project.
  const job=compileTreadJob({...finished,id:mortise.partId,contour:rawContour,nose:rawContour.slice(0,2)},
    {...model.treadCam,...model.riserCam});
  const cam=job.parameters,margin=job.offset.x,originU=minStart-margin;
  const yAxis={x:0,y:0,z:sy};
  const frame={origin:{x:u.x*originU+v.x*face,y:u.y*originU+v.y*face,z:(sy>0?lowerZ:upperZ)-sy*margin},
    xAxis:u,yAxis,zAxis:v};
  const section=d=>rect(start(d)-originU,margin,far-originU,height+margin);
  const contour=section(0),floorContour=section(thickness);
  const bevel=Math.abs(start(0)-start(thickness));
  const count=Math.max(job.levels.length,Math.ceil(bevel/.025)+1);
  const levels=Array.from({length:count},(_,i)=>{
    const prev=Math.min(thickness,job.totalDepth*i/count);
    const depth=-Number((job.totalDepth*(i+1)/count).toFixed(4));
    // Machine from the accessible broad face. The conservative start of
    // each slice trades at most 0.025 mm locally for interference-free fit.
    const path=bevel<eps?job.path:relievedStockProfile(section(prev),cam.toolDiameter/2);
    return {depth,path};
  });
  const setup={id:'plaatvlak',label:'Breed vlak sluitbord',cam,frame,contour,floorContour,levels,holding,
    zero:'Leg het sluitbord plat. G54 op de linkeronderhoek van de overmaatplaat, Z0 op het brede plaatvlak. X wijst vanaf de spilaansluiting langs het sluitbord; Y0 ligt aan de '+(sy>0?'onderkant':'bovenkant')+' met de opspanovermaat.'};
  return {key:'sluitbord',name:'Kop sluitbord',sourceId:mortise.partId,stock:job.stock,finished,plan,lowerZ,upperZ,setups:[setup]};
}

export function compileAaPostCoupon(post,model){
  if(!canAaPostCoupon(post,model))throw new Error('Kies spil B van het houten bovenkwart AA-BK-3110.');
  const mark=model.stair.mark;
  const find=id=>post.aaMortises?.find(m=>m.partId===id);
  const tread=find(mark+'-TD-15'),riser=find(mark+'-V1-UIT-SB'),cap=find(mark+'-UIT-WS');
  if(!tread||!riser||!cap)throw new Error('Trede 15, sluitbord en welstuk moeten een huis hebben in spil B. Kies een positieve insteek.');
  const limit=post.xMax+protrusionMm,hand=model.stair.turnDirection;
  const fileStem=[modelCode,model.project?.number===modelCode?null:model.project?.number,
    model.project?.revision&&'rev-'+model.project.revision,hand==='right'?'rechtsom':'linksom','proefstuk-spil-B']
    .filter(Boolean).map(s=>cncIdentifier(s,80,true)).join('_');
  return {format:'OpenStairStudio.AaPostCoupon',version:1,units:'mm',modelCode,hand,fileStem,endMarginMm,protrusionMm,
    project:{number:model.project?.number??'',revision:model.project?.revision??'',stairMark:mark},
    parts:[postBlock(post,model,[tread,riser,cap]),treadHead(tread,riser,limit,model),closingBoard(riser,limit,model)]};
}

function selected(coupon,key,id){
  const part=coupon.parts.find(p=>p.key===key),setup=part?.setups.find(s=>s.id===id);
  if(!setup)throw new Error('Onbekend proefdeel of opspanvlak.');
  return {part,setup};
}

export function writeAaCouponNc(coupon,key,id){
  const {part,setup}=selected(coupon,key,id),cam=setup.cam;
  const header='(Open Stair Studio - PROEFSTUK '+coupon.modelCode+' '+(coupon.hand==='right'?'rechtsom':'linksom')+' '+key+' '+id+')';
  if(key==='spil-B')return header+'\n'+writeAaPostNc({cam,fileStem:coupon.fileStem},setup);
  const xy=p=>'X'+f(p.x)+' Y'+f(p.y);
  const lines=[header,'(Part '+cncIdentifier(part.sourceId)+' / G54 lower left oversize stock / Z0 on upper broad face.)',
    '(Stock '+f(part.stock.length)+' x '+f(part.stock.width)+' x '+f(part.stock.thickness)+' mm. Centre-cut flat end mill diameter '+f(cam.toolDiameter)+' mm.)',
    '(Fixture: secure both the retained part and waste independently to spoilboard for through cut.)',
    'G21 G17 G90 G94 G97 G40 G49 G80 G61 G54','G0 Z'+f(cam.safeZ),'M3 S'+f(cam.spindleSpeed)];
  for(const {depth,path} of setup.levels){
    lines.push('G0 '+xy(path[0]),'G1 Z'+f(depth)+' F'+f(cam.plungeFeed));
    for(let i=1;i<path.length;i++)lines.push('G1 '+xy(path[i])+(i===1?' F'+f(cam.cutFeed):''));
    lines.push('G0 Z'+f(cam.safeZ));
  }
  return [...lines,'M5','M2',''].join('\n');
}

export function writeAaCouponDxf(coupon,key,id){
  const {part,setup}=selected(coupon,key,id);
  if(key==='spil-B')return writeAaPostDxf({},setup);
  const d=new Drawing();d.setUnits('Millimeters');
  for(const [layer,loop,col] of [
    ['OSS-PROEF-RUW',rect(0,0,part.stock.length,part.stock.width),8],
    ['OSS-PROEF-CONTOUR',setup.contour,3],
    ...(setup.floorContour?.some((p,i)=>Math.hypot(p.x-setup.contour[i].x,p.y-setup.contour[i].y)>.0001)?
      [['OSS-PROEF-ACHTERZIJDE',setup.floorContour,5]]:[])]){
    d.addLayer(layer,col,'CONTINUOUS');d.setActiveLayer(layer);d.drawPolyline(loop.map(p=>[p.x,p.y]),true);
  }
  return d.toDxfString();
}
