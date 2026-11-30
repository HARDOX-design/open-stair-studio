import assert from 'node:assert/strict';
import {cubeFacets, orientationFromCube, projectCube} from '../src/view-cube.js';

// The model renderer looks from +X at yaw zero, with Z up. Check each
// display target against its world-space normal, including both pole presets.
const edgeUses = new Map();
const directions = new Set();
for (const facet of cubeFacets) {
  directions.add(facet.id);
  for (const [i, vertex] of facet.outline.entries()) {
    const other = facet.outline[(i + 1) % facet.outline.length];
    const edgeKey = [vertex.join(','), other.join(',')].sort().join('|');
    edgeUses.set(edgeKey, (edgeUses.get(edgeKey) ?? 0) + 1);
  }
  const [yaw, pitch] = orientationFromCube(facet.direction);
  const viewpoint = [Math.cos(pitch)*Math.cos(yaw), Math.cos(pitch)*Math.sin(yaw), Math.sin(pitch)];
  assert(facet.normal.every((n, i) => Math.abs(n - viewpoint[i]) < .002), facet.id);
  const {visible} = projectCube(yaw, pitch);
  const target = visible.find(f => f.id === facet.id);
  assert(target, facet.id);
  assert(!visible.some(f => f.direction.every((value, i) => value === -facet.direction[i])));
  for (const f of visible.filter(f => f.textMatrix)) {
    const [a,b,c,d] = f.textMatrix;
    assert(a*d - b*c > 0, 'Mirrored face label at ' + facet.id);
  }
}
assert.equal(directions.size, 26);
assert.deepEqual([1,2,3].map(steps => cubeFacets.filter(f => f.steps === steps).length), [6,12,8]);
assert.equal(edgeUses.size, 72);
assert([...edgeUses.values()].every(count => count === 2));
assert.deepEqual(orientationFromCube([0,0,1]), [-Math.PI/2, 89.9*Math.PI/180]);
assert.deepEqual(orientationFromCube([0,-1,0]), [-Math.PI/2, 0]);
console.log('ViewCube: 26 zichtassen, 72 aansluitende grensranden en leesrichting van alle zichtbare vlakken gecontroleerd.');
