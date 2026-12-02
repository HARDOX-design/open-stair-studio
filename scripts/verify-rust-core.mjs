import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { deriveStair, calculateEstimate, generateStairGeometry, starterProject, registerStairCore, registerEstimateCore, registerStraightTreadCore, registerStandardLandingCore, registerClosedStringerCore } from '../src/stair.js';
import { beamBetween, cutRail, offsetJoints, registerWinderCore, registerWinderBeamCore, registerWinderMitreCore, registerWinderRailCutCore } from '../src/winder.js';
import { treadPart, registerWinderBoardCore } from '../src/winder-parts.js';
import { checkEscapeCapacity, registerEscapeCore } from '../src/escape-capacity.js';
import { goingBandWidth, registerGoingBandCore } from '../src/going-band.js';
import { checkSupportDetail, registerSupportDetailCore } from '../src/support-detail.js';
import { checkResistance, registerResistanceCore } from '../src/tread-resistance.js';
import { makeCutStringer, cutStringerJob, registerCutStringerCore } from '../src/cut-stringer.js';
import { devriesTwoQuarterSettings } from '../src/two-quarter-settings.js';
import { devriesSingleQuarterSettings } from '../src/single-quarter-settings.js';
import { aaQuarterSettings, aaQuarterCodes } from '../src/aa-quarter-settings.js';
import initStairCore, { derive_stair_json, derive_winder_base_json, calculate_estimate_json, check_escape_capacity_json, going_band_width_json, check_support_detail_json, resistance_rows_json, straight_treads_json, standard_landings_json, closed_stringer_json, cut_stringer_blank_json, winder_beam_json, winder_board_json, winder_mitre_json, winder_rail_cut_json } from '../src/stair-core-wasm/stair_core.js';

const cases = [];
for (const type of ['straight', 'quarter_turn', 'landing', 'half_turn']) {
  for (const turnDirection of ['left', 'right']) {
    for (const landingElevationMm of [0, 1350]) {
      for (const landingRiser of [0, 7, 9]) {
        cases.push({ ...starterProject.stair, type, turnDirection, landingElevationMm,
          landingRiser, quarterDepartureOffset: 35, returnFlightOffset: 120 });
      }
    }
  }
}
cases.push({ ...starterProject.stair, type: 'legacy_unknown' });
const winderCases = [];
for (const type of ['quarter_winder', 'half_winder', 'two_quarter_winder']) {
  for (const turnDirection of ['left', 'right']) {
    for (const outerShape of ['square', 'faceted']) {
      for (const winderCurveSide of ['none', 'outer']) {
        winderCases.push({ ...starterProject.stair, type, turnDirection, outerShape, winderCurveSide });
      }
    }
  }
}
const specialCases = [devriesTwoQuarterSettings, ...Object.values(devriesSingleQuarterSettings),
  aaQuarterSettings[aaQuarterCodes[0]]].flatMap(stair => ['left', 'right'].map(turnDirection =>
  ({ ...starterProject.stair, ...stair, turnDirection })));
const expected = cases.map(deriveStair);
const winderExpected = [...winderCases, ...specialCases].map(deriveStair);
const estimateCases = [];
for (const treadStock of ['board', 'cnc']) for (const marginPercent of [0, 20, 99]) {
  for (const fastenerCount of [0, 8]) {
    const geometry = {volume:0.23, blankVolume:0.31, landingFasteners:Array(fastenerCount).fill({})};
    const estimate = {...starterProject.estimate, treadStock, marginPercent, fastenerUnitPrice:2.4};
    estimateCases.push({geometry, estimate, cncAllowance:0.018});
  }
}
const estimateExpected = estimateCases.map(({geometry, estimate, cncAllowance}) => calculateEstimate(geometry, estimate, cncAllowance));
const escapeCases = [];
for (const profile of ['NL_NEW_GENERAL', 'NL_NEW_EGRESS', 'NL_NEW_HOME', 'UNSET']) {
  for (const use of ['regular', 'escape', 'escape-only']) {
    for (const people of [36, 37]) {
      const stair = { ...starterProject.stair, risers:8 };
      const model = {stair, regulatory:{profile, construction:'new'}};
      const input = {...starterProject.engineering, use, escapeFunction:'listed', escapePersons:people,
        escapeWidth:800, escapeBasis:'Bezettingsstaat X', escapeSection:'stair'};
      escapeCases.push({input, model, geometry:{dimensions:{family:{winder:false}},treads:[{}]}});
    }
  }
}
for (const type of ['quarter_winder', 'half_winder']) for (const turnDirection of ['left', 'right']) {
  const stair = {...starterProject.stair, type, turnDirection};
  const geometry = generateStairGeometry(stair);
  const band = Math.floor(Math.min(...geometry.treads.map(t => t.eligibleAt170Mm)));
  escapeCases.push({input:{...starterProject.engineering, use:'escape', escapeFunction:'listed',
    escapePersons:1, escapeWidth:800, escapeWinderWidth:band, escapeBasis:'Bezettingsstaat X',
    escapeSection:'stair'}, model:{stair, regulatory:{profile:'NL_NEW_GENERAL',construction:'new'}},
    geometry:{dimensions:geometry.dimensions,treads:geometry.treads.map(t=>({eligibleAt170Mm:t.eligibleAt170Mm}))}});
}
const standardEscape = escapeCases.find(item => item.model.regulatory.profile === 'NL_NEW_GENERAL' &&
  item.input.use === 'escape' && item.input.escapePersons === 36);
for (const changes of [
  {escapeWidth:801}, {escapeWidth:799.99}, {escapeBasis:''}, {escapePersons:null},
  {escapeSection:'room-door'}, {escapeSection:'room-door',escapeRoomWidth:900,escapeDoor:'double',escapeDoorWidth:200},
  {escapeSection:'room-door',escapeRoomWidth:900,escapeDoor:'single',escapeDoorWidth:200},
  {escapeSection:'room-door',escapeRoomWidth:900,escapeDoor:'other',escapeDoorWidth:200},
]) escapeCases.push({...standardEscape, input:{...standardEscape.input,...changes}});
const escapeExpected = escapeCases.map(({input, model, geometry}) => checkEscapeCapacity(input, model, geometry));
const bandCases = [];
for (const hand of [-1, 1]) for (const a of [100, 165, 170, 240]) for (const b of [100, 170, 240]) {
  bandCases.push({front:[{x:0,y:0},{x:800,y:0}], normal:{x:0,y:hand},
    contour:[{x:0,y:0},{x:800,y:0},{x:800,y:hand*b},{x:0,y:hand*a}],minimum:170});
}
const bandExpected = bandCases.map(({front, normal, contour, minimum}) => goingBandWidth(front, normal, contour, minimum));
const supportCases = [];
for (const structureType of ['glass','clt','grating']) {
  for (const supportDetailMode of ['whole','bearing','fasteners','series']) {
    for (const documented of [false,true]) {
      for (const reactionKn of [null,4.5,9]) {
        const input = {...starterProject.engineering, structureType, support:'two-edge', supportDetailMode,
          supportDetailSource:documented?'Rapport A':'', supportDetailRevision:documented?'A':'',
          supportDetailGeometry:documented?'Detail 1':'', supportSeriesPath:documented?'Trede-console-wand':'',
          bearingContactWidthMm:40,bearingContactLengthMm:200,bearingPressureRd:2,
          fastenerCount:4,fastenerMaxFactor:0.3,fastenerShearRd:2,fastenerGroupRd:6};
        supportCases.push({input, reactionKn, tread:{width:800,length:275}});
      }
    }
  }
}
const supportExpected = supportCases.map(({input, reactionKn, tread}) => checkSupportDetail(input, reactionKn, tread));
const resistanceGeometry = generateStairGeometry(starterProject.stair);
const resistanceBase = {support:'two-edge',sourceProduct:'Testproduct, revisie 1',
  productBasis:'Synthetische referentie',arrangement:'Twee kopranden',designBasis:'Rekenvoorbeeld',
  connectionBasis:'Testdetail',spanMm:800,deadArea:0.5,loadArea:3,loadPoint:2,
  gammaG:1.35,gammaQ:1.5,deflectionLimitMm:10,assessedThicknessMm:40,
  pointPatchLengthMm:50,pointPatchWidthMm:50,connectionRd:5,patchRd:4,effectiveWidthMm:100};
const resistanceSystems = {
  glass:{glassE:70000,glassStressThicknessMm:32,glassDeflectionThicknessMm:30,glassFd:55,glassShearRd:4,glassResidualBasis:'Rapport restdraagvermogen'},
  grating:{barWidthMm:8,barHeightMm:40,barPitchMm:33,steelE:210000,steelFd:310,barShearRd:7},
  clt:{cltEI:150,cltGA:6500,cltMRd:12,cltVRd:50,cltKdef:0.8,cltPsi2:0.3},
};
const resistanceCases = [];
for (const [structureType, fields] of Object.entries(resistanceSystems)) {
  for (const changes of [{},{connectionRd:2},{patchRd:2},{loadArea:40,loadPoint:0.01},
    {supportDetailMode:'bearing', supportDetailSource:'Rapport opleg',supportDetailRevision:'1',
      supportDetailGeometry:'Oplegzone',bearingContactLengthMm:100,bearingContactWidthMm:20,bearingPressureRd:2},
    {supportDetailMode:'series', supportDetailSource:'Rapport opleg',supportDetailRevision:'1',
      supportDetailGeometry:'Oplegzone',supportSeriesPath:'Trede-console-wand',
      bearingContactLengthMm:100,bearingContactWidthMm:20,bearingPressureRd:2,
      fastenerCount:2,fastenerMaxFactor:0.6,fastenerShearRd:2,fastenerGroupRd:6}]) {
    resistanceCases.push({input:{...resistanceBase,...fields,structureType,...changes},
      tread:resistanceGeometry.treads[0]});
  }
}
const resistanceExpected = resistanceCases.map(({input}) => checkResistance(input, starterProject, resistanceGeometry));
const geometryCases = [
  {...starterProject.stair, type:'quarter_turn', landingElevationMm:1350, turnDirection:'right'},
  {...starterProject.stair, type:'half_turn', landingElevationMm:1350, turnDirection:'left'},
  {...starterProject.stair, type:'quarter_turn', landingElevationMm:1350, turnDirection:'left',
    riserBoards:'closed', riserJoint:'rear-fixed', wel:45},
  {...starterProject.stair, type:'quarter_turn', landingElevationMm:1350, turnDirection:'right',
    riserBoards:'closed', riserJoint:'full-contour', wel:45},
  {...starterProject.stair, type:'straight', stringerFootExtension:120,
    stringerTopFinish:'floor-flush', floorNosing:true},
  {...starterProject.stair, type:'quarter_turn', landingElevationMm:1350,
    landingFrame:'perimeter', landingCurveSide:'outer', turnDirection:'left'},
  {...starterProject.stair, type:'half_turn', landingElevationMm:1350,
    returnFlightOffset:120, landingFrame:'perimeter', turnDirection:'right'},
  {...starterProject.stair, type:'quarter_winder', turnDirection:'left', outerShape:'faceted'},
  {...starterProject.stair, type:'half_winder', turnDirection:'right', outerShape:'square'},
  {...starterProject.stair, ...devriesTwoQuarterSettings, turnDirection:'left'},
  {...starterProject.stair, ...devriesTwoQuarterSettings, turnDirection:'right', nosing:-15},
  {...starterProject.stair, ...devriesSingleQuarterSettings.upper, turnDirection:'left'},
  {...starterProject.stair, ...devriesSingleQuarterSettings.lower, turnDirection:'right'},
  {...starterProject.stair, ...aaQuarterSettings[aaQuarterCodes[0]], turnDirection:'left'},
  {...starterProject.stair, ...aaQuarterSettings[aaQuarterCodes[0]], turnDirection:'right'},
  ...['straight','quarter_turn','landing','half_turn'].flatMap(type =>
    ['left','right'].flatMap(turnDirection => [-15,35].map(nosing => ({...starterProject.stair,
      type,turnDirection,nosing,landingElevationMm:1350,stringerLeft:'cut',stringerRight:'cut',
      riserBoards:'closed',riserJoint:'rear-fixed',wel:45})))),
  ...['left','right'].flatMap(turnDirection => ['housed','rear-butt'].map(riserJoint =>
    ({...starterProject.stair,type:'quarter_turn',turnDirection,landingElevationMm:1350,
      stringerLeft:'cut',stringerRight:'cut',riserBoards:'closed',riserJoint,wel:45}))),
  {...starterProject.stair,type:'half_turn',landingElevationMm:1350,turnDirection:'right',
    stringerLeft:'cut',stringerRight:'cut',riserBoards:'closed',riserPosition:'manual',
    riserTopInset:0,riserBottomInset:30,wel:0,nosing:-15},
  ...['quarter_winder','half_winder','two_quarter_winder'].flatMap(type=>
    ['left','right'].flatMap(turnDirection=>[-15,35].map(nosing=>({...starterProject.stair,
      type,turnDirection,nosing,outerShape:nosing<0?'square':'faceted',
      riserBoards:'closed',riserJoint:'housed',wel:45})))),
  ...winderCases,
];
const geometryExpected = geometryCases.map(stair => generateStairGeometry(stair, {projectIsometric:false}));
const boardCases = geometryExpected.flatMap(geometry => geometry.dimensions.family.winder ? geometry.treads : []);
const tongueCase = structuredClone(boardCases.find(tread => tread.isWinder));
tongueCase.tongues = [{points:tongueCase.points.slice(0,3),contactWorldContour:tongueCase.points.slice(0,3).map(p=>({...p,z:tongueCase.elevation-8})),depth:8}];
boardCases.push(tongueCase);
const boardExpected = boardCases.map(treadPart);
const boardInputs = boardCases.map(tread => {
  const [a,b]=tread.frontEdge;
  return {...tread,_noseLength:Math.hypot(b.x-a.x,b.y-a.y)};
});
const boardShopIndexes = [7,8,9,10,11,12,13,14,35,36,37,40,41];
const boardShopModels = boardShopIndexes.map(i=>({...starterProject,stair:geometryCases[i]}));
const {buildWorkshop} = await import('../src/workshop.js');
const {compileTreadJob,writeTreadLinuxCnc} = await import('../src/tread-cam.js');
const boardShopBefore = boardShopModels.map(model=>buildWorkshop(generateStairGeometry(model.stair,{projectIsometric:false}),model));
const treadPrograms = shop => shop.parts.filter(part=>part.kind==='tread').map(part=>{
  try {return writeTreadLinuxCnc(compileTreadJob(part));}
  catch(error) {return `CAM-ISSUE: ${error.message}`;}
});
const boardNcBefore = boardShopBefore.map(treadPrograms);
const issuedBoardNc = boardNcBefore.flat().filter(program=>program.startsWith('(Open Stair Studio')).length;
assert.ok(issuedBoardNc > 100, `Expected production NC coverage, got ${issuedBoardNc}`);
const cutInputs = geometryCases.filter(stair=>stair.stringerLeft==='cut').flatMap(stair => deriveStair(stair).flights.flatMap(flight => {
  const normal={x:-flight.direction.y,y:flight.direction.x};
  return [-1,1].map(side=>({stair,flight,side,normal}));
}));
const cutExpected = cutInputs.map(({stair,flight,side,normal}) => {
  const {faces,meshFaces,...blank}=makeCutStringer(stair,flight,side,normal);
  return blank;
});
const beamInputs = [-1,1].flatMap(side=>[
  {a:{x:0,y:0,z:30},b:{x:300,y:0,z:200},outerA:{x:0,y:50,z:30},outerB:{x:300,y:50,z:200}},
  {a:{x:0,y:0,z:30},b:{x:300,y:80,z:400},outerA:{x:-10,y:50,z:30},outerB:{x:310,y:130,z:400}},
  {a:{x:0,y:0,z:300},b:{x:300,y:80,z:500},outerA:{x:-10,y:50,z:300},outerB:{x:310,y:130,z:500},soffit:[20,220]},
].map((item,number)=>({...item,side,stair:starterProject.stair,number:number+1})));
const beamExpected=beamInputs.map(({a,b,outerA,outerB,side,stair,number,soffit})=>
  beamBetween(a,b,outerA,outerB,side,stair,number,soffit));
const mitreInputs = [-1,1].flatMap(side=>[
  [{x:0,y:0},{x:300,y:0},{x:500,y:200},{x:500,y:500}],
  [{x:0,y:0},{x:200,y:40},{x:280,y:70},{x:320,y:120}],
].map(nodes=>({nodes,side,thickness:50,
  runs:nodes.slice(1).map((p,i)=>Math.hypot(p.x-nodes[i].x,p.y-nodes[i].y))})));
const mitreExpected = mitreInputs.map(({nodes,side,thickness})=>offsetJoints(nodes,side,thickness));
const railCutInputs = [
  {rail:[{x:0,y:0},{x:200,y:0},{x:300,y:100}],stations:[0,200,341.4213562373095],
    cut:{s:150,at:{x:150,y:0},forward:{x:1,y:0}}},
  {rail:[{x:0,y:0},{x:200,y:0},{x:300,y:100}],stations:[0,200,341.4213562373095],
    cut:{s:250,at:{x:250,y:20},forward:{x:1,y:1}}},
  {rail:[{x:0,y:0},{x:200,y:0},{x:300,y:100}],stations:[0,200,341.4213562373095],
    cut:{s:100,at:{x:100,y:50},forward:{x:0,y:1}}}
];
const railCutExpected=railCutInputs.map(({rail,stations,cut})=>cutRail(rail,stations,cut));
const treadCases = [
  ...cases.slice(0,48),
  {...starterProject.stair, type:'straight', nosing:-15, wel:45, riserBoards:'closed', riserPosition:'manual'},
  {...starterProject.stair, type:'quarter_turn', nosing:35, wel:null, riserBoards:'closed', riserJoint:'housed', wellatType:'chamfered'},
  {...starterProject.stair, type:'half_turn', stringerLeft:'cut', stringerRight:'housed', turnDirection:'right'},
  ...['quarter_turn','landing','half_turn'].flatMap(type=>['left','right'].flatMap(turnDirection=>
    ['rear-fixed','rear-butt','full-contour'].map(riserJoint=>({...starterProject.stair,type,turnDirection,
      riserBoards:'closed',riserJoint,wel:45,landingElevationMm:1350})))),
  ...['quarter_turn','landing','half_turn'].flatMap(type=>['left','right'].flatMap(turnDirection=>
    [null,0,45].flatMap(wel=>[-15,25,40].map(nosing=>({...starterProject.stair,type,turnDirection,
      riserBoards:'closed',riserJoint:'rear-fixed',wel,nosing,landingElevationMm:1350,
      wellatType:wel===null?'chamfered':'none',quarterDepartureOffset:35,returnFlightOffset:120}))))),
];
const treadInputs = treadCases.map(stair => ({stair, dimensions:deriveStair(stair)}));
const treadExpected = treadCases.map(stair => generateStairGeometry(stair, {projectIsometric:false}).treads);
const landingExpected = treadCases.map(stair => generateStairGeometry(stair, {projectIsometric:false}).landings);
const native = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli'], { input: JSON.stringify(cases), encoding: 'utf8' }));
const nativeWinders = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli'], { input: JSON.stringify(winderCases), encoding: 'utf8' }));
const nativeEstimates = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--estimate'], {input:JSON.stringify(estimateCases),encoding:'utf8'}));
const nativeEscape = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--escape'], {input:JSON.stringify(escapeCases),encoding:'utf8'}));
const nativeBands = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--going-band'], {input:JSON.stringify(bandCases),encoding:'utf8'}));
const nativeSupport = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--support-detail'], {input:JSON.stringify(supportCases),encoding:'utf8'}));
const nativeResistance = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--resistance'], {input:JSON.stringify(resistanceCases),encoding:'utf8'}));
const nativeTreads = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--straight-treads'], {input:JSON.stringify(treadInputs),encoding:'utf8'}));
const nativeLandings = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--standard-landings'], {input:JSON.stringify(treadInputs),encoding:'utf8'}));
const nativeCuts = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--cut-stringer'], {input:JSON.stringify(cutInputs),encoding:'utf8'}));
const nativeBeams = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--winder-beam'], {input:JSON.stringify(beamInputs),encoding:'utf8'}));
const nativeBoards = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--winder-board'], {input:JSON.stringify(boardInputs),encoding:'utf8'}));
const nativeMitres = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--winder-mitre'], {input:JSON.stringify(mitreInputs),encoding:'utf8'}));
const nativeRailCuts = JSON.parse(execFileSync('cargo', ['run', '--quiet', '-p', 'stair-core',
  '--bin', 'stair-core-cli', '--', '--winder-rail-cut'], {input:JSON.stringify(railCutInputs),encoding:'utf8'}));
await initStairCore({ module_or_path: readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm', import.meta.url)) });
const wasm = cases.map(stair => JSON.parse(derive_stair_json(JSON.stringify(stair))));
const wasmWinders = winderCases.map(stair => JSON.parse(derive_winder_base_json(JSON.stringify(stair))));
const wasmEstimates = estimateCases.map(data => JSON.parse(calculate_estimate_json(JSON.stringify(data))));
const wasmEscape = escapeCases.map(data => JSON.parse(check_escape_capacity_json(JSON.stringify(data))));
const wasmBands = bandCases.map(data => going_band_width_json(JSON.stringify(data)));
const wasmSupport = supportCases.map(data => JSON.parse(check_support_detail_json(JSON.stringify(data))));
const wasmResistance = resistanceCases.map(data => JSON.parse(resistance_rows_json(JSON.stringify(data))));
const wasmTreads = treadInputs.map(data => JSON.parse(straight_treads_json(JSON.stringify(data))));
const wasmLandings = treadInputs.map(data => JSON.parse(standard_landings_json(JSON.stringify(data))));
const wasmCuts = cutInputs.map(data => JSON.parse(cut_stringer_blank_json(JSON.stringify(data))));
const wasmBeams = beamInputs.map(data => JSON.parse(winder_beam_json(JSON.stringify(data))));
const wasmBoards = boardInputs.map(data => JSON.parse(winder_board_json(JSON.stringify(data))));
const wasmMitres = mitreInputs.map(data => JSON.parse(winder_mitre_json(JSON.stringify(data))));
const wasmRailCuts = railCutInputs.map(data => JSON.parse(winder_rail_cut_json(JSON.stringify(data))));
function compare(actual, reference, path = '') {
  if (typeof reference === 'number') {
    assert.ok(Math.abs(actual - reference) < 1e-8, `${path}: ${actual} != ${reference}`);
  } else if (Array.isArray(reference)) {
    assert.equal(actual.length, reference.length, path);
    reference.forEach((value, i) => compare(actual[i], value, `${path}[${i}]`));
  } else if (reference && typeof reference === 'object') {
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(reference).sort(), path);
    for (const [key, value] of Object.entries(reference)) compare(actual[key], value, `${path}.${key}`);
  } else assert.equal(actual, reference, path);
}
for (let i = 0; i < cases.length; i++) {
  compare(native[i], expected[i], `native case ${i}`);
  compare(wasm[i], expected[i], `wasm case ${i}`);
}
for (let i = 0; i < winderCases.length; i++) {
  compare(nativeWinders[i], winderExpected[i], `native winder ${i}`);
  compare(wasmWinders[i], winderExpected[i], `wasm winder ${i}`);
}
for (let i = 0; i < estimateCases.length; i++) {
  compare(nativeEstimates[i], estimateExpected[i], `native estimate ${i}`);
  compare(wasmEstimates[i], estimateExpected[i], `wasm estimate ${i}`);
}
for (let i = 0; i < escapeCases.length; i++) {
  compare(nativeEscape[i], escapeExpected[i], `native escape ${i}`);
  compare(wasmEscape[i], escapeExpected[i], `wasm escape ${i}`);
}
for (let i = 0; i < bandCases.length; i++) {
  compare(nativeBands[i], bandExpected[i], `native going band ${i}`);
  compare(wasmBands[i], bandExpected[i], `wasm going band ${i}`);
}
for (let i = 0; i < supportCases.length; i++) {
  compare(nativeSupport[i], supportExpected[i], `native support ${i}`);
  compare(wasmSupport[i], supportExpected[i], `wasm support ${i}`);
}
for (let i = 0; i < resistanceCases.length; i++) {
  assert.equal(nativeResistance[i].valid, true);
  assert.equal(wasmResistance[i].valid, true);
  compare(nativeResistance[i].rows, resistanceExpected[i].rows.slice(0,5), `native resistance ${i}`);
  compare(wasmResistance[i].rows, resistanceExpected[i].rows.slice(0,5), `wasm resistance ${i}`);
}
for (let i = 0; i < treadCases.length; i++) {
  compare(nativeTreads[i], treadExpected[i], `native treads ${i}`);
  compare(wasmTreads[i], treadExpected[i], `wasm treads ${i}`);
  compare(nativeLandings[i], landingExpected[i], `native landings ${i}`);
  compare(wasmLandings[i], landingExpected[i], `wasm landings ${i}`);
}
for (let i = 0; i < cutInputs.length; i++) {
  compare(nativeCuts[i], cutExpected[i], `native cut stringer ${i}`);
  compare(wasmCuts[i], cutExpected[i], `wasm cut stringer ${i}`);
}
for (let i = 0; i < beamInputs.length; i++) {
  compare(nativeBeams[i], beamExpected[i], `native winder beam ${i}`);
  compare(wasmBeams[i], beamExpected[i], `wasm winder beam ${i}`);
}
for (let i = 0; i < boardCases.length; i++) {
  const expectedBoard = boardExpected[i];
  const reference = {contour:expectedBoard.contour,nose:expectedBoard.nose,
    length:expectedBoard.length,width:expectedBoard.width,boardFrame:expectedBoard.boardFrame,
    tonguePoints:expectedBoard.tongues.map(t=>t.points),
    headSections:expectedBoard.tongues.map(t=>t.headSection??null)};
  compare(nativeBoards[i],reference,`native winder board ${i}`);
  compare(wasmBoards[i],reference,`wasm winder board ${i}`);
}
for (let i=0;i<mitreInputs.length;i++) {
  compare(nativeMitres[i],mitreExpected[i],`native winder mitre ${i}`);
  compare(wasmMitres[i],mitreExpected[i],`wasm winder mitre ${i}`);
}
for (let i=0;i<railCutInputs.length;i++) {
  compare(nativeRailCuts[i],railCutExpected[i]??null,`native winder rail cut ${i}`);
  compare(wasmRailCuts[i],railCutExpected[i]??null,`wasm winder rail cut ${i}`);
}
registerStairCore(stair => JSON.parse(derive_stair_json(JSON.stringify(stair))));
registerWinderCore(stair => JSON.parse(derive_winder_base_json(JSON.stringify(stair))));
registerWinderBeamCore(data => JSON.parse(winder_beam_json(JSON.stringify(data))));
registerWinderMitreCore(data => JSON.parse(winder_mitre_json(JSON.stringify(data))));
registerWinderRailCutCore(data => JSON.parse(winder_rail_cut_json(JSON.stringify(data))));
registerWinderBoardCore(tread => JSON.parse(winder_board_json(JSON.stringify(tread))));
registerEstimateCore((geometry, estimate, cncAllowance) =>
  JSON.parse(calculate_estimate_json(JSON.stringify({geometry, estimate, cncAllowance}))));
registerEscapeCore((input, model, geometry) =>
  JSON.parse(check_escape_capacity_json(JSON.stringify({input, model, geometry}))));
registerGoingBandCore((front, normal, contour, minimum) =>
  going_band_width_json(JSON.stringify({front, normal, contour, minimum})));
registerSupportDetailCore((input, reactionKn, tread) =>
  JSON.parse(check_support_detail_json(JSON.stringify({input, reactionKn, tread}))));
registerResistanceCore((input, tread) =>
  JSON.parse(resistance_rows_json(JSON.stringify({input, tread}))));
registerStraightTreadCore((stair, dimensions) =>
  JSON.parse(straight_treads_json(JSON.stringify({stair, dimensions}))));
registerStandardLandingCore((stair, dimensions) =>
  JSON.parse(standard_landings_json(JSON.stringify({stair, dimensions}))));
registerClosedStringerCore(data => JSON.parse(closed_stringer_json(JSON.stringify(data))));
registerCutStringerCore(data => JSON.parse(cut_stringer_blank_json(JSON.stringify(data))));
for (let i = 0; i < cases.length; i++) compare(deriveStair(cases[i]), expected[i], `app case ${i}`);
for (let i = 0; i < winderExpected.length; i++) {
  compare(deriveStair([...winderCases, ...specialCases][i]), winderExpected[i], `app winder ${i}`);
}
for (let i = 0; i < estimateCases.length; i++) {
  const {geometry, estimate, cncAllowance} = estimateCases[i];
  compare(calculateEstimate(geometry, estimate, cncAllowance), estimateExpected[i], `app estimate ${i}`);
}
for (let i = 0; i < escapeCases.length; i++) {
  const {input, model, geometry} = escapeCases[i];
  compare(checkEscapeCapacity(input, model, geometry), escapeExpected[i], `app escape ${i}`);
}
for (let i = 0; i < bandCases.length; i++) {
  const {front, normal, contour, minimum} = bandCases[i];
  compare(goingBandWidth(front, normal, contour, minimum), bandExpected[i], `app going band ${i}`);
}
for (let i = 0; i < supportCases.length; i++) {
  const {input, reactionKn, tread} = supportCases[i];
  compare(checkSupportDetail(input, reactionKn, tread), supportExpected[i], `app support ${i}`);
}
for (let i = 0; i < resistanceCases.length; i++) {
  compare(checkResistance(resistanceCases[i].input, starterProject, resistanceGeometry),
    resistanceExpected[i], `app resistance ${i}`);
}
for (let i = 0; i < treadCases.length; i++) {
  compare(generateStairGeometry(treadCases[i], {projectIsometric:false}).treads,
    treadExpected[i], `app treads ${i}`);
  compare(generateStairGeometry(treadCases[i], {projectIsometric:false}).landings,
    landingExpected[i], `app landings ${i}`);
}
for (let i = 0; i < boardCases.length; i++) compare(treadPart(boardCases[i]),boardExpected[i],`app winder board ${i}`);
for (let i=0;i<mitreInputs.length;i++) compare(offsetJoints(mitreInputs[i].nodes,mitreInputs[i].side,mitreInputs[i].thickness),mitreExpected[i],`app winder mitre ${i}`);
for (let i=0;i<railCutInputs.length;i++) compare(cutRail(railCutInputs[i].rail,railCutInputs[i].stations,railCutInputs[i].cut),railCutExpected[i],`app winder rail cut ${i}`);
for (let i=0;i<boardShopModels.length;i++) {
  const model=boardShopModels[i];
  const after=buildWorkshop(generateStairGeometry(model.stair,{projectIsometric:false}),model);
  compare(after.parts,boardShopBefore[i].parts,`app winder workshop ${boardShopIndexes[i]}`);
  assert.deepEqual(treadPrograms(after),boardNcBefore[i],`NC programs for winder ${boardShopIndexes[i]}`);
}
for (let i = 0; i < geometryCases.length; i++) {
  const actual = generateStairGeometry(geometryCases[i], {projectIsometric:false});
  const expectedGeometry = geometryExpected[i];
  for (const key of Object.keys(expectedGeometry)) {
    compare(actual[key], expectedGeometry[key], `app geometry ${i}.${key}`);
  }
}
const IFC = await import('web-ifc');
const {createIfc4WithApi} = await import('../src/ifc-export-core.js');
const {createIfcxWithApi} = await import('../src/ifcx-export.js');
const {buildHousings} = await import('../src/housings.js');
const {compileHousingJob, writeLinuxCnc} = await import('../src/housing-cam.js');
const api = new IFC.IfcAPI();
await api.Init();
let verifiedWinderWangNc=0;
for (const index of [0,1,2,3,8,9,10,11,12]) {
  const model=boardShopModels[index];
  const original=createIfc4WithApi(api,model,boardShopBefore[index]).bytes;
  const migratedShop=buildWorkshop(generateStairGeometry(model.stair,{projectIsometric:false}),model);
  const migrated=createIfc4WithApi(api,model,migratedShop).bytes;
  compare(createIfcxWithApi(api,migrated).data,createIfcxWithApi(api,original).data,
    `Winder board IFC4/IFCX ${boardShopIndexes[index]}`);
  const originalBeams=boardShopBefore[index].housings?.beams??[];
  const migratedBeams=migratedShop.housings?.beams??[];
  for(let j=0;j<originalBeams.length;j++) {
    if(!originalBeams[j].pockets.length)continue;
    const nc = beam => {
      try{return {program:writeLinuxCnc(compileHousingJob(beam))};}
      catch(error){return {issue:error.message};}
    };
    const before=nc(originalBeams[j]),after=nc(migratedBeams[j]);
    assert.equal(after.issue,before.issue,`Winder wang CAM issue ${boardShopIndexes[index]}.${j}`);
    if(before.program){
      assert.equal(after.program,before.program,`Winder wang NC ${boardShopIndexes[index]}.${j}`);
      verifiedWinderWangNc++;
    }
  }
}
const exchangeCases=[0,2,7,8,9,10,13,14,15,17,22,24,29,31,33,35,36,37,40,41];
for (const i of exchangeCases) {
  const model = structuredClone(starterProject);
  model.stair = structuredClone(geometryCases[i]);
  const source = createIfc4WithApi(api, model, geometryExpected[i]).bytes;
  const migrated = createIfc4WithApi(api, model,
    generateStairGeometry(geometryCases[i], {projectIsometric:false})).bytes;
  const a = createIfcxWithApi(api, source);
  const b = createIfcxWithApi(api, migrated);
  compare(b.data, a.data, `IFC4/IFCX exchange ${i}`);
  const legacyHousings = buildHousings(geometryExpected[i]);
  const migratedHousings = buildHousings(generateStairGeometry(geometryCases[i], {projectIsometric:false}));
  compare(migratedHousings.issues, legacyHousings.issues, `CNC issues ${i}`);
  compare(migratedHousings.beams, legacyHousings.beams, `CNC beams ${i}`);
  if(i>=15){
    for(let j=0;j<geometryExpected[i].stringers.length;j++){
      const before=geometryExpected[i].stringers[j],after=generateStairGeometry(geometryCases[i],{projectIsometric:false}).stringers[j];
      if(before.profile==='cut') compare(cutStringerJob(after),cutStringerJob(before),`cut stringer CNC job ${i}.${j}`);
    }
  }
  const first = legacyHousings.beams.findIndex(beam => beam.pockets.length);
  if (first >= 0 && !geometryCases[i].type.endsWith('_winder')) {
    const referenceNc = writeLinuxCnc(compileHousingJob(legacyHousings.beams[first]));
    const migratedNc = writeLinuxCnc(compileHousingJob(migratedHousings.beams[first]));
    assert.equal(migratedNc, referenceNc, `CNC program ${i}`);
  }
}
console.log(`Rust core: ${cases.length} regular, ${winderExpected.length} winding, ${estimateCases.length} estimate, ${escapeCases.length} escape, ${bandCases.length} going-band, ${supportCases.length} support, ${resistanceCases.length} resistance, ${treadCases.length} tread/landing, ${cutInputs.length} cut stringer, ${beamInputs.length} winder beam, ${boardCases.length} winder board, ${issuedBoardNc} exact tread NC and ${verifiedWinderWangNc} exact winder stringer NC programs, 9 workshop IFC4/IFCX, ${geometryCases.length} full-geometry and ${exchangeCases.length} CNC/IFC exchange cases match JavaScript.`);
