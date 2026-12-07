import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import reference from 'earcut';
import { registerRustCore } from '../src/stair-core-register.js';
import { triangulate_plan } from '../src/stair-core-wasm/stair_core.js';
import { registerTriangulationCore } from '../src/triangulate-plan.js';

await registerRustCore(readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm', import.meta.url)));
let count = 0, withHoles = 0;
registerTriangulationCore((vertices, holes) => {
  const triangles = triangulate_plan(vertices, holes);
  assert.deepEqual(Array.from(triangles), reference(vertices, holes), 'Triangle indices differ from the reference');
  count++;
  if (holes.length) withHoles++;
  return triangles;
});

for (const suite of ['verify-section-caps', 'verify-aa-quarter-layout', 'verify-single-quarter-stringers']) {
  await import(`./${suite}.mjs`);
}
assert(count > 0 && withHoles > 0);
console.log(`${count} triangulations matched every reference vertex index, including ${withHoles} polygons with holes.`);
