import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deriveStair, starterProject } from '../../../src/stair.js';

const records = JSON.parse(readFileSync(new URL('records.json', import.meta.url), 'utf8'));
const sheets = records.filter(row => row.source === 'Pear Stairs' && Number.isFinite(row.pitchDegrees));
assert(sheets.length > 0, 'Geen maattabellen gevonden');
const observations = [];
let pitchMatches = 0;
let uniformMatches = 0;
for (const sheet of sheets) {
  const { floorHeight, going, rise } = sheet.dimensionsMm;
  // The schedules publish the flight's rise and going; they do not all identify
  // the total riser count. The nearest integer is a hypothesis tested separately.
  const risers = Math.round(floorHeight / rise);
  const flight = { ...starterProject.stair, type: 'straight', going, risers };
  const local = deriveStair({ ...flight, floorHeight: rise * risers });
  const uniform = deriveStair({ ...flight, floorHeight });
  const pitchDifference = local.pitch - sheet.pitchDegrees;
  const riseDifference = uniform.rise - rise;
  // Published rise has one decimal in mm and angle usually has two in degrees.
  const pitchMatchesSource = Math.abs(pitchDifference) <= 0.04;
  const continuousRiseFits = Math.abs(riseDifference) <= 0.06;
  if (pitchMatchesSource) pitchMatches++;
  if (continuousRiseFits) uniformMatches++;
  if (!pitchMatchesSource || !continuousRiseFits) {
    observations.push({
      id: sheet.id,
      pitchDifferenceDeg: +pitchDifference.toFixed(3),
      uniformRiseDifferenceMm: +riseDifference.toFixed(3),
      url: sheet.url,
    });
  }
}

console.log(JSON.stringify({
  sourceDrawings: sheets.length,
  pitchMatches,
  equalRisersFitFloorHeight: uniformMatches,
  observations,
}, null, 2));
// All exceptions below were checked by reading the original printed schedule.
// Retain deviations in the report and surface any subsequent regression.
const observedExceptions = [
  'pear-0586-22a636', 'pear-0586-57efb3', 'pear-0629-4ce5d5', 'pear-0675-1bb94b',
  'pear-0802-0a627e', 'pear-1104-4a027d', 'pear-1241-7cf4a3',
];
assert.deepEqual(observations.map(item => item.id).sort(), observedExceptions.sort());
