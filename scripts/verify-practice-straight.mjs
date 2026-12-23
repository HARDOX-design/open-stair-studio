import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as IFC from 'web-ifc';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildStairDetails} from '../src/stair-details.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {timberSheetParts} from '../src/timber-sheet.js';
import {addTimberTakeoff} from '../src/timber-takeoff.js';
import {supportsFloorNosing} from '../src/timber-riser.js';

const json=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
const source=json('../research/planatlas/wood/praktijkplattegronden.json');
const api=new IFC.IfcAPI();
await api.Init();
const maxError=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
for(const closed of [true,false]) {
  const model=readProject(json('../examples/'+(closed?'':'open-')+'steektrap-welstuk-de-vries.oss.json'));
  const expected=source.find(s=>s.bestand.toLowerCase().startsWith('steektrap-'+(closed?'dicht':'open')));
  const geometry=generateStairGeometry(model.stair);
  const details=buildStairDetails(model.stair,geometry);
  assert.equal(details.filter(p=>p.role==='riser').length,closed?16:1);
  const cap=details.find(p=>p.role==='floorNosing');
  assert.deepEqual([cap.stockLengthMm,cap.stockWidthMm,cap.stockThicknessMm],[804,58,38]);
  assert(timberSheetParts(geometry,details).some(p=>p.id===cap.id));
  assert(addTimberTakeoff(geometry,model.stair,details).parts.some(p=>p.id===cap.id));
  const {bytes}=createIfc4WithApi(api,model,geometry);
  const meshes=createIfcxWithApi(api,bytes).data.map(n=>n.attributes['usd::usdgeom::mesh'])
    .filter(Boolean).map(m=>m.points.map(p=>p.map(v=>1000*v)));
  assert.equal(meshes.length,expected.onderdelen.length);
  const remaining=meshes.map(points=>({points,box:[
    ...[0,1,2].map(a=>Math.min(...points.map(p=>p[a]))),
    ...[0,1,2].map(a=>Math.max(...points.map(p=>p[a])))
  ]}));
  for(const part of expected.onderdelen) {
    const box=[...part.min,...part.max];
    const match=remaining.findIndex(row=>maxError(box,row.box)<.02);
    assert(match>=0,'Geen overeenkomstig IFC-onderdeel voor '+JSON.stringify(box));
    const [{points}]=remaining.splice(match,1);
    if(part.wangprofiel) {
      const section=points.map(([x,,z])=>[x,z]);
      for(const corner of part.wangprofiel) assert(section.some(p=>maxError(p,corner)<.02),'Bronhoek ontbreekt');
      for(const corner of section) assert(part.wangprofiel.some(p=>maxError(p,corner)<.02),'Extra hoek in boomprofiel');
    }
  }
}
console.log('De Vries steektrap: 34 dichte en 19 open onderdelen teruggelezen uit IFC4/IFCX, alle omhullenden en beide boomprofielen binnen 0,02 mm.');

// The source is a straight flight. These checks transfer its measured floor
// joint to the final flight of a landing stair without using a source claim
// for the landing itself. Coordinates below run uphill, across, then upwards.
const base=readProject(json('../examples/steektrap-welstuk-de-vries.oss.json'));
function flightBox(node,flight){
  const local=node.attributes['usd::usdgeom::mesh'].points.map(([x,y,z])=>{
    const dx=x*1000-flight.origin.x,dy=y*1000-flight.origin.y,{direction:d}=flight;
    return [dx*d.x+dy*d.y,-dx*d.y+dy*d.x,z*1000];
  });
  return [0,1,2].flatMap(i=>[Math.min(...local.map(p=>p[i])),Math.max(...local.map(p=>p[i]))]);
}
const close=(actual,expected,part)=>assert(maxError(actual,expected)<.01,
  `${part}: ${JSON.stringify(actual)} / ${JSON.stringify(expected)}`);
let checked=0;
for(const type of ['straight','landing','quarter_turn','half_turn']){
  for(const turnDirection of ['left','right'])for(const nosing of [-27,39]){
    for(const [riserBoards,riserJoint] of [['none','rear-butt'],['closed','rear-butt'],['closed','butt']]){
      const stair={...base.stair,type,turnDirection,nosing,riserBoards,riserJoint,
        landingRiser:6,returnFlightOffset:42,quarterDepartureOffset:-31,wel:36,riserThickness:16};
      const geometry=generateStairGeometry(stair),last=geometry.treads.at(-1),flight=geometry.flights.at(-1);
      const {bytes}=createIfc4WithApi(api,{...base,stair},geometry);
      const {data}=createIfcxWithApi(api,bytes);
      const byTag=new Map(data.map(node=>[node.attributes['openaec::ifc4::element']?.Tag,node]));
      const cap=byTag.get(stair.mark+'-UIT-WS'),board=byTag.get(`${stair.mark}-V${flight.index+1}-UIT-SB`);
      const tread=byTag.get(last.id),flightNode=byTag.get(`${stair.mark}-V${flight.index+1}`);
      const context=`${type} ${turnDirection} ${nosing} ${riserBoards} ${riserJoint}`;
      assert(cap && board && tread,context);
      assert(Object.values(flightNode.children).includes(cap.path) && Object.values(flightNode.children).includes(board.path),context);
      assert(tread.attributes['openaec::ifc4::element'].connections.some(c=>c.target===board.path),context);
      assert(board.attributes['openaec::ifc4::element'].connections.some(c=>c.target===cap.path),context);
      const u=flight.treadCount*stair.going-nosing,half=stair.width/2-stair.stringerThickness;
      const floor=stair.floorHeight,underCap=floor-stair.treadThickness;
      const rise=stair.floorHeight/stair.risers,frontBoard=u+stair.wel,rear=frontBoard+stair.riserThickness;
      close(flightBox(tread,flight),[u-stair.going,frontBoard,-half,half,underCap-rise,floor-rise],context+' trede');
      close(flightBox(board,flight),[frontBoard,rear,-half,half,underCap-rise,underCap],context+' sluitbord');
      close(flightBox(cap,flight),[u,rear,-half,half,underCap,floor],context+' welstuk');
      for(const side of ['L','R']){
        const limits=flightBox(byTag.get(`${stair.mark}-WG${flight.index+1}-${side}`),flight);
        close([limits[1],limits[side==='L'?2:3],limits[5]],[rear,side==='L'?half:-half,floor],context+' wang '+side);
      }
      checked++;
    }
  }
}

// A cap between closed cheeks does not span or finish a sawtooth carriage.
for(const [stringerLeft,stringerRight] of [['cut','housed'],['housed','cut'],['cut','cut']]){
  const stair={...base.stair,stringerLeft,stringerRight},geometry=generateStairGeometry(stair);
  assert.equal(supportsFloorNosing(stair),false);
  const ordinary={...stair,floorNosing:false},without=generateStairGeometry(ordinary);
  assert.deepEqual(geometry.stringers,without.stringers);
  assert.deepEqual(buildStairDetails(stair,geometry),buildStairDetails(ordinary,without));
}
console.log(`${checked} verplaatste vloeraansluitingen in IFC4/IFCX: trede, sluitbord, welstuk, wangkoppen en onderlinge verbindingen gecontroleerd.`);
