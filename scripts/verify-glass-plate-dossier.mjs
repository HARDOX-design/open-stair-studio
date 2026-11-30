import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {glassStair} from '../src/components/glass-stair.js';
import {prepareGlassPlateAnalysis,glassPlateCacheRevision} from '../src/components/glass-plate-analysis.js';
import {readProject} from '../src/project.js';

const example=readProject(JSON.parse(readFileSync(new URL('../examples/glasplaat-staircon.oss.json',import.meta.url))));
const source=example.stairwell.instances.find(i=>i.id===example.designSelection);
const input={...source.params,height:example.stairwell.storeyHeight,glassPlateMethod:'internal',
  glassPlatePatch:50,glassPlateBedding:.8,glassPlateContactBasis:'Fictieve proef · alleen regressie',glassPlatePadRd:10,
  designBasis:'Test',designQ:1.5,designP:.3,glassFd:100,glassEdgeFd:50,glassResidualFd:40,glassResidualBasis:'Verondersteld voor rekenproef',
  designLimit:12,glassResidualLimit:15,glassEdgeBaseMovement:.15};
const model=(changes={})=>glassStair.build({...input,...changes}).structural;
const close=(a,b,tol=1e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol,`${a} vs ${b}`);
const pending=model(), before=glassPlateCacheRevision();
assert.equal(pending.platePlans.length,2);
assert(!pending.checks.some(c=>c.id.endsWith('-rand-plaatwerking')));
for(const plan of pending.platePlans){
  assert(plan.jobs.length>=4);
  assert(plan.states.every(s=>s.quality==='pending'));
  close(plan.selfWeight,(60*2500+3.5*1070)*9.81e-6);
  const rest=plan.jobs.filter(j=>j.problem.plies===1);
  close(Math.min(...rest.map(j=>j.problem.areaLoad)),2500*20*9.81e-9);
}
await Promise.all([prepareGlassPlateAnalysis(pending),prepareGlassPlateAnalysis(pending)]);
const ready=model(), after=glassPlateCacheRevision();
assert(after>before);
for(const plan of ready.platePlans){
  assert.equal(plan.jobs.length,0);
  for(const state of plan.states){
    assert.equal(state.cases.length,10);
    assert(state.cases.every(c=>c.quality==='solved'&&c.status==='pass'),JSON.stringify(state.cases.map(c=>[c.id,c.quality,c.status,c.reason])));
    const [left,,right]=state.cases;
    close(left.stressMPa,right.stressMPa); close(left.deflectionMm,right.deflectionMm);
    const middle=state.cases.find(c=>c.id==='field-middle');
    assert(middle.stressMPa>left.stressMPa);
    assert(left.contactFraction>0&&left.contactFraction<=1);
    assert(middle.stressUpper>=middle.stressMPa);
    for(const c of state.cases)assert(c.equilibriumError<1e-5);
  }
}
assert.equal(model({glassPlatePadRd:.0001}).platePlans[0].states[0].status,'fail');
const corner=ready.platePlans[0].states[0].cases[0];
const marginalLimit=(corner.stressMPa+corner.stressUpper)/2;
assert(marginalLimit>corner.stressMPa);
const marginal=model({glassEdgeFd:marginalLimit}).platePlans[0].states[0].cases[0];
assert.equal(marginal.status,'open');
assert.match(marginal.reason,/laatste twee netten/);
assert.equal(model({glassResidualBasis:''}).platePlans[0].states[1].status,'open');
assert(model({glassPlatePatch:45}).platePlans.every(p=>p.states.every(s=>s.quality==='pending')));
assert.equal(glassPlateCacheRevision(),after);
const missing=model({glassPlateBedding:0});
assert(missing.platePlans.every(p=>!p.jobs.length&&p.states.every(s=>s.quality==='missing'&&s.status==='open')));
const noPly=model({layers:2});
assert(noPly.platePlans.every(p=>p.states[1].quality==='missing'&&p.states[1].reason.includes('geen dragend glasblad')));
const incorrectPatch=model({glassPlatePatch:100});
assert.equal(incorrectPatch.platePlans[1].states[0].quality,'missing');
const tipping=model({glassPlatePatch:8,designP:30});
assert(tipping.platePlans.some(p=>p.states.some(s=>s.cases.some(c=>c.quality==='unstable'&&c.status==='fail'))));
const edge=ready.platePlans[1], report=ready.checks.find(c=>c.id==='eindplaat-plaat-intact-vloervrijloop');
close(report.demand,Math.max(...edge.states[0].cases.map(c=>c.deflectionMm))+.15);
close(report.capacity,4);
assert.equal(ready.checks.find(c=>c.id==='wang-buiging').status,'open','Missing full-assembly G cannot approve a stringer');
assert.equal(ready.checks.find(c=>c.id==='treden-oplegdruk').demand,null);
const seat=model({designG:2}).checks.find(c=>c.id==='treden-oplegdruk');
const area=ready.platePlans[0].width*ready.platePlans[0].depth/1e6;
close(seat.demand,1.35*2*area+1.5*Math.max(area*1.5,.3));
assert.equal(model({designG:.1,glassCarrierMRd:999}).checks.find(c=>c.id==='wang-buiging').demand,null);
const reportMode=model({glassPlateMethod:'report'});
assert(!reportMode.platePlans&&reportMode.checks.some(c=>c.id==='eindplaat-rand-plaatwerking'));
console.log('Ingebouwde glasplaatberekening: twee platen en twee toestanden, projectinvoer, tien lastposities, spiegeling, out-of-date cache, bewijsroute en vloervrijloop gecontroleerd.');
