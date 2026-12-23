import assert from 'node:assert/strict';
import * as IFC from 'web-ifc';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {generateStairGeometry, starterProject} from '../src/stair.js';

// Wattjes, vol. VIII, printed pp. 38–42, figs. 67–69. The original source
// scans and the interpretation of the dimension arrows are in the report.
const cases = [
  {place:'Ede', height:3370, counts:[11,7], going:215, entryDeck:990, laneGap:28,
    lowerRun:2150, lowerRise:3370/18, upperRise:3370/18, writtenRise:187},
  {place:'Hilversum', height:3200, counts:[12,5], going:200, entryDeck:1005, laneGap:0,
    deckHeight:2260, returnOffset:-930, lowerRun:2200, upperRun:800, upperToWall:1935,
    lowerRise:2260/12, upperRise:940/5}
];
const api = new IFC.IfcAPI();
await api.Init();
const close = (name, value, expected) =>
  assert(Math.abs(value-expected)<0.005, `${name}: ${value} mm, verwacht ${expected} mm`);
const extreme = (points, axis, high) =>
  (high ? Math.max : Math.min)(...points.map(p=>p[axis]));

for (const c of cases) for (const hand of ['left','right']) {
  const project = structuredClone(starterProject);
  const [lowerCount,upperCount] = c.counts;
  Object.assign(project.stair, {type:'half_turn', turnDirection:hand, floorHeight:c.height,
    landingRiser:lowerCount, risers:lowerCount+upperCount, going:c.going, landingLength:c.entryDeck,
    landingElevationMm:c.deckHeight ?? 0, returnFlightOffset:c.returnOffset ?? 0, laneGap:c.laneGap,
    nosing:0, wel:0, floorNosing:true, riserBoards:'closed', riserJoint:'butt'});
  const geometry = generateStairGeometry(project.stair, {projectIsometric:false});
  const {bytes} = createIfc4WithApi(api, project, geometry);
  const id = api.OpenModel(bytes);
  try {
    const ids = api.GetLineIDsWithType(id, IFC.IFCSTAIRFLIGHT);
    assert.equal(ids.size(), 2);
    const flights = Array.from({length:2}, (_,n)=>api.GetLine(id,ids.get(n))).sort((a,b)=>a.Tag.value.localeCompare(b.Tag.value));
    assert.deepEqual(flights.map(f=>f.NumberOfRisers.value),c.counts);
    close('IFC4 optrede onder',flights[0].RiserHeight.value*1000,c.lowerRise);
    close('IFC4 optrede boven',flights[1].RiserHeight.value*1000,c.upperRise);
  } finally { api.CloseModel(id); }
  const layer = JSON.parse(JSON.stringify(createIfcxWithApi(api, bytes)));
  const meshes = new Map(layer.data.filter(n=>n.attributes['usd::usdgeom::mesh']).map(n=>[
    n.attributes['openaec::ifc4::element']?.Tag,n.attributes['usd::usdgeom::mesh'].points.map(([x,y,z])=>
      [x*1000,(hand==='right'?-1:1)*y*1000,z*1000])
  ]));
  const mark = project.stair.mark;
  const deck = meshes.get(mark+'-LB-01'), cap = meshes.get(mark+'-UIT-WS');
  const deckTop = extreme(deck,2,true), wallX = extreme(deck,0,true);
  const entryX = extreme(deck.filter(p=>p[1]<0),0,false);
  const tread = n => meshes.get(mark+'-TD-'+String(n).padStart(2,'0'));
  const firstUpperX = extreme(tread(lowerCount),0,true);
  const floorX = extreme(cap,0,true);
  close('Peil bordes',deckTop,lowerCount*c.lowerRise);
  close('Peil verdiepingsvloer',extreme(cap,2,true),c.height);
  close('Eerste neus tot bordes',entryX-extreme(tread(1),0,false),c.lowerRun);
  close('Bordesvoorkant ondervlucht tot wandlijn',wallX-entryX,c.entryDeck);
  for (let n=1;n<lowerCount;n++) {
    close('Optrede onder TD'+n,extreme(tread(n),2,true),n*c.lowerRise);
    close('Aantrede onder TD'+n,entryX-extreme(tread(n),0,false),(lowerCount-n)*c.going);
  }
  for (let i=0;i<upperCount-1;i++) {
    const mesh=tread(lowerCount+i);
    close('Optrede boven TD'+(lowerCount+i),extreme(mesh,2,true),deckTop+(i+1)*c.upperRise);
    close('Aantrede boven TD'+(lowerCount+i),firstUpperX-extreme(mesh,0,true),i*c.going);
  }
  if (c.upperRun!=null) {
    close('Eerste boventrede tot verdiepingsvloer',firstUpperX-floorX,c.upperRun);
    close('Eerste boventrede tot wandlijn',wallX-firstUpperX,c.upperToWall);
  }
  const side = hand==='left' ? 'L' : 'R';
  const lowerBeam = meshes.get(mark+'-WG1-'+side), upperBeam = meshes.get(mark+'-WG2-'+side);
  close('Ruimte tussen de binnenbomen',extreme(upperBeam,1,false)-extreme(lowerBeam,1,true),c.laneGap);
  if (c.writtenRise!=null) assert.equal(Math.round(extreme(tread(1),2,true)),c.writtenRise);
  console.log(`Wattjes ${c.place} ${hand}: onderloop ${c.lowerRun} mm, bordes ${deckTop.toFixed(3)} mm, ${lowerCount} + ${upperCount} optredes in IFC4 en gemeten aan IFCX-geometrie.`);
}
