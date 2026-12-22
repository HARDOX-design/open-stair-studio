import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import * as IFC from 'web-ifc';
import {registerRustCore} from '../src/stair-core-register.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {generateStairGeometry} from '../src/stair.js';
import {createStairwellIfc} from '../src/stairwell-ifc.js';
import {makeProject,readEditable,schemaUri} from '../src/ifcx-project.js';
import {newInstance} from '../src/stairwell.js';
await registerRustCore(readFileSync('src/stair-core-wasm/stair_core_bg.wasm'));
const api=new IFC.IfcAPI();
await api.Init();
const load=name=>readEditable(JSON.parse(readFileSync('examples/'+name+'.oss.json')));
const straight=load('bim-steektrap-vergelijking');
const winder=load('bovenkwart-de-vries');
const pair=load('bim-steektrap-vergelijking');
pair.stairEnabled=false;
const well=pair.stairwell;
Object.assign(well,{width:12000,length:12000});
const a=newInstance('steel',well);
Object.assign(a,{id:'steel-A',x:200,y:200});
well.instances=[a,{...a,id:'steel-B',mark:'ST-02',x:9000,y:700,rotation:90}];
import {explorerZip} from '../src/ifcx-explorer.js';
const source=readFileSync('public/ifcx/openaec-2026.52.0.ifcx','utf8');
const destination=process.argv[2];
if(destination) mkdirSync(destination,{recursive:true});
async function save(m) {
  const {layer,warnings}=await makeProject(m,async kind=>createIfcxWithApi(api,kind==='Design'?
    createIfc4WithApi(api,m,generateStairGeometry(m.stair)).bytes:await createStairwellIfc(m.project,m.stairwell,m.bim)));
  assert.deepEqual(warnings,[]);
  return JSON.parse(JSON.stringify(layer));
}
for(const [name,m] of Object.entries({straight,winder,pair})) {
  const doc=await save(m);
  if(destination) writeFileSync(destination+'/'+name+'.ifcx',JSON.stringify(doc));
  const zip=await explorerZip(doc,source);
  if(destination) writeFileSync(destination+'/'+name+'.zip',zip);
  console.log(name,doc.data.length,doc.data.filter(n=>n.attributes['usd::usdgeom::mesh']).length);
  assert(doc.imports.some(i=>i.uri===schemaUri));
  const recovered=readEditable(doc);
  if(m.stairEnabled) assert.deepEqual(recovered.stair,m.stair);
  assert.deepEqual(recovered.stairwell,m.stairwell);
}
