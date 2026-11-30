import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readProject } from '../../../src/project.js';
import { generateStairGeometry } from '../../../src/stair.js';

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const records = read('records.json');
const stations = read('half-landing-stations.json');
const example = readProject(read('../../../examples/halfslag-bordes-stairplan.oss.json'));
const series = code => records.find(row => row.modelCode === code).dimensionsMm.planRun;
const going = series('S2N') - series('S1N');
assert.equal(example.stair.going, going);
assert.equal(example.stair.wel, series('S1N') - going);
assert.equal(stations.length, 20);
const range = values => Math.max(...values) - Math.min(...values);
const round = n => Number(n.toFixed(3));
const maxAbs = diffs => Math.max(...diffs.map(Math.abs));
const sequence = (first, count) => Array.from({ length: count }, (_, i) => first+i);
const observations = [], additionalSheets = [], mirrorPairs = new Map();

for (const sheet of stations) {
  const record = records.find(row => row.id === sheet.id);
  assert(record, sheet.id);
  const reference = sheet.lowerCount === 5;
  const settings = { ...example.stair, turnDirection: sheet.hand === 'LH' ? 'left' : 'right' };
  if (!reference) settings.landingRiser = sheet.lowerCount+1;
  const model = generateStairGeometry(settings, { projectIsometric: false });
  const [landing] = model.landings;
  const [incoming, returning] = model.dimensions.flights;
  const lower = model.treads.filter(t => t.flightIndex === incoming.index);
  const upper = model.treads.filter(t => t.flightIndex === returning.index);
  assert.deepEqual(lower.map(t => t.level), sequence(1, sheet.lowerCount));
  assert.deepEqual(upper.map(t => t.level), sequence(sheet.lowerCount+2, sheet.upperCount));
  assert.equal(landing.level, sheet.lowerCount+1);
  assert.equal(landing.elevation, 200*(sheet.lowerCount+1));
  assert.equal(model.dimensions.risers, 13);
  const points = [...model.treads, ...model.landings, ...model.stringers].flatMap(part => part.points);
  const width = range(points.map(p => p.y));
  assert.equal(width, 1778);
  for (const flight of [incoming, returning]) {
    const beams = model.stringers.filter(s => s.flightIndex === flight.index);
    assert.equal(range(beams.flatMap(b => b.points.map(p => p.y))), 858);
  }
  const rear = Math.max(...landing.points.map(p => p.x));
  const entry = lower[0].frontEdge[0].x;
  // The dimension arrow terminates at the finished floor edge beyond the top nosing.
  const floorEdge = upper.at(-1).frontEdge[0].x + returning.direction.x*(going+settings.wel);
  assert.equal(rear-entry, sheet.entryToRearMm, sheet.id);
  assert.equal(rear-floorEdge, sheet.floorToRearMm, sheet.id);

  // The original rasters have different horizontal and vertical scales.
  // Fit the longitudinal scale to the two printed dimensions on each page.
  const entryPx = sheet.lowerPx[0] - sheet.rearPx;
  const floorPx = sheet.floorEdgePx - sheet.rearPx;
  const scale = (entryPx*sheet.entryToRearMm + floorPx*sheet.floorToRearMm)/(entryPx**2 + floorPx**2);
  const fromEntry = y => (sheet.lowerPx[0]-y)*scale;
  const fromRear = y => (y-sheet.rearPx)*scale;
  const lowerDeltas = lower.map((t,i) => t.frontEdge[0].x-entry-fromEntry(sheet.lowerPx[i]));
  const upperDeltas = upper.map((t,i) => t.frontEdge[0].x-entry-fromEntry(sheet.upperPx[i]));
  const rearDeltas = upper.map((t,i) => rear-t.frontEdge[0].x-fromRear(sheet.upperPx[i]));
  const landingEntry = Math.min(...landing.points.filter(p => p.y*returning.origin.y < 0).map(p => p.x));
  const landingDelta = landingEntry-entry-fromEntry(sheet.landingNosePx);
  const worst = maxAbs([...lowerDeltas, ...upperDeltas, ...rearDeltas, landingDelta]);
  // Two sampled strokes define each distance. Allow one native raster pixel
  // at either end. The large page-6 drawings admit a tighter 3 mm bound.
  assert(worst <= (reference ? 3 : 2*scale), sheet.id+' stroke error '+worst.toFixed(2)+' mm');
  const sign = sheet.hand === 'LH' ? 1 : -1;
  const vertices = points.map(p => [round(p.x),round(sign*p.y)].join(',')).sort();
  if (sheet.hand === 'LH') mirrorPairs.set(sheet.lowerCount, vertices);
  else assert.deepEqual(vertices, mirrorPairs.get(sheet.lowerCount));
  const result = { model:record.modelCode || record.printedRefOcr, lowerTreads:lower.length, upperTreads:upper.length,
    entryToRearMm:rear-entry, floorEdgeToRearMm:rear-floorEdge, worstStrokeErrorMm:round(worst) };
  if (!reference) { additionalSheets.push(result); continue; }
  observations.push({ ...result, floorRisers:model.dimensions.risers, landingElevationMm:landing.elevation,
    grossWidthMm:width, sourceEntryToRearMm:sheet.entryToRearMm, sourceFloorEdgeToRearMm:sheet.floorToRearMm,
    sourceLowerNosesMm:sheet.lowerPx.map(y => round(fromEntry(y))), sourceUpperNosesMm:sheet.upperPx.map(y => round(fromEntry(y))),
    lowerNoseDeltasMm:lowerDeltas.map(round), upperNoseDeltasMm:upperDeltas.map(round),
    upperDistanceFromRearDeltasMm:rearDeltas.map(round), landingNoseDeltaMm:round(landingDelta) });
}
assert.equal(mirrorPairs.size, 10);
assert.equal(observations.length, 2);
assert.equal(additionalSheets.length, 18);
console.log(JSON.stringify({observations, additionalSheets, mirroredComponentVertices:mirrorPairs.get(5).length}, null, 2));
