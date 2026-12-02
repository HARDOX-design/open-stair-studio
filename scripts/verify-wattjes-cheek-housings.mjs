import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readProject,aaQuarterExample} from '../src/project.js';
import {generateStairGeometry,inspectStair} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {compileHousingJob} from '../src/housing-cam.js';

const example=readProject(JSON.parse(readFileSync(new URL('../examples/kwartslag-bordes-1350.oss.json',import.meta.url))));
function machine(stairOverrides={},joineryOverrides={}) {
  const stair={...example.stair,riserJoint:'rear-butt',...stairOverrides};
  const model={...example,stair,joinery:{...example.joinery,...joineryOverrides}};
  return buildWorkshop(generateStairGeometry(stair),model);
}
const near=(actual,expected,name)=>assert(Math.abs(actual-expected)<.001,`${name}: ${actual} / ${expected}`);
const span=(points,axis)=>points.reduce(([min,max],p)=>{
  const v=p.x*axis.x+p.y*axis.y+(p.z??0)*(axis.z??0);
  return [Math.min(min,v),Math.max(max,v)];
},[Infinity,-Infinity]);
const range=(points,axis)=>{const [min,max]=span(points,axis);return max-min;};
const up={x:0,y:0,z:1};
let heads=0;
for(const turnDirection of ['left','right']) for(const nosing of [-35,0,25,40]) {
  const w=machine({turnDirection,nosing,riserGrooveDepth:0});
  assert.deepEqual(w.housings.issues,[]);
  assert.deepEqual(w.riserJoinery.issues,[]);
  const boards=w.detailParts.filter(p=>p.role==='riser');
  assert.equal(boards.length,18);
  assert.equal(w.riserJoinery.pockets.length,34);
  assert(w.riserJoinery.pockets.every(p=>p.fullContour && p.hostKind==='stringer' && p.face==='inside'));
  for(const [index,board] of boards.entries()) {
    const upper=w.treads.find(t=>t.id===board.upperButtHostId)??w.landings.find(l=>l.id===board.upperButtHostId);
    const lower=[...w.treads,...w.landings].find(p=>p.id===board.rearContact?.hostId);
    const [bottom,top]=span(board.faces.flat(),up);
    near(bottom,lower?lower.elevation-lower.thickness:0,board.id+' voet');
    near(top,upper?upper.elevation-upper.thickness:example.stair.floorHeight,board.id+' bovenrand');
    if(index===boards.length-1) {
      assert.equal(board.joineryFeatures.length,0);
      assert(board.jointNotes.some(note=>note.includes('buiten de kop')));
      continue;
    }
    assert.equal(board.joineryFeatures.length,2);
    near(board.stockLengthMm,800+2*11.8,board.id+' zaaglengte');
    for(const f of board.joineryFeatures) {
      const job=w.housings.beams.find(j=>j.id===f.hostId);
      for(const actual of [f.tongueWorldContour,f.tipWorldContour]) {
        near(range(actual,board.riserFrame.xAxis),18,board.id+' volhout');
        near(range(actual,up),top-bottom,board.id+' volle hoogte');
      }
      const tip=span(f.tipWorldContour,job.frame.zAxis)[0];
      const mouth=span(f.tongueWorldContour,job.frame.zAxis)[0];
      near(mouth-tip,11.8,board.id+' insteek');
      near(f.depth,12,board.id+' huisdiepte');
      for(const p of f.contour) for(const {a,b,c,d} of job.stockPlanes) {
        assert(a*p.x+b*p.y<=d+Math.max(0,c*f.depth)+.0001,board.id+' huis door de wangrand');
      }
      heads++;
    }
  }
  const firstAbove=boards.find(b=>b.rearContact?.hostId===w.landings[0].id);
  assert.equal(firstAbove.id,'HT-01-TD-08-SB');
  near(firstAbove.stockWidthMm,178,'bordeshoogte tot onderzijde boventrede inclusief achteraansluiting');
  for(const f of firstAbove.joineryFeatures) {
    const [lo,hi]=span(f.worldContour,up);
    near(lo,1285,'ondergrens begrensd door werkelijke wangvoet');
    near(hi,1463.2,'bovengrens inclusief halve speling');
    near(range(f.worldContour,firstAbove.riserFrame.xAxis),18.4,'18 mm plaat + 0,4 mm totale speling');
  }
  for(const job of w.housings.beams) {
    const nc=compileHousingJob(job,example.cnc);
    assert.equal(nc.operations.filter(op=>op.riserId).length,job.pockets.filter(p=>p.riserId).length);
    assert(w.finishedTimber.has(job.id));
  }
}

for(const turnDirection of ['left','right']) {
  const w=machine({turnDirection,floorNosing:true},{depth:15,clearance:.8});
  const cap=w.detailParts.find(p=>p.role==='floorNosing'),closing=w.detailParts.find(p=>p.floorNosingId===cap.id);
  assert.deepEqual(w.riserJoinery.issues,[]);
  assert.equal(w.riserJoinery.pockets.length,36);
  assert.equal(closing.upperButtHostId,cap.id);
  near(span(closing.faces.flat(),up)[1],cap.elevation-cap.thickness,'bovenkant onder welstuk');
  for(const end of closing.joineryFeatures) near(end.tongueDepth,14.6,'insteek in verlengde vloerkop');
  const mixed=machine({turnDirection,stringerRight:'cut'});
  assert.equal(mixed.riserJoinery.pockets.length,17);
  assert(mixed.housings.beams.filter(job=>job.profile==='cut').every(job=>job.pockets.length===0));
}
assert.equal(machine({stringerLeft:'cut',stringerRight:'cut'}).riserJoinery,undefined);
assert(!machine({},{type:'none'}).riserJoinery);
assert(!machine({riserBoards:'none'}).riserJoinery);
const through=machine({},{depth:55});
assert(through.riserJoinery.issues.some(i=>i.code==='through'));
assert.equal(through.riserJoinery.pockets.length,0);
const tight=machine({type:'quarter_winder',stringerDepth:125});
assert(tight.riserJoinery.issues.some(i=>i.code==='riser-cheek-edge'));
assert.throws(()=>compileHousingJob(tight.housings.beams[0],example.cnc));
const aa=aaQuarterExample('AA-BK-3110');
const overridden={...aa,stair:{...aa.stair,riserBoards:'closed',riserJoint:'rear-butt'},joinery:{...aa.joinery,type:'housed'}};
assert(inspectStair(overridden).some(i=>i.level==='error' && i.detail.includes('AA-referentiemodel')));
console.log(`${heads} volle stootbordkoppen op bordespeil 1.350 mm gecontroleerd, inclusief vrije en verlengde vloerkoppen, keepboom en ongeschikte wangdoorsneden.`);
