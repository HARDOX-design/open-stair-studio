import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as IFC from 'web-ifc';
import { createIfc4WithApi } from '../src/ifc-export-core.js';
import { createIfcxWithApi } from '../src/ifcx-export.js';
import { generateStairGeometry, starterProject } from '../src/stair.js';
import { buildWorkshop } from '../src/workshop.js';
import { readProject } from '../src/project.js';
import { riserFaceResults } from '../src/riser-face-cam.js';
import { compileRiserBoardJob } from '../src/riser-board-cam.js';
import { writeLinuxCnc } from '../src/housing-cam.js';
import { timberSheetParts, timberViews } from '../src/timber-sheet.js';

const api = new IFC.IfcAPI();
await api.Init();
const fixtures = process.argv[2];
let checked = 0;
const cases = [
  ['straight','left',25], ['quarter_turn','left',-25], ['quarter_turn','right',-25], ['quarter_turn','right',35]
];
for (const type of ['quarter_winder', 'half_winder']) {
  for (const hand of ['left', 'right']) {
    for (const nose of [-60, 0, 100]) cases.push([type, hand, nose]);
  }
}
for (const [type, turnDirection, nosing] of cases) {
  const model = structuredClone(starterProject);
  Object.assign(model.stair, {type, turnDirection, nosing, riserBoards:'closed', riserJoint:'housed', railSide:'none'});
  if (nosing === 35) Object.assign(model.stair, {timberDetail:'modern',noseProfile:'round'});
  if (type.endsWith('_winder')) {
    Object.assign(model.stair, {outerShape:nosing === 0 ? 'faceted' : 'square',
      noseProfile:nosing === 100 ? 'bevel' : 'square'});
    if (turnDirection === 'right') {
      Object.assign(model.bim,{originX:15000,originY:-3600,originZ:3200,originRotationDeg:33});
      if (nosing === 100) Object.assign(model.stair,{timberDetail:'modern',noseProfile:'round'});
    }
  }
  const raw = generateStairGeometry(model.stair);
  const workshop = buildWorkshop(raw, model);
  assert.deepEqual(workshop.riserJoinery.issues.filter(i => i.level === 'error'), [], [type,turnDirection,nosing].join('/'));
  const expected = new Map(workshop.riserJoinery.pockets.map(p => [p.id,p]));
  if (type === 'quarter_turn' && nosing === -25) {
    const sign=turnDirection === 'right' ? -1 : 1;
    const foot=raw.stringers.find(b=>b.flightIndex===1 && b.side===sign);
    const pocket=workshop.riserJoinery.pockets.find(p=>p.hostKind==='landing' && p.face==='underside');
    const footStart=Math.min(...foot.vertices.map(p=>sign*p.y));
    assert(Math.abs(Math.max(...pocket.worldContour.map(p=>sign*p.y))-footStart)<1e-7);
    assert(Math.max(...pocket.tongueWorldContour.map(p=>sign*p.y))<footStart);
  }
  assert(Array.from(expected.values()).some(p => p.hostKind === 'tread'));
  assert(Array.from(expected.values()).some(p => p.hostKind === 'stringer'));
  if (raw.landings.length) assert(Array.from(expected.values()).some(p => p.hostKind === 'landing'));
  const data = createIfc4WithApi(api, model, raw);
  const sid = api.OpenModel(data.bytes);
  const line = h => api.GetLine(sid,h.value);
  const entries = ifcType => {
    const ids = api.GetLineIDsWithType(sid, ifcType);
    return Array.from({length:ids.size()}, (_,i) => api.GetLine(sid, ids.get(i)));
  };
  const volumes = Object.fromEntries(workshop.parts.map(p => [p.id,p.volume]));
  Object.assign(volumes,Object.fromEntries(workshop.detailParts.map(p => [p.id,p.volumeM3])));
  try {
    const hosts = [...entries(IFC.IFCPLATE), ...entries(IFC.IFCMEMBER), ...entries(IFC.IFCSLAB)];
    assert(hosts.every(host => Number.isFinite(volumes[host.Tag.value])));
    const connections = entries(IFC.IFCRELCONNECTSELEMENTS);
    assert.equal(connections.length, expected.size);
    for (const connection of connections) {
      const pocket = expected.get(connection.Name.value);
      assert(pocket);
      assert.equal(line(connection.RelatingElement).Tag.value, pocket.hostId);
      assert.equal(line(connection.RelatedElement).Tag.value, pocket.riserId);
    }
    for (const host of hosts) {
      const [shape] = line(host.Representation).Representations.map(line);
      let body = line(shape.Items[0]);
      while (body.type === IFC.IFCBOOLEANRESULT) {
        assert.equal(shape.RepresentationType.value,'CSG');
        assert.equal(body.Operator.value,'DIFFERENCE');
        const cut = line(body.SecondOperand), profile = line(cut.SweptArea);
        const pocket = expected.get(profile.ProfileName.value);
        if (pocket) {
          assert.equal(host.Tag.value,pocket.hostId);
          assert(Math.abs(cut.Depth.value*1000-pocket.depth) < 1e-6);
          const position = line(cut.Position);
          const origin = line(position.Location).Coordinates.map(c => c.value*1000);
          const z = line(position.Axis).DirectionRatios.map(c => c.value);
          const x = line(position.RefDirection).DirectionRatios.map(c => c.value);
          const y = z.map((_,i) => z[(i+1)%3]*x[(i+2)%3]-z[(i+2)%3]*x[(i+1)%3]);
          assert(Math.hypot(z[0]-pocket.inward.x,z[1]-pocket.inward.y,z[2]-pocket.inward.z)<1e-6);
          const points = line(profile.OuterCurve).Points.slice(0,-1).map(h => line(h).Coordinates.map(c => 1000*c.value));
          assert.equal(points.length,pocket.worldContour.length);
          for (const [i,[u,v]] of points.entries()) {
            const p = pocket.worldContour[i];
            assert(Math.hypot(...origin.map((o,j) => o+x[j]*u+y[j]*v-[p.x,p.y,p.z][j])) < 1e-5, pocket.id);
          }
          expected.delete(pocket.id);
          checked++;
        }
        body = line(body.FirstOperand);
      }
    }
    assert.deepEqual([...expected.keys()],[]);
    if (fixtures) {
      const path = join(fixtures,`${type}-${turnDirection}-${nosing}`);
      const tongueVolumes = {};
      for (const pocket of workshop.riserJoinery.pockets) {
        // Signed area projected onto the mouth normal, independent of the
        // riser mesh. The mating lip ends short of the pocket floor.
        const {inward:n, tongueWorldContour:loop} = pocket;
        const twiceArea = loop.reduce((sum,a,i) => {
          const b=loop[(i+1)%loop.length];
          return sum+n.x*(a.y*b.z-a.z*b.y)+n.y*(a.z*b.x-a.x*b.z)+n.z*(a.x*b.y-a.y*b.x);
        },0);
        tongueVolumes[pocket.id] = Math.abs(twiceArea)*pocket.tongueDepth/2e9;
      }
      writeFileSync(path+'.ifc',data.bytes);
      writeFileSync(path+'.json',JSON.stringify({volumes,tongueVolumes}));
    }
  } finally {api.CloseModel(sid);}
}
console.log(`IFC4: ${checked} stootbordgroeven in ${cases.length} trappen herlezen op merk, koppeling, freesrichting, contour en diepte.`);

for (const [type,hand,nosing,input] of [
  ['quarter_turn','left',-25,'raw'], ['quarter_turn','right',35,'workshop'],
  ['half_turn','right',-25,'raw'], ['half_winder','left',25,'workshop']
]) {
  const model=structuredClone(starterProject);
  Object.assign(model.stair,{type,turnDirection:hand,nosing,wel:30,riserBoards:'closed',riserJoint:'rear-fixed',railSide:'none'});
  const raw=generateStairGeometry(model.stair), work=buildWorkshop(raw,model);
  const sheetById=new Map(timberSheetParts(work,work.detailParts).map(row=>[row.id,row]));
  assert.deepEqual(work.riserJoinery.issues,[]);
  const boards=work.detailParts.filter(p=>p.role==='riser');
  const expectedRear=new Map(boards.filter(b=>b.rearContact).map(b=>[b.id,b.rearContact.hostId]));
  assert.equal(expectedRear.size,boards.length-1);
  assert.equal(boards[0].rearContact,undefined);
  const floorBoard=boards.at(-1);
  assert(!floorBoard.joineryFeatures?.some(f=>f.face==='underside'));
  assert(!compileRiserBoardJob(floorBoard).setups.some(s=>['voet','bovenkant'].includes(s.id)));
  for (const host of work.parts.filter(p=>p.kind==='tread'||p.kind==='landing')) {
    const [cut,...extra]=riserFaceResults(host,model,work.riserJoinery.issues);
    assert.deepEqual(extra,[]);
    assert(cut?.job,cut?.problem??host.id);
    assert.equal(cut.setup.face,'underside');
    assert.match(writeLinuxCnc(cut.job),/UNDERSIDE UP/);
  }
  const {bytes}=createIfc4WithApi(api,model,input==='raw'?raw:work);
  // IFCX reads the exported IFC4 relations and evaluates its boolean solids.
  const layer=createIfcxWithApi(api,bytes);
  const source=n=>n.attributes['openaec::ifc4::element'] ?? {};
  const byPath=new Map(layer.data.map(n=>[n.path,source(n)]));
  const byTag=new Map([...byPath.values()].map(p=>[p.Tag,p]));
  const found=new Map();
  for (const host of byTag.values()) for(const link of host.connections??[]) {
    if (link.name.endsWith('__rear-contact')) found.set(byPath.get(link.target).Tag,host.Tag);
    assert(!link.name.endsWith('__top'),'Onderste plank moet met de achterrand aansluiten');
  }
  assert.deepEqual(found,expectedRear);
  for (const board of boards.filter(b=>b.rearContact)) {
    const {hostId,overlapMm}=board.rearContact;
    const pset=byTag.get(board.id).propertySets.OSS_Stootbordaansluiting;
    assert.equal(pset.OnderdeelAchterrand.value,hostId);
    assert.equal(pset.Contacthoogte_mm.value,overlapMm);
    assert.equal(pset.Contacthoogte_mm.unit,'MILLIMETRE');
    const section=timberViews(sheetById.get(board.id)).at(-1);
    assert(section.note.includes(hostId));
    assert.deepEqual(section.paths.at(-1).points,[{x:0,y:0},{x:0,y:overlapMm}]);
    assert.equal(section.paths.filter(p=>p.mode==='support').length,board===floorBoard?1:2,board.id);
    assert(section.paths.every(p=>p.points.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y))));
  }
  for(const landing of raw.landings) {
    const from=boards.find(b=>b.joineryFeatures?.some(f=>f.face==='underside'&&f.hostId===landing.id));
    const to=boards.find(b=>b.rearContact?.hostId===landing.id);
    assert(from && to && from!==to);
    assert.equal(byTag.get(landing.id).connections.filter(c=>byPath.get(c.target).Tag===from.id).length,1);
  }
}
console.log('Achteraansluitingen gecontroleerd in doorsneden, CNC, IFC4 en IFCX voor vier trappen.');

const wattjes = JSON.parse(readFileSync(new URL('../examples/kwartslag-bordes-1350-wattjes.oss.json', import.meta.url)));
for (const [type, hand, prepared, floorNosing=false] of [
  ['quarter_turn','left',false], ['quarter_turn','right',true],
  ['straight','left',false], ['quarter_turn','right',false,true]
]) {
  const project = readProject({...wattjes, stair:{...wattjes.stair, type, turnDirection:hand, floorNosing}});
  const raw = generateStairGeometry(project.stair);
  const {bytes} = createIfc4WithApi(api, project, prepared ? buildWorkshop(raw,project) : raw);
  const data = createIfcxWithApi(api,bytes).data;
  const products = data.flatMap(node=>node.attributes['openaec::ifc4::element'] ?? []);
  const design = products.find(p=>p.Tag==='HT-01').propertySets.Pset_OpenStairStudio_Design;
  assert.equal(design.RiserStringerHousingDepth_mm.value,12);
  assert.equal(design.RiserStringerHousingClearance_mm.value,0.4);
  assert.equal(design.RiserGrooveDepth_mm,undefined);
  const boards = products.filter(p=>p.propertySets?.OSS_Stootbordcontour);
  assert.equal(boards.length,18);
  // The final board sits past the floor-flush ends of both stringers.
  assert.equal(design.RiserPocketCount.value,2*(floorNosing ? boards.length : boards.length-1));
  for (const board of boards) {
    const form = board.propertySets.OSS_Stootbordcontour;
    assert.equal(form.Groefdrager,undefined);
    if (!floorNosing && board===boards.at(-1)) {
      assert.equal(form.Wanghuis1,undefined);
      continue;
    }
    for (const i of [1,2]) {
      const host = products.find(p=>p.Tag===form['Wang'+i].value);
      assert.equal(form['Wanghuis'+i+'Diepte_mm'].unit,'MILLIMETRE');
      assert(Math.abs(form['Kop'+i+'Insteek_mm'].value-11.8)<1e-5);
      assert(host.connections.some(c=>c.name===form['Wanghuis'+i].value));
    }
  }
  if(type==='quarter_turn') {
    const board = boards.find(p=>p.Tag==='HT-01-TD-08-SB');
    assert.equal(board.propertySets.OSS_Stootbordcontour.Zaaghoogte_mm.value,178);
    assert.equal(board.propertySets.OSS_Stootbordaansluiting.Contacthoogte_mm.value,65);
    const upper = products.find(p=>p.Tag==='HT-01-TD-08');
    assert(upper.connections.some(c=>c.name===upper.Tag+'__'+board.Tag+'__butt-contact'));
  }
}
console.log('Wattjes-wanghuizen en stuikend bovencontact herlezen uit de IFC-uitvoer.');
