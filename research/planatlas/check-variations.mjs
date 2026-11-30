// Additional sensitivity tests. These inputs never enter the online source count.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { glassStair } from '../../src/components/glass-stair.js';
import { loft } from '../../src/components/loft.js';
import { generateStairGeometry, stairForSystem, starterProject } from '../../src/stair.js';

const source = JSON.parse(readFileSync(new URL('./metal/records.json', import.meta.url)));
const span = (points, key) => {
  const values = points.map(point => point[key]);
  return Math.max(...values) - Math.min(...values);
};
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < .001, `${actual} vs ${expected}`);
const count = {clt:0, glas:0, vlizotrap:0};
for (const type of ['straight','quarter_turn','half_turn','quarter_winder','half_winder']) {
  for (const turnDirection of ['left','right']) for (const width of [900,1100]) {
    for (const nosing of [-30,-15,0,15,30]) for (const cltWel of [0,12,20,25.4,35]) {
      const settings = {...starterProject.stair, type, turnDirection, width, nosing, cltWel,
        going:254, treadThickness:104.775, risers:18, floorHeight:3240};
      const model = generateStairGeometry(stairForSystem(settings,'clt'), {projectIsometric:false});
      const first=model.treads[0];
      near(span(first.points,'x'), settings.going + cltWel);
      near(span(first.points,'y'), width - 2*settings.stringerThickness);
      near(Math.min(...first.points.map(point => point.x)), -nosing);
      for (const tread of model.treads) {
        near(tread.elevation, tread.level * 180);
        near(tread.thickness, settings.treadThickness);
        assert.ok(tread.area>0 && tread.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
      }
      count.clt++;
    }
  }
}

const panel=source.find(r=>r.id==='iam-23-2').dimensionsMm;
for (const width of [panel.glassPanelWidth,panel.alternativeGlassPanelWidth]) {
  for (const risers of [7,9,12,16,19]) for (const going of [240,250,265,285,300]) {
    for (const ply of [8,10,12,15,19]) for (const carrier of ['glass','steel']) {
      const layers=3, film=1.52, rise=175;
      const {parts}=glassStair.build({width, risers, going, height:rise*risers, ply, layers, film,
        carrier, guard:'none', finish:'plain'});
      const tops=parts.filter(p=>p.kind==='tread' && p.material==='glass');
      assert.equal(tops.length,risers-1);
      for (const [i,top] of tops.entries()) {
        const vs=top.faces.flat();
        near(span(vs,'y'),width);
        near(Math.min(...vs.map(p=>p.x)),i*going);
        near(Math.max(...vs.map(p=>p.z)),(i+1)*rise);
        near(span(vs,'z'),ply);
      }
      const firstPane=parts.find(p=>p.id==='trede-01-glas-1');
      near(rise-Math.min(...firstPane.faces.flat().map(p=>p.z)), layers*ply+(layers-1)*film);
      count.glas++;
    }
  }
}

const openings=source.filter(r=>r.source==='FAKRO / Archispace');
for (const item of openings) {
  const {openingWidth, openingLength}=item.dimensionsMm;
  if (openingLength<loft.fields.find(f=>f.key==='openingLength').min) continue;
  for (const height of [2600,2800]) for (const pose of ['packed','hatch-open','half','open']) {
    const end=5, side=7.5;
    const m=loft.build({openingWidth, openingLength, height, pose, frameEndGap:end, frameSideGap:side});
    const box=m.parts.filter(p=>p.kind==='frame').flatMap(p=>p.faces.flat());
    const opening=m.guides.find(g=>g.label==='Ruwbouwsparing').points;
    near(span(opening,'x')-span(box,'x'),2*end);
    near(span(opening,'y')-span(box,'y'),2*side);
    near(Math.min(...box.map(p=>p.x)),end);
    near(Math.min(...box.map(p=>p.y)),-openingWidth/2+side);
    assert.equal(m.parts.filter(p=>p.kind==='tread').length,12);
    count.vlizotrap++;
  }
}
assert.equal(count.clt,500);assert.equal(count.glas,500);assert.ok(count.vlizotrap>=500);
console.log('Aanvullend doorgerekende variaties, buiten de brontelling:', JSON.stringify(count));
