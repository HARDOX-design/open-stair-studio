import assert from 'node:assert/strict';
import { generateStairGeometry, inspectStair, starterProject } from '../src/stair.js';
import { readProject } from '../src/project.js';

const model = structuredClone(starterProject);
const errors = () => inspectStair(model).filter(finding => finding.level === 'error');
model.stair.floorHeight = 4500;
model.stair.risers = 26;
assert(errors().some(finding => finding.title.includes('Hoogteverschil')));
model.stair.type = 'landing';
assert.deepEqual(errors(), []);
model.building.upperLandingWidth = null;
assert(inspectStair(model).some(finding => finding.title === 'Bovenbordes onvolledig ingemeten' && finding.level === 'info'));
model.building.upperLandingDepth = 790;
assert(errors().some(finding => finding.title === 'Bovenbordes volgens projectinvoer'));
model.regulatory.profile = 'UNSET';
model.stair.width = 300;
model.stair.stringerThickness = 150;
assert(errors().some(finding => finding.reference === 'Geometrische invoer'));
const turning = structuredClone(starterProject);
Object.assign(turning.stair, { type: 'quarter_winder', going: 220, windersPerQuarter: 4 });
const turningChecks = inspectStair(turning);
assert(turningChecks.some(f => f.level === 'error' && f.title === 'Aantrede bij de klimlijn' && f.detail.includes('TR-01-TD-')));
assert(turningChecks.some(f => f.level === 'info' && f.title === 'Smalle einde beoordelen'));

// Independent literals from Bbl tables 3.20 and 4.26 and articles 3.21 and 4.27,
// consolidated on 2026-09-24. Applicability remains a separate project decision.
const contexts = [
  // profile, construction, clear headroom, width, going, maximum rise, walkline clearance
  ['NL_NEW_HOME', 'new', 2300, 800, 220, 188, 300],
  ['NL_NEW_GENERAL', 'new', 2100, 800, 185, 210, 300],
  ['NL_NEW_EGRESS', 'new', 2100, 800, 185, 210, 300],
  ['NL_EXISTING', 'existing', 1900, 700, 130, 220, 200],
  ['NL_PRIVATE_HOME', 'new', 1900, 700, 130, 220, 200],
];

function expectLevel(findings, title, level) {
  assert.equal(findings.find(f => f.title === title)?.level, level, title);
}

for (const [profile, construction, headroom, width, going, rise, clearance] of contexts) {
  const project = readProject({ ...structuredClone(starterProject), regulatory: { profile, headroom } });
  assert.equal(project.regulatory.construction, construction, profile);
  project.engineering.use = profile === 'NL_NEW_EGRESS' ? 'escape-only' : 'regular';
  Object.assign(project.stair, { risers: 10, floorHeight: 10 * rise, width, going, nosing: 0, wel: 230 - going });
  Object.assign(project.building, { upperLandingWidth: width, upperLandingDepth: width });
  const chapter4 = clearance === 300;

  const atLimit = inspectStair(project);
  for (const title of ['Trapbreedte voldoet aan profielgrens', 'Aantrede', 'Optrede voldoet aan profielgrens',
    'Vrije hoogte voldoet aan profielgrens', 'Bovenbordes volgens projectinvoer']) {
    expectLevel(atLimit, title, 'ok');
  }
  expectLevel(atLimit, 'Tredevlak', chapter4 ? 'ok' : undefined);
  assert(atLimit.some(f => f.title === 'Bovenbordes volgens projectinvoer' && f.detail.includes('volle breedte')));

  const beyond = structuredClone(project);
  Object.assign(beyond.stair, { width: width - 1, going: going - 1, floorHeight: 10 * (rise + 1) });
  beyond.regulatory.headroom -= 1;
  beyond.building.upperLandingDepth -= 1;
  const exceeded = inspectStair(beyond);
  for (const title of ['Trapbreedte kleiner dan profielminimum', 'Aantrede', 'Optrede groter dan profielmaximum',
    'Vrije hoogte kleiner dan profielminimum', 'Bovenbordes volgens projectinvoer']) {
    expectLevel(exceeded, title, 'error');
  }
  expectLevel(exceeded, 'Tredevlak', chapter4 ? 'error' : undefined);

  const winding = structuredClone(project);
  Object.assign(winding.stair, { type: 'quarter_winder', width: 800, outerShape: 'square',
    floorHeight: 3000, risers: 18, going: 250, stringerThickness: 400 - clearance });
  const meetsClearance = inspectStair(winding);
  expectLevel(meetsClearance, 'Afstand van de klimlijn tot de trederand', 'ok');
  expectLevel(meetsClearance, 'Smalle einde beoordelen', chapter4 ? 'info' : undefined);
  winding.stair.stringerThickness++;
  expectLevel(inspectStair(winding), 'Afstand van de klimlijn tot de trederand', 'error');

  const tall = structuredClone(project);
  Object.assign(tall.stair, { floorHeight: 4000, risers: 22 });
  for (const height of [4000, 4001]) {
    tall.stair.floorHeight = height;
    const findings = inspectStair(tall);
    const home = profile === 'NL_NEW_HOME';
    const dependsOnUse = ['NL_NEW_GENERAL', 'NL_NEW_EGRESS'].includes(profile);
    expectLevel(findings, 'Hoogteverschil blijft binnen profielmaximum', home && height === 4000 ? 'ok' : undefined);
    expectLevel(findings, 'Hoogteverschil trap groter dan profielmaximum', home && height === 4001 ? 'error' : undefined);
    expectLevel(findings, 'Hoogteverschil afhankelijk van gebruiksfunctie', dependsOnUse ? 'info' : undefined);
    if (dependsOnUse) assert(findings.some(f => f.reference === 'Bbl tabel 4.24 en art. 4.26 lid 2' && f.detail.includes(height.toFixed(1))));
  }
}

// A voluntary intermediate platform may serve as a deep tread. At an obligatory
// landing, the plate envelope can disprove a clear square but cannot prove it.
for (const turnDirection of ['left', 'right']) {
  const project = structuredClone(starterProject);
  Object.assign(project.stair, {type:'quarter_turn', turnDirection, floorHeight:4000, risers:24,
    width:800, landingLength:800, quarterDepartureOffset:-150});
  const deckCheck = () => inspectStair(project).find(f=>f.title==='Tussenbordes');
  assert.equal(deckCheck().level, 'info');
  assert.match(deckCheck().detail, /diepe trede/);
  project.stair.floorHeight = 4001;
  assert.equal(deckCheck().level, 'error');
  assert.match(deckCheck().detail, /825 × 650 mm/);
  for (const profile of ['NL_NEW_GENERAL','NL_NEW_EGRESS','NL_EXISTING','NL_PRIVATE_HOME']) {
    project.regulatory.profile = profile;
    assert.equal(deckCheck().level, 'info');
  }
  project.regulatory.profile = 'NL_NEW_HOME';
  Object.assign(project.stair, {type:'half_turn', returnFlightOffset:260, wel:20});
  const geometry = generateStairGeometry(project.stair, {projectIsometric:false});
  assert(geometry.landings[0].points.length>4);
  assert.equal(deckCheck().level, 'info');
  assert.match(deckCheck().detail,/volle trapbreedte/);
}

// Wattjes, fig. 69 and printed pp. 38–39. The historic stair is an intra-flight
// geometry reference, and its treatment as a new regular home stair is hypothetical.
const ede = structuredClone(starterProject);
Object.assign(ede.stair, { type: 'half_turn', floorHeight: 3370, risers: 18, landingRiser: 11,
  going: 215, landingLength: 990, laneGap: 28, nosing: 0 });
const edeGeometry = generateStairGeometry(ede.stair, { projectIsometric: false });
assert.equal(Math.round(edeGeometry.dimensions.rise), 187);
assert.equal(Math.min(...edeGeometry.landings[0].points.map(point => point.x)) - edeGeometry.treads[0].frontEdge[0].x, 2150);
expectLevel(inspectStair(ede), 'Aantrede', 'error');
ede.regulatory.profile = 'NL_EXISTING';
expectLevel(inspectStair(ede), 'Aantrede', 'ok');
ede.regulatory.profile = 'NL_PRIVATE_HOME';
expectLevel(inspectStair(ede), 'Aantrede', 'ok');
ede.regulatory.profile = 'NL_RENOVATION';
const renovation = inspectStair(ede);
expectLevel(renovation, 'Rechtens verkregen niveau vaststellen', 'info');
assert(!renovation.some(f => f.reference?.includes('tabel 3.20') || f.reference?.includes('tabel 4.26')));
assert.equal(readProject({ ...ede, regulatory: { profile: 'NL_RENOVATION' } }).regulatory.construction, 'renovation');
console.log('Bbl-grenswaarden, bouwcontext, verbouw en de historische trap van Wattjes gecontroleerd.');
