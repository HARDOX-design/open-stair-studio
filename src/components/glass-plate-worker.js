import {solveGlassPlate} from './glass-plate-solver.js';
import init, {glass_plate_json} from '../stair-core-wasm/stair_core.js';
import {registerGlassCore} from './glass-plate-element.js';
let ready;
self.onmessage=async event=>{
  try {
    ready ??= init().then(()=>registerGlassCore({glass_plate_json}));
    await ready;
    self.postMessage({result:solveGlassPlate(event.data)});}
  catch(error){self.postMessage({error:String(error?.message??error)});}
};
