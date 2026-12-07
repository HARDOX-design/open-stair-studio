import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {glassStair,cantileverStair} from '../src/components/glass-stair.js';
import {registerEngineeringCore,deriveEngineering} from '../src/engineering.js';
import {concrete} from '../src/components/concrete.js';
import {calculatePrecast,registerPrecastCore,liftingShares,handlingMoments} from '../src/precast-engineering.js';
import {steelStair} from '../src/components/steel-stair.js';
import {registerGlassCore} from '../src/components/glass-plate-element.js';
import {registerSteelCore,steelBeam} from '../src/components/steel-design.js';
import {solveGlassPlate} from '../src/components/glass-plate-solver.js';
import * as core from '../src/stair-core-wasm/stair_core.js';

const design={designBasis:'Rekenproef',designP:2,designQ:3,designG:.5};
const plate={width:400,depth:200,padStart:0,padEnd:200,padInset:0,padWidth:200,
  ply:10,plies:2,bedding:2,patch:50,areaLoad:.001,pointLoad:0,uniformLiveLoad:.002};
const twoPads={width:1022.64,depth:266.99,padStart:19.99,padEnd:264.99,padInset:22,padWidth:52.56,
  ply:20,plies:2,bedding:1,patch:50,areaLoad:.001,pointLoad:1000,uniformLiveLoad:.002};
const plateCases=[twoPads,{...twoPads,depth:180,padStart:55,padEnd:150,areaLoad:.00001,patch:30},
  {...twoPads,depth:79.52,padEnd:69.42,padInset:21.86,width:1022.36}];
function results() {
  const structures=[
    steelStair.build({...design,layout:'return',steelFyd:215,steelBaseActions:'envelope',
      steelBaseN:2,steelBaseV:3,steelBaseMx:.2,steelBaseMy:.3,steelBaseMz:.1,
      steelAnchorNRd:6,steelAnchorVRd:5,steelAnchorBasis:'Testrapport'}),
    steelStair.build({...design,treadType:'grating',steelFyd:355}),
    glassStair.build({...design,glassStrip:100,glassFd:150,glassResidualFd:130}),
    glassStair.build({...design,glassStrip:1500}),
    glassStair.build({}),
    cantileverStair.build({...design,skinStrip:80,skinFd:60,skinE:11000}),
    cantileverStair.build({}),
  ];
  const params={...Object.fromEntries(concrete.fields.map(f=>[f.key,f.default])),
    detailing:'engineered',base:'precast',localReinforcement:'detailed',liftingAssembly:'bare',stationResultants:'vertical',
    rigging:'equalised',stripping:'soffit',adhesionPressure:1.25,bearingTieLever:25,bearingTieHorizontal:5,
    liftingReference:'Fictieve proef',riggingReference:'Fictieve proef',connectionTension:4,connectionNRd:10,connectionShear:5,
    connectionVRd:10,requiredEmbed:80,connectionReference:'Testrapport'};
  const concreteParts=concrete.build(params).parts;
  return {
    loads:[{}, {loadArea:0,loadPoint:9}, {loadArea:5,loadPoint:0}, {loadArea:5,loadPoint:null},
      {loadArea:null,loadPoint:9},{support:'unspecified'}].map(overrides=>deriveEngineering({
        stair:{width:1000,floorHeight:2880},engineering:{support:'two-edge',spanMm:2400,...overrides}
      },{treads:[]}).cases),
    prefab:calculatePrecast(params,concreteParts),
    mirrored:concreteParts.filter(p=>p.material==='concrete'&&p.detail).map(c=>{
      const d=c.detail,other=(p)=>({...p,x:-p.x,y:-p.y});
      const mirror={...c,detail:{...d,profile:d.profile.map(([x,z])=>[-x,z]),
        liftPoints:d.liftPoints.map(other),centroid:other(d.centroid)}};
      // Landing integration is defined from y=0 to its width, so reflect about mid-width.
      if(c.kind!=='flight') {
        mirror.detail.centroid.y+=d.width;
        for(const p of mirror.detail.liftPoints) p.y+=d.width;
      }
      const shares=liftingShares(d.liftPoints,d.centroid,true);
      const reflected=liftingShares(mirror.detail.liftPoints,mirror.detail.centroid,true);
      compare(shares,reflected,c.id+'.hijsaandeel');
      // Independent equilibrium using the original id/order of each reflected point.
      for(const axis of ['x','y']) {
        const moment=reflected.reduce((sum,s,i)=>sum+s*mirror.detail.liftPoints[i][axis],0);
        compare(moment,mirror.detail.centroid[axis],c.id+'.moment-'+axis);
      }
      const force=c.massKg*9.81/1000;
      const moments=handlingMoments(c,force);
      const opposite=handlingMoments(mirror,force);
      compare(moments,opposite,c.id+'.hijsmoment');
      return {id:c.id,shares:reflected,moments:opposite};
    }),
    checks:structures.map(s=>s.structural.checks),
    incompleteBeam:steelBeam({designGammaG:1.35,designGammaQ:1.5,designLimit:300},1000,
      {I:1000,W:100},1,NaN,1000),
    plates:plateCases.map(solveGlassPlate),
    invalid:solveGlassPlate({...plate,plies:0}),
    plate:solveGlassPlate(plate).cases.map(c=>[c.id,c.stable,c.converged,c.stressMPa,c.deflectionMm,c.reactionN])
  };
}
function compare(actual,expected,path) {
  if(typeof expected==='number' && Number.isFinite(expected)) {
    assert.ok(Math.abs(actual-expected)<=1e-8*Math.max(1,Math.abs(expected)),path+': '+actual+' vs '+expected);
  } else if(expected!==null && typeof expected==='object') {
    assert.deepEqual(Object.keys(actual).sort(),Object.keys(expected).sort(),path);
    for(const key of Object.keys(expected)) compare(actual[key],expected[key],path+'.'+key);
  } else assert.deepEqual(actual,expected,path);
}
const baseline=results();
await core.default({module_or_path:await readFile(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url))});
registerGlassCore(core);
registerSteelCore(core);
registerPrecastCore(core);
registerEngineeringCore(core.engineering_loads);
compare(results(),baseline,'materiaal');
for (const invalid of [{plies:0},{padStart:null},{bedding:-1},{padInset:999},{padWidth:'4'}]) {
  const input={...plate,...invalid};
  assert.deepEqual(JSON.parse(core.glass_plate_json(JSON.stringify(input))),solveGlassPlate(input));
}
assert.equal(core.glass_factor(new Float64Array([0]),1).length,0);
assert.equal(core.glass_solve(new Float64Array(2),new Float64Array(3),1).length,0);
assert.ok(Number.isNaN(core.precast_moment(0,100,100,100,10)));
assert.ok(core.precast_beam(1,new Float64Array([1,1,1]),new Float64Array(),0).every(Number.isNaN));
console.log('Rust/WASM en JavaScript vergeleken op zeven materiaalmodellen, vijf prefab-elementen, 30 belastingposities met contact en kantelen, ontbrekende invoer en singuliere bandmatrix.');
