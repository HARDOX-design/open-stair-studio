import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerRustCore } from '../src/stair-core-register.js';
import { ccw, integerPath, millimetres, insetLineRange, compensatedProfilePath } from '../src/clipper-paths.js';

const stock=[{x:-10,y:-5},{x:0,y:-5},{x:0,y:8},{x:-10,y:8}];
const rounded=[-1.5000000001,-1.5,-1.4999999999,-.5,.5,1.5,1.5000000001].map(v=>({x:v/1e5,y:-v/1e5}));
function measure() {
  const packed=integerPath(rounded);
  return {
    // Serialization treats positive and negative zero as the same CNC station.
    packed:JSON.stringify(packed),
    mm:JSON.stringify(millimetres(packed)),
    winding:ccw(integerPath(stock.toReversed())),
    span:insetLineRange(stock,{x:0,y:0},{x:1,y:0},1.125),
    tangent:insetLineRange(stock,{x:0,y:9},{x:1,y:0},1.125),
    path:compensatedProfilePath(stock,1.5)
  };
}
const reference=measure();
await registerRustCore(readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url)));
assert.deepEqual(measure(),reference);
console.log('Integer raster rond positieve en negatieve halve eenheden, winding, insnijding en gecompenseerde freeslus komen overeen met de referentie.');
