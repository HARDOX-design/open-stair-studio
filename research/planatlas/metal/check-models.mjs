import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { glassStair } from '../../../src/components/glass-stair.js';
import { loft } from '../../../src/components/loft.js';
import { spiral } from '../../../src/components/spiral.js';
import { steelStair } from '../../../src/components/steel-stair.js';

const records = JSON.parse(readFileSync(new URL('./records.json', import.meta.url)));
const get = id => {
  const record = records.find(row => row.id === id);
  assert.ok(record, 'Ontbrekend bronblad ' + id);
  return record;
};
function span(parts, axis) {
  const values = parts.flatMap(part => part.faces.flat().map(point => point[axis]));
  assert.ok(values.length > 0 && values.every(Number.isFinite));
  return Math.max(...values) - Math.min(...values);
}

// The plan shows the angle swept to the upper landing, including complete revolutions.
// Unwrap the actual 3D walking guide; its last point is the flat exit across the landing.
const enzie = JSON.parse(readFileSync(new URL('./enzie-rotations.json', import.meta.url)));
assert.ok(enzie.length > 0);
let worstAngle = 0;
const sourceMismatches = [];
for (const r of enzie) {
  for (const turn of ['left', 'right']) {
    // The Hybrid rotation diagrams apply to diameter ranges. Their test only
    // concerns the turn at the landing; the 2000 mm test diameter is not measured.
    const model = spiral.build({height: r.dimensionsMm.floorHeight, diameter: r.dimensionsMm.diameter ?? 2000,
      risers: r.risers, stepsPerTurn: r.treadsPerTurn, guard: 'none', turn});
    const points = model.guides.find(g => g.label === 'Klimlijn en uittrede').points.slice(0, -1);
    let sweep = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i-1], b = points[i];
      sweep += Math.atan2(a.x*b.y - a.y*b.x, a.x*b.x + a.y*b.y) * 180 / Math.PI;
    }
    const treads = model.parts.filter(p => p.kind === 'tread');
    assert.equal(treads.length, r.risers - 1);
    assert.equal(Math.sign(sweep), turn === 'left' ? 1 : -1);
    const error = Math.abs(Math.abs(sweep) - r.rotationDegrees);
    const angleFromPrintedCounts = 360*(r.risers-1)/r.treadsPerTurn;
    assert.ok(Math.abs(Math.abs(sweep)-angleFromPrintedCounts)<1e-8,'3D-klimlijn wijkt af van de opgegeven tredeverdeling');
    if (r.series === 'UNI Standard') {
      assert.ok(error < 1, 'Uittrede buiten afleesprecisie voor ' + r.id);
      worstAngle = Math.max(worstAngle, error);
    } else if (turn === 'left' && error >= 1) {
      sourceMismatches.push({id:r.id, printed:r.rotationDegrees, fromTreadCount:+angleFromPrintedCounts.toFixed(2)});
    }
  }
}

const glas = get('iam-23-2');
for (const width of [glas.dimensionsMm.glassPanelWidth, glas.dimensionsMm.alternativeGlassPanelWidth]) {
  // The catalog gives a minimum physical plate depth. It does not establish a nose pitch.
  const model = glassStair.build({width, glassPlateDepth: glas.dimensionsMm.minimumGlassDepth, layers: glas.glassPlies, guard: 'none'});
  const layers = model.parts.filter(p => /^trede-01-glas-\d+$/.test(p.id));
  assert.equal(layers.length, glas.glassPlies);
  assert.equal(span(layers, 'y'), width);
  assert.equal(span(layers, 'x'), glas.dimensionsMm.minimumGlassDepth);
}

const gorter = get('gorter-large-plus-700x1400mm').dimensionsMm;
const folded = loft.build({openingLength:gorter.openingLength, openingWidth:gorter.openingWidth, pose:'packed'});
const frame = folded.parts.filter(p => p.id.startsWith('case-'));
const frameDifference = {length: span(frame, 'x') - gorter.frameLength, width: span(frame, 'y') - gorter.frameWidth};
const frameEndGap = (gorter.openingLength-gorter.frameLength)/2;
const frameSideGap = (gorter.openingWidth-gorter.frameWidth)/2;
const adjusted = loft.build({openingLength:gorter.openingLength,openingWidth:gorter.openingWidth,
  frameEndGap,frameSideGap,pose:'packed'}).parts.filter(p => p.id.startsWith('case-'));
assert.equal(span(adjusted,'x'),gorter.frameLength);
assert.equal(span(adjusted,'y'),gorter.frameWidth);

const fakro = records.filter(r => r.source === 'FAKRO / Archispace');
const outsideOpeningRange = [];
let matchedShafts = 0;
for (const r of fakro) {
  const {openingLength,openingWidth} = r.dimensionsMm;
  const model = loft.build({openingLength,openingWidth,pose:'packed'});
  const opening = model.guides.find(g => g.label === 'Ruwbouwsparing');
  if (!opening) {
    outsideOpeningRange.push(r.id);
    continue;
  }
  const xs = opening.points.map(p => p.x), ys = opening.points.map(p => p.y);
  assert.equal(Math.max(...xs) - Math.min(...xs), openingLength);
  assert.equal(Math.max(...ys) - Math.min(...ys), openingWidth);
  matchedShafts++;
}

// The catalogue gives the rise per step and angle. Compare the required horizontal step
// interval (not the width of one foot paddle) with the steel component's supported interval.
const ats = records.filter(r => r.drawingFamily === 'Lapeyre ATS carbon steel standard rail');
const goingField = steelStair.fields.find(f => f.key === 'going');
const excluded = ats.filter(r => {
  const pitch = r.dimensionsMm.riser / Math.tan(r.slopeDegrees * Math.PI / 180);
  return pitch < goingField.min || pitch > goingField.max;
});
console.log(JSON.stringify({
  enzie: {rotationDiagrams:enzie.length, measuredModels:2*enzie.length, maxStandardRotationErrorDegrees:+worstAngle.toFixed(3),
    hybridPrintedAnglesConflictingWithNominalTreadCount:sourceMismatches},
  iam: {widthsMm:[glas.dimensionsMm.glassPanelWidth,glas.dimensionsMm.alternativeGlassPanelWidth], panelDepthMm:glas.dimensionsMm.minimumGlassDepth, verifiedGlassPlies:glas.glassPlies},
  gorter: {sourceFrameMm: [gorter.frameLength,gorter.frameWidth], defaultFrameMm:[span(frame,'x'),span(frame,'y')],
    defaultDifferenceMm:frameDifference, fittedGapPerSideMm:{end:frameEndGap,side:frameSideGap}, fittedFrameMm:[span(adjusted,'x'),span(adjusted,'y')]},
  fakro: {publishedPlans: fakro.length, matchedRoughOpenings: matchedShafts, rejectedRoughOpenings: outsideOpeningRange},
  lapeyre: {manufacturerPrints:ats.length, requiredPitchOutsideSteelComponentRange:excluded.length, allowedPitchMm:[goingField.min,goingField.max]}
}, null, 2));
