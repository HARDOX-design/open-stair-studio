import {solveGlassPlate} from './glass-plate-solver.js';
self.onmessage=event=>{
  try {self.postMessage({result:solveGlassPlate(event.data)});}
  catch(error){self.postMessage({error:String(error?.message??error)});}
};
