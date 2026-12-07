import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {registerRustCore} from '../src/stair-core-register.js';
import {gangway} from '../src/components/gangway.js';

const cases=[
  {},{waterLow:-800,waterHigh:1100,upliftLoad:5},{trackMode:'open',pointLoad:25},
  {offset:1200,waterLow:-400,waterHigh:1200,deck:'steel'},
  {span:2000,waterLow:-1500,waterHigh:1400},
  {span:1500,offset:0,waterLow:0,waterHigh:1499,keeperGap:50},
  {waterLow:0,waterHigh:0,keeperSpread:0,captureFactor:0}
];
const reference=cases.map(p=>gangway.build(p));
await registerRustCore(readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url)));
for (const [i,settings] of cases.entries()) {
  const actual=gangway.build(settings), expected=reference[i];
  assert.ok(actual.structural && expected.structural,'valid fixture '+i);
  assert.deepEqual(actual.metrics,expected.metrics);
  assert.deepEqual(actual.structural.connections,expected.structural.connections);
  for(const [j,row] of actual.structural.checks.entries()) {
    const {demand,capacity,...meta}=row;
    const {demand:d,capacity:c,...expectedMeta}=expected.structural.checks[j];
    assert.deepEqual(meta,expectedMeta);
    for(const [x,y] of [[demand,d],[capacity,c]]) {
      if(x==null || y==null) assert.equal(x,y,row.id);
      else assert.ok(Math.abs(x-y)<=1e-10*Math.max(1,Math.abs(y)),row.id+' '+i);
    }
  }
}
for(const script of ['verify-gangway-range','verify-gangway-restraint','verify-gangway-track-geometry','audit-gangway-envelope','audit-gangway-restraint']) {
  await import('./'+script+'.mjs');
}
