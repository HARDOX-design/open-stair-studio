import assert from 'node:assert/strict';
import { deriveStair, generateStairGeometry, starterProject, stairFamilies, elevationPath, inspectStair } from '../src/stair.js';

const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-7,
  `${label}: expected ${expected}, got ${actual}`);

function bounds(points, key) {
  const values = points.map(point => point[key]);
  return [Math.min(...values), Math.max(...values)];
}

function verifyLanding(stair, model) {
  const [first, second] = model.flights;
  const [landing] = model.landings;
  const firstEnd = first.origin.x + first.treadCount * stair.going;
  const [xmin, xmax] = bounds(landing.points, 'x');
  const [ymin, ymax] = bounds(landing.points, 'y');
  assert.ok(xmin <= firstEnd - stair.nosing + 1e-7, 'landing covers the incoming tread back');
  near(ymin, -stair.width / 2, 'incoming flight fits over full width');
  assert.ok(ymax >= stair.width / 2);
  near(landing.elevation, first.risers * model.dimensions.rise, 'landing level');
  const nextTread = model.treads.find(board => board.flightIndex === 1);
  near(nextTread.elevation - landing.elevation, model.dimensions.rise, 'departure rise');
  if (stair.type === 'quarter_turn') {
    assert.ok(second.origin.y - stair.nosing + stair.riserThickness <= ymax + 1e-7,
      'quarter-turn landing supports the outgoing riser');
    assert.ok(second.origin.x - stair.width/2 >= xmin - 1e-7 && second.origin.x + stair.width/2 <= xmax + 1e-7,
      'quarter-turn departure width lies on landing');
  } else if (stair.type === 'half_turn') {
    assert.ok(second.origin.x + stair.nosing - stair.riserThickness >= xmin - 1e-7,
      'return landing supports the outgoing riser');
    near(second.origin.y, ymax - stair.width / 2, 'return flight centring');
    assert.ok(xmax - xmin >= stair.landingLength, 'return landing depth');
    near(ymax - ymin, 2 * stair.width + stair.laneGap, 'return landing width');
  } else {
    assert.ok(second.origin.x - stair.nosing + stair.riserThickness <= xmax + 1e-7,
      'straight landing supports the outgoing riser');
    near(second.origin.y, (ymin + ymax) / 2, 'straight landing centring');
  }
}

function verifyBeam(beam, model, stair) {
  const { origin } = beam.frame;
  const flight = model.flights[beam.flightIndex];
  const sideOffset = flight.direction.x * (origin.y - flight.origin.y)
    - flight.direction.y * (origin.x - flight.origin.x);
  assert.ok(sideOffset * (beam.id.endsWith('-L') ? 1 : -1) > 0, 'left/right viewed in ascending direction');
  const corners = beam.vertices;
  assert.ok([8,10].includes(corners.length), 'plumb-ended stringer has a closed sawn section');
  for (const key of ['x', 'y']) {
    const [lo, hi] = bounds(corners, key);
    const [loPlan, hiPlan] = bounds(beam.points, key);
    near(loPlan, lo, 'stringer plan minimum');
    near(hiPlan, hi, 'stringer plan maximum');
  }
  near(beam.length, (flight.treadCount+(flight.index>0?1:0)) * Math.hypot(stair.going, model.dimensions.rise), 'stringer pitch length');
  near(corners[0].x, corners[4].x, 'vertical lower cut x');
  near(corners[0].y, corners[4].y, 'vertical lower cut y');
  const endBottom=corners[corners.length===10?6:5];
  near(corners[1].x, endBottom.x, 'vertical upper cut x');
  near(corners[1].y, endBottom.y, 'vertical upper cut y');
  near(corners[4].z, flight.index ? flight.firstRiser * model.dimensions.rise - stair.landingThickness : 0,
    'lower cut bears on floor or landing');
  if (corners.length === 10) {
    const station=p=>(p.x-flight.origin.x)*flight.direction.x+(p.y-flight.origin.y)*flight.direction.y;
    near(corners[5].z,corners[4].z,'level stringer foot at support');
    near((corners[6].z-corners[5].z)/(station(corners[6])-station(corners[5])),
      model.dimensions.rise/stair.going,'stringer soffit follows the pitch after its foot');
  }
  assert.ok(beam.blankVolume >= beam.volume, 'sawn blank covers finished stringer');
  near(beam.blankVolume,beam.stockLength*beam.stockWidth*beam.thickness/1e9,
    'actual rough stock envelope');
  near(Math.max(...corners.map(p => p.z)),
    (flight.firstRiser + flight.risers) * model.dimensions.rise, 'stringer top landing elevation');
}

let count = 0;
for (const family of stairFamilies.filter(family => !family.winder)) {
  for (const risers of [4, 17, 18, 39]) {
    for (const landingLength of [975, 1430]) {
      const stair = { ...starterProject.stair, type: family.id, width: 925, stringerThickness: 47,
        going: 243, risers, laneGap: 137, landingLength };
      const model = generateStairGeometry(stair);
      const d = model.dimensions;
      near(d.pitch, Math.atan2(stair.floorHeight / risers, stair.going) * 180 / Math.PI, 'pitch angle');
      near(d.treadCount + model.landings.length + 1, risers, 'tread/landing/floor sequence');
      if (family.flights > 1) verifyLanding(stair, model);
      const landingWalk = family.flights > 1 ? landingLength : 0;
      const traverse = family.id === 'half_turn' ? stair.width + stair.laneGap : 0;
      near(d.totalRun, model.treads.length * stair.going + landingWalk + traverse, 'developed midline');
      for (const beam of model.stringers) verifyBeam(beam, model, stair);
      near(model.parts[0].width, stair.width - 2 * stair.stringerThickness, 'parts list clear tread width');
      for (const part of model.parts) {
        if (model.stringers.some(beam => beam.id === part.id)) {
          assert.ok(part.volume <= part.length * part.width * part.thickness / 1e9, 'stringer is trimmed from its blank');
        } else near(part.volume, part.length * part.width * part.thickness * part.quantity / 1e9, part.id);
      }
      assert.ok(model.isoFaces.every(face => !/NaN|Infinity/.test(face.points)), 'finite projected faces');
      const tops = model.isoFaces.filter(face => face.type === 'top');
      assert.equal(tops.length, model.treads.length, 'every tread has an upward-facing polygon');
      for (const top of tops) {
        const [a, b, c] = top.points.split(' ').map(pair => pair.split(',').map(Number));
        assert.ok((b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]) < 0,
          'upper surfaces preserve world XY orientation in screen coordinates');
      }
      const path = elevationPath(stair).match(/-?\d+(?:\.\d+)?/g).map(Number);
      near(path[0], 105, 'section base x');
      near(path[1], 410, 'section base y');
      near(path.at(-2), 688, 'section floor x');
      near(path.at(-1), 105, 'section floor y');
      count++;
    }
  }
}
console.log(`Verified ${count} stair layouts, landing interfaces, beam envelopes, quantities and section endpoints.`);

for (const type of ['straight','quarter_turn','landing','half_turn']) {
  for (const turnDirection of ['left','right']) for (const nosing of [-25,0,25]) {
    const stair={...starterProject.stair,type,turnDirection,nosing};
    const model=generateStairGeometry(stair);
    for (const beam of model.stringers) {
      const flight=model.flights[beam.flightIndex];
      const station=p=>(p.x-flight.origin.x)*flight.direction.x+(p.y-flight.origin.y)*flight.direction.y;
      near(station(beam.vertices[0]),-(flight.index>0?stair.going:0)-nosing,'lower plumb cut follows nose');
      near(station(beam.vertices[1]),flight.treadCount*stair.going-nosing,'upper plumb cut follows nose');
      near(station(beam.vertices[4]),station(beam.vertices[0]),'lower edge has no projecting tip');
      near(station(beam.vertices[beam.vertices.length===10?6:5]),station(beam.vertices[1]),'upper edge has no projecting tip');
      assert.ok([6,7].includes(beam.meshFaces.length),'closed production and BIM solid');
      const soffit=(beam.vertices.length===10?[4,5,6]:[4,5]).map(i=>beam.vertices[i]);
      for(const tread of model.treads.filter(t=>t.flightIndex===flight.index)) {
        for(const x of [(tread.step-1)*stair.going-nosing,tread.step*stair.going-nosing]) {
          const j=Math.max(0,soffit.findIndex((p,i)=>i+1<soffit.length&&x<=station(soffit[i+1])+1e-7));
          const a=soffit[j],b=soffit[j+1],t=(x-station(a))/(station(b)-station(a));
          const underside=a.z+t*(b.z-a.z);
          assert.ok(underside<=tread.elevation-tread.thickness+1e-7,
            `${beam.id}: tread ${tread.id} projects below the stringer at station ${x}`);
        }
      }
    }
  }
}
console.log('Vertical stringer ends checked for four families, both turning hands and three nose positions.');

for (const type of ['landing','quarter_turn','half_turn']) {
  for (const turnDirection of ['left','right']) for (const landingRiser of [0, 9]) {
    const stair = { ...starterProject.stair, type, turnDirection, landingRiser, landingElevationMm:1350,
      floorHeight:2880, risers:18, stringerRight:'cut' };
    const geometry = generateStairGeometry(stair);
    const count = landingRiser || 8;
    const rises = [1350/count, 1530/(18-count)];
    assert.deepEqual(geometry.dimensions.flightRisers,[count,18-count]);
    assert.deepEqual(geometry.dimensions.flightRises,rises);
    assert.deepEqual(geometry.dimensions.flightHeights,[1350,1530]);
    assert.equal(geometry.landings[0].elevation,1350);
    for (const f of geometry.flights) {
      const base = f.index ? 1350 : 0;
      const end = f.index ? 2880 : 1350;
      const treads = geometry.treads.filter(t=>t.flightIndex===f.index);
      const stringers = geometry.stringers.filter(beam=>beam.flightIndex===f.index);
      const cut = stringers.find(beam=>beam.profile==='cut');
      const housed = stringers.find(beam=>beam.profile!=='cut');
      for (const [i,t] of treads.entries()) {
        const height = base+(i+1)*rises[f.index];
        near(t.elevation,height,t.id+' tread level');
        assert(cut.section.some((a,i)=>Math.abs(a.z-(height-t.thickness))<1e-7 &&
          Math.abs(a.z-cut.section[(i+1)%cut.section.length].z)<1e-7),cut.id+' horizontal seat');
      }
      near(end-treads.at(-1).elevation,rises[f.index],'terminal rise');
      near(housed.vertices[1].z,end,'housed stringer head');
    }
    const yLanding = 410-(410-105)*1350/2880;
    const levels = [...elevationPath(stair).matchAll(/L [\d.]+ ([\d.]+)/g)].map(m=>Number(m[1]));
    assert.equal(levels.filter(y=>Math.abs(y-yLanding)<1e-8).length,2,'both ends of drawn landing');
  }
}
const unequal={...starterProject.stair,type:'quarter_turn',landingRiser:9,landingElevationMm:900};
assert(inspectStair({...starterProject,stair:unequal}).some(f=>f.level==='error' && f.title.includes('Optrede') && f.title.includes('Vlucht 2')));
assert.deepEqual(deriveStair({...unequal, type:'quarter_winder'}).flightRises,[160]);
assert.deepEqual(deriveStair({...unequal, landingElevationMm:0}).flightRises,[160,160]);
for (const [target,counts] of [[1,[2,16]],[2879,[16,2]]])
  assert.deepEqual(deriveStair({...unequal, landingRiser:0, landingElevationMm:target}).flightRisers,counts);
console.log('Exact landing elevation, consecutive rises, stringer seats and elevation drawing checked in both hands.');
