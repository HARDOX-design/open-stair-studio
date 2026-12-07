import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {starterProject} from '../src/stair.js';
import {readProject} from '../src/project.js';
import {registerProjectValidationCore} from '../src/project-validation.js';
import init,{project_validation_json} from '../src/stair-core-wasm/stair_core.js';

await init({module_or_path:readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url))});
const examples=new URL('../examples/',import.meta.url);
const saved=readdirSync(examples).filter(file=>file.endsWith('.oss.json')).map(file=>
  JSON.parse(readFileSync(new URL(file,examples),'utf8').replace(/^\uFEFF/,'')));
const changes=[
  {version:'0.01'}, {schema:'unknown'}, {units:'cm'}, {stair:null},
  {stair:{...starterProject.stair,risers:9.5}},
  {stair:{...starterProject.stair,nosing:-60.1}},
  {stair:{...starterProject.stair,landingElevationMm:'1350'}},
  {stair:{...starterProject.stair,firstQuarterAngles:[35,40]}},
  {stair:{...starterProject.stair,firstQuarterOffsets:[0]}},
  {stair:{...starterProject.stair,firstQuarterAngles:[30,30,30],firstQuarterOffsets:[0,0]}},
  {stairEnabled:false,stair:null}, {version:'0.1.0'},
  {stair:{...starterProject.stair,landingElevationMm:1350.375}},
];
const fixtures=[...saved,...changes.map(change=>({...starterProject,...change}))];
function result(data){
  try{return {model:readProject(data)};} catch(error){return {message:error.message};}
}
const rules=new Set();
for(const data of fixtures){
  registerProjectValidationCore(null);
  const reference=result(data);
  registerProjectValidationCore(input=>{
    rules.add(input.kind);
    return JSON.parse(project_validation_json(JSON.stringify(input)));
  });
  assert.deepEqual(result(data),reference,data.project?.name??'project');
}
assert.deepEqual([...rules].sort(),['angles','header','number','offsets']);
console.log(`${saved.length} opgeslagen projecten en ${changes.length} grensgevallen: identieke lezing en invoermeldingen in Rust/WASM.`);
