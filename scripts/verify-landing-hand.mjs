import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import clipping from 'polygon-clipping';
import {starterProject,deriveStair,generateStairGeometry,inspectStair,stairForSystem} from '../src/stair.js';
import {readProject} from '../src/project.js';
import {buildStairDetails} from '../src/stair-details.js';
import {buildWorkshop} from '../src/workshop.js';

for(const type of ['quarter_turn','half_turn','landing']){
  for(const landingRiser of [0,5,11]){
    const left={...starterProject.stair,type,landingRiser,turnDirection:'left'};
    const right={...left,turnDirection:'right'};
    const a=generateStairGeometry(left),b=generateStairGeometry(right);
    assert.equal(a.landings[0].elevation,b.landings[0].elevation);
    assert.equal(a.landings[0].elevation,deriveStair(left).flightRisers[0]*deriveStair(left).rise);
    assert.equal(a.stringers.length,b.stringers.length);
    for(const [i,t] of a.treads.entries()){
      assert.equal(t.elevation,b.treads[i].elevation);
      const sort=points=>points.map(p=>[p.x,p.y]).sort((p,q)=>p[0]-q[0]||p[1]-q[1]);
      const actual=sort(b.treads[i].points),expected=sort(t.points.map(p=>({x:p.x,y:type==='landing'?p.y:-p.y})));
      for(let j=0;j<actual.length;j++)for(let k=0;k<2;k++)assert.ok(Math.abs(actual[j][k]-expected[j][k])<1e-8);
    }
    for(const [i,beam] of a.stringers.entries()){
      assert.ok(Math.abs(beam.length-b.stringers[i].length)<1e-8);
      if(beam.flightIndex===1)assert.ok(beam.frame.origin.z< b.dimensions.risers*b.dimensions.rise);
    }
    if(type!=='landing')for(const [i,p] of a.landings[0].points.entries())
      assert.ok(Math.abs(p.y+b.landings[0].points[i].y)<1e-8);
  }
}
console.log('Bordespeilen, vluchtbomen en links/rechts gespiegeld voor drie bordestrappen.');

for(const type of ['quarter_turn','half_turn','landing']) for(const turnDirection of ['left','right']) {
  for(const nosing of [-60,0,100]) {
    const stair={...starterProject.stair,type,turnDirection,nosing,riserBoards:'closed',
      riserJoint:'housed',landingFrame:'perimeter',landingRiser:5};
    const geometry=generateStairGeometry(stair);
    const entryBoard=buildStairDetails(stair,geometry).find(p=>p.id.endsWith('-V1-UIT-SB'));
    const back=Math.max(...entryBoard.faces.flat().map(p=>p.x));
    const members=geometry.landingFrame;
    assert.equal(members.length,4);
    const frameStart=Math.min(...members.flatMap(m=>m.points.map(p=>p.x)));
    assert(Math.abs(frameStart-back)<1e-7,'the frame begins against the back of the actual riser');
    assert.equal(geometry.landingFasteners.length,4*stair.landingScrewsPerJoint);
    for(const screw of geometry.landingFasteners) {
      const joint=geometry.landingJoints.find(j=>j.id===screw.jointId);
      const [outer,inner]=joint.members.map(id=>members.find(m=>m.id===id));
      for(const [point,member] of [[screw.head,outer],[screw.tip,inner]]) {
        for(const axis of ['x','y','z']) {
          const coordinates=member.faces.flat().map(p=>p[axis]);
          assert(point[axis]>=Math.min(...coordinates)-1e-7 && point[axis]<=Math.max(...coordinates)+1e-7,
            screw.id+' must remain in '+member.id);
        }
      }
    }
  }
}
console.log('18 bordesramen met ingefreesde stootborden: vrijstand en inschroefpunten gecontroleerd.');

const plan=points=>[points.map(({x,y})=>[x,y])];
const planArea=polys=>polys.reduce((sum,rings)=>sum+rings.reduce((value,ring)=>value+
  ring.slice(1).reduce((s,[x,y],i)=>s+(ring[i][0]*y-x*ring[i][1])/2,0),0),0);
const along=(p,d)=>p.x*d.x+p.y*d.y;
const near=(a,b,label)=>assert(Math.abs(a-b)<1e-6,label+' '+a+' / '+b);

// Cut a line in the flight direction through the actual sawn polygon.
function section(points,centre,d,lateral) {
  const n={x:-d.y,y:d.x}, station=along(centre,n)+lateral;
  return points.flatMap((a,i)=>{
    const b=points[(i+1)%points.length],v=along(a,n),w=along(b,n);
    if((v>station)===(w>station)) return [];
    return [along(a,d)+(station-v)/(w-v)*(along(b,d)-along(a,d))];
  }).sort((a,b)=>a-b);
}

let combinations=0;
for(const type of ['quarter_turn','half_turn','landing']) for(const turnDirection of ['left','right'])
for(const nosing of [-60,0,100]) for(const wel of [null,0,45,80])
for(const landingLength of [900,1000]) for(const sides of [['cut','cut'],['housed','housed'],['cut','housed']]) {
  const stair={...starterProject.stair,type,turnDirection,nosing,wel,landingLength,
    landingRiser:5,riserJoint:'rear-fixed',riserBoards:'closed',landingThickness:52,treadThickness:38,
    wellatType:wel===null?'chamfered':'none',wellatWidth:8,landingFrame:'perimeter',
    stringerLeft:sides[0],stringerRight:sides[1]};
  const g=generateStairGeometry(stair),work=buildWorkshop(g,{...starterProject,stair});
  const [lower,upper]=g.flights,landing=g.landings[0],plate=plan(landing.points);
  const incoming=work.detailParts.find(b=>b.id.endsWith('-V1-UIT-SB'));
  const outgoing=work.detailParts.find(b=>b.rearContact?.hostId===landing.id);
  const last=g.treads.filter(t=>t.flightIndex===0).at(-1);
  assert.deepEqual(work.riserJoinery.issues,[]);
  const label=[type,turnDirection,nosing,wel,landingLength,sides.join('/')].join(' ');
  const expectedNose=lower.treadCount*stair.going-nosing-(wel===null?stair.wellatWidth:0);
  const outFront=Math.min(...outgoing.planPoints.map(p=>along(p,upper.direction)));
  for(const lateral of [-350,0,350]) {
    near(section(landing.points,lower.origin,lower.direction,lateral)[0],expectedNose,label+' incoming nose');
    near(section(landing.points,upper.origin,upper.direction,lateral).at(-1),outFront,label+' plate/riser');
  }
  near(Math.max(...last.points.map(p=>p.x)),Math.min(...incoming.planPoints.map(p=>p.x)),label+' back of last tread');
  near(incoming.riserFrame.origin.z,last.elevation-last.thickness,label+' lower back overlap');
  near(outgoing.riserFrame.origin.z,landing.elevation-landing.thickness,label+' landing back overlap');
  const pockets=work.riserJoinery.pockets.filter(p=>p.hostId===landing.id);
  assert.equal(pockets.length,1,label);
  assert.equal(pockets[0].face,'underside',label);
  assert.equal(pockets[0].riserId,incoming.id,label);
  near(planArea(clipping.intersection(plate,plan(outgoing.planPoints))),0,label+' departure collision');
  for(const beam of g.stringers) {
    if(beam.flightIndex===0 && beam.profile!=='cut')
      near(planArea(clipping.intersection(plate,plan(beam.points))),0,label+' cheek notch');
    if(beam.flightIndex===1) {
      near(Math.min(...beam.vertices.map(p=>p.z)),landing.elevation,label+' upper bearing elevation');
      const foot=beam.meshFaces.find(f=>f.every(p=>Math.abs(p.z-landing.elevation)<1e-6));
      assert(planArea(clipping.intersection(plate,plan(foot)))>0,label+' missing bearing');
    }
  }
  for(const rim of g.landingFrame) {
    near(planArea(clipping.difference(plan(rim.points),plate)),0,label+' exposed rim');
    near(planArea(clipping.intersection(plan(rim.points),plan(incoming.planPoints))),0,label+' incoming rim collision');
  }
  combinations++;
}
console.log(combinations+' bordesuitvoeringen met achterbevestiging gecontroleerd op wel, groef, plaatcontour, oplegging en vrijstand.');

const source=JSON.parse(readFileSync(new URL('../examples/halfslag-bordes-stairplan.oss.json',import.meta.url)));
const model=readProject(source);
const legacy=structuredClone(source);
delete legacy.stair.returnFlightOffset;
assert.equal(readProject(legacy).stair.returnFlightOffset,0);
for(const turnDirection of ['left','right']) {
  const stair={...model.stair,turnDirection,riserBoards:'closed',riserJoint:'full-contour'};
  const make=offset=>{
    const s={...stair,returnFlightOffset:offset};
    const g=generateStairGeometry(s);
    return buildWorkshop(g,{...model,stair:s,joinery:{...model.joinery,type:'full-contour'}});
  };
  const reference=make(0);
  for(const offset of [-40,40]) {
    const w=make(offset);
    assert.deepEqual(w.housings.issues,[]);
    assert.deepEqual(w.riserJoinery.issues,[]);
    const upper=w.flights[1], lower=w.flights[0], deck=w.landings[0];
    const firstBoard=w.detailParts.find(p=>p.rearContact?.hostId===deck.id);
    const face=Math.min(...firstBoard.planPoints.map(p=>along(p,upper.direction)));
    near(section(deck.points,upper.origin,upper.direction,0).at(-1),face,'retourstootbord sluit tegen bordes');
    near(section(deck.points,lower.origin,lower.direction,0)[0],1115,'inkomende bordesneus');
    near(Math.max(...deck.points.map(p=>p.x)),1979,'achterkant bordes');
    assert.equal(w.treads.filter(t=>t.flightIndex===1).length,6);
    for(const [i,tread] of w.treads.entries()) {
      const dx=tread.flightIndex===1?offset:0;
      near(tread.frontEdge[0].x-reference.treads[i].frontEdge[0].x,dx,tread.id);
      near(tread.elevation,reference.treads[i].elevation,tread.id);
    }
    for(const [i,beam] of w.housings.beams.entries()) {
      const original=reference.housings.beams[i],dx=beam.flightIndex===1?offset:0;
      near(beam.frame.origin.x-original.frame.origin.x,dx,beam.id);
      assert.equal(beam.pockets.length,original.pockets.length);
      for(const [j,pocket] of beam.pockets.entries()) {
        const before=original.pockets[j];
        assert.equal(pocket.id,before.id);
        for(const axis of ['x','y']) {
          const min=points=>Math.min(...points.map(p=>p[axis]));
          const max=points=>Math.max(...points.map(p=>p[axis]));
          for(const bound of [min,max]) {
            near(bound(pocket.contour),bound(before.contour),'lokale freescontour '+pocket.id);
            near(bound(pocket.worldContour)-bound(before.worldContour),axis==='x'?dx:0,'gemonteerde freescontour '+pocket.id);
          }
        }
      }
    }
  }
  const errors=s=>inspectStair(s).filter(f=>f.level==='error').map(f=>f.title);
  assert(errors({...stair,returnFlightOffset:864}).includes('Retourvlucht mist het bordes'));
  assert(errors({...stair,returnFlightOffset:829,landingFrame:'perimeter'}).includes('Bordesraam past niet onder de retourvlucht'));
  assert.deepEqual(errors({...stair,returnFlightOffset:40,landingFrame:'perimeter',landingStringerJoint:'frame'}),[]);
  for(const material of ['glass','grating','clt'])
    assert.equal(stairForSystem(stair,material).returnFlightOffset,0);
}
console.log('Versprongen halfslagen links/rechts: zes retourtreden, stootbord, bordes en lokale en gemonteerde freescontouren gecontroleerd.');

for(const turnDirection of ['left','right']) {
  const stair={...starterProject.stair,type:'quarter_turn',turnDirection,riserBoards:'closed',riserJoint:'rear-fixed',
    landingLength:900,stringerDepth:100,nosing:-60,wel:80};
  const missing=s=>inspectStair(s).filter(f=>f.title==='Wangvoet mist het bordes');
  assert.equal(missing(stair).length,1,'De korte binnenwang mist de hoek van het bordes.');
  assert.deepEqual(missing({...stair,landingLength:1000}),[],'Een langer bordes geeft weer oplegging.');
}
