import assert from 'node:assert/strict';
import {gangway} from '../src/components/gangway.js';

const defaults=Object.fromEntries(gangway.fields.map(f=>[f.key,f.default]));
function massCentre(part){
  let vol=0,sx=0,sz=0;
  for(const [a,...tail] of part.faces)for(let k=1;k<tail.length;k++){
    const b=tail[k-1],c=tail[k];
    const v=(a.x*(b.y*c.z-b.z*c.y)+a.y*(b.z*c.x-b.x*c.z)+a.z*(b.x*c.y-b.y*c.x))/6;
    vol+=v;sx+=v*(a.x+b.x+c.x)/4;sz+=v*(a.z+b.z+c.z)/4;
  }
  assert.ok(vol>0,'volume '+part.id);
  return {x:sx/vol,z:sz/vol,F:vol*(part.material==='timber'?700:7850)*9.81e-9};
}
let cases=0;
for(const settings of [{waterLow:-800,waterHigh:1100},{offset:1200,waterLow:-400,waterHigh:1200,deck:'steel',sectionDepth:90},{span:2000,waterLow:-1500,waterHigh:1400}]){
  const p={...defaults,...settings,pointLoad:3.5};
  const L=Math.hypot(p.span,p.offset),I=(p.sectionWidth*p.sectionDepth**3-(p.sectionWidth-2*p.sectionWall)*(p.sectionDepth-2*p.sectionWall)**3)/12;
  const envelope=gangway.build(p);
  assert.ok(envelope.structural);
  const demands=Object.fromEntries(envelope.structural.checks.map(q=>[q.id,q.demand]));
  for(let n=0;n<=20;n++){
    const waterNow=p.waterLow+(p.waterHigh-p.waterLow)*n/20;
    const model=gangway.build({...p,waterNow});
    const angle=Math.asin((p.offset+waterNow)/L),co=Math.cos(angle),si=Math.sin(angle);
    const roof=Math.max(...model.parts.find(v=>v.id==='deck0').faces.flat().map(v=>(v.z+150)*co-v.x*si));
    assert.ok(100*Math.abs(Math.tan(angle))<=demands.slope+1e-8);
    const dead=[];
    for(const part of model.parts){
      if(part.supportFrame==='ark'||part.id.startsWith('R') || part.id.startsWith('LWang'))continue;
      const c=massCentre(part);
      const s=c.x*co+(c.z+150)*si;
      if(part.id.startsWith('deck'))c.F/=2;
      if(part.id==='Lbeam'||part.id.includes('rail')){
        // Actual uniform members, decomposed into station loads.
        const h=-c.x*si+(c.z+150)*co;
        for(let i=0;i<32;i++)dead.push({s:L*(i+.5)/32,x:L*(i+.5)/32*co-h*si,F:c.F/32});
      }else dead.push({s,x:c.x,F:c.F});
    }
    const area=Array.from({length:32},(_,i)=>({s:L*(i+.5)/32,F:p.variableLoad*p.width/2000*L/32}));
    const overhang=p.sectionWidth/2/(p.width-p.sectionWidth);
    const edgeCases=[1+overhang,-overhang].flatMap(factor=>Array.from({length:9},(_,i)=>[{s:L*i/8,F:p.pointLoad*1000*factor}]));
    for(const q of [area,...edgeCases]){
      const applied=q.map(v=>({...v,x:v.s*co-roof*si}));
      const lowerLoads=[...dead,...applied.map(v=>({...v,F:v.F*p.designGammaQ}))];
      const lowerRoll=lowerLoads.reduce((sum,v)=>sum+v.F*v.x/(L*co),0);
      const lowerPin=lowerLoads.reduce((sum,v)=>sum+v.F,0)-lowerRoll;
      assert.ok(-Math.min(lowerRoll,lowerPin)<=demands.contact+1e-5);
      for(const uls of [true,false]){
        const loads=[...dead.map(v=>({...v,F:v.F*(uls?p.designGammaG:1)})),...applied.map(v=>({...v,F:v.F*(uls?p.designGammaQ:1)}))];
        const roller=loads.reduce((sum,v)=>sum+v.F*v.x/(L*co),0);
        const pin=loads.reduce((sum,v)=>sum+v.F,0)-roller;
        if(uls){
          assert.ok(Math.max(pin,roller)<=demands.hinge*1000+1e-5);
          assert.ok(Math.max(pin,roller)<=demands.roller*1000+1e-5);
        }
        let midDeflection=0;
        for(let j=0;j<64;j++){
          const s=L*(j+.5)/64;
          const M=loads.reduce((sum,v)=>v.s<=s?sum-v.F*(s*co-v.x):sum,pin*s*co);
          if(uls)assert.ok(Math.abs(M)<=demands.bend*1e6+1e-4);
          midDeflection+=M*Math.min(s,L-s)/2*(L/64)/(210000*I);
        }
        if(!uls)assert.ok(Math.abs(midDeflection)<=demands.sag+.005);
      }
      cases++;
    }
  }
}
console.log(cases+' onafhankelijke belastingsgevallen binnen peilomhullingen; massacentra uit 3D-volumes, verticale evenwichtsvergelijkingen en virtuele arbeid.');
