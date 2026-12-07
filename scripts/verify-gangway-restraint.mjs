import assert from 'node:assert/strict';
import { gangway } from '../src/components/gangway.js';

const inputs={span:4000,offset:0,waterLow:0,waterHigh:0,waterNow:0,pointLoad:25,
  keeperRd:100,trackAnchorRd:100,hingeAnchorUpRd:100,keeperAxleRd:100,rollerAxleStress:300,
  keeperSpread:80,keeperFyd:235,trackDownRd:100,trackSubstrateRd:100};
const model=(overrides={})=>gangway.build({...inputs,...overrides});
const row=(m,id)=>m.structural.checks.find(c=>c.id===id);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8);
const base=model(),captured=model({captureFactor:1}),impact=model({captureFactor:2}),open=model({trackMode:'open'});
for(const side of ['L','R']){
  const id=k=>k+'-'+side;
  const up=row(captured,id('roller-uplift')).demand;
  assert.ok(up>0);
  assert.equal(row(open,id('roller-uplift')).status,'fail');
  assert.equal(row(base,id('keeper-bearing')).status,'open');
  assert.equal(row(captured,id('keeper-bearing')).status,'pass');
  assert.equal(row(model({captureFactor:1,keeperRd:up/2}),id('capture-action')).status,'fail');
  for(const name of ['capture-action','keeper-bearing','keeper-axle','keeper-strip','track-anchor']){
    close(row(impact,id(name)).demand,2*row(captured,id(name)).demand);
  }
  assert.ok(row(base,id('track-substrate')).demand>row(base,id('track-down')).demand);
  const c=captured.structural.connections.find(c=>c.id==='baan-'+side);
  assert.ok(c.trackTravel.rollerMaxX>=c.trackTravel.rollerMinX);
  c.partIds.forEach(key=>assert.ok(captured.parts.some(p=>p.id===key)));
}
const suction=model({captureFactor:1,pointLoad:0,upliftLoad:5});
assert.ok(row(suction,'roller-uplift-L').demand>7);
assert.ok(row(suction,'hinge-uplift-L').demand>7);
assert.equal(row(base,'contact').capacity,null);
assert.equal(row(captured,'project').status,'open');
console.log('Vangslag, projectfactor, verticale opwaartse vlaklast, afzonderlijke steun- en ankertoetsen gecontroleerd.');
