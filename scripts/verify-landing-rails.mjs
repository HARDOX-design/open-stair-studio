import assert from 'node:assert/strict';
import { starterProject, generateStairGeometry } from '../src/stair.js';
import { buildStairDetails } from '../src/stair-details.js';

const near=(a,b,label)=>assert(Math.abs(a-b)<1e-5,label+' '+a+' / '+b);
function stations(part) {
  if(part.axisPath) return part.axisPath;
  // Round basic posts have no published centreline. The horizontal centre
  // and the lowest/highest Z of the sawn solid also mirror between hands.
  const points=part.faces.flat();
  const bounds=axis=>[Math.min(...points.map(p=>p[axis])),Math.max(...points.map(p=>p[axis]))];
  const center=axis=>bounds(axis).reduce((a,b)=>(a+b)/2);
  return bounds('z').map(z=>({x:center('x'),y:center('y'),z}));
}
for(const type of ['quarter_turn','half_turn']) for(const timberDetail of ['basic','classic','modern']) {
  for(const landingStringerJoint of ['frame','deck']) for(const inside of [false,true]) {
    const sides=['left','right'].map(turnDirection=>{
      const railSide=inside?turnDirection:(turnDirection==='left'?'right':'left');
      const stair={...starterProject.stair,type,turnDirection,railSide,timberDetail,landingStringerJoint,
        landingFrame:'perimeter',riserBoards:'open'};
      const g=generateStairGeometry(stair);
      const parts=buildStairDetails(stair,g);
      if(timberDetail==='basic') {
        const path=parts.find(p=>p.role==='handrail').axisPath;
        const entry=path[1],exit=path.at(-2);
        if(type==='quarter_turn') {
          near(path[2].x,inside?entry.x:exit.x,'quarter corner X');
          near(path[2].y,inside?exit.y:entry.y,'quarter corner Y');
        } else {
          const reach=inside?entry.x+Math.min(150,stair.landingLength/2):
            Math.max(...g.landings[0].points.map(p=>p.x))-stair.stringerThickness/2;
          near(path[2].x,reach,'half landing entry X');
          near(path[3].x,reach,'half landing exit X');
          near(path[2].y,entry.y,'half landing entry Y');
          near(path[3].y,exit.y,'half landing exit Y');
        }
      }
      return parts;
    });
    const [left,right]=sides;
    assert(left.some(p=>p.role==='handrail') && left.some(p=>['post','newel'].includes(p.role)));
    assert.deepEqual(left.map(p=>p.role),right.map(p=>p.role));
    for(const [i,part] of left.entries()) {
      const mirrored=right[i],a=stations(part),b=stations(mirrored);
      assert.equal(a.length,b.length,part.id);
      near(part.lengthMm,mirrored.lengthMm,part.id+' length');
      for(const [j,p] of a.entries()) {
        near(p.x,b[j].x,part.id+' X');
        near(p.y,-b[j].y,part.id+' Y');
        near(p.z,b[j].z,part.id+' Z');
      }
    }
  }
}
console.log('Binnen- en buitenleuningen en stijlen op 24 spiegelparen van bordestrappen gecontroleerd.');

for(const turnDirection of ['left','right']) for(const returnFlightOffset of [-300,40,300,500]) {
  for(const timberDetail of ['basic','classic','modern']) {
    const stair={...starterProject.stair,type:'half_turn',width:858,laneGap:62,going:223,risers:13,
      floorHeight:2600,wel:30,nosing:0,landingLength:864,landingRiser:6,stringerThickness:32,
      turnDirection,returnFlightOffset,timberDetail,railSide:'both'};
    const g=generateStairGeometry(stair),deck=g.landings[0];
    const upperY=g.flights[1].origin.y;
    const posts=buildStairDetails(stair,g).filter(p=>['post','newel','baluster'].includes(p.role))
      .map(p=>stations(p)[0]).filter(p=>Math.abs(p.z-deck.elevation)<1e-6);
    assert(posts.length>0);
    for(const foot of posts) {
      const edge=deck.points.filter(p=>Math.abs(p.y-(foot.y/upperY>.5?upperY:0))<=stair.width/2);
      const front=Math.min(...edge.map(p=>p.x)),back=Math.max(...edge.map(p=>p.x));
      assert(foot.x>=front && foot.x<=back,'leuningstijl buiten bordes bij '+returnFlightOffset+' mm');
    }
  }
}
console.log('Stijlassen op beide bordeshelften gecontroleerd voor 24 versprongen leuninguitvoeringen.');
