import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { concrete } from '../../../src/components/concrete.js';
import * as IFC from 'web-ifc';
import { generateStairGeometry, stairForSystem, starterProject } from '../../../src/stair.js';
import { parseInput, readProject } from '../../../src/project.js';
import { referenceTreadRows } from '../../../src/workshop.js';
import { createIfc4WithApi } from '../../../src/ifc-export-core.js';
import { createIfcxWithApi } from '../../../src/ifcx-export.js';

const records = JSON.parse(await readFile(new URL('./records.json', import.meta.url), 'utf8'));
const reference = records.find(record => record.id === 'pbo-str-1201');
const { width, height, rise, going, overallRun } = reference.dimensionsMm;
const sourceRisers = height / rise;
const model = concrete.build({
  layout: 'straight', width, height, going, risers: sourceRisers, guards: 'none'
});
assert.deepEqual(model.issues.filter(issue => issue.level === 'error'), []);
const flight = model.parts.find(part => part.kind === 'flight');
const vertices = flight.faces.flat();
function extent(axis) {
  const values = vertices.map(point => point[axis]);
  return Math.max(...values) - Math.min(...values);
}

// The source drawing and IFC share a floor datum and sixteen pitch intervals vertically.
// Read the actual profile (inlay faces are 4 mm lower than the tread surface).
const walk = model.guides[0].points;
assert.equal(walk.length, sourceRisers);
assert.equal(extent('y'), width);
for (const [index, station] of walk.entries()) {
  assert.equal(station.z, (index + 1) * rise);
  assert.ok(vertices.some(vertex => vertex.z === station.z && vertex.x >= station.x && vertex.x <= station.x + going));
  if (index > 0) assert.equal(station.x - walk[index - 1].x, going);
}
assert.equal(Math.max(...vertices.map(point => point.z)), height);

// Keep the actual casting envelope distinct from the first-to-last nosing distance.
// The supplier has different end details. Report deltas so a future matching detail is visible.
console.log(JSON.stringify({
  reference: reference.id,
  comparedPitchIntervals: walk.length - 1,
  widthMm: extent('y'),
  goingMm: walk[1].x - walk[0].x,
  riseMm: walk[1].z - walk[0].z,
  lastTreadElevationMm: walk.at(-1).z,
  nosingSpanMm: walk.at(-1).x - walk[0].x,
  castingRunMm: { supplier: overallRun, studio: extent('x'), delta: extent('x') - overallRun },
  castingDepthBelowDatumMm: -Math.min(...vertices.map(point => point.z))
}, null, 2));

// A-402 gives twelve and four goings, thirteen and five rises, floor to floor 11′ 5½″.
const clt = records.find(record => record.id === 'matts-place-a402').dimensionsMm;
const stair = {
  ...starterProject.stair, type: 'half_turn', landingRiser: 13, risers: 18,
  floorHeight: 3492.5, going: clt.going, treadThickness: clt.treadThickness,
  nosing: 0, cltWel: parseInput('stair', 'cltWel', String(clt.nosing))
};
const modelFor = (settings, system) => generateStairGeometry(stairForSystem(settings, system), {projectIsometric: false});
const cltModel = modelFor(stair, 'clt');
const flightRuns = cltModel.flights.map(flight => flight.treadCount * stair.going);
assert.deepEqual(flightRuns, [clt.lowerFlightNosingSpan, clt.upperFlightNosingSpan]);
const board = cltModel.treads[0];
const boardDepth = Math.max(...board.points.map(point => point.x)) - Math.min(...board.points.map(point => point.x));
assert.equal(board.thickness, clt.treadThickness);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.001, `${actual} mm versus ${expected} mm`);
near(boardDepth, clt.treadDepth);
const project = structuredClone(starterProject);
project.engineering.structureType = 'clt';
project.stair = stair;
assert.equal(readProject(JSON.parse(JSON.stringify(project))).stair.cltWel, clt.nosing);
const legacy = structuredClone(project);
delete legacy.stair.cltWel;
legacy.stair.wel = 45;
assert.equal(modelFor(readProject(legacy).stair, 'clt').treads[0].length, clt.going);
assert.equal(modelFor(stair, 'glass').treads[0].length, clt.going);
assert.equal(modelFor({...stair, wel:45}, 'timber').treads[0].length, clt.going + 45);
assert.deepEqual(referenceTreadRows(cltModel, stair.cltWel)[1].slice(-2), [clt.treadDepth, clt.nosing]);
for (const turnDirection of ['left', 'right']) {
  for (const nosing of [-30, 35]) {
    const moved = modelFor({...stair, turnDirection, nosing}, 'clt').treads[0];
    near(moved.length, boardDepth);
    near(moved.frontEdge[0].x, board.frontEdge[0].x - nosing);
  }
  const winding = {...stair, type:'quarter_winder', turnDirection};
  const plain = modelFor({...winding, cltWel:0}, 'clt');
  const lipped = modelFor(winding, 'clt');
  const curved = lipped.treads.find(tread => tread.isWinder);
  const earlier = plain.treads.find(tread => tread.id === curved.id);
  assert.ok(curved.area > earlier.area);
  near(curved.goingAtWalkline, earlier.goingAtWalkline);
}

const api = new IFC.IfcAPI();
await api.Init();
const {bytes} = createIfc4WithApi(api, project, cltModel);
const id = api.OpenModel(bytes);
try {
  const plateIds = api.GetLineIDsWithType(id, IFC.IFCPLATE);
  assert.equal(plateIds.size(), cltModel.treads.length);
  const get = handle => api.GetLine(id, handle.value);
  for (let i = 0; i < plateIds.size(); i++) {
    const plate = api.GetLine(id, plateIds.get(i));
    const rep = get(get(plate.Representation).Representations[0]);
    const solid = get(rep.Items[0]);
    near(get(solid.SweptArea).XDim.value * 1000, clt.treadDepth);
    near(solid.Depth.value * 1000, clt.treadThickness);
  }
  const pids = api.GetLineIDsWithType(id, IFC.IFCPROPERTYSINGLEVALUE);
  const props = Array.from({length:pids.size()}, (_, i) => api.GetLine(id, pids.get(i)));
  near(props.find(p => p.Name.value === 'NosingLength').NominalValue.value * 1000, clt.nosing);
  near(props.find(p => p.Name.value === 'DesignedNosingProjection_mm').NominalValue.value, clt.nosing);
} finally {
  api.CloseModel(id);
}
const ifcx = createIfcxWithApi(api, bytes);
const plates = ifcx.data.filter(node => node.attributes['bsi::ifc::class']?.code === 'IfcPlate');
assert.equal(plates.length, cltModel.treads.length);
for (const node of plates) {
  const points = node.attributes['usd::usdgeom::mesh'].points;
  const span = axis => (Math.max(...points.map(p => p[axis])) - Math.min(...points.map(p => p[axis]))) * 1000;
  near(span(0), clt.treadDepth);
  near(span(2), clt.treadThickness);
}
console.log(JSON.stringify({
  reference: 'matts-place-a402',
  flightRunsMm: flightRuns,
  treadThicknessMm: board.thickness,
  treadDepthMm: { drawing: clt.treadDepth, studio: boardDepth, delta: boardDepth - clt.treadDepth },
  verifiedIfc4AndIfcxPlates: plates.length
}, null, 2));
