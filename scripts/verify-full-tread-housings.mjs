import assert from 'node:assert/strict';
import clipping from 'polygon-clipping';
import {applyTwoQuarterReference,freshDesign,startSession} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {compileHousingJob,writeLinuxCnc} from '../src/housing-cam.js';
import {compileTreadJob,writeTreadLinuxCnc} from '../src/tread-cam.js';
import {verifyTreadFit} from '../src/tread-fit.js';

const near=(a,b,mark)=>assert(Math.abs(a-b)<.001,`${mark}: ${a} / ${b}`);
const ring=points=>[points.map(p=>[p.x,p.y])];
const area=points=>Math.abs(points.reduce((sum,[x,y],i)=>{
  const q=points[(i+1)%points.length];return sum+x*q[1]-y*q[0];
},0))/2;
let heads=0,programs=0;
for(const type of ['straight','quarter_turn','quarter_winder','half_winder','two_quarter_winder']){
  for(const turnDirection of ['left','right']) for(const [nosing,noseProfile] of [[-15,'square'],[0,'bevel'],[25,'round']]){
    const model=freshDesign();
    Object.assign(model.stair,{type,turnDirection,nosing,noseProfile,noseSize:8,wel:25,riserBoards:'none',
      outerShape:nosing===0?'faceted':'square'});
    Object.assign(model.joinery,{type:'full-contour',depth:12,endMargin:36});
    const raw=generateStairGeometry(model.stair);
    const work=buildWorkshop(raw,model);
    assert.deepEqual(work.housings.issues,[]);
    for(const [i,t] of work.treads.entries()){
      const mark=[type,turnDirection,nosing,t.id].join('/');
      const visible=raw.treads[i],part=work.parts.find(p=>p.id===t.id);
      // No part of the walking surface may disappear when bevelled heads
      // are united across adjacent mitres.
      const missing=clipping.difference(ring(visible.points),ring(t.points));
      assert(missing.reduce((a,p)=>a+area(p[0]),0)<.001,mark);
      assert(t.area>visible.area,mark);
      const outside=compileTreadJob(part,model.treadCam);
      assert(writeTreadLinuxCnc(outside).includes('G1 Z-40.3'));
      for(const head of t.tongues) {
        const beam=work.housings.beams.find(b=>b.id===head.beamId);
        const pocket=beam.pockets.find(p=>p.id===head.pocketId);
        assert(head.fullContour && pocket.fullContour,mark);
        const n=beam.frame.zAxis,station=p=>(p.x-beam.frame.origin.x)*n.x+(p.y-beam.frame.origin.y)*n.y;
        assert(head.points.every(p=>station(p)>=-12.001 && station(p)<=.001),mark);
        if(type==='straight' || type==='quarter_turn' && i===0) {
          const span=(points,axis)=>Math.max(...points.map(p=>p[axis]))-Math.min(...points.map(p=>p[axis]));
          near(span(pocket.contactWorldContour,'x'),visible.length,mark);
          near(span(pocket.contactWorldContour,'z'),visible.thickness,mark);
          near(span(t.frontEdge,'y'),visible.width+2*model.joinery.depth,mark);
          near(Math.min(...head.points.map(station)),-model.joinery.depth,mark);
          const minX=Math.min(...head.points.map(p=>p.x));
          const front=pocket.contactWorldContour.filter(p=>Math.abs(p.x-minX)<.001);
          near(Math.max(...front.map(p=>p.z)),visible.elevation-(noseProfile==='square'?0:8),mark+' nose');
        }
        heads++;
      }
      if(i===Math.floor(work.treads.length/2)){
        const fit=verifyTreadFit(part,work,model.cam,outside);
        assert.equal(fit.status,'pass',mark+' '+fit.message);
        const beam=work.housings.beams.find(b=>b.id===t.tongues[0].beamId);
        const house=compileHousingJob(beam,model.cam,{},t.tongues[0].pocketId);
        assert(writeLinuxCnc(house).includes('G1 Z-12'));
        programs++;
      }
    }
  }
}
console.log(heads+' volledige tredekoppen gecontroleerd op dragervlak, zaagcontour, insteekdiepte en neusprofiel. '+programs+' gekoppelde CNC-opstellingen herberekend.');

// The inner support can switch between the newel and the cheek as the nose
// moves. Verify those individual saw outlines with a cutter that actually fits.
let compactTreads=0;
for(const turnDirection of ['left','right']) for(const nosing of [-15,0,15]) {
  const model=applyTwoQuarterReference(startSession(freshDesign())).model;
  Object.assign(model.stair,{turnDirection,nosing,wel:45,riserBoards:'closed',riserJoint:'full-contour'});
  model.joinery.type='full-contour';
  const geometry=generateStairGeometry(model.stair);
  assert.equal(geometry.treads.length,15);
  const work=buildWorkshop(geometry,model);
  assert.deepEqual(work.housings.issues,[]);
  for(const part of work.parts.filter(p=>p.kind==='tread')) {
    let job;
    for(const toolDiameter of [6,4,2,1]) {
      try {job=compileTreadJob(part,{...model.treadCam,toolDiameter});break;}
      catch(error) {if(toolDiameter===1) throw error;}
    }
    const fit=verifyTreadFit(part,work,model.cam,job);
    assert.equal(fit.status,'pass',part.id+' '+fit.message);
    compactTreads++;
  }
}
console.log(compactTreads+' bladcontouren van de compacte tweekwart met spillen gecontroleerd linksom en rechtsom.');
