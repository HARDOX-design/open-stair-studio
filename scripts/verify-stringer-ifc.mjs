import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import clipping from 'polygon-clipping';
import * as IFC from 'web-ifc';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';

const api = new IFC.IfcAPI();
await api.Init();
const example = readProject(JSON.parse(readFileSync(new URL('../examples/kwartslag-bordes-raamoplegging.oss.json', import.meta.url))));
const ends = 'OSS_Boombeeindiging', landing = 'OSS_Bordesaansluiting';
const source = node => node.attributes['openaec::ifc4::element'] ?? {};
const mesh = node => node.attributes['usd::usdgeom::mesh'];
const bounds = (points, i) => [Math.min(...points.map(p=>p[i])), Math.max(...points.map(p=>p[i]))];
function close(actual, expected, name, tolerance=1e-8) {
  assert(Math.abs(actual-expected)<tolerance, name+' '+actual+' / '+expected);
}

// Check every stringer/rim pair against the machined triangles and the rim's
// rectangular face read from the exchange file. The sample has world-aligned faces.
function meshContact(stringer, rim, incoming) {
  const axis=incoming?0:2, projections=incoming?[1,2]:[0,1];
  const plane=bounds(rim.points,axis)[incoming?0:1];
  const [[a,b],[c,d]]=projections.map(i=>bounds(rim.points,i));
  const rectangle=[[[a,c],[b,c],[b,d],[a,d]]];
  let sum=0;
  for(let i=0;i<stringer.faceVertexIndices.length;i+=3) {
    const triangle=stringer.faceVertexIndices.slice(i,i+3).map(v=>stringer.points[v]);
    if(triangle.some(p=>Math.abs(p[axis]-plane)>2e-6)) continue;
    const polygon=[triangle.map(p=>projections.map(j=>p[j]))];
    for(const [loop] of clipping.intersection(polygon,rectangle)) {
      sum+=Math.abs(loop.slice(1).reduce((total,p,j)=>total+loop[j][0]*p[1]-p[0]*loop[j][1],0))/2;
    }
  }
  return sum;
}

let links=0;
const cases=[['left','frame'],['right','frame'],['right','deck'],['left','frame','cut'],['right','frame','housed']];
for(const [turnDirection,landingStringerJoint,variant] of cases) {
  const model=structuredClone(example);
  Object.assign(model.stair,{turnDirection,landingStringerJoint});
  if(variant==='cut') model.stair.stringerLeft='cut';
  if(variant==='housed') {
    model.joinery.type='housed';
    model.stair.riserBoards='open';
  }
  const g=generateStairGeometry(model.stair), {bytes}=createIfc4WithApi(api,model,g);
  const workshop=buildWorkshop(g,model);
  const id=api.OpenModel(bytes);
  const layer=JSON.parse(JSON.stringify(createIfcxWithApi(api,bytes)));
  const byTag=new Map(layer.data.map(node=>[source(node).Tag,node]));
  const byPath=new Map(layer.data.map(node=>[node.path,node]));
  const get=handle=>api.GetLine(id,handle.value);
  const lines=type=>{
    const ids=api.GetLineIDsWithType(id,type);
    return Array.from({length:ids.size()},(_,i)=>api.GetLine(id,ids.get(i)));
  };
  try {
    const properties=new Map();
    for(const relation of lines(IFC.IFCRELDEFINESBYPROPERTIES)) {
      const set=get(relation.RelatingPropertyDefinition);
      if(![ends,landing].includes(set.Name.value)) continue;
      assert.equal(relation.RelatedObjects.length,1);
      const host=get(relation.RelatedObjects[0]);
      assert.equal(host.PredefinedType.value,'STRINGER');
      const fields=Object.fromEntries(set.HasProperties.map(get).map(p=>{
        const unit=p.Unit && get(p.Unit);
        const value={value:p.NominalValue.value,type:p.NominalValue.name};
        if(unit) value.unit=(unit.Prefix?.value??'')+unit.Name.value;
        return [p.Name.value,value];
      }));
      assert.deepEqual(source(byTag.get(host.Tag.value)).propertySets[set.Name.value],fields);
      properties.set(host.Tag.value+'/'+set.Name.value,fields);
    }
    const pairs=new Map();
    for(const rel of lines(IFC.IFCRELCONNECTSELEMENTS)) {
      const from=get(rel.RelatingElement),to=get(rel.RelatedElement);
      if(from.type!==IFC.IFCBEAM || to.PredefinedType?.value!=='STRINGER') continue;
      const key=from.Tag.value+'/'+to.Tag.value;
      assert(!pairs.has(key));
      pairs.set(key,rel.Name.value);
    }
    const ifcxPairs=new Map();
    for(const rim of g.landingFrame) for(const link of source(byTag.get(rim.id)).connections??[]) {
      const target=source(byPath.get(link.target));
      if(target.PredefinedType==='STRINGER') ifcxPairs.set(rim.id+'/'+target.Tag,link.name);
    }
    assert.deepEqual(ifcxPairs,pairs);
    const expectedPairs=new Map();
    for(const beam of g.stringers) {
      const p=properties.get(beam.id+'/'+ends);
      if(beam.profile==='cut') {
        assert.equal(p,undefined);
        assert.equal(properties.get(beam.id+'/'+landing),undefined);
        continue;
      }
      const {foot,head}=beam.endTreatment;
      const lengths=foot?{Voetuitloop_mm:foot.extensionMm,Vloeropleglengte_mm:foot.bearingLengthMm,HoogteVoorkant_mm:foot.frontHeightMm}
        :{Koppeil_mm:head.levelMm,VlakkeKoplengte_mm:head.flatLengthMm};
      for(const [field,expected] of Object.entries(lengths)) {
        assert.equal(p[field].unit,'MILLIMETRE');
        close(p[field].value,expected,field);
      }
      assert.equal(p.VasteBuitenmaat?.value,foot?.fixedEnvelope);
      assert.equal(p.Kopafwerking?.value,head?.finish);
      const joint=workshop.landingConnections.find(v=>v.beamId===beam.id);
      const props=properties.get(beam.id+'/'+landing);
      if(!joint) {assert.equal(props,undefined);continue;}
      assert.equal(props.Aansluiting.value,joint.kind);
      assert.equal(props.Bordesmerk.value,joint.landingId);
      assert.equal(props.AantalRaakvlakken.value,joint.contacts.length);
      close(props.PeilBovenkantRaam_mm.value,joint.elevationMm,'raampeil');
      close(props.TotaalContactvlak_m2.value,joint.contactAreaMm2/1e6,'totaal contact');
      close(props.BrutoContactvlak_m2.value,g.landingConnections.find(v=>v.beamId===beam.id).contactAreaMm2/1e6,'bruto contact');
      for(const rim of g.landingFrame) {
        const area=meshContact(mesh(byTag.get(beam.id)),mesh(byTag.get(rim.id)),joint.kind==='end-face');
        const i=joint.contacts.findIndex(v=>v.memberId===rim.id);
        assert.equal(area>1e-8,i!==-1,beam.id+'/'+rim.id+' werkelijk raakvlak');
        if(i<0) continue;
        const field=props['Contactvlak'+(i+1)+'_m2'];
        assert.equal(props['Randligger'+(i+1)].value,rim.id);
        assert.equal(field.type,'IFCAREAMEASURE');
        assert.equal(field.unit,'SQUARE_METRE');
        close(field.value,area,beam.id+'/'+rim.id+' oppervlak m²',2e-7);
        assert(props['BrutoContactvlak'+(i+1)+'_m2'].value>=field.value-2e-7);
        expectedPairs.set(rim.id+'/'+beam.id,'Bordesraam '+joint.kind);
      }
    }
    assert.deepEqual(pairs,expectedPairs);
    if(landingStringerJoint==='frame') assert.equal(pairs.size,variant==='cut'?3:6);
    links+=pairs.size;
  } finally {api.CloseModel(id);}
}
console.log(cases.length+' IFC4- en IFCX-modellen herlezen; wangbeëindigingen en '+links+' fysieke raakvlakken tussen boom en randligger gecontroleerd.');
