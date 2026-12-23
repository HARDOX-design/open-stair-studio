import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as IFC from 'web-ifc';
import { editSession, parseInput, readProject, startSession, undoSession } from '../src/project.js';
import { generateStairGeometry, inspectStair } from '../src/stair.js';
import { createIfc4WithApi } from '../src/ifc-export-core.js';
import { createIfcxWithApi } from '../src/ifcx-export.js';

const load = file => readProject(JSON.parse(readFileSync(new URL('../examples/'+file+'.oss.json', import.meta.url))));
const old = load('kwartslag-bordes-raamoplegging');
const edited = editSession(startSession(old), 'stair', 'landingCurveSide', 'both');
assert.equal(old.stair.landingCurveSide, 'none');
assert.equal(edited.model.stair.landingStringerJoint, 'frame');
assert.deepEqual(inspectStair(edited.model).filter(i => i.level === 'error' && i.reference === 'Geometrische invoer'), []);
assert.deepEqual(undoSession(edited).model, old);
assert.equal(editSession(edited, 'stair', 'stringerLeft', 'cut').model.stair.landingCurveSide, 'right');
assert.equal(editSession(edited, 'stair', 'landingFrame', 'none').model.stair.landingCurveSide, 'none');
assert.equal(editSession(edited, 'stair', 'type', 'straight').model.stair.landingCurveSide, 'none');
assert.throws(() => parseInput('stair', 'landingCurveRadius', '0'));
assert.throws(() => parseInput('stair', 'landingCurveSide', 'outside'));

const api = new IFC.IfcAPI();
await api.Init();
const sample = load('kwartslag-gelamineerde-bordesboom');
const pset = 'OSS_GelamineerdeTrapboom';
for (const [side,hand] of [['both','left'],['right','right'],['none','left']]) {
  const model = {...sample, stair:{...sample.stair, landingCurveSide:side, turnDirection:hand}};
  assert.deepEqual(readProject(JSON.parse(JSON.stringify(model))).stair,model.stair);
  const g = generateStairGeometry(model.stair);
  const {bytes} = createIfc4WithApi(api,model,g);
  const layer = createIfcxWithApi(api,bytes);
  const source = node => node.attributes['openaec::ifc4::element'] ?? {};
  const nodes = new Map(layer.data.map(node => [source(node).Tag,node]));
  const id = api.OpenModel(bytes);
  try {
    const ids = api.GetLineIDsWithType(id,IFC.IFCRELDEFINESBYPROPERTIES);
    const sets = new Map();
    for (let i=0;i<ids.size();i++) {
      const rel = api.GetLine(id,ids.get(i));
      const set = api.GetLine(id,rel.RelatingPropertyDefinition.value);
      if (set.Name.value !== pset) continue;
      assert.equal(rel.RelatedObjects.length,1);
      const member = api.GetLine(id,rel.RelatedObjects[0].value);
      assert.equal(member.PredefinedType.value,'STRINGER');
      sets.set(member.Tag.value,set);
    }
    assert.equal(sets.size, side === 'both' ? 2 : side === 'none' ? 0 : 1);
    for (const beam of g.stringers) {
      const node = nodes.get(beam.id), data = source(node);
      if (!beam.lamination) {
        assert(!sets.has(beam.id) && !data.propertySets?.[pset]);
        continue;
      }
      const shape = beam.lamination;
      const props = sets.get(beam.id).HasProperties.map(h => api.GetLine(id,h.value));
      assert.equal(node.attributes['bsi::ifc::prop::TypeName'],'Gelamineerde bordesboom');
      assert.equal(data.material,'Eikenhout - gebogen gelamineerd - trapboom');
      assert.equal(data.propertySets[pset].Binnenstraal_mm.value,model.stair.landingCurveRadius);
      assert.equal(data.propertySets[pset].NettoLameldikte_mm.value,shape.layerThicknessMm);
      for(const [field,key] of [['OntwikkeldeHartlengten_mm','lengthMm'],['ZaaglengtenLamellen_mm','stockLengthMm']]) {
        const prop = props.find(p=>p.Name.value===field);
        assert.equal(prop.type,IFC.IFCPROPERTYLISTVALUE);
        const values = prop.ListValues.map(v=>v.value);
        assert.equal(values.length,shape.layerCount);
        values.forEach((v,i)=>assert(Math.abs(v-shape.layers[i][key])<1e-7));
        assert.deepEqual(data.propertySets[pset][field],{value:values,type:'IFCLENGTHMEASURE',unit:'MILLIMETRE'});
      }
    }
  } finally {api.CloseModel(id);}
}
console.log('Projectherstel en IFC4/IFCX gecontroleerd op actief wangmerk, materiaal, type en de ontwikkelde en ruwe lengte van elke lamel.');
