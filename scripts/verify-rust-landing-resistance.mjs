import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkLandingJoints } from '../src/landing-joint-check.js';
import { registerRustCore } from '../src/stair-core-register.js';

const model={engineering:{loadArea:2.5,loadPoint:2,deadArea:.45,gammaG:1.35,gammaQ:1.5},
  stair:{landingScrewShearRd:2,landingTimberE:11000,landingTimberFmRd:16,landingDeflectionRatio:300}};
const fixture={landings:[{length:1200,width:900}],landingJoints:[{id:'a'},{id:'b'}],
  landingFasteners:[{jointId:'a'},{jointId:'a'},{jointId:'b'}],
  landingFrame:[{id:'a',length:1200,width:60,thickness:140},{id:'b',length:900,width:60,thickness:140}]};
const cases=[
  [model,fixture],
  [{...model,engineering:{...model.engineering,loadPoint:12}},fixture],
  [{...model,engineering:{...model.engineering,gammaQ:null}},fixture],
  [{...model,engineering:{...model.engineering,deadArea:null}},fixture],
  [model,{...fixture,landingFasteners:[{jointId:'a'}]}],
  [model,{...fixture,landings:[]}]
];
const before=cases.map(([m,g])=>checkLandingJoints(m,g));
await registerRustCore(readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url)));
for(const [i,[m,g]] of cases.entries()){
  const actual=checkLandingJoints(m,g), expected=before[i];
  assert.deepEqual(actual,expected);
}
console.log('Bordesverbindingen en randliggers: zes belasting-, groeps- en invoergevallen identiek.');
