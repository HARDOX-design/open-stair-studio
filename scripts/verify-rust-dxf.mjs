import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import Drawing,{registerDxfCore} from '../src/workshop-dxf.js';
import {generateStairGeometry,starterProject} from '../src/stair.js';
import {devriesSingleQuarterSettings} from '../src/single-quarter-settings.js';
import {aaQuarterSettings} from '../src/aa-quarter-settings.js';
import {devriesTwoQuarterSettings} from '../src/two-quarter-settings.js';
import {createPlanDxf} from '../src/plan-dxf.js';

function fixtures() {
  const result={};
  for(const [name,settings] of Object.entries({...aaQuarterSettings,...devriesSingleQuarterSettings,twoQuarter:devriesTwoQuarterSettings})) {
    for(const turnDirection of ['left','right']) {
      const geometry=generateStairGeometry({...starterProject.stair,...settings,turnDirection},{projectIsometric:false});
      assert.ok(geometry.treads.length);
      result[name+'-'+turnDirection]=createPlanDxf(geometry);
    }
  }
  const doc=new Drawing();
  doc.setUnits('Millimeters').addLayer('MAL',4,'DASHED').setActiveLayer('MAL');
  doc.drawPolyline([[0,1e-8,-0.25],[25.5,50,0],[100,-20,1]],true,0.5,1.25);
  doc.drawLine(-1.25,2.1,100,60);
  for(const h of ['left','center','right']) for(const v of ['baseline','bottom','middle','top'])
    doc.drawText(31,-22,4.5,32.5,'Trede · é 01',h,v);
  result.entities=doc.toDxfString();
  return result;
}

const [mode,directory]=process.argv.slice(2);
if(mode==='reference'||mode==='rust') {
  if(mode==='rust') {
    const {default:init,dxf_entities_text,dxf_document}=await import('../src/stair-core-wasm/stair_core.js');
    await init({module_or_path:readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url))});
    registerDxfCore(dxf_entities_text,dxf_document);
  }
  const drawings=fixtures();
  if(directory) for(const [name,content] of Object.entries(drawings)) writeFileSync(join(directory,mode+'-'+name+'.dxf'),content);
  process.stdout.write(JSON.stringify(drawings));
} else {
  const file=fileURLToPath(import.meta.url);
  const generate=mode=>{
    const run=spawnSync(process.execPath,[file,mode,...(directory?[directory]:[])],{encoding:'utf8',maxBuffer:32*1024*1024});
    if(run.status!==0) throw new Error(run.stderr);
    return JSON.parse(run.stdout);
  };
  const expected=generate('reference'), actual=generate('rust');
  for(const key of Object.keys(expected)) assert.equal(actual[key],expected[key],key);
  console.log(Object.keys(expected).length+' complete DXF files match dxf-writer byte for byte.');
}
