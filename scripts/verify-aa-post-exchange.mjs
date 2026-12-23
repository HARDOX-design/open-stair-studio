import assert from 'node:assert/strict';
import * as IFC from 'web-ifc';
import {aaQuarterCodes} from '../src/aa-quarter-settings.js';
import {aaQuarterExample,readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';

const api=new IFC.IfcAPI();
await api.Init();
let posts=0,connections=0;
for(const code of aaQuarterCodes)for(const hand of ['left','right']){
  const model=readProject(aaQuarterExample(code));
  model.stair.turnDirection=hand;
  const geometry=generateStairGeometry(model.stair,{projectIsometric:false});
  const {bytes}=createIfc4WithApi(api,model,geometry);
  // The alpha exporter reads the serialized STEP file into a fresh IFC model.
  const {data}=createIfcxWithApi(api,bytes);
  const tagByPath=new Map(data.map(n=>[n.path,n.attributes['openaec::ifc4::element']?.Tag]));
  const byTag=new Map(data.map(n=>[n.attributes['openaec::ifc4::element']?.Tag,n]));
  for(const post of geometry.newels){
    const node=byTag.get(post.id),source=node.attributes['openaec::ifc4::element'];
    const props=source.propertySets.OSS_Spil;
    const connected=new Set((source.connections??[]).map(c=>tagByPath.get(c.target)));
    for(const n of data){
      const other=n.attributes['openaec::ifc4::element'] ?? {};
      if(other.connections?.some(c=>c.target===node.path))connected.add(other.Tag);
    }
    const kinds={};
    const ids=new Set();
    for(const key of Object.keys(props).filter(k=>/^Huis\d+Onderdeel$/.test(k))){
      const prefix=key.slice(0,-'Onderdeel'.length),id=props[key].value;
      assert(byTag.has(id) && connected.has(id),post.id+' / '+id);
      ids.add(id);
      const lo=props[prefix+'Onderkant_mm'],hi=props[prefix+'Bovenkant_mm'];
      assert.equal(lo.unit,'MILLIMETRE');
      assert.equal(hi.unit,'MILLIMETRE');
      assert(lo.value>=-.001 && hi.value<=post.height+.001 && hi.value>lo.value);
      const kind=props[prefix+'Soort'].value;
      kinds[kind]=(kinds[kind]??0)+1;
      connections++;
    }
    const members=[
      ...post.connectedTreadIds,
      ...geometry.stringers.filter(b=>b.sawnProfile.aaPostIds.includes(post.id)).map(b=>b.id),
      ...(post.aaDetailConnections??[])
    ];
    assert.deepEqual(ids,new Set(members));
    assert.equal(kinds.Boom,props.AantalBoomhuizen.value);
    assert.equal(kinds.Trede,props.AantalTredehuizen.value);
    posts++;
  }
}
assert.equal(posts,32);
console.log(posts+' AA-spillen in IFC4 en IFCX met '+connections+' aan onderdelen gekoppelde huizen en hoogtematen vanaf de spilvoet.');
