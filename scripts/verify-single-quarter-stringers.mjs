import assert from 'node:assert/strict';
import * as IFC from 'web-ifc';
import {generateStairGeometry, starterProject} from '../src/stair.js';
import {devriesSingleQuarterSettings} from '../src/single-quarter-settings.js';
import {singleQuarterStringerIssue} from '../src/single-quarter-stringers.js';
import {compileSawnStringerJob,writeSawnStringerNc,writeSawnStringerDxf} from '../src/sawn-stringer-cam.js';
import {compileHousingJob} from '../src/housing-cam.js';
import {buildWorkshop} from '../src/workshop.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {tessellate} from '../src/ifc-tessellate.js';

// IfcOpenShell volumes (m³) of the *original* four Compass products, ordered
// by physical position in the assembly. Includes the 12 mm end rebate.
const measured={
  upper:[.0270060840122,.0259543214886,.0133108682565,.0130332499536],
  lower:[.0257468292186,.0272424152091,.0127877392518,.0136543845562]
};
const close=(a,b,tolerance,label)=>assert(Math.abs(a-b)<tolerance,label+' '+a+' / '+b);
const api=new IFC.IfcAPI();
await api.Init();
function meshVolume(mesh){
  let sum=0;
  for(let i=0;i<mesh.faceVertexIndices.length;i+=3){
    const [a,b,c]=mesh.faceVertexIndices.slice(i,i+3).map(j=>mesh.points[j]);
    sum+=a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
  }
  return sum/6;
}
// Measure the rounded, posted first through-profile path in millimetres. The
// receiving rebate bottom and spindle faces come from the other components.
function postedFaceGaps(nc,job,beam,receiverDistance){
  const outside=nc.split('(Outside profile)')[1];
  const [position,firstLevel]=outside.split(/^G1 Z/m);
  const {origin,xAxis,yAxis}=job.part.frame;
  const centres=[...(position+firstLevel).matchAll(/^G[01] X([\d.-]+) Y([\d.-]+)/gm)].map(([,u,v])=>
    Object.fromEntries(['x','y','z'].map(k=>[k,origin[k]+Number(u)*xAxis[k]+Number(v)*yAxis[k]])));
  assert.deepEqual(centres[0],centres.at(-1));
  const radius=job.cam.toolDiameter/2, gaps=[];
  for(const p of centres)assert(receiverDistance(p)+radius>=0,'De frees laat hout voorbij het aansluitvlak staan.');
  const face=beam.sawnProfile.outline.filter(p=>Math.abs(receiverDistance(p))<.00001);
  assert(face.length>=2);
  const low=Math.min(...face.map(p=>p.z)),high=Math.max(...face.map(p=>p.z));
  for(const t of [.01,.25,.5,.75,.99]){
    const z=low+t*(high-low), intersections=[];
    for(let i=1;i<centres.length;i++){
      const a=centres[i-1],b=centres[i];
      if((a.z<z)!==(b.z<z)){
        const s=(z-a.z)/(b.z-a.z);
        intersections.push(radius+receiverDistance(a)+s*(receiverDistance(b)-receiverDistance(a)));
      }
    }
    const gap=Math.min(...intersections);
    assert(gap>=0 && gap<=.00018,beam.id+' passing bij hoogte '+z+': '+gap+' mm');
    gaps.push(gap);
  }
  return gaps;
}
function checkReceivingFaces(geometry,hand,dia){
  const [outer,upper,inner,returning]=geometry.stringers;
  const post=geometry.newels[0], floor=outer.thickness-outer.sawnProfile.rebates[0].depthMm;
  const postX=Math.min(...post.points.map(p=>p.x)),postY=Math.max(...post.points.map(p=>hand*p.y));
  const receivers=[[upper,p=>hand*p.y-floor],[inner,p=>postX-p.x],[returning,p=>hand*p.y-postY]];
  return receivers.flatMap(([beam,distance])=>{
    const job=compileSawnStringerJob(beam,{toolDiameter:dia});
    return postedFaceGaps(writeSawnStringerNc(job),job,beam,distance);
  });
}
let programs=0,pockets=0;
const gaps=[];
for(const [variant,spec] of Object.entries(devriesSingleQuarterSettings))for(const turnDirection of ['left','right']){
  const model=structuredClone(starterProject);
  Object.assign(model.stair,spec,{turnDirection});
  model.joinery.type='none';
  const stair=model.stair,geometry=generateStairGeometry(stair),beams=geometry.stringers;
  const get=overrides=>generateStairGeometry({...stair,...overrides}).stringers;
  const {bytes}=createIfc4WithApi(api,model,geometry), {data}=createIfcxWithApi(api,bytes);
  const byTag=new Map(data.map(n=>[n.attributes['openaec::ifc4::element']?.Tag,n]));
  const post=geometry.newels[0],postNode=byTag.get(post.id);
  assert.equal(postNode.attributes['openaec::ifc4::element'].Name,'Hoekspil');
  assert(!('EndGoing_mm' in postNode.attributes['openaec::ifc4::element'].propertySets.OSS_Spil));
  assert.deepEqual(beams.map(b=>b.sawnProfile.role),['outer-entry','outer-exit','inner-entry','inner-exit']);
  for(const [i,b] of beams.entries()){
    const node=byTag.get(b.id),entity=node.attributes['openaec::ifc4::element'],mesh=node.attributes['usd::usdgeom::mesh'];
    close(b.volume,measured[variant][i],2e-9,b.id+' gemeten volume');
    close(entity.quantitySets.Qto_MemberBaseQuantities.NetVolume.value,b.volume,1e-9,b.id+' netto hout');
    close(meshVolume(mesh),b.volume,5e-9,b.id+' heropende geometrie');
    if(i===0){
      assert.equal(entity.propertySets.OSS_GezaagdeWang.Sponningdiepte_mm.value,12);
      assert(entity.connections.some(c=>c.name==='Sponning buitenhoek' && c.target===byTag.get(beams[1].id).path));
    }
    if(i>=2)assert(entity.connections.some(c=>c.name==='Binnenwang tegen spilvlak' && c.target===postNode.path));
    const job=compileSawnStringerJob(b,{toolDiameter:4});
    const nc=writeSawnStringerNc(job),dxf=writeSawnStringerDxf(job.part);
    assert.equal(job.rebates.length,i===0?1:0);
    assert.equal(nc.includes('(Rebate 1 depth 12 mm)'),i===0);
    assert.equal(dxf.includes('OSS-SPONNING-1-12mm'),i===0);
    assert.equal(Boolean(job.part.fitFace),i!==0);
    if(i<2)assert.throws(()=>compileSawnStringerJob(b,{toolDiameter:6}),/binnenhoek/);
    assert(nc.includes('(Outside profile)')&&nc.endsWith('M2\n'));
    programs++;
  }
  const hand=turnDirection==='right'?-1:1;
  gaps.push(...checkReceivingFaces(geometry,hand,4));
  const shifted=generateStairGeometry({...stair,winderCornerRebate:7,upperNewelOffsetAlong:3,upperNewelOffsetAcross:4});
  gaps.push(...checkReceivingFaces(shifted,hand,3));
  const rebate=get({winderCornerRebate:7});
  const total=parts=>parts.reduce((s,b)=>s+b.volume,0);
  close(total(rebate),total(beams),1e-10,'sponning en opleglengte volgen elkaar');
  assert(rebate[0].volume>beams[0].volume && rebate[1].volume<beams[1].volume);
  for(const change of [{nosing:7},{going:218},{stringerDepth:320,stringerUpstand:15},
    {outerLength:spec.outerLength+80},{outerDepth:spec.outerDepth+70},{stringerTopFinish:'plumb'},
    {singleQuarterOffsets:Array.from({length:16},(_,i)=>i===7?1.5:0)}]){
    const changed=get(change);
    assert.equal(changed.length,4);
    assert(changed.some((b,i)=>Math.abs(beams[i].volume-b.volume)>1e-9),JSON.stringify(change));
    for(const b of changed)tessellate({faces:b.meshFaces,label:b.id},p=>[p.x,p.y,p.z],{expectedVolumeMm3:b.volume*1e9});
  }
  assert(singleQuarterStringerIssue({...stair,stringerDepth:95,stringerUpstand:100}));
  for(const type of ['housed','full-contour']){
    model.joinery.type=type;
    const shop=buildWorkshop(geometry,model);
    assert.deepEqual(shop.housings.issues,[]);
    for(const wang of shop.housings.beams){
      const job=compileHousingJob(wang,model.cam,model.project);
      assert.equal(job.operations.length,wang.pockets.length);
      assert(wang.pockets.length>=5);
      pockets+=job.operations.length;
    }
  }
}
console.log(programs+' gezaagde wangen op fabrieksvolume en IFC-connecties gecontroleerd. CNC met kopsponning, maatwijziging en '+pockets+' optionele tredehuizen getoetst.');
console.log('Passing op 24 gefreesde kopvlakken bij de standaard- en de aangepaste maatvoering: '+Math.min(...gaps).toFixed(6)+' .. '+Math.max(...gaps).toFixed(6)+' mm speling in de geposte freesbanen.');
