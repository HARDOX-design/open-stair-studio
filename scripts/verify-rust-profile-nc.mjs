import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerRustCore } from '../src/stair-core-register.js';
import { profileProgram } from '../src/profile-nc.js';

const cam = {safeZ:10, spindleSpeed:16000, cutFeed:1800, plungeFeed:400};
const path = Array.from({length:500}, (_, i) => ({x:i/3, y:-i/7}));
const fixtures = [
  {header:[], levels:[-2], reuse:false},
  {header:['(exact threshold)'], levels:Array(200).fill(-1), reuse:false},
  {header:['(subroutine)'], levels:Array(201).fill(-1), reuse:true}
];
const write = ({header, levels}) => profileProgram(header, cam, path, levels, [], true);
const expected = fixtures.map(write);
await registerRustCore(readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm', import.meta.url)));
for (const [i, fixture] of fixtures.entries()) {
  const nc = write(fixture);
  assert.equal(nc, expected[i]);
  assert.equal(nc.includes('o1000 sub'), fixture.reuse);
}
assert.throws(() => profileProgram([], cam, [], [-1]), Error);
console.log('Profiel-NC bytegelijk met lege kop, op de subroutinegrens en erboven.');
