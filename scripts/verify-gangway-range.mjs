import assert from 'node:assert/strict';
import { gangway } from '../src/components/gangway.js';
import { newInstance, emptyWell, readWell, assembleComponent } from '../src/stairwell.js';

const defaults=Object.fromEntries(gangway.fields.map(f=>[f.key,f.default]));
const row=(a,key)=>a.structural.checks.find(c=>c.id===key);
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7,actual+' != '+expected);
const center=part=>{
  const vertices=part.faces.flat();
  return Object.fromEntries(['x','y','z'].map(k=>[k,(Math.min(...vertices.map(v=>v[k]))+Math.max(...vertices.map(v=>v[k])))/2]));
};
for(const [low,high] of [[-400,500],[550,900],[-950,-800],[300,300]]){
  const level=Math.min(high,Math.max(low,-defaults.offset)),L=Math.hypot(defaults.span,defaults.offset);
  const model=gangway.build({waterLow:low,waterHigh:high,waterNow:low});
  let worstSlope=0,maxRoll=-Infinity,minRoll=Infinity;
  for(const waterNow of [level,...Array.from({length:201},(_,i)=>low+(high-low)*i/200)]){
    const Y=defaults.offset+waterNow,X=Math.sqrt(L*L-Y*Y);
    worstSlope=Math.max(worstSlope,100*Math.abs(Y/X));
    minRoll=Math.min(minRoll,X);maxRoll=Math.max(maxRoll,X);
  }
  close(row(model,'slope').demand,worstSlope);
  close(model.metrics.find(m=>m.label==='Roltraject over peilbereik').value,maxRoll-minRoll);
  for(const waterNow of [low,level,high]){
    const a=gangway.build({waterLow:low,waterHigh:high,waterNow});
    const pin=center(a.parts.find(p=>p.id==='LScharnier')),roller=center(a.parts.find(p=>p.id==='LLooprol'));
    close(pin.x,0);close(pin.z,-150);close(roller.z-pin.z,defaults.offset+waterNow);
    close(Math.hypot(roller.x-pin.x,roller.z-pin.z),L);
    assert.deepEqual(a.structural,model.structural);
  }
}
const L=4000,flat={span:L,offset:0,waterLow:0,waterHigh:0,trackMode:'open'};
const base=gangway.build({...flat,pointLoad:0,variableLoad:0});
const point=gangway.build({...flat,pointLoad:10,variableLoad:0});
const I=(60*140**3-50*130**3)/12;
close(row(point,'sag').demand-row(base,'sag').demand,10000*(1+30/940)*L**3/(48*210000*I));
close(row(point,'bend').demand-row(base,'bend').demand,1.5*10000*(1+30/940)*L/4e6);
close(row(point,'roller').demand-row(base,'roller').demand,15*(1+30/940));
assert.equal(row(base,'hinge').status,'open');
assert.equal(row(gangway.build({...flat,hingeRd:.1}),'hinge').status,'fail');
assert.equal(row(gangway.build({...flat,rollerRd:100}),'roller').status,'pass');
assert.equal(row(gangway.build({...flat,trackMax:3900}),'track').demand,100);
for(const invalid of [{waterLow:1000},{waterNow:1000},{span:1500,waterHigh:3000},{sectionWidth:40,sectionWall:20}]){
  const model=gangway.build(invalid);
  assert.ok(model.issues.some(v=>v.level==='error'));assert.equal(model.structural,undefined);
}
const saved=newInstance('gangway',emptyWell);
saved.params={span:4000,offset:-300,width:1000,deck:'timber'};
const reopened=readWell({...emptyWell,instances:[saved]});
assert.equal(assembleComponent(reopened.instances[0],reopened).structural.checks.length,gangway.build().structural.checks.length);


const stressModel=gangway.build({...flat,pointLoad:10,hingePinDiameter:30,rollerAxleDiameter:28,hingePinTau:100});
const reaction=row(stressModel,'roller').demand*1000;
close(row(stressModel,'pin-shear').demand,2*reaction/(Math.PI*30**2));
close(row(stressModel,'pin-bend').demand,reaction*(16+4+10)*8/(Math.PI*30**3));
close(row(stressModel,'eye-bearing').demand,reaction/(30*16));
close(row(stressModel,'axle-bend').demand,reaction*90*8/(Math.PI*28**3));
const nearVertical=gangway.build({span:1500,offset:0,waterLow:0,waterHigh:1499,waterNow:0});
assert.equal(row(nearVertical,'contact').status,'fail');

for(const [key,diameter,span] of [['pin-sag',30,30],['axle-sag',28,90]]){
  const noP=gangway.build({...flat,pointLoad:0,variableLoad:0,hingePinDiameter:30,rollerAxleDiameter:28});
  const withP=gangway.build({...flat,pointLoad:10,variableLoad:0,hingePinDiameter:30,rollerAxleDiameter:28});
  const increase=10000*(1+30/940);
  close(row(withP,key).demand-row(noP,key).demand,1000*increase*span**3/(48*210000*Math.PI*diameter**4/64));
}
for(const p of [defaults,{...defaults,waterNow:400,hingePinDiameter:90,rollerAxleDiameter:75}]){
 const a=gangway.build(p);
 for(const part of a.parts){
  const edges=new Map();
  for(const face of part.faces){
   for(let j=0;j<face.length;j++){
    const u=JSON.stringify(face[j]),v=JSON.stringify(face[(j+1)%face.length]);
    assert.notEqual(u,v,part.id);
    const key=[u,v].sort().join('|');edges.set(key,(edges.get(key)??0)+(u<v?1:-1));
   }
  }
  assert.ok([...edges.values()].every(count=>count===0),part.id+' must be a closed oriented shell.');
 }
}
console.log('Loopbrug: 4 peilbereiken, inwendige extrema, vaste pen, koker-/pen-/rolasstatica, boringen, productcapaciteiten, contactverlies en oud project bevestigd.');
