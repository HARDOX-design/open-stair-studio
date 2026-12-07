import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateStairGeometry, starterProject } from '../src/stair.js';
import { devriesSingleQuarterSettings } from '../src/single-quarter-settings.js';
import { aaQuarterSettings } from '../src/aa-quarter-settings.js';
import { devriesNewelSettings } from '../src/two-quarter-settings.js';
import init, { tread_contours_json } from '../src/stair-core-wasm/stair_core.js';
import { registerTreadContoursCore } from '../src/tread-contours.js';

await init({module_or_path:readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url))});
// A ray can leave a concave winder through its side before reaching the
// rear edge. The no-hit sentinel crosses WASM as null.
const path = [[0,0],[100,0],[100,30],[20,30],[20,70],[100,70],[100,100],[0,100]]
  .map(([x,y])=>({x,y}));
function distance(y) {
  return JSON.parse(tread_contours_json(JSON.stringify({kind:'rayDepth',path,
    origin:{x:0,y},normal:{x:1,y:0},tolerance:1e-7,strict:false})));
}
assert.equal(distance(50),20);
assert.equal(distance(85),100);
assert.equal(distance(101),null);

const cases = [];
for (const lowerNewelEnabled of [false,true]) for (const upperNewelEnabled of [false,true]) {
  for (const turnDirection of ['left','right']) {
    cases.push({...starterProject.stair,...devriesNewelSettings, lowerNewelHousing:8, upperNewelHousing:8,
      lowerNewelEnabled,upperNewelEnabled,turnDirection});
  }
}
for (const settings of [...Object.values(devriesSingleQuarterSettings),...Object.values(aaQuarterSettings),
  {type:'quarter_winder'}, {type:'half_winder'}]) {
  for (const turnDirection of ['left','right']) cases.push({...starterProject.stair,...settings,turnDirection});
}
function generate(stair) {
  const layout = generateStairGeometry(stair,{projectIsometric:false});
  if(stair.type==='two_quarter_winder')
    assert.equal(layout.newels.length, Number(stair.lowerNewelEnabled) + Number(stair.upperNewelEnabled));
  assert.equal(layout.treads.length, stair.risers-1);
  return layout.treads.map(t => ({points:t.points,metrics:[t.goingAtWalkline,t.depthAtWalkline,t.narrowDepth]}));
}
registerTreadContoursCore(null);
const reference = cases.map(generate);
registerTreadContoursCore(args=>JSON.parse(tread_contours_json(JSON.stringify(args))));
let checked = 0, worst = 0, worstMetric = 0;
for (const [k,stair] of cases.entries()) {
  const actual = generate(stair);
  for (const [i,part] of actual.entries()) {
    const loop=part.points;
    const expected = reference[k][i].points;
    for(const [j,m] of part.metrics.entries()) {
      assert(Number.isFinite(m));
      const delta=Math.abs(m-reference[k][i].metrics[j]);
      assert(delta<1e-6,`Model ${k+1}, trede ${i+1}, dieptemaat ${j+1}: ${delta} mm`);
      worstMetric=Math.max(worstMetric,delta);
    }
    assert.equal(loop.length,expected.length);
    // Compare closed loops irrespective of the cyclic start chosen by clipping.
    const delta = Math.min(...expected.map((_,offset)=>Math.max(...loop.map((p,j)=>{
      const q=expected[(j+offset)%loop.length];
      return Math.hypot(p.x-q.x,p.y-q.y);
    }))));
    assert(delta<1e-6,`Model ${k+1}, trede ${i+1}, contourafwijking ${delta} mm`);
    worst=Math.max(worst,delta);
    checked++;
  }
}
console.log(`${checked} Rust-tredecontouren en ${3*checked} dieptematen links/rechts gemeten. Grootste afwijking t.o.v. de oorspronkelijke rekengang: contour ${worst} mm, dieptemaat ${worstMetric} mm.`);
