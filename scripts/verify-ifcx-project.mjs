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
import {explorerZip} from '../src/ifcx-explorer.js';
import {buildWorkshop,individualTreads} from '../src/workshop.js';
import {compileTreadJob} from '../src/tread-cam.js';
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
  const meshes=doc.data.filter(n=>n.attributes['usd::usdgeom::mesh']);
  assert.equal(meshes.length,{straight:33,winder:37,pair:176}[name]);
  for(const {attributes} of doc.data) {
    for(const [key,value] of Object.entries(attributes)) {
      if(!key.startsWith('openaec::stair::')) continue;
      const fields=doc.schemas[key].value.objectRestrictions.values;
      for(const [field,desc] of Object.entries(fields))
        assert(desc.optional || Object.hasOwn(value,field),key+' missing '+field);
    }
    const mesh=attributes['usd::usdgeom::mesh'];
    if(!mesh) continue;
    assert(attributes['openaec::reference::elementRole']);
    assert.equal(mesh.faceVertexCounts.length*3,mesh.faceVertexIndices.length);
  }
  const zip=await explorerZip(doc,source);
  if(destination) writeFileSync(destination+'/'+name+'.zip',zip);
  console.log(name,doc.data.length,doc.data.filter(n=>n.attributes['usd::usdgeom::mesh']).length);
  assert(doc.imports.some(i=>i.uri===schemaUri));
  const recovered=readEditable(doc);
  if(m.stairEnabled) assert.deepEqual(recovered.stair,m.stair);
  assert.deepEqual(recovered.stairwell,m.stairwell);
}

const getInstances=doc=>doc.data.flatMap(n=>n.attributes['openaec::stair::instance']?[n]:[]);
const ids=doc=>doc.data.map(n=>[n.path,n.attributes['openaec::ifc4']?.globalId]);
const twin=await save(pair);
const placed=getInstances(twin);
assert.equal(placed.length,2);
assert.equal(new Set(placed.map(n=>n.attributes['openaec::stair::instance'].definitionPath)).size,1);
for(const n of placed) assert(twin.data.some(p=>p.path===n.attributes['openaec::stair::instance'].productPath));
const moved=readEditable(twin);
moved.stairwell.instances[1].x+=20;
moved.stairwell.instances[0].mark='STAAL';
assert.deepEqual(ids(await save(moved)),ids(twin));

const original=await save(straight);
const target=original.data.find(n=>n.attributes['usd::usdgeom::mesh']);
target.attributes['example::note']={value:42};
target.inherits={finish:'outside'};
original.data.push({path:'outside',attributes:{'example::finish':'oak'}});
original.imports.push({uri:'urn:example:finish'});
const edit=readEditable(original);
edit.project.name='Revisie';
edit.stair.floorHeight=3020;
const twice=await save(readEditable(await save(edit)));
assert.deepEqual(ids(twice),ids(original));
assert.equal(readEditable(twice).stair.floorHeight,3020);
const restored=twice.data.find(n=>n.path===target.path);
assert.deepEqual(restored.inherits,target.inherits);
assert.deepEqual(restored.attributes['example::note'],{value:42});
assert(twice.imports.some(i=>i.uri==='urn:example:finish'));
assert.notDeepEqual(twice.data.map(n=>n.attributes['usd::usdgeom::mesh']),original.data.map(n=>n.attributes['usd::usdgeom::mesh']));
const newer=structuredClone(original);
newer.header.openaecSchema='2099.52.0';
assert.throws(()=>readEditable(newer),/schemaversie/);
const broken=structuredClone(original);
getInstances(broken)[0].attributes['openaec::stair::instance'].definitionPath='missing';
assert.throws(()=>readEditable(broken),/ontbreekt/);
assert.throws(()=>readEditable(JSON.parse(readFileSync('examples/ST-01-coordinatiemodel.ifcx'))),/coördinatiemodel/);
const empty=await save({...straight,stairEnabled:false});
assert.equal(readEditable(empty).stairEnabled,false);
assert.equal(empty.data.length,1);
const incomplete=await makeProject(straight,()=>{throw new Error('Concept');});
assert.deepEqual(incomplete.warnings,['Concept']);
assert.deepEqual(readEditable(incomplete.layer).stair,straight.stair);

function partsAndCam(m) {
  const shop=buildWorkshop(generateStairGeometry(m.stair),m);
  const jobs=individualTreads(shop).map(part=>compileTreadJob(part,m.treadCam,m.project).path);
  assert(jobs.length>0);
  return {parts:shop.parts,jobs};
}
for(const turnDirection of ['left','right']) {
  winder.stair.turnDirection=turnDirection;
  const recovered=readEditable(await save(winder));
  assert.deepEqual(partsAndCam(recovered),partsAndCam(winder));
}
console.log('IFCX: identifiers, edits, external data, invalid input, empty drafts and left/right cutting lists and toolpaths passed.');
