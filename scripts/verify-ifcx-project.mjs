import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import * as IFC from 'web-ifc';
import {registerRustCore} from '../src/stair-core-register.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {generateStairGeometry,starterProject} from '../src/stair.js';
import {createStairwellIfc} from '../src/stairwell-ifc.js';
import {fileVersion,makeProject,readEditable,schemaUri,schemaVersion,versionWarning} from '../src/ifcx-project.js';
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
const source=readFileSync('public/ifcx/openaec-'+schemaVersion+'.ifcx','utf8');
const {schemas:shared}=JSON.parse(source);
const destination=process.argv[2];
if(destination) mkdirSync(destination,{recursive:true});
const near=(a,b)=>assert(Math.abs(a-b)<1e-6,a+' / '+b);
// Column-major matrices of the stairs in the IFC4 model, by GlobalId.
function stairMatrices(bytes) {
  const id=api.OpenModel(bytes), result=new Map();
  for(const type of [IFC.IFCSTAIR,IFC.IFCRAMP]) {
    const ids=api.GetLineIDsWithType(id,type);
    for(let i=0;i<ids.size();i++) {
      const stair=api.GetLine(id,ids.get(i));
      result.set(stair.GlobalId.value,api.GetWorldTransformMatrix(id,stair.ObjectPlacement.value));
    }
  }
  api.CloseModel(id);
  return result;
}
async function save(m) {
  const matrices=new Map();
  const {layer,warnings}=await makeProject(m,async kind=>{
    const bytes=kind==='Design'?createIfc4WithApi(api,m,generateStairGeometry(m.stair)).bytes:
      await createStairwellIfc(m.project,m.stairwell,m.bim);
    for(const [guid,matrix] of stairMatrices(bytes)) matrices.set(guid,matrix);
    return createIfcxWithApi(api,bytes);
  });
  assert.deepEqual(warnings,[]);
  const doc=JSON.parse(JSON.stringify(layer));
  const index=new Map(doc.data.map(n=>[n.path,n]));
  for(const {inherits,attributes} of doc.data) {
    const placement=attributes['openaec::stair::instance'];
    if(!placement) continue;
    assert(index.get(inherits.definition).attributes['openaec::stair::definition']);
    const matrix=matrices.get(index.get(placement.productPath).attributes['openaec::ifc4::element'].globalId);
    const rows=attributes['usd::xformop'].transform;
    // The components' IFC4 model is in millimetres, the main stair in metres.
    const scale=placement.role==='component'?1000:1;
    rows.flat().forEach((v,i)=>near(v,matrix[i]/(i>11 && i<15?scale:1)));
  }
  return doc;
}
const types={Real:Number.isFinite,Integer:Number.isInteger,Boolean:v=>typeof v==='boolean',Array:Array.isArray,
  Object:v=>v && typeof v==='object' && !Array.isArray(v)};
function checkValue(value,desc,at) {
  assert((types[desc.dataType]??(v=>typeof v==='string'))(value),at+' is no '+desc.dataType);
  if(desc.arrayRestrictions) value.forEach((v,i)=>checkValue(v,desc.arrayRestrictions.value,at+'['+i+']'));
  for(const [field,sub] of Object.entries(desc.objectRestrictions?.values??{})) {
    if(Object.hasOwn(value,field)) checkValue(value[field],sub,at+'.'+field);
    else assert(sub.optional,at+' missing '+field);
  }
}
for(const [name,m] of Object.entries({straight,winder,pair})) {
  const doc=await save(m);
  if(destination) writeFileSync(destination+'/'+name+'.ifcx',JSON.stringify(doc));
  const meshes=doc.data.filter(n=>n.attributes['usd::usdgeom::mesh']);
  assert.equal(meshes.length,{straight:33,winder:37,pair:176}[name]);
  assert.deepEqual([doc.schemas,doc.imports,'openaecSchema' in doc.header],[{},[{uri:schemaUri}],false]);
  const quantities=doc.data.filter(n=>n.attributes['openaec::quantity']).length;
  assert.equal(quantities,doc.data.flatMap(n=>Object.values(n.attributes['openaec::ifc4::element']?.quantitySets??{}).flatMap(Object.keys)).length);
  if(name!=='pair') assert.equal(quantities,meshes.length);
  for(const {attributes} of doc.data) {
    for(const [key,value] of Object.entries(attributes)) checkValue(value,shared[key]?.value??assert.fail(key),key);
    const mesh=attributes['usd::usdgeom::mesh'];
    if(!mesh) continue;
    assert(attributes['openaec::reference::elementRole']);
    assert.equal(mesh.faceVertexCounts.length*3,mesh.faceVertexIndices.length);
  }
  const zip=await explorerZip(doc,source);
  if(destination) writeFileSync(destination+'/'+name+'.zip',zip);
  console.log(name,doc.data.length,doc.data.filter(n=>n.attributes['usd::usdgeom::mesh']).length);
  const recovered=readEditable(doc);
  if(m.stairEnabled) assert.deepEqual(recovered.stair,m.stair);
  assert.deepEqual(recovered.stairwell,m.stairwell);
}

const getInstances=doc=>doc.data.flatMap(n=>n.attributes['openaec::stair::instance']?[n]:[]);
const ids=doc=>doc.data.map(n=>[n.path,n.attributes['openaec::ifc4::element']?.globalId]);
const twin=await save(pair);
const placed=getInstances(twin);
assert.equal(placed.length,2);
assert.equal(new Set(placed.map(n=>n.inherits.definition)).size,1);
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
newer.imports[0].uri=schemaUri.replace(schemaVersion,'2099.52.0');
assert.throws(()=>readEditable(newer),/schemaversie/);
const broken=structuredClone(original);
getInstances(broken)[0].inherits.definition='missing';
assert.throws(()=>readEditable(broken),/ontbreekt/);
assert.throws(()=>readEditable(JSON.parse(readFileSync('examples/ST-01-coordinatiemodel.ifcx'))),/coördinatiemodel/);
const empty=await save({...straight,stairEnabled:false});
assert.equal(readEditable(empty).stairEnabled,false);
assert.equal(empty.data.length,1);

// Saved by release 2026.52.0, plus a finish on a tread and a loose node from another program.
const old=JSON.parse(gunzipSync(readFileSync('scripts/testdata/project-2026.52.0.ifcx.gz')));
assert.deepEqual([fileVersion(old),versionWarning(old)],['2026.52.0','']);
const opened=readEditable(old), [saved]=old.data.flatMap(n=>n.attributes['openaec::stair::project']??[]);
const inputs=doc=>{
  const index=new Map(doc.data.map(n=>[n.path,n.attributes]));
  return getInstances(doc).map(({inherits,attributes:{'openaec::stair::instance':{role,placement,definitionPath}}})=>
    ({role,placement,...index.get(inherits?.definition??definitionPath)['openaec::stair::definition']}));
};
const upgraded=await save(opened);
assert.deepEqual(inputs(upgraded),inputs(old));
assert(!JSON.stringify(upgraded).includes('definitionPath'));
assert.deepEqual(upgraded.data[0].attributes['openaec::stair::project'].settings,{...saved.settings,version:starterProject.version});
assert.equal(upgraded.header.openaecSchema,schemaVersion);
assert.deepEqual(upgraded.imports,[{uri:schemaUri},{uri:'urn:example:finish'}]);
assert.deepEqual(upgraded.schemas,{'example::finish':{value:{dataType:'String'}}});
const finishes=doc=>doc.data.flatMap(n=>n.attributes['example::finish']?[[n.path,n.attributes['example::finish']]]:[]);
assert.equal(finishes(old).length,2);
assert.deepEqual(finishes(upgraded),finishes(old));
const products=doc=>doc.data.filter(n=>n.attributes['bsi::ifc::class']).map(({path,attributes:a})=>
  [path,a['openaec::ifc4::element']??a['openaec::ifc4'],a['usd::usdgeom::mesh']]);
assert.deepEqual(products(upgraded),products(old));
assert(!JSON.stringify(upgraded).match(/"openaec::(ifc4|stair::element)"/));
const headerOnly=structuredClone(old);
headerOnly.imports.shift();
assert.deepEqual([fileVersion(headerOnly),readEditable(headerOnly).stair],['2026.52.0',opened.stair]);
const mismatch=structuredClone(old);
mismatch.header.openaecSchema='2099.1.0';
assert.match(versionWarning(mismatch),/2099[.]1[.]0.*2026[.]52[.]0/);
assert.deepEqual(readEditable(mismatch).stair,opened.stair);

// Shared attributes written by another program stay, also when the stair loses parts.
const visited=await save(straight);
const [root]=visited.data, tread=visited.data.find(n=>n.attributes['openaec::ifc4::element']?.Tag==='ST-01-TD-01');
tread.attributes['openaec::quantity']={name:'Lak',value:2,unit:'m²',formula:'opgave',status:'opgave'};
tread.attributes['usd::xformop']={transform:[[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]]};
root.children.Beton='beton';
visited.data.push({path:'beton',attributes:{'openaec::ifc4::element':{globalId:'2O2Fr$t4X7Zf8NOew3FLOH'}}},
  {path:'verf',attributes:{'openaec::quantity':{element:tread.path,value:1,unit:'l',formula:'opgave',status:'opgave'}}});
const fewer=readEditable(visited);
Object.assign(fewer.stair,{risers:fewer.stair.risers-1});
const result=await save(fewer), at=path=>result.data.find(n=>n.path===path);
assert.deepEqual(at(tread.path).attributes['openaec::quantity'],tread.attributes['openaec::quantity']);
assert.deepEqual(at(tread.path).attributes['usd::xformop'],tread.attributes['usd::xformop']);
for(const node of visited.data.slice(-2)) assert.deepEqual(at(node.path),node);
assert.equal(result.data[0].children.Beton,'beton');
const count=(doc,key)=>doc.data.filter(n=>n.attributes[key]).length;
for(const key of ['openaec::ifc4::element','openaec::quantity']) assert(count(result,key)<count(visited,key),key);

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
