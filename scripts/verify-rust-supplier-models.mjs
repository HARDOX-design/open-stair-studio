import assert from 'node:assert/strict';
import './register-test-kernel.mjs';
import {supplier_layout_json} from '../src/stair-core-wasm/stair_core.js';
import {registerSupplierLayoutCore} from '../src/supplier-model.js';
import {aaQuarterSettings} from '../src/aa-quarter-settings.js';
import {devriesSingleQuarterSettings} from '../src/single-quarter-settings.js';
import {singleQuarterLayout} from '../src/single-quarter-layout.js';
import {aaQuarterLayout} from '../src/aa-quarter-layout.js';
import {starterProject,generateStairGeometry} from '../src/stair.js';

const used=new Set();
function rust(input){
  used.add(input.kind??(input.aa?'aa':'devries'));
  return JSON.parse(supplier_layout_json(JSON.stringify(input)));
}
const cases=[...Object.values(devriesSingleQuarterSettings),...Object.values(aaQuarterSettings)];
let count=0;
function close(a,b,tolerance,id){
  assert(Number.isFinite(a)&&Math.abs(a-b)<=tolerance,id+' '+a+' / '+b);
}
for(const preset of cases)for(const turnDirection of ['left','right']){
  const stair={...starterProject.stair,...preset,turnDirection};
  const generate=()=>generateStairGeometry(stair,{projectIsometric:false});
  registerSupplierLayoutCore(null);
  const ref=generate();
  registerSupplierLayoutCore(rust);
  const actual=generate();
  for(const field of ['treads','newels','stringers']){
    assert.deepEqual(actual[field].map(p=>p.id),ref[field].map(p=>p.id));
    for(const [i,p] of actual[field].entries()){
      const q=ref[field][i];
      close(p.volume,q.volume,1e-8,p.id);
      for(const key of ['length','width'])close(p[key],q[key],1e-5,p.id);
      assert.equal(p.points.length,q.points.length,p.id);
      // A cutter can choose a different starting corner of a closed ring.
      for(const a of p.points)assert(q.points.some(b=>Math.hypot(a.x-b.x,a.y-b.y)<1e-6),p.id);
      if(field==='treads'){
        for(const key of ['narrowDepth','goingAtWalkline','depthAtWalkline','eligibleAt170Mm'])close(p[key],q[key],1e-5,p.id);
        count++;
      }
    }
  }
  const layout=Object.hasOwn(aaQuarterSettings,preset.singleQuarterModel)?aaQuarterLayout:singleQuarterLayout;
  const bad={...stair,singleQuarterOffsets:Array.from({length:16},(_,i)=>i===8?500:0)};
  registerSupplierLayoutCore(null);
  const issue=layout(bad).issue;
  assert(issue);
  registerSupplierLayoutCore(rust);
  assert.equal(layout(bad).issue,issue);
}
assert.deepEqual([...used].sort(),['aa','aaPost','devries','devriesPost','plank','section','aaBeamJoints','aaPostBeams','aaConnections','newelBlank'].sort());
console.log(count+' leverancierstreden, beide draairichtingen, wang- en spilvolumes en afgekeurde neuslijnen getoetst via de Rust-modelopbouw.');
