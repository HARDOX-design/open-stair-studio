import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {registerFixtureCore} from '../src/cnc-fixture.js';
import {buildWorkshop} from '../src/workshop.js';
import {compileTreadJob,writeTreadLinuxCnc} from '../src/tread-cam.js';
import {compileRiserBoardJob,writeRiserBoardLinuxCnc} from '../src/riser-board-cam.js';
import {starterProject,generateStairGeometry} from '../src/stair.js';
import {devriesNewelSettings} from '../src/two-quarter-settings.js';
import {registerNewelNcCore,newelFaceSetups,compileNewelFaceJob,writeNewelLinuxCnc} from '../src/newel-cam.js';
import {aaQuarterSettings} from '../src/aa-quarter-settings.js';
import {compileAaPostJob,writeAaPostNc,registerAaNewelNcCore} from '../src/aa-post-cam.js';
import init,{newel_nc_json} from '../src/stair-core-wasm/stair_core.js';

const directory=mkdtempSync(join(tmpdir(),'stair-fixtures-'));
process.on('exit',()=>rmSync(directory,{recursive:true,force:true}));
function readBack(name,nc,reference){
  const filename=join(directory,name+'.ngc');
  writeFileSync(filename,nc,'utf8');
  const actual=readFileSync(filename,'utf8');
  assert.equal(actual,reference);
  assert.match(actual,/^G21 /m);
  assert.match(actual,/^M(?:2|30)$/m);
}

await init({module_or_path:readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url))});
const used=new Set();
const kernel=input=>{
  used.add(input.kind);
  return JSON.parse(newel_nc_json(JSON.stringify(input)));
};
const meta={number:'Project 12',revision:'C',stairMark:'TR-1'};
function output(face,parameters){
  try{
    const job=compileNewelFaceJob(face,parameters,meta);
    return {operations:job.operations,skipped:job.skipped,nc:writeNewelLinuxCnc(job)};
  }catch(error){return {error:error.message};}
}
let programs=0,refusals=0,lines=0;
for(const hand of ['left','right']) for(const nosing of [-15,0,15]){
  const geometry=generateStairGeometry({...starterProject.stair,...devriesNewelSettings,turnDirection:hand,
    lowerNewelHousing:8,upperNewelHousing:12,upperNewelClearance:.8,lowerNewelClearance:.4,nosing});
  for(const post of geometry.newels) {
    registerFixtureCore(null);
    const expectedFaces=newelFaceSetups(post);
    registerFixtureCore(kernel);
    const faces=newelFaceSetups(post);
    assert.deepEqual(JSON.parse(JSON.stringify(faces)),JSON.parse(JSON.stringify(expectedFaces)));
    for(const face of faces){
      for(const settings of [{},{toolDiameter:3.125,stepDown:1.75,stepoverPercent:39,cutFeed:840,plungeFeed:145,safeZ:22.25},
        {toolDiameter:40},{fluteLength:5}]){
        registerNewelNcCore(null);
        const reference=output(face,settings);
        registerNewelNcCore(kernel);
        const actual=output(face,settings);
        assert.deepEqual(actual,reference,hand+' / '+post.id+' / '+face.id);
        if(reference.nc){readBack(hand+'-'+programs,actual.nc,reference.nc);programs++;lines+=reference.nc.split('\n').length-1;}else{refusals++;}
      }
    }
  }
}
assert.deepEqual([...used].sort(),['faceSetups','motions','plan']);
assert.ok(programs>0 && refusals>0);
console.log(`${programs} spilprogramma’s, ${lines} NC-regels bytegelijk en ${refusals} identieke weigeringen, links en rechts.`);

let aaPrograms=0,aaLines=0;
for(const preset of Object.values(aaQuarterSettings)) for(const hand of ['left','right']){
  const model={...starterProject,stair:{...starterProject.stair,...preset,turnDirection:hand}};
  const geometry=generateStairGeometry(model.stair,{projectIsometric:false});
  for(const post of geometry.newels){
    registerFixtureCore(null);
    registerAaNewelNcCore(null);
    const reference=compileAaPostJob(post,model);
    registerFixtureCore(kernel);
    registerAaNewelNcCore(kernel);
    const result=compileAaPostJob(post,model);
    assert.deepEqual(result,reference,preset.singleQuarterModel+' / '+hand+' / '+post.id);
    for(const [i,setup] of result.setups.entries()){
      const nc=writeAaPostNc(result,setup);
      readBack('AA-'+hand+'-'+aaPrograms,nc,writeAaPostNc(reference,reference.setups[i]));
      aaPrograms++;aaLines+=nc.split('\n').length-1;
    }
  }
}
for(const kind of ['aaOperation','stockFaces','aaSides']) assert.ok(used.has(kind),kind);
assert.equal(aaPrograms,88);
console.log(`${aaPrograms} AA-spilopspanningen en ${aaLines} NC-regels bytegelijk voor de catalogus in beide handen.`);

let treadFiles=0,riserFiles=0;
for(const hand of ['left','right']){
  const model=structuredClone(starterProject);
  Object.assign(model.stair,{type:'two_quarter_winder',windersPerQuarter:5,middleSteps:5,entrySteps:0,risers:16,
    floorHeight:2900,going:220.513,width:966,stringerThickness:38,riserBoards:'closed',riserJoint:'housed',
    turnDirection:hand,wel:45});
  const shop=buildWorkshop(generateStairGeometry(model.stair),model);
  for(const tread of shop.parts.filter(part=>part.kind==='tread')){
    registerFixtureCore(null);
    const reference=writeTreadLinuxCnc(compileTreadJob(tread,model.treadCam));
    registerFixtureCore(kernel);
    const actual=writeTreadLinuxCnc(compileTreadJob(tread,model.treadCam));
    readBack('tread-'+hand+'-'+treadFiles++,actual,reference);
  }
  for(const part of shop.detailParts.filter(part=>part.role==='riser')){
    const compile=()=>compileRiserBoardJob(part,model.riserCam,{},shop.riserJoinery.issues,model.riserDetailCam);
    registerFixtureCore(null);
    const reference=compile();
    registerFixtureCore(kernel);
    const actual=compile();
    const tools=job=>job.setups.map(s=>[s.id,s.toolRole,s.parameters.toolDiameter]);
    assert.deepEqual(tools(actual),tools(reference));
    for(const [i,s] of actual.setups.entries()){
      readBack('riser-'+hand+'-'+riserFiles++,writeRiserBoardLinuxCnc(actual,s),writeRiserBoardLinuxCnc(reference,reference.setups[i]));
    }
  }
}
for(const kind of ['placeTread','placePoints','riserSpecs','riserFrame']) assert.ok(used.has(kind),kind);
assert.ok(treadFiles>0 && riserFiles>0);
console.log(`${treadFiles} tredeprogramma’s en ${riserFiles} stootbordprogramma’s met snijgereedschap en opspanning teruggelezen en vergeleken.`);
