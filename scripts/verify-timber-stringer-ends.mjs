import assert from 'node:assert/strict';
import * as IFC from 'web-ifc';
import { generateStairGeometry, starterProject, inspectStair } from '../src/stair.js';
import { devriesTwoQuarterSettings } from '../src/two-quarter-settings.js';
import { buildWorkshop } from '../src/workshop.js';
import { pointOnHousingFrame } from '../src/housings.js';
import { compileHousingJob, writeHousingDxf, writeLinuxCnc } from '../src/housing-cam.js';
import { createIfc4WithApi } from '../src/ifc-export-core.js';
import { createIfcxWithApi } from '../src/ifcx-export.js';
import { readFileSync } from 'node:fs';
import { registerRustCore } from '../src/stair-core-register.js';
import { finishTimberStringer } from '../src/timber-stringer-ends.js';

function near(a,b,what,accuracy=1e-5) {assert(Math.abs(a-b)<accuracy,what+' ('+a+' / '+b+')');}
function closed(beam) {
  const edges=new Map();
  for(const face of beam.faces) for(const [i,a] of face.entries()) {
    const b=face[(i+1)%face.length], edge=a+'/'+b;
    assert.notEqual(a,b,beam.id+' zero-length edge');
    assert(!edges.has(edge),beam.id+' duplicate half-edge '+edge);
    edges.set(edge,b+'/'+a);
  }
  for(const edge of edges.values()) assert(edges.has(edge),beam.id+' open surface '+edge);
  assert(beam.volume>0 && beam.blankVolume>=beam.volume-1e-10,beam.id);
}

// Evaluate the legacy blanks in isolation first, so that a change in a
// preceding winder or stringer operation cannot hide a finishing regression.
const parity=[];
for(const type of ['straight','quarter_turn','quarter_winder','half_winder','two_quarter_winder']) {
  for(const turnDirection of ['left','right']) {
    const stair={...starterProject.stair,type,turnDirection,landingElevationMm:1350,
      stringerFootExtension:0,stringerTopFinish:'plumb'};
    for(const beam of generateStairGeometry(stair).stringers.filter(b=>b.endTreatment)) {
      const {foot,head}=beam.endTreatment;
      const options={foot:!!foot,head:!!head};
      const settings={...stair,stringerFootExtension:40,stringerTopFinish:'floor-flush'};
      parity.push({beam,settings,options,expected:finishTimberStringer(beam,settings,options)});
    }
  }
}
await registerRustCore(readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url)));
for(const {beam,settings,options,expected} of parity) {
  const actual=finishTimberStringer(beam,settings,options);
  assert.deepEqual(actual.faces,expected.faces,beam.id+' indexed cut faces');
  assert.deepEqual(actual.housingOutline,expected.housingOutline,beam.id+' cheek contour');
  assert.equal(actual.vertices.length,expected.vertices.length);
  for(const [i,p] of actual.vertices.entries()) {
    for(const k of ['x','y','z']) near(p[k],expected.vertices[i][k],beam.id+' vertex '+i);
  }
  for(const k of ['volume','blankVolume','length','width']) near(actual[k],expected[k],beam.id+' '+k);
}
const api = new IFC.IfcAPI();
await api.Init();
let cheeks=0,exchanges=0;
for(const type of ['straight','quarter_turn','quarter_winder','half_winder','two_quarter_winder','compact']) {
  for(const turnDirection of ['left','right']) {
    for(const nose of [-15,25]) {
      const model=structuredClone(starterProject);
      model.joinery.type='full-contour';
      Object.assign(model.stair,type==='compact'?devriesTwoQuarterSettings:{type}, {
        turnDirection,nosing:nose,wel:45,riserJoint:'full-contour',riserBoards:'closed',stringerUpstand:30,
        stringerFootExtension:40,stringerTopFinish:'floor-flush'
      });
      const stair=model.stair, geo=generateStairGeometry(stair);
      const before=generateStairGeometry({...stair,stringerFootExtension:0,stringerTopFinish:'plumb'});
      assert.deepEqual(inspectStair(model,geo).filter(i=>i.reference==='Geometrische invoer'&&i.level==='error'),[]);
      const workshop=buildWorkshop(geo,model);
      assert.deepEqual(workshop.housings.issues.filter(i=>i.level==='error'),[]);
      const heads=geo.stringers.filter(b=>b.endTreatment?.head);
      const feet=geo.stringers.filter(b=>b.endTreatment?.foot);
      assert.equal(heads.length,2,type+' heads'); assert.equal(feet.length,2,type+' feet');
      for(const beam of new Set([...feet,...heads])) {
        closed(beam);
        const nominal=before.stringers.find(b=>b.id===beam.id),job=workshop.housings.beams.find(b=>b.id===beam.id);
        const inside=job.outline.map(q=>pointOnHousingFrame(job.frame,q));
        assert.equal(inside.length,beam.housingOutline.length);
        for(const i of beam.housingOutline)
          assert(inside.some(p=>Math.hypot(p.x-beam.vertices[i].x,p.y-beam.vertices[i].y,p.z-beam.vertices[i].z)<1e-5));
        if(beam.endTreatment.foot) {
          const a=beam.vertices[0], old=nominal.vertices[0],requested=type==='compact'?0:40;
          near(Math.hypot(a.x-old.x,a.y-old.y),requested,beam.id+' physical extension');
          assert(beam.endTreatment.foot.bearingLengthMm>0);
          assert(beam.meshFaces.some(face=>face.every(p=>p.z===0)));
          near(beam.endTreatment.foot.frontHeightMm,a.z,'foot plumb height');
        }
        if(beam.endTreatment.head) {
          near(Math.max(...beam.vertices.map(p=>p.z)),stair.floorHeight,'finished floor');
          assert(beam.endTreatment.head.flatLengthMm>0);
          assert(beam.meshFaces.some(face=>face.every(p=>Math.abs(p.z-stair.floorHeight)<1e-6)));
          near(beam.vertices[1].x,nominal.vertices[1].x,'fixed trimmer X');
          near(beam.vertices[1].y,nominal.vertices[1].y,'fixed trimmer Y');
        }
        cheeks++;
      }
      // Read the exchanged physical mesh back from IFC4 and IFCX, separate
      // from the workshop outline used for the housing setup.
      if(nose===25 && ['straight','quarter_turn','half_winder'].includes(type)) {
        const shape=createIfcxWithApi(api,createIfc4WithApi(api,model,workshop).bytes);
        for(const beam of new Set([...feet,...heads])) {
          const node=shape.data.find(n=>n.attributes['openaec::ifc4::element']?.Tag===beam.id);
          const vertices=node.attributes['usd::usdgeom::mesh'].points;
          for(const [axis,coord] of [[0,'x'],[1,'y'],[2,'z']]) {
            const values=vertices.map(p=>1000*p[axis]),reference=beam.vertices.map(p=>p[coord]);
            near(Math.max(...values),Math.max(...reference),'IFC max '+beam.id,.005);
            near(Math.min(...values),Math.min(...reference),'IFC min '+beam.id,.005);
          }
        }
        const setup=workshop.housings.beams.find(b=>b.id===feet[0].id);
        const job=compileHousingJob(setup,{cornerMode:'dogbone'});
        assert(writeHousingDxf(setup).includes('OSS-FACE'));
        assert(writeLinuxCnc(job).endsWith('M2\n'));
        exchanges++;
      }
    }
  }
}
const invalid=structuredClone(starterProject);
Object.assign(invalid.stair,{floorHeight:3600,risers:10,going:100,stringerFootExtension:160,stringerUpstand:0});
assert(inspectStair(invalid).some(i=>i.title==='Boombeëindiging past niet'));
// On this shallow mitred timber, the extension creates a new sole where the
// underside's two triangular faces cross the floor very close to one corner.
const shallow={...starterProject.stair,type:'quarter_winder',stringerDepth:150,floorHeight:3240,
  stringerFootExtension:40,stringerUpstand:0};
const narrowFoot=generateStairGeometry(shallow).stringers.find(b=>b.endTreatment?.foot && b.side===1);
closed(narrowFoot);
assert(narrowFoot.endTreatment.foot.bearingLengthMm>0 && narrowFoot.endTreatment.foot.bearingLengthMm<2);
console.log(cheeks+' houten boomeinden nagemeten, inclusief vaste buitenmaat, gesloten zaagcontour en '+exchanges+' herlezen IFC4/IFCX- en CNC-opstellingen.');
