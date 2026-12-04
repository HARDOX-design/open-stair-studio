import assert from 'node:assert/strict';
import {gangway} from '../src/components/gangway.js';

const defaults=Object.fromEntries(gangway.fields.map(field=>[field.key,field.default]));
const settings={...defaults,span:3000,width:700,sectionWidth:150,offset:-400,
  waterLow:-600,waterHigh:1100,trackMin:2300,trackMax:3600,pointLoad:25};
const checked=(model,id)=>{
  assert.ok(model.structural,JSON.stringify(model.issues));
  const row=model.structural.checks.find(check=>check.id===id);
  assert.ok(row,'Missing check '+id);
  return row;
};

// For a uniform body use signed tetrahedra directly in gravity coordinates.
// Symmetry splits a centred tread equally. Each longitudinal member carries
// its own permanent loads. The shore cheeks and hull-mounted tracks stay fixed.
function gravity(part) {
  let volume=0, first=0;
  for(const [a,...rest] of part.faces) for(let j=1;j<rest.length;j++) {
    const b=rest[j-1], c=rest[j];
    const v=(a.x*(b.y*c.z-b.z*c.y)+a.y*(b.z*c.x-b.x*c.z)+a.z*(b.x*c.y-b.y*c.x))/6;
    volume+=v;
    first+=v*(a.x+b.x+c.x)/4;
  }
  assert.ok(volume>0,part.id);
  return {x:first/volume,kN:volume*9.81e-12*(part.material==='timber'?700:7850)};
}

const axisLength=Math.hypot(settings.span,settings.offset);
let cases=0, highestTension=0;
const reference=gangway.build(settings);
for(const level of [...Array.from({length:31},(_,i)=>settings.waterLow+(settings.waterHigh-settings.waterLow)*i/30),-settings.offset]) {
  const local=gangway.build({...settings,waterNow:level});
  const axisX=Math.sqrt(axisLength**2-(settings.offset+level)**2);
  const midpoints=local.parts.filter(part=>/^deck\d+$/.test(part.id));
  const treadTopX=(part,end)=>{
    const points=part.faces.flat().map(p=>({...p,s:(p.x*axisX+(p.z+150)*(settings.offset+level))/axisLength,
      up:((p.z+150)*axisX-p.x*(settings.offset+level))/axisLength}));
    const highest=Math.max(...points.map(p=>p.up));
    const top=points.filter(p=>Math.abs(p.up-highest)<1e-6);
    return top.sort((a,b)=>a.s-b.s).at(end).x;
  };
  const entry=treadTopX(midpoints[0],0), exit=treadTopX(midpoints.at(-1),-1);
  const base=midpoints.map(part=>{const c=gravity(part);return {...c,kN:c.kN/2};});
  const moving=/^L(?:beam|rail\d+|post\d+|Rolplaat|Rolwang-?1|Looprol|Rolas|Oog|Scharnier)$/;
  for(const part of local.parts.filter(part=>moving.test(part.id)))base.push(gravity(part));
  const yLeft=settings.sectionWidth/2, yRight=settings.width-yLeft;
  for(const side of ['L','R']) for(const y of [0,settings.width]) for(let i=0;i<=12;i++) {
    const share=side==='L'?(yRight-y)/(yRight-yLeft):(y-yLeft)/(yRight-yLeft);
    const q={x:entry+(exit-entry)*i/12,kN:settings.pointLoad*share*settings.designGammaQ};
    for(const [support,arm] of [['roller',x=>x/axisX],['hinge',x=>1-x/axisX]]) {
      const dead=base.reduce((acc,p)=>acc+p.kN*arm(p.x),0);
      const up=Math.max(0,-(dead+q.kN*arm(q.x)));
      highestTension=Math.max(highestTension,up);
      const row=checked(reference,support+'-uplift-'+side);
      assert.equal(row.unit,'kN');
      assert.ok(row.demand+1e-5>=up,support+' '+side+' at '+level+' mm: '+row.demand+' < '+up);
    }
    cases++;
  }
}
assert.ok(highestTension>1,'Test must actually lift an unloaded corner');
console.log(cases+' excentrische lastposities getoetst aan afzonderlijke opwaartse reactiekrachten; hoogste onafhankelijke trekreactie '+highestTension.toFixed(2)+' kN.');

function compareUnchangedEnvelope(first,second) {
  for(const key of ['roller-uplift-L','roller-uplift-R','hinge-uplift-L','hinge-uplift-R']){
    assert.deepEqual(checked(first,key),checked(second,key),'Moving the preview changed '+key);
  }
}
compareUnchangedEnvelope(reference,gangway.build({...settings,waterNow:settings.waterLow}));
compareUnchangedEnvelope(reference,gangway.build({...settings,waterNow:settings.waterHigh}));

// Stop just short of the horizontal position, even though both end stations
// are inside the track. A check of the two ends alone would incorrectly pass.
const longest=Math.hypot(settings.span,settings.offset);
const projection=level=>Math.sqrt(longest**2-(settings.offset+level)**2);
const endpoints=Math.max(projection(settings.waterLow),projection(settings.waterHigh));
const insufficient=gangway.build({...settings,trackMax:Math.floor((longest+endpoints)/2)});
assert.equal(checked(insufficient,'track').status,'fail');

function bounds(model,id){
  const vertices=model.parts.find(p=>p.id===id).faces.flat();
  return Object.fromEntries(['x','y','z'].map(axis=>[axis,
    [Math.min(...vertices.map(p=>p[axis])),Math.max(...vertices.map(p=>p[axis]))]]));
}
function overlap(a,b){return Math.max(0,Math.min(a[1],b[1])-Math.max(a[0],b[0]));}

let clearanceCases=0;
const captured={...settings,trackMode:'captured',captureFactor:1,keeperGap:24,sideDrift:7,trackWidth:200};
for(let i=0;i<=24;i++){
  const waterNow=captured.waterLow+(captured.waterHigh-captured.waterLow)*i/24;
  const model=gangway.build({...captured,waterNow});
  for(const side of ['L','R']){
    const lip=bounds(model,side+'Vanglip'), axle=bounds(model,side+'Rolas');
    const axleRadius=captured.rollerAxleDiameter/2;
    const axleZ=(axle.z[0]+axle.z[1])/2;
    assert.ok(Math.abs((lip.z[0]-axleRadius)-axleZ-captured.keeperGap)<0.02);
    for(const dy of [-captured.sideDrift,0,captured.sideDrift]){
      assert.ok(overlap(axle.y.map(y=>y+dy),lip.y)>=captured.keeperMinOverlap-1e-8);
      for(let j=0;j<=8;j++){
        const levelDelta=captured.offset+waterNow+captured.keeperGap*j/8;
        const x=Math.sqrt(axisLength**2-levelDelta**2);
        assert.ok(x-axleRadius>=lip.x[0]+captured.trackEndReserve);
        assert.ok(x+axleRadius<=lip.x[1]-captured.trackEndReserve);
        clearanceCases++;
      }
    }
  }
}
assert.equal(checked(gangway.build({...captured,keeperOverlap:11}),'capture-width').status,'fail');
for(const [id,key] of [
  ['roller-uplift-L','keeperRd'],['track-anchor-R','trackAnchorRd'],['keeper-bearing-L','keeperAxleRd'],
  ['hinge-uplift-R','hingeAnchorUpRd'],['track-down-L','trackDownRd'],['track-substrate-R','trackSubstrateRd']
]){
  assert.equal(checked(gangway.build({...captured,[key]:0}),id).status,'open');
  assert.equal(checked(gangway.build({...captured,[key]:.01}),id).status,'fail');
  assert.equal(checked(gangway.build({...captured,[key]:1000}),id).status,'pass');
}
assert.equal(checked(gangway.build({...captured,trackMode:'open'}),'roller-uplift-R').status,'fail');
console.log(clearanceCases+' ruimtelijke asposities onder de getekende vanglip; randgevallen overlap, eindreserve, open baan en ontbrekende weerstanden getoetst.');

// Put pressure only where the actual two-dimensional influence surface unloads
// the support. Include a reversed pressure case and intermediate keeper travel.
// Use deck-surface tributary area and independent numerical integration.
const wind={...captured,pointLoad:0,upliftLoad:12,variableLoad:8};
const envelope=gangway.build(wind);
let pressureCases=0;
for(const level of [wind.waterLow,-wind.offset,wind.waterHigh]){
  for(const gap of [0,wind.keeperGap/2,wind.keeperGap]){
    const z=wind.offset+level+gap;
    const run=Math.sqrt(axisLength**2-z**2);
    const geometry=gangway.build({...wind,waterHigh:wind.waterHigh+wind.keeperGap,waterNow:level+gap});
    const top=Math.max(...geometry.parts.find(p=>p.id==='deck0').faces.flat().map(p=>((p.z+150)*run-p.x*z)/axisLength));
    for(const pressure of [wind.variableLoad,-wind.upliftLoad]){
      for(const side of ['L','R']) for(const support of ['roller','hinge']){
        const arm=x=>support==='roller'?x/run:1-x/run;
        // Exact weight distribution for the movable side, including tread halves.
        let reaction=0;
        for(const part of geometry.parts){
          if(part.supportFrame==='ark'||part.id.startsWith('R')||part.id.startsWith('LWang'))continue;
          const weight=gravity(part);
          reaction+=weight.kN*arm(weight.x)*(part.id.startsWith('deck')?.5:1);
        }
        const ny=32,ns=32;
        for(let i=0;i<ns;i++) for(let j=0;j<ny;j++){
          const x=(i+.5)*run/ns-top*z/axisLength;
          const y=(j+.5)*wind.width/ny;
          const fraction=(y-wind.sectionWidth/2)/(wind.width-wind.sectionWidth);
          const influence=arm(x)*(side==='R'?fraction:1-fraction);
          reaction+=Math.min(0,influence*wind.designGammaQ*pressure*axisLength*wind.width*1e-6/(ns*ny));
        }
        assert.ok(-reaction<=checked(envelope,support+'-uplift-'+side).demand+1e-5);
        pressureCases++;
      }
    }
  }
}
console.log(pressureCases+' partiële druk- en opwaartse vlaklastgevallen met ongunstige positie, ook tijdens opnemen van de vrije slag.');

const factor=2.3;
const impact=gangway.build({...captured,captureFactor:factor,keeperSpread:40});
const staticBase=gangway.build({...captured,captureFactor:1,keeperSpread:40});
for(const key of ['capture-action','track-anchor','keeper-strip','keeper-axle','keeper-bearing']){
  for(const side of ['L','R']){
    const code=key+'-'+side;
    assert.ok(Math.abs(checked(impact,code).demand/checked(staticBase,code).demand-factor)<1e-8,code);
  }
}
assert.equal(checked(gangway.build({...captured,captureFactor:0,keeperRd:1000}),'capture-action-L').status,'open');
assert.equal(gangway.build({...captured,captureFactor:.9}).structural,undefined);
