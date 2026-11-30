// Only physical plate data and factored loads are cached. Project-specific
// strengths and limits are evaluated again whenever the dossier is built.
const cache=new Map(), inFlight=new Map();
const cacheLimit=96;
let revision=0, queue=Promise.resolve(), worker=null;
export const glassPlateCacheRevision=()=>revision;
export const getPlateResult=key=>cache.get(key);

function store(key,result) {
  cache.set(key,result);
  while(cache.size>cacheLimit) cache.delete(cache.keys().next().value);
  revision++;
}

async function solve(problem) {
  if(typeof window==='undefined'){
    const {solveGlassPlate}=await import('./glass-plate-solver.js');
    return solveGlassPlate(problem);
  }
  if(!worker) worker=new Worker(new URL('./glass-plate-worker.js',import.meta.url),{type:'module'});
  return new Promise((resolve,reject)=>{
    const failure=message=>{worker.terminate();worker=null;reject(new Error(message));};
    worker.onmessage=event=>event.data.error?failure(event.data.error):resolve(event.data.result);
    worker.onerror=event=>failure(event.message||'De plaatberekening is onderbroken.');
    worker.onmessageerror=()=>failure('Het antwoord van de plaatberekening kon niet worden gelezen.');
    worker.postMessage(problem);
  });
}

function run(job) {
  if(cache.has(job.key))return Promise.resolve();
  if(inFlight.has(job.key))return inFlight.get(job.key);
  const next=queue.then(async()=>{
    const result=await solve(job.problem);
    store(job.key,result);
  }).finally(()=>{
    inFlight.delete(job.key);
    if(!inFlight.size && worker){worker.terminate();worker=null;}
  });
  inFlight.set(job.key,next);
  queue=next.catch(()=>{});
  return next;
}

export async function prepareGlassPlateAnalysis(structural) {
  const jobs=(structural?.platePlans??[]).flatMap(plan=>plan.jobs);
  await Promise.all(jobs.map(run));
}
