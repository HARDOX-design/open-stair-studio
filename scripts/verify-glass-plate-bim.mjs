import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as IFC from 'web-ifc';
import {createStairwellIfc} from '../src/stairwell-ifc.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';

const example=JSON.parse(readFileSync(new URL('../examples/glasplaat-staircon.oss.json',import.meta.url),'utf8'));
const api=new IFC.IfcAPI();
await api.Init();
const defaults={
  glassPlateMethod:'internal',designBasis:'Fictieve BIM-proef',glassPlateContactBasis:'Fictieve oplegproef',
  glassResidualBasis:'Fictieve resttoestand',designG:2,designQ:1,designP:1,designGammaG:1,designGammaQ:1,
  designLimit:10,glassResidualLimit:12,glassPlateBedding:1,glassPlatePatch:50,glassPlatePadRd:12,
  glassFd:80,glassEdgeFd:60,glassResidualFd:80,glassEdgeBaseMovement:.2
};
const source=node=>node.attributes['openaec::ifc4::element'] ?? {};
const near=(actual,expected,tol)=>assert(Math.abs(actual-expected)<=tol,`${actual} vs ${expected} ± ${tol}`);
const key=(panel,state,site)=>'OSS_Glasplaat_'+[panel,state,site].join('_');
const summary=(panel,state,check)=>'OSS_ConstructieveToets_'+[panel,'plaat',state,check].join('-');
const sites=['front-left','front-middle','front-right','back-left','back-middle','back-right',
  'side-left-middle','side-right-middle','field-middle','uniform'];

async function exportAndRead(changes={},placement={}) {
  const well=structuredClone(example.stairwell), instance=well.instances[0];
  Object.assign(instance.params,defaults,changes);
  Object.assign(instance,placement);
  const bytes=await createStairwellIfc(example.project,well);
  const layer=JSON.parse(JSON.stringify(createIfcxWithApi(api,bytes)));
  const stair=layer.data.find(node=>node.attributes['bsi::ifc::class']?.code==='IfcStair');
  const project=layer.data.find(node=>node.attributes['bsi::ifc::class']?.code==='IfcProject');
  assert.equal(source(project).units.LENGTHUNIT,'MILLIMETRE');
  const sets=source(stair).propertySets;
  const sid=api.OpenModel(bytes);
  try {
    const read=handle=>api.GetLine(sid,handle.value);
    const relations=api.GetLineIDsWithType(sid,IFC.IFCRELDEFINESBYPROPERTIES);
    const sourceSets=new Map();
    for(let i=0;i<relations.size();i++){
      const rel=api.GetLine(sid,relations.get(i)), set=read(rel.RelatingPropertyDefinition);
      if(!set.Name.value.startsWith('OSS_Glasplaat_')&&!/^OSS_ConstructieveToets_.+-plaat-/.test(set.Name.value))continue;
      sourceSets.set(set.Name.value,{set,related:rel.RelatedObjects.map(read)});
    }
    for(const [name,{set,related}] of sourceSets){
      const actual=sets[name];
      assert(actual,name);
      for(const prop of set.HasProperties.map(read)){
        const entry=actual[prop.Name.value];
        assert.equal(entry.value,prop.NominalValue.value,prop.Name.value);
        assert.equal(entry.type,prop.NominalValue.name,prop.Name.value);
        if(prop.NominalValue.name==='IFCPRESSUREMEASURE'){
          assert.equal(read(prop.Unit).Prefix.value,'MEGA');
          assert.equal(read(prop.Unit).Name.value,'PASCAL');
          assert.equal(entry.unit,'MEGAPASCAL');
        }
      }
      const recipients=layer.data.filter(node=>source(node).propertySets?.[name]);
      assert.deepEqual(new Set(recipients.map(node=>source(node).globalId)),new Set(related.map(obj=>obj.GlobalId.value)),name);
      if(name.startsWith('OSS_Glasplaat_')){
        const expected=layer.data.filter(node=>name.startsWith('OSS_Glasplaat_treden_')
          ? /\/trede-\d+-(glas|folie)-\d+$/.test(source(node).Tag)
          : /\/eindplaat-(glas|folie)-\d+$/.test(source(node).Tag));
        assert.equal(expected.length,(name.startsWith('OSS_Glasplaat_treden_')?15:1)*(2*instance.params.layers-1));
        assert.deepEqual(new Set(recipients.map(node=>node.path)),new Set([stair,...expected].map(node=>node.path)),name);
      } else {
        assert(related.some(obj=>obj.type===IFC.IFCGROUP),name+' mist de detailverbinding');
      }
    }
    for(const panel of ['treden','eindplaat'])for(const state of ['intact','residual'])for(const site of sites)
      assert(sourceSets.has(key(panel,state,site)),key(panel,state,site));
    const projectIds=api.GetLineIDsWithType(sid,IFC.IFCPROJECT);
    const units=read(api.GetLine(sid,projectIds.get(0)).UnitsInContext).Units.map(read);
    const length=units.find(u=>u.UnitType.value==='LENGTHUNIT');
    assert.equal(length.Name.value,'METRE');
    assert.equal(length.Prefix.value,'MILLI');
  } finally {api.CloseModel(sid);}
  return sets;
}

const full=await exportAndRead();
const field=full[key('treden','intact','field-middle')];
assert.equal(field.Status.value,'Deeltoets voldoet');
assert.equal(field.Rekenstatus.value,'solved');
assert.equal(field.Lastpositie.value,'Plaatveld · midden');
assert.equal(field['Aantal dragende glasbladen'].value,2);
assert(field['Relatieve evenwichtsfout'].value<1e-5);
assert(field['Relatief verschil laatste netten'].value<=.15);
assert(field['Banddruk inclusief netverschil'].value>=field['Maximale banddruk'].value);
assert.equal(field['Grens banddruk'].value,12);
// Independent Kirchhoff–Morley reference on triangles (4 mm tread, 3 mm end plate).
// The same clipped 50 mm square carries 1000 N; both finite bands have k=1 N/mm³.
near(field['Grootste absolute verplaatsing'].value,.85540,.03);
near(field['Maximale banddruk'].value,.13634,.01);
near(field['Maximale hoofdtrekspanning'].value,7.8997,.3);
const brokenField=full[key('eindplaat','residual','field-middle')];
assert.equal(brokenField['Aantal dragende glasbladen'].value,1);
near(brokenField['Grootste absolute verplaatsing'].value,5.05494,.15);
const brokenCorner=full[key('eindplaat','residual','front-right')];
// Only the surviving 20 mm ply stabilizes this case (0.4905 kN/m²). Independent
// 2 mm reference resolves 28.29 mm versus the 10 mm limit for the linear model.
assert.equal(brokenCorner['Maatgevend voor verplaatsing'].value,'Resttoestand · alleen resterend draagglas');
near(brokenCorner['Grootste absolute verplaatsing'].value,28.29,1.5);
assert.equal(brokenCorner.Status.value,'Open');
assert.equal(brokenCorner.Rekenstatus.value,'out-of-range');
const intact=full[summary('treden','intact','spanning')];
assert.equal(intact.Beddingstijfheid.unit,'NEWTON·MILLIMETRE^-3');
assert.equal(intact.Qk.unit,'KILONEWTON');
assert.equal(intact.qk.unit,'KILONEWTON·METRE^-2');
near(intact['Eigengewicht glas en folie'].value,1.50823845,1e-8);
const gap=summary('eindplaat','intact','vloervrijloop');
assert.equal(full[gap].Status.value,'Overschreden');
assert.equal(full[gap].Grenswaarde.value,4);
assert.equal(full[gap].Rekenwaarde.type,'IFCLENGTHMEASURE');
assert(full[gap].Rekenwaarde.value>4);
const host=await exportAndRead({},{rotation:5});
assert.equal(host[gap].Status.value,'Open');

const missing=await exportAndRead({glassPlateBedding:0});
const absent=missing[key('treden','intact','front-left')];
assert.equal(absent.Status.value,'Open');
assert.equal(absent.Rekenstatus.value,'missing');
assert(!absent['Maximale hoofdtrekspanning']);
const tooWide=await exportAndRead({glassPlatePatch:80,layers:2});
assert.equal(tooWide[key('eindplaat','intact','front-left')].Rekenstatus.value,'missing');
assert.equal(tooWide[key('treden','intact','field-middle')].Rekenstatus.value,'solved');
assert.equal(tooWide[key('treden','residual','field-middle')].Rekenstatus.value,'missing');
const weak=await exportAndRead({glassFd:.1});
assert.equal(weak[key('treden','intact','field-middle')].Status.value,'Overschreden');
const undocumented=await exportAndRead({glassPlateContactBasis:''});
assert.equal(undocumented[key('treden','intact','field-middle')].Status.value,'Open');
const predicted=field['Grootste absolute verplaatsing'].value;
const withMeshDifference=field['Verplaatsing inclusief netverschil'].value;
assert(withMeshDifference>predicted);
const margin=await exportAndRead({designLimit:(predicted+withMeshDifference)/2});
const marginal=margin[key('treden','intact','field-middle')];
assert.equal(marginal.Rekenstatus.value,'solved');
assert.equal(marginal.Status.value,'Open');
assert.match(marginal.Toelichting.value,/netten/);
const tipping=await exportAndRead({glassPlatePatch:30,designP:4});
const unstable=tipping[key('eindplaat','residual','front-right')];
assert.equal(unstable.Rekenstatus.value,'unstable');
assert.equal(unstable.Status.value,'Overschreden');
console.log('IFC4 en IFCX: tien glasplaatlastgevallen, twee paneelfamilies en beide glastoestanden gecontroleerd op waarden, eenheden, koppelingen en status.');
