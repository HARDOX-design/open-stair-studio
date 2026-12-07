import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {starterProject,generateStairGeometry} from '../src/stair.js';
import {devriesNewelSettings} from '../src/two-quarter-settings.js';
import {devriesSingleQuarterSettings} from '../src/single-quarter-settings.js';
import {aaQuarterSettings} from '../src/aa-quarter-settings.js';
import {registerPostContourCore} from '../src/post-contours.js';
import init,{post_contours_json} from '../src/stair-core-wasm/stair_core.js';

await init({module_or_path:readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url))});
const cases=[...Object.values(aaQuarterSettings),...Object.values(devriesSingleQuarterSettings),
  devriesNewelSettings,{...devriesNewelSettings,lowerNewelHousing:8,upperNewelHousing:12,
    upperNewelClearance:.8,lowerNewelClearance:.4,nosing:-15}];
const used=new Set();
for (const variant of cases) for(const turnDirection of ['left','right']){
  const stair={...starterProject.stair,...variant,turnDirection};
  const geometry=()=>generateStairGeometry(stair,{projectIsometric:false});
  registerPostContourCore(null);
  const original=geometry();
  assert.ok(original.newels?.length,stair.singleQuarterModel??stair.type);
  registerPostContourCore(input=>{
    used.add(input.kind);
    return JSON.parse(post_contours_json(JSON.stringify(input)));
  });
  const result=geometry();
  // Normalise signed zero only, just as in the actual app-to-CAM exchange.
  const snapshot=g=>JSON.parse(JSON.stringify({posts:g.newels,treads:g.treads.map(t=>[t.points,t.newelConnections])}));
  assert.deepEqual(snapshot(result),snapshot(original),stair.singleQuarterModel+' '+turnDirection);
}
assert.deepEqual([...used].sort(),['houses','plane','rectangle','stock']);
console.log(`${cases.length*2} supplier/hand combinations: stock, mortises, net solids, partners and tread saw contours identical in Rust/WASM.`);
