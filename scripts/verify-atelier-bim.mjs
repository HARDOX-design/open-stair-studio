import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as IFC from 'web-ifc';
import {createStairwellIfc} from '../src/stairwell-ifc.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {readProject} from '../src/project.js';

const api=new IFC.IfcAPI();
await api.Init();
for(const [file,expected,form] of [
  ['atelier-s-trap','IfcStair','CURVED_RUN_STAIR'],
  ['woonark-peilbereik','IfcRamp','STRAIGHT_RUN_RAMP'],
  ['atelier-irisfries','IfcStair','CURVED_RUN_STAIR'],
  ['woonark-geborgde-rolbaan','IfcRamp','STRAIGHT_RUN_RAMP']
]) {
  const model=readProject(JSON.parse(readFileSync(new URL('../examples/'+file+'.oss.json',import.meta.url))));
  const bytes=await createStairwellIfc(model.project,model.stairwell,model.bim);
  const reopened=api.OpenModel(bytes);
  try {
    const ids=api.GetLineIDsWithType(reopened,IFC[expected.toUpperCase()]);
    assert.equal(ids.size(),1);
    assert.equal(api.GetLine(reopened,ids.get(0)).PredefinedType.value,form);
  } finally {api.CloseModel(reopened);}
  const layer=createIfcxWithApi(api,bytes);
  if(file==='woonark-geborgde-rolbaan'){
    const serialized=JSON.stringify(layer);
    for(const id of ['LVanglip','RVanglip','LBaanvoet','RBaanvoet','captureMaxX','OSS_ConstructieveToets_track-anchor-L','OSS_ConstructieveToets_roller-uplift-R'])
      assert.ok(serialized.includes(id),id+' ontbreekt in IFCX');
  }
  assert.equal(layer.data.filter(n=>n.attributes['bsi::ifc::class']?.code===expected).length,1);
}
console.log('Atelier- en rolbaanvoorbeelden heropend via IFC4 en IFCX.');
