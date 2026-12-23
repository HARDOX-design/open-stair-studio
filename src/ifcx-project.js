import {v5} from 'uuid';
import {readProject} from './project.js';
import {elevationOf} from './stairwell.js';

import base from '../crates/stair-core/src/ifcx_base.json' with {type:'json'};
export const schemaUri = base.imports[0].uri;
const schemaPrefix=schemaUri.slice(0,schemaUri.lastIndexOf('/v')+1);
const versionIn = uri => uri?.startsWith?.(schemaPrefix) ? uri.match(/\/v([\d.]+)\//)?.[1] : undefined;
export const schemaVersion = versionIn(schemaUri);
const project='openaec::stair::project', definition='openaec::stair::definition', instance='openaec::stair::instance', element='openaec::ifc4::element', transform='usd::xformop', quantity='openaec::quantity';
// Up to 2026.52.0 each product had these two instead of openaec::ifc4::element.
const oldElement='openaec::stair::element', oldSource='openaec::ifc4';
const owns = new Set(['openaec::reference::elementRole','openaec::reference::category',project,definition,instance,element,oldElement,oldSource,'usd::usdgeom::mesh','bsi::ifc::class',
  ...['Name','Description','TypeName','NetVolume'].map(k=>'bsi::ifc::prop::'+k)]);
// Another program may place a product or give it a quantity. Only our placements and quantity nodes are ours.
const ownAttribute = (key,attributes) => owns.has(key) || key===transform && !!attributes[instance] ||
  key===quantity && ![project,definition,instance,element,oldElement].some(k=>attributes[k]);
const object = value => value && typeof value==='object' && !Array.isArray(value);
function requireValue(test,message='Ongeldig IFCX-trapproject.') {
  if(!test) throw new Error(message);
}
const importedVersion = layer => layer?.imports?.map?.(i=>versionIn(i?.uri)).find(Boolean);
export function fileVersion(layer) {
  return importedVersion(layer) ?? layer?.header?.openaecSchema;
}
export function versionWarning(layer) {
  const imported=importedVersion(layer), header=layer?.header?.openaecSchema;
  return imported && header!==undefined && header!==imported
    ? `De bestandskop noemt IFCX ${header}. De versie uit imports geldt: ${imported}.` : '';
}
const readable = version => /^\d+\.\d+\.\d+$/.test(version) &&
  version.localeCompare(schemaVersion,'en',{numeric:true})<=0;

// Definition coordinates to project coordinates, in metres. IFCX writes the translation in the last row.
function placed(degrees, x, y, z) {
  const angle=(degrees??0)*Math.PI/180, c=Math.cos(angle), s=Math.sin(angle);
  return [[c,s,0,0],[-s,c,0,0],[0,0,1,0],[(x??0)/1000,(y??0)/1000,(z??0)/1000,1]];
}
function placementTransform(role, item, {bim,stairwell}) {
  const site=placed(bim.originRotationDeg,bim.originX,bim.originY,bim.originZ);
  if(role==='primary') return site;
  const local=placed(item.rotation,item.x,item.y,elevationOf(stairwell,item.storey));
  return local.map(row=>[0,1,2,3].map(j=>row.reduce((sum,v,k)=>sum+v*site[k][j],0)));
}

// Keep third-party contributions in the draft without caching generated meshes.
function extensions(layer, ownedPaths) {
  const {header,imports,schemas,data,...others}=layer;
  const nodes=[];
  for(const node of data) {
    if(!ownedPaths.has(node.path)) {
      nodes.push(node); continue;
    }
    const {path,children,inherits,attributes,...extra}=node;
    const foreign=links=>Object.fromEntries(Object.entries(links??{}).filter(([,p])=>!ownedPaths.has(p)));
    const attrs=Object.fromEntries(Object.entries(attributes??{}).filter(([k])=>!ownAttribute(k,attributes)));
    const links=foreign(children), bases=foreign(inherits);
    if([extra,attrs,links,bases].some(v=>Object.keys(v).length))
      nodes.push({...extra,path,attributes:attrs,children:links,inherits:bases});
  }
  // Definitions of our own attributes come with the imported schema. Keep a local one only for a node that stays.
  const local=Object.fromEntries(Object.entries(schemas)
    .filter(([k])=>!owns.has(k) || nodes.some(n=>Object.hasOwn(n.attributes??{},k))));
  return {...others,header,imports:imports.filter(i=>i.uri===schemaUri || !i.uri.startsWith(schemaPrefix)),
    schemas:local,data:nodes};
}

export function readEditable(layer) {
  if(!layer?.header?.ifcxVersion && !Array.isArray(layer?.data)) return readProject(layer);
  requireValue(Array.isArray(layer.data) && Array.isArray(layer.imports) && object(layer.schemas));
  requireValue(layer.data.every(n=>typeof n?.path==='string' && n.path && (!n.attributes||object(n.attributes))) &&
    layer.imports.every(i=>typeof i?.uri==='string'));
  const roots=layer.data.filter(n=>n.attributes?.[project]);
  requireValue(roots.length,'IFCX-coördinatiemodel zonder bewerkbare trapdefinitie.');
  const p=roots[0].attributes[project];
  const version=fileVersion(layer);
  requireValue(roots.length===1 && p.format==='1.0' && layer.header?.ifcxVersion==='ifcx_alpha' && readable(version) &&
    layer.imports.every(i=>!i.uri.startsWith(schemaPrefix) || versionIn(i.uri)===version),
    'Onbekende of afwijkende IFCX-schemaversie. Het huidige project blijft behouden.');
  requireValue(p.settings?.units==='mm' && p.geometryUnit==='m' && p.upAxis==='Z' &&
    object(p.settings.stairwell) && Array.isArray(p.instances) && p.instances.length<=81);
  const index=new Map(layer.data.map(n=>[n.path,n]));
  requireValue(index.size===layer.data.length && new Set(p.instances).size===p.instances.length,'Dubbele IFCX-identiteit.');
  const paths=new Set([roots[0].path]);
  const raw=structuredClone(p.settings);
  requireValue(raw.bim?.modelId===roots[0].path && !('ifcxExtensions' in raw));
  raw.stair=null;
  raw.stairwell.instances=[];
  for(const path of p.instances) {
    const node=index.get(path), item=node?.attributes?.[instance];
    // Files up to 2026.52.0 only have definitionPath.
    const definitionPath=Object.values(node?.inherits??{}).find(p=>index.get(p)?.attributes?.[definition]) ?? item?.definitionPath;
    const def=index.get(definitionPath)?.attributes?.[definition];
    requireValue(object(item?.placement) && object(def?.parameters) && typeof def.family==='string','Trapdefinitie of plaatsing ontbreekt.');
    paths.add(path); paths.add(definitionPath);
    if(item.role==='primary') {
      requireValue(!raw.stair && typeof item.placement.mark==='string' && Object.keys(item.placement).length===1);
      raw.stair={...def.parameters,type:def.family,...item.placement};
    } else {
      requireValue(item.role==='component');
      raw.stairwell.instances.push({...item.placement,type:def.family,params:def.parameters});
    }
  }
  requireValue(raw.stairEnabled===!!raw.stair);
  const model=readProject(raw);
  // Other programs write openaec::ifc4::element and openaec::quantity too, so the project lists what it generated.
  for(const path of p.generated??[]) paths.add(path);
  for(const n of layer.data) if(n.attributes?.[oldElement]) paths.add(n.path);
  model.ifcxExtensions=extensions(layer,paths);
  return model;
}

// The geometry factory receives a snapshot. Failure to mesh a draft must never prevent saving input.
export async function makeProject(model, geometry) {
  const {stair,stairwell,ifcxExtensions:ext,...settings}=structuredClone(model);
  const {instances,...well}=stairwell;
  settings.stairwell=well;
  const id=settings.bim.modelId;
  const data=[], children={}, warnings=[], imports=new Map([[schemaUri,{uri:schemaUri}]]);
  const p={format:'1.0',settings,geometryUnit:'m',upAxis:'Z',instances:[],generated:[]};
  const root={path:id,attributes:{[project]:p},children};
  data.push(root);
  const definitions=new Map();
  function add(role,key,family,parameters,placement,nodes) {
    const signature=JSON.stringify([family,parameters]);
    let definitionPath=definitions.get(signature);
    if(!definitionPath) {
      definitionPath=v5('definition/'+key,id);
      definitions.set(signature,definitionPath);
      data.push({path:definitionPath,attributes:{[definition]:{family,parameters}}});
      children['Definition_'+definitions.size]=definitionPath;
    }
    const path=v5('instance/'+key,id);
    const productPath=nodes.find(n=>['IfcStair','IfcRamp'].includes(n.attributes['bsi::ifc::class']?.code)
      && (role==='primary'||n.attributes[element]?.Tag===placement.mark))?.path;
    p.instances.push(path);
    children['Instance_'+p.instances.length]=path;
    data.push({path,inherits:{definition:definitionPath},attributes:{
      [instance]:{role,placement,...(productPath?{productPath}:{})},
      [transform]:{transform:placementTransform(role,placement,settings)}}});
  }
  async function append(kind) {
    let layer;
    try { layer=await geometry(kind); }
    catch(error) { warnings.push(error.message); return []; }
    for(const n of layer.data) {
      if(n.attributes['bsi::ifc::class']?.code==='IfcProject') children[kind]=n.path;
      p.generated.push(n.path);
      data.push(n);
    }
    return layer.data;
  }
  if(settings.stairEnabled) {
    const {mark,type,...params}=stair;
    add('primary','primary',type,params,{mark},await append('Design'));
  }
  if(instances.length) {
    const nodes=await append('Components');
    for(const {params,type,...placement} of instances)
      add('component','component/'+placement.id,type,params,placement,nodes);
  }
  const index=new Map(data.map(n=>[n.path,n]));
  requireValue(index.size===data.length,'Dubbele IFCX-paden bij opslaan.');
  for(const entry of ext?.imports??[]) imports.set(entry.uri,entry);
  for(const node of ext?.data??[]) {
    const target=index.get(node.path);
    if(!target) data.push(node);
    else {
      const merged={...node,...target,attributes:{...node.attributes,...target.attributes},
        children:{...node.children,...target.children},inherits:{...node.inherits,...target.inherits}};
      Object.assign(target,merged);
    }
  }
  const header={...ext?.header,...(ext?.header.openaecSchema===undefined?{}:{openaecSchema:schemaVersion}),id:'urn:uuid:'+id,ifcxVersion:'ifcx_alpha',dataVersion:'1.0.0',
    author:'Open Stair Studio',timestamp:new Date().toISOString()};
  return {layer:{...ext,header,imports:[...imports.values()],schemas:ext?.schemas??{},data},warnings};
}
