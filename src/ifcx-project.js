import {v5} from 'uuid';
import schema from './stair-schema.json' with {type:'json'};
import {readProject} from './project.js';

import base from '../crates/stair-core/src/ifcx_base.json' with {type:'json'};
export const schemaVersion = base.header.openaecSchema;
export const schemaUri = base.imports[0].uri;
const schemaPrefix=schemaUri.slice(0,schemaUri.lastIndexOf('/v')+1);
const project='openaec::stair::project', definition='openaec::stair::definition', instance='openaec::stair::instance';
const owns = new Set(['openaec::reference::elementRole','openaec::reference::category',project,definition,instance,'openaec::stair::element','openaec::ifc4','usd::usdgeom::mesh','bsi::ifc::class',
  ...['Name','Description','TypeName','NetVolume'].map(k=>'bsi::ifc::prop::'+k)]);
const object = value => value && typeof value==='object' && !Array.isArray(value);
function requireValue(test,message='Ongeldig IFCX-trapproject.') {
  if(!test) throw new Error(message);
}
export function stamp(layer) {
  layer.header.openaecSchema=schemaVersion;
  if(!layer.imports.some(i=>i.uri===schemaUri)) layer.imports.push({uri:schemaUri});
  return layer;
}
export function fileVersion(layer) {
  return layer?.header?.openaecSchema ?? layer?.imports?.find?.(i=>i.uri?.startsWith?.(schemaPrefix))?.uri?.match(/\/v([\d.]+)\//)?.[1];
}

// Keep third-party contributions in the draft without caching generated meshes.
function extensions(layer, ownedPaths) {
  const {header,imports,schemas,data,...others}=layer;
  const nodes=[];
  for(const node of data) {
    if(!ownedPaths.has(node.path)) {
      nodes.push(node); continue;
    }
    const {path,children,attributes,...extra}=node;
    const attrs=Object.fromEntries(Object.entries(attributes??{}).filter(([k])=>!owns.has(k)));
    const links=Object.fromEntries(Object.entries(children??{}).filter(([,p])=>!ownedPaths.has(p)));
    if(Object.keys(extra).length||Object.keys(attrs).length||Object.keys(links).length)
      nodes.push({...extra,path,attributes:attrs,children:links});
  }
  return {...others,header,imports,schemas,data:nodes};
}

export function readEditable(layer) {
  if(!layer?.header?.ifcxVersion && !Array.isArray(layer?.data)) return readProject(layer);
  requireValue(Array.isArray(layer.data) && Array.isArray(layer.imports) && object(layer.schemas));
  requireValue(layer.data.every(n=>typeof n?.path==='string' && n.path && (!n.attributes||object(n.attributes))) &&
    layer.imports.every(i=>typeof i?.uri==='string'));
  const roots=layer.data.filter(n=>n.attributes?.[project]);
  requireValue(roots.length,'IFCX-coördinatiemodel zonder bewerkbare trapdefinitie.');
  const p=roots[0].attributes[project];
  requireValue(roots.length===1 && p.format==='1.0' && layer.header?.ifcxVersion==='ifcx_alpha' &&
    fileVersion(layer)===schemaVersion && layer.imports.some(i=>i.uri===schemaUri) &&
    !layer.imports.some(i=>i.uri.startsWith(schemaPrefix) && i.uri!==schemaUri),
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
    const item=index.get(path)?.attributes?.[instance];
    const def=index.get(item?.definitionPath)?.attributes?.[definition];
    requireValue(object(item?.placement) && object(def?.parameters) && typeof def.family==='string','Trapdefinitie of plaatsing ontbreekt.');
    paths.add(path); paths.add(item.definitionPath);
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
  for(const n of layer.data) if(n.attributes?.['openaec::stair::element']) paths.add(n.path);
  model.ifcxExtensions=extensions(layer,paths);
  return model;
}

// The geometry factory receives a snapshot. Failure to mesh a draft must never prevent saving input.
export async function makeProject(model, geometry) {
  const {stair,stairwell,ifcxExtensions:ext,...settings}=structuredClone(model);
  const {instances,...well}=stairwell;
  settings.stairwell=well;
  const id=settings.bim.modelId;
  const data=[], children={}, warnings=[], imports=new Map(), schemas={...ext?.schemas,...schema.schemas};
  const p={format:'1.0',settings,geometryUnit:'m',upAxis:'Z',instances:[]};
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
      && (role==='primary'||n.attributes['openaec::ifc4']?.Tag===placement.mark))?.path;
    p.instances.push(path);
    children['Instance_'+p.instances.length]=path;
    data.push({path,attributes:{[instance]:{role,definitionPath,placement,...(productPath?{productPath}:{})}}});
  }
  async function append(kind) {
    let layer;
    try { layer=await geometry(kind); }
    catch(error) { warnings.push(error.message); return []; }
    // The pinned superschema already includes the IFC and USD core. Importing
    // prop@v5a as well would redefine Height and Volume in Explorer.
    for(const i of layer.imports) if(!base.imports.some(b=>b.uri===i.uri)) imports.set(i.uri,i);
    Object.assign(schemas,layer.schemas,schema.schemas);
    for(const n of layer.data) {
      if(n.attributes['bsi::ifc::class']?.code==='IfcProject') children[kind]=n.path;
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
        children:{...node.children,...target.children}};
      Object.assign(target,merged);
    }
  }
  const header={...ext?.header,id:'urn:uuid:'+id,ifcxVersion:'ifcx_alpha',dataVersion:'1.0.0',
    author:'Open Stair Studio',timestamp:new Date().toISOString()};
  return {layer:stamp({...ext,header,imports:[...imports.values()],schemas,data}),warnings};
}
