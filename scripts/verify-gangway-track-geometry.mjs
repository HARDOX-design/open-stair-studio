import assert from 'node:assert/strict';
import { buildGangwayTrack,trackFields,trackAxleExtension } from '../src/components/gangway-track.js';
import {boundsOf,signedMeshVolume} from '../src/components/solids.js';
const p0={...Object.fromEntries(trackFields.map(f=>[f.key,f.default])),sectionWidth:60,hingePinDiameter:35,
  span:4000,offset:-300,waterLow:-400,waterHigh:500,waterNow:0,width:1000,trackMin:3500,
  trackMax:4500,rollerBearingSpan:90,rollerAxleDiameter:30};
function build(overrides={}){
  const p={...p0,...overrides},parts=[];
  const L=Math.hypot(p.span,p.offset);
  const x=z=>Math.sqrt(L*L-z*z);
  const pose=h=>({sin:h/L,cos:x(h)/L,horizontal:x(h),grade:Math.abs(h/x(h)*100)});
  const levels=[p.waterLow,p.waterHigh,Math.max(p.waterLow,Math.min(p.waterHigh,-p.offset))];
  const states=levels.map(level=>pose(p.offset+level));
  const order=states.slice().sort((a,b)=>a.horizontal-b.horizontal);
  const {sin,cos}=pose(p.offset+p.waterNow);
  const model=buildGangwayTrack(p,{L,states,steep:order[0],flat:order.at(-1),
    at:(s,y,z)=>({x:cos*s-sin*z,y,z:sin*s+cos*z-150}),
    add:(id,label,kind,material,faces,meta)=>parts.push({id,label,kind,material,faces,...meta})});
  return {model,parts,p,L};
}
const status=(m,key)=>m.checks.find(c=>c.id===key)?.status;
for(const waterNow of [-400,100,300,500]){
  const {p,model,parts,L}=build({waterNow});
  assert.equal(model.geometryOk,true);
  const bounds=id=>boundsOf(parts.filter(part=>part.id===id));
  for(const item of parts){
    assert.equal(item.supportFrame,'ark');
    const vertices=item.faces.flat(),faces=item.faces.map((_,i)=>[0,1,2,3].map(n=>4*i+n));
    assert(signedMeshVolume(vertices,faces)>0,item.id);
  }
  for(const side of ['L','R']){
    const contact=bounds(side+'Rolbaan'),keeper=bounds(side+'Vanglip');
    const wheelZ=p.offset+waterNow-150;
    assert.equal(contact.zmax,wheelZ-60);
    assert.equal(keeper.zmin,wheelZ+p.rollerAxleDiameter/2+p.keeperGap);
    const y=side==='L'?p.sectionWidth/2:p.width-p.sectionWidth/2;
    const sign=side==='L'?-1:1;
    const tip=y+sign*((p.rollerBearingSpan+14)/2+trackAxleExtension(p));
    const overlap=sign*(tip-(side==='L'?keeper.ymax:keeper.ymin));
    assert.equal(overlap,p.keeperOverlap);
    for(let i=0;i<=600;i++){
      const level=p.waterLow+(p.waterHigh-p.waterLow)*i/600;
      for(const lift of [0,p.keeperGap/2,p.keeperGap]){
        const x=Math.sqrt(L*L-(p.offset+level+lift)**2);
        assert(x-p.rollerAxleDiameter/2>=keeper.xmin+p.trackEndReserve);
        assert(x+p.rollerAxleDiameter/2<=keeper.xmax-p.trackEndReserve);
        assert(model.travel.captureMinX<=x+1e-8 && model.travel.captureMaxX>=x-1e-8);
      }
    }
  }
}
assert.equal(status(build({trackMax:4050}).model,'track-ends'),'fail');
assert.equal(status(build({keeperGap:50,waterHigh:4290,trackMin:0,trackMax:5000}).model,'capture-reach'),'fail');
assert.equal(status(build({sideDrift:20}).model,'capture-side'),'fail');
assert.equal(status(build({trackWidth:80,sideDrift:5}).model,'track-tread'),'fail');
assert.equal(status(build({keeperOverlap:12}).model,'capture-width'),'fail');
assert.equal(status(build({trackMode:'open'}).model,'capture-ends'),undefined);
assert.equal(build({trackMode:'open'}).parts.length,4);
console.log('Rolbaan- en vangprofielen: gesloten werkelijk materiaal, arkvast peil, zijoverlap en continue asbaan getoetst.');
