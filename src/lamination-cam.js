import { fixture } from './cnc-fixture.js';
import { profileProgram } from './profile-nc.js';
import Drawing from './workshop-dxf.js';
import { compensatedProfilePath } from './clipper-paths.js';
import { cncIdentifier } from './housing-cam.js';
import { defaultTreadCam, validateTreadCamField } from './tread-cam.js';
import { stringerDrawingJob } from './housings.js';

const distance = (a,b) => Math.hypot(b.x-a.x,b.y-a.y);
const move = (p,dx,dy) => ({x:p.x+dx,y:p.y+dy});
const number = n => String(Number(n.toFixed(4)));
const pairs = points => points.map(p=>[p.x,p.y]);

export function profileBounds(points,margin=0) {
  const calculated=points.length && fixture({kind:'profileBounds',points,margin});
  if(calculated) return calculated;
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  return {minX:Math.min(...xs)-margin,maxX:Math.max(...xs)+margin,minY:Math.min(...ys)-margin,maxY:Math.max(...ys)+margin};
}

function positiveValue(value, min, max, name) {
  if(!Number.isFinite(value) || value<min || value>max) throw new Error(name+' moet tussen '+min+' en '+max+' mm liggen.');
  return value;
}

function mouldRib(beam, key, line, thickness, back, quantity) {
  const bounds=profileBounds(line);
  const backY=key==='former'?bounds.minY-back:bounds.maxY+back;
  const assemblyOutline=[...line,{x:line.at(-1).x,y:backY},{x:line[0].x,y:backY}];
  const {minX,minY}=profileBounds(assemblyOutline);
  const local=p=>move(p,-minX,-minY);
  return {key,id:beam.id+(key==='former'?'-M1':'-M2'),label:key==='former'?'Binnenmal':'Tegenmal',
    beamId:beam.id,thickness,quantity, contour:assemblyOutline.map(local), pressureFace:line.map(local),
    assemblyOutline,assemblyOrigin:{x:minX,y:minY}};
}

export function buildLaminationPlan(beam, stair={}, housingJob=null) {
  if(!beam?.lamination) throw new Error('Kies een gelamineerde bordesboom.');
  const curve=beam.lamination;
  const plate=positiveValue(stair.landingMouldPlate??18,6,50,'Plaatdikte malrib');
  const back=positiveValue(stair.landingMouldBack??55,15,250,'Rugbreedte malrib');
  const trim=positiveValue(stair.landingLamellaTrim??30,0,200,'Zaagtoeslag per kop');
  // Rotate the full pressure bed onto the chord to reduce sheet consumption.
  // All assembled paths use one rotation, including the two angled end cuts.
  const a=curve.innerPath[0],b=curve.innerPath.at(-1),chord=distance(a,b);
  const cosine=(b.x-a.x)/chord,sine=(b.y-a.y)/chord;
  const toBed=p=>({x:(p.x-a.x)*cosine+(p.y-a.y)*sine,y:-(p.x-a.x)*sine+(p.y-a.y)*cosine});
  function extended(path) {
    const first=path[0],last=path.at(-1);
    const points=trim ? [move(first,-trim*Math.cos(curve.angleRad),-trim*Math.sin(curve.angleRad)),...path,move(last,trim,0)] : path;
    return points.map(toBed);
  }
  const count=Math.ceil(curve.thicknessMm/plate-1e-10);
  const former=mouldRib(beam,'former',extended(curve.innerPath),plate,back,count);
  const counter=mouldRib(beam,'counter',extended(curve.outerPath),plate,back,count);
  // Keep the milling datum of the inside face, including the Y reversal
  // for the opposite hand. Housing pockets are cut in this same fixture.
  const housing=housingJob??stringerDrawingJob(beam);
  const stringer={key:'stringer',id:beam.id,beamId:beam.id,label:'Afgewerkte boom',quantity:1,
    thickness:curve.thicknessMm,contour:housing.outline,assemblyOutline:curve.section.map(toBed)};
  // The low end is cut plumb through stock entering at a pitch. A square
  // strip must reach the most distant fibre, beyond the centre-line length.
  const bevelAllowance=curve.layerThicknessMm*Math.tan(curve.angleRad)/2;
  return {beamId:beam.id,side:beam.side>0?'links':'rechts',curve,trim,plate,count,back,layers:curve.layers,
    parts:{former,counter,stringer},assemblyAngleDeg:Math.atan2(sine,cosine)*180/Math.PI,
    inner:curve.innerPath.map(toBed),outer:curve.outerPath.map(toBed),bevelAllowance};
}



export function compileLaminationJob(part, settings={}, metadata={}, maxCornerStock=.025, profilePath) {
  const cam=Object.fromEntries(Object.entries(defaultTreadCam).map(([key,def])=>[key,
    validateTreadCamField(key,settings[key]??def)]));
  const totalDepth=part.thickness+cam.breakthrough;
  if(cam.fluteLength<totalDepth) throw new Error('De snijlengte moet ten minste '+number(totalDepth)+' mm zijn voor '+part.label.toLowerCase()+' met doorsteek.');
  if(cam.plungeFeed>cam.cutFeed || cam.stepDown>cam.fluteLength) throw new Error('Controleer de insteekvoeding en diepte per gang.');
  const radius=cam.toolDiameter/2;
  if(cam.stockMargin<cam.toolDiameter+.01) throw new Error('Vergroot de vrije opspanrand tot minstens '+number(cam.toolDiameter+.01)+' mm per zijde.');
  const path=profilePath?profilePath(part.contour,radius):compensatedProfilePath(part.contour,radius,[],maxCornerStock);
  const stock=profileBounds(part.contour,cam.stockMargin),travel=profileBounds(path);
  if(travel.minX-radius<stock.minX || travel.minY-radius<stock.minY ||
     travel.maxX+radius>stock.maxX || travel.maxY+radius>stock.maxY) throw new Error('De baan verlaat de vrije opspanrand.');
  const passes=Math.ceil(totalDepth/cam.stepDown);
  const levels=Array.from({length:passes},(_,i)=>-totalDepth*(i+1)/passes);
  return {part,cam,path,stock,totalDepth,levels,metadata};
}

export function laminationFileStem(part,metadata={}) {
  return [metadata.number,metadata.revision && 'rev-'+metadata.revision,part.id,part.key==='stringer'?'wang-eindcontour':part.label]
    .filter(Boolean).map(s=>cncIdentifier(s,56,true)).join('_');
}

export function writeLaminationNc(job, preparation=[]) {
  const {part,cam,stock,path,levels}=job;
  const label=part.key==='sawnStringer'?'sawn stringer contour':part.key==='stringer'?'laminated stringer finish':'press mould rib';
  const lines=['(Open Stair Studio - LinuxCNC - '+label+')',
    '(Part '+cncIdentifier(part.id)+' - quantity '+part.quantity+' - one piece per run)',
    '(G54 XY lower left of NET profile envelope. Z0 on top, tool length offset off. Clear local offsets.)',
    '(Stock or fixture window X'+number(stock.minX)+'..'+number(stock.maxX)+' Y'+number(stock.minY)+'..'+number(stock.maxY)+' mm)',
    '(Centre-cut tool D'+number(cam.toolDiameter)+' mm, flute '+number(cam.fluteLength)+' mm. Material '+number(part.thickness)+' mm.)',
    '(Secure part and waste separately through all passes on a spoilboard. No holding tabs.)'];
  if(part.key==='stringer') lines.push('(Inside face up. Machine all tread and riser housings first with stringer pocket program in this same G54.)');
  return profileProgram(lines, cam, path, levels, preparation);
}

function addPath(d,name,colour,points,closed) {
  d.addLayer(name,colour,'CONTINUOUS');
  d.setActiveLayer(name);
  d.drawPolyline(pairs(points),closed);
}
export function writeLaminationDxf(part, metadata={}) {
  const d=new Drawing(); d.setUnits('Millimeters');
  addPath(d,part.key==='stringer'?'OSS-WANG-EINDCONTOUR':'OSS-MALRIB',7,part.contour,true);
  if(part.pressureFace) addPath(d,'OSS-PERSVLAK-REFERENTIE',3,part.pressureFace,false);
  d.addLayer('OSS-MERK',2,'CONTINUOUS'); d.setActiveLayer('OSS-MERK');
  d.drawText(0,-20,8,0,[metadata.number,part.id,part.label,part.quantity+' x '+number(part.thickness)+' mm'].filter(Boolean).map(v=>cncIdentifier(v)).join(' / '));
  return d.toDxfString();
}

export function writeLaminationAssemblyDxf(plan) {
  const d=new Drawing(); d.setUnits('Millimeters');
  addPath(d,'OSS-BINNENMAL',3,plan.parts.former.assemblyOutline,true);
  addPath(d,'OSS-TEGENMAL',5,plan.parts.counter.assemblyOutline,true);
  addPath(d,'OSS-AFGEWERKTE-WANG',7,plan.parts.stringer.assemblyOutline,true);
  d.addLayer('OSS-LOODRECHTE-KOPSNEDE',4,'CONTINUOUS'); d.setActiveLayer('OSS-LOODRECHTE-KOPSNEDE');
  for(const [a,b] of [[plan.inner[0],plan.outer[0]],[plan.inner.at(-1),plan.outer.at(-1)]]) d.drawLine(a.x,a.y,b.x,b.y);
  return d.toDxfString();
}
