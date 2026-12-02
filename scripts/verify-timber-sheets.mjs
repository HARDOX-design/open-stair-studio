import assert from 'node:assert/strict';
import { starterProject, generateStairGeometry } from '../src/stair.js';
import { buildStairDetails } from '../src/stair-details.js';
import { buildWorkshop } from '../src/workshop.js';
import { timberDefaults } from '../src/timber-settings.js';
import { timberSheetParts, timberViews, viewBounds, layoutTimberView, timberDetailDxf } from '../src/timber-sheet.js';
import { stringerScribingTemplate } from '../src/stringer-scribing-template.js';

const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6,a+' differs from '+b);
let count=0;
for(const [noseProfile,timberDetail,turnDirection] of [['round','classic','left'],['bevel','modern','right'],['square','basic','left']]){
  const model=structuredClone(starterProject);
  Object.assign(model.stair,timberDefaults,{type:'half_winder',timberDetail,noseProfile,noseSize:8,turnDirection,
    wellatType:'chamfered',riserBoards:'closed',railSide:'both'});
  model.joinery.type='housed';
  const geometry=generateStairGeometry(model.stair,{projectIsometric:false});
  const workshop=buildWorkshop(geometry,model);
  const details=buildStairDetails(model.stair,geometry);
  const rows=timberSheetParts(workshop,details);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  for (const row of rows){
    assert.ok(row.stock.every(n=>n>0)&&row.netVolume>0,row.id+' stock');
    for(const i of new Set([0,Math.max(0,(row.part.profileStations?.length??1)-1)])){
      const views=timberViews(row,i);
      assert.equal(views.length,2);
      for(const view of views){
        const b=viewBounds(view),layout=layoutTimberView(view);
        near(layout.spanX,(layout.b.x-layout.a.x)*layout.denominator);
        near(layout.spanY,(layout.a.y-layout.b.y)*layout.denominator);
        assert.ok(b.x0<=b.x1&&b.y0<=b.y1,row.id+' projection');
        assert.ok(layout.a.x>=0&&layout.a.y<layout.height&&layout.b.x<layout.width&&layout.b.y>=0);
        assert.ok(view.paths.every(s=>s.points.length>=(s.closed?3:2)&&s.points.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y))));
      }
      if(row.part.profileStations?.length) assert.deepEqual(views[1].paths[0].points,row.part.profileStations[i].contour);
    }
    count++;
  }
  const tread=rows.find(r=>r.type==='tread'&&r.part.isWinder);
  assert.ok(tread&&tread.part.tongues.length===2);
  const views=timberViews(tread),file=timberDetailDxf(tread,views);
  assert.ok(file.includes('LWPOLYLINE')&&file.includes(tread.id)&&file.includes('OSS-PROFIEL')&&file.includes('$INSUNITS\n70\n4'));
  assert.deepEqual(views[0].paths.filter(s=>s.mode==='joint').map(s=>s.points),tread.part.tongues.map(t=>t.points));
  const bulges=[...file.matchAll(/\n42\n(-?[.\d]+)\n/g)].map(m=>Number(m[1])).filter(n=>Math.abs(n)>1e-10);
  if(noseProfile==='round') assert.ok(bulges.some(n=>Math.abs(n+Math.tan(Math.PI/8))<1e-12));
  else assert.ok(!bulges.some(n=>Math.abs(n+Math.tan(Math.PI/8))<1e-12));
  if(timberDetail!=='basic') for(const type of ['newel','baluster','handrail']) assert.ok(rows.some(r=>r.type===type),type);
  for(const type of ['riser','nosingStrip']) assert.ok(rows.some(r=>r.type===type),type);
}
console.log(count+' houten onderdeelbladen gecontroleerd op profielvorm, insteeklippen, schaal, ruwmaten en DXF-eenheden.');

// Verify the physical placement on BOTH assembled cheeks at each step. The
// two ends of the stop must sit on the inclined face; f must touch the next
// upright board when the jig's lower edge is placed at tread-top elevation.
let stations = 0;
for (const [going, floorHeight, wel, upstand, floorNosing, stringerTopFinish] of [
  [220, 3000, 45, 19.705, true, 'floor-flush'], [275, 2680, 12, 8, true, 'floor-flush'],
  [250, 2880, 0, 0, true, 'floor-flush'], [220, 3000, 45, 19.705, false, 'floor-flush'],
  [220, 3000, 45, 19.705, false, 'plumb']
]) {
  const stair = { ...starterProject.stair, risers: 16, riserBoards: 'closed', riserJoint: 'rear-butt',
    going, floorHeight, wel, stringerUpstand: upstand, floorNosing, stringerTopFinish };
  const geometry = generateStairGeometry(stair);
  const details = buildStairDetails(stair, geometry);
  for (const [index, tread] of geometry.treads.entries()) {
    const mal = stringerScribingTemplate(stair, geometry, details, tread.id);
    const rise = floorHeight / 16;
    near(mal.base, going + wel + upstand * going / rise);
    near(mal.rise, rise);
    near(mal.top, wel + upstand * going / rise);
    const e = tread.frontEdge[0].x - mal.forewood;
    for (const beam of geometry.stringers) {
      const [a, b] = beam.topEdge ?? beam.vertices;
      assert(Math.min(b.x,e+going) > Math.max(a.x,e), 'Guide must overlap the actual pitched arris');
      for (const [x, z] of mal.guide) near(a.z + (e + x - a.x) * (b.z - a.z) / (b.x - a.x), tread.elevation + z);
    }
    const nextTread = geometry.treads[index + 1];
    const nextRiserId = nextTread ? nextTread.id + '-SB' : stair.mark + '-V1-UIT-SB';
    const next = details.find(part => part.id === nextRiserId);
    near(e + mal.base, next.riserFrame.origin.x);
    assert.equal(mal.outline.length, wel || upstand ? 4 : 3);
    stations++;
  }
  const first = geometry.treads[0].id;
  assert.equal(stringerScribingTemplate({...stair, riserPosition:'manual'}, geometry, details, first), null);
  assert.equal(stringerScribingTemplate({...stair, type:'half_winder'}, geometry, details, first), null);
  assert.equal(stringerScribingTemplate({...stair, riserBoards:'none'}, geometry, details, first), null);
  const cut = {...geometry, stringers: geometry.stringers.map(b => ({...b, profile:'cut'}))};
  assert.equal(stringerScribingTemplate(stair, cut, details, first), null);
  const [left,right] = geometry.stringers;
  const [foot,head] = left.topEdge ?? left.vertices;
  for (const [footLift, reason] of [[0, /lopen uiteen/], [4, /verschillend voorhout/]]) {
    const changed = {...left, topEdge:[{...foot,z:foot.z+footLift}, {...head,z:head.z+4}]};
    const differentCheeks = {...geometry, stringers:[changed,right]};
    assert.match(stringerScribingTemplate(stair,differentCheeks,details,first).issue, reason);
  }
}
console.log('Afschrijfmal fig. 709 getoetst op '+stations+' tredeposities op beide wangen, inclusief sluitborden, met en zonder welstuk.');
