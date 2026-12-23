import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import * as IFC from 'web-ifc';
import {unzipSync} from 'fflate';
import {registerRustCore} from '../src/stair-core-register.js';
import {jsonDocument, csvDocument, workshopZip} from '../src/exchange-files.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {createPlanDxf} from '../src/plan-dxf.js';
import {readProject, freshDesign} from '../src/project.js';
import {starterProject,generateStairGeometry} from '../src/stair.js';
import {aaQuarterSettings} from '../src/aa-quarter-settings.js';
import {devriesSingleQuarterSettings} from '../src/single-quarter-settings.js';

await registerRustCore(readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url)));
const directory=process.argv[2];
const save=(name,data)=>{if(directory)writeFileSync(join(directory,name),data);};
const empty=freshDesign();
const emptyFile={...empty,stairEnabled:false,stair:null,designSelection:null};
assert.deepEqual(readProject(JSON.parse(jsonDocument(emptyFile))),readProject(emptyFile));
const csv=csvDocument([['Eenheid','Waarde'],['Maat "A";',1.25]],3);
assert.equal(csv,'\ufeff"Eenheid";"Waarde"\r\n"Maat ""A"";";"1,25"');
assert.equal(csvDocument([['normaal','met;scheiding']],undefined,false),'\ufeffnormaal;"met;scheiding"');
const zip=workshopZip({'Maatvoering.csv':csv,'Werkblad.html':'<p>één</p>'});
assert.equal(new TextDecoder('utf-8',{ignoreBOM:true}).decode(unzipSync(zip)['Maatvoering.csv']),csv);
save('werkplaats.zip',zip);

const api=new IFC.IfcAPI();
await api.Init();
const fixtures=[['aa',aaQuarterSettings['AA-BK-3110']],['devries',Object.values(devriesSingleQuarterSettings)[0]]];
for(const [family,settings] of fixtures) for(const turnDirection of ['left','right']) {
  const model=structuredClone(starterProject);
  Object.assign(model.stair,settings,{turnDirection});
  model.project.name="Trap O'Brien · 龍 🪜";
  model.joinery.type='none';
  const file={...model,designSelection:null};
  assert.deepEqual(readProject(JSON.parse(jsonDocument(file))),readProject(file));
  const geometry=generateStairGeometry(model.stair);
  const bytes=createIfc4WithApi(api,model,geometry).bytes;
  const layerText=createIfcxWithApi(api,bytes,true), layer=JSON.parse(layerText);
  const project=layer.data.find(n=>n.attributes['bsi::ifc::class']?.code==='IfcProject');
  assert.equal(project.attributes['openaec::ifc4::element'].Name,model.project.name);
  const base=family+'-'+turnDirection;
  save(base+'.ifc',bytes);
  save(base+'.ifcx',layerText);
  save(base+'.dxf',createPlanDxf(geometry));
}
console.log('Rust export roundtrips passed for 4 handed supplier models, the empty project, Unicode IFC names, CSV and ZIP.');
