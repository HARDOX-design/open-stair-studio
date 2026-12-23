import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as IFC from 'web-ifc';
import {readProject} from '../src/project.js';
import {deriveStair,generateStairGeometry,inspectStair,stairForSystem} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';

const json=path=>JSON.parse(readFileSync(new URL(path,import.meta.url)));
const source=readProject(json('../examples/kwartslag-bordes-stairplan.oss.json'));
const sheets=json('../research/planatlas/wood/quarter-landing-stations.json');
const near=(value,target,tol,label)=>assert(Math.abs(value-target)<=tol,label+' · '+value+' / '+target);
const api=new IFC.IfcAPI();
await api.Init();

// Screen points on the original S5QL6N vector sheet, rotated to read the page.
// A and B each supply their own millimetres per PDF point. Datums are the
// dimension arrows, the lowest tread front and the outer side of the lower run.
const lowerPdf=[519.30,472.86,426.42,380.04,333.60];
const landingPdf=287.40, upperPdf=[275.88,322.08,368.52,414.96,461.34,507.78];
const scaleA=1980/(519.48-107.52), scaleB=2192/(560.46-104.28);
const sourceUpper=upperPdf.map(x=>(x-104.28)*scaleB);
const oldUpperFirst=source.stair.landingLength-source.stair.nosing;
let worstVector=0, worstRaster=0;
for(const hand of ['right','left']){
  const stair={...source.stair,turnDirection:hand,railSide:hand};
  const model={...source,stair}, geometry=generateStairGeometry(stair);
  assert.deepEqual(inspectStair(model,geometry).filter(v=>v.level==='error'),[]);
  const sign=hand==='right'?-1:1;
  const {bytes}=createIfc4WithApi(api,model,geometry);
  const id=api.OpenModel(bytes);
  try {
    const psets=api.GetLineIDsWithType(id,IFC.IFCPROPERTYSET);
    const fields=Array.from({length:psets.size()},(_,i)=>api.GetLine(id,psets.get(i)))
      .find(p=>p.Name.value==='Pset_OpenStairStudio_Design').HasProperties.map(p=>api.GetLine(id,p.value));
    const offset=fields.find(f=>f.Name.value==='QuarterDepartureOffset_mm');
    assert.equal(offset.NominalValue.name,'IFCLENGTHMEASURE');
    assert.equal(offset.NominalValue.value,-31);
  } finally {api.CloseModel(id);}
  const {data}=JSON.parse(JSON.stringify(createIfcxWithApi(api,bytes)));
  const entries=new Map(data.map(n=>[n.attributes['openaec::ifc4::element']?.Tag,n]));
  const pointCloud=tag=>entries.get(tag).attributes['usd::usdgeom::mesh'].points.map(p=>p.map(v=>v*1000));
  const design=data.find(n=>n.attributes['bsi::ifc::class']?.code==='IfcStair').attributes['openaec::ifc4::element'].propertySets.Pset_OpenStairStudio_Design;
  assert.equal(design.QuarterDepartureOffset_mm.unit,'MILLIMETRE');
  assert.equal(design.QuarterDepartureOffset_mm.value,-31);
  const [landing]=geometry.landings, deck=pointCloud(landing.id);
  const {treads}=geometry, lower=treads.slice(0,5), upper=treads.slice(5);
  const lowerEntry=Math.min(...pointCloud(lower[0].id).map(([x])=>x));
  const lowerRear=Math.max(...deck.map(([x])=>x));
  const outerWall=Math.min(...geometry.stringers.filter(b=>b.flightIndex===0)
    .flatMap(b=>pointCloud(b.id).map(([,y])=>sign*y)));
  const finishedFloor=Math.max(...pointCloud('QL-01-V2-UIT-SB').map(([,y])=>y*sign));
  near(lowerRear-lowerEntry,1980,.001,'A');
  near(finishedFloor-outerWall,2192,.5,'B at back of 9.6 mm floor riser');
  near(Math.max(...deck.map(p=>p[2])),1200,.001,'landing elevation');
  for(let i=0;i<lower.length;i++){
    const front=Math.min(...pointCloud(lower[i].id).map(p=>p[0]));
    worstVector=Math.max(worstVector,Math.abs(front-lowerEntry-(lowerPdf[0]-lowerPdf[i])*scaleA));
  }
  const landingFront=Math.min(...deck.map(p=>p[0]));
  worstVector=Math.max(worstVector,Math.abs(landingFront-lowerEntry-(lowerPdf[0]-landingPdf)*scaleA));
  for(let i=0;i<upper.length;i++){
    const pts=pointCloud(upper[i].id);
    const front=Math.min(...pts.map(([,y])=>sign*y));
    worstVector=Math.max(worstVector,Math.abs(front-outerWall-sourceUpper[i]));
    near(Math.max(...pts.map(p=>p[2])),1400+i*200,.001,'upper tread level');
  }

  // Independent LH/RH catalogue sheets use 858 mm over strings, A=1979,
  // B=2193. Only printed overall dimensions and floor-riser stock calibrate
  // the design; intermediate nosing strokes are held back for the comparison.
  const sheet=sheets.find(s=>s.hand===hand.slice(0,1)+'h');
  const lowered={...stair,width:sheet.modelWidth,landingLength:sheet.modelWidth};
  lowered.nosing=sheet.entryToRear-5*stair.going-lowered.width;
  const firstUpper=sheet.sideToFloor-6*stair.going-stair.wel-stair.riserThickness;
  lowered.quarterDepartureOffset=firstUpper+lowered.nosing-lowered.landingLength;
  const actual=generateStairGeometry(lowered);
  const sy=sheet.entryToRear/(sheet.entryNose-sheet.outerTop);
  const sx=sheet.sideToFloor/Math.abs(sheet.floorEdge-sheet.outerSide);
  for(let i=0;i<11;i++){
    const [p]=actual.treads[i].frontEdge;
    const delta=i<5 ? p.x+lowered.nosing-(sheet.entryNose-sheet.lowerNoses[i])*sy :
      sign*p.y+lowered.width/2-Math.abs(sheet.upperNoses[i-5]-sheet.outerSide)*sx;
    near(delta,0,2*Math.max(sx,sy),'catalogue nose '+(i+1));
    worstRaster=Math.max(worstRaster,Math.abs(delta));
  }
  near(Math.min(...actual.landings[0].points.map(p=>p.x))+lowered.nosing,
       (sheet.entryNose-sheet.landingNose)*sy,2*sy,'catalogue landing nose');
}
assert(worstVector<2 && Math.abs(oldUpperFirst-sourceUpper[0])>30);

// Use the sawn back of the landing and the actual first upper riser rather
// than the design station to check the butt joint on either side of zero.
for(const turnDirection of ['left','right'])for(const quarterDepartureOffset of [-31,0,25]){
  const stair={...source.stair,turnDirection,quarterDepartureOffset};
  const w=buildWorkshop(generateStairGeometry(stair),{...source,stair});
  const landing=w.landings[0], upper=w.flights[1], along=p=>p.x*upper.direction.x+p.y*upper.direction.y;
  const board=w.detailParts.find(p=>p.rearContact?.hostId===landing.id);
  const deckBack=Math.max(...landing.points.map(along)), boardFace=Math.min(...board.planPoints.map(along));
  near(boardFace,deckBack,1e-6,'butt joint at upper flight');
  near(deckBack,445+quarterDepartureOffset,1e-6,'moved sawn deck edge');
  assert.deepEqual(w.riserJoinery.issues,[]);
}

// Open stairs have no riser stock to extend the deck. Check its cut outline,
// subframe and takeoff when changing the dormant closed-riser thickness.
for(const type of ['quarter_turn','half_turn','landing'])for(const turnDirection of ['left','right']){
  const stair={...source.stair,type,turnDirection,riserBoards:'none',nosing:0,landingFrame:'perimeter'};
  const g=generateStairGeometry(stair);
  const changed=generateStairGeometry({...stair,riserThickness:40});
  assert.deepEqual(changed.landings,g.landings);
  assert.deepEqual(changed.landingFrame,g.landingFrame);
  assert.equal(changed.volume,g.volume);
  assert.equal(g.flights.length,2);
  assert.equal(g.flights[0].treadCount,5);
  assert.equal(g.flights[1].treadCount,6);
  assert.equal(g.dimensions.landingTravel,deriveStair(stair).landingTravel);
}
const bad={...source.stair,quarterDepartureOffset:-800};
assert(inspectStair({stair:bad}).some(x=>x.title==='Bovenste vlucht kruist de inkomende looplijn'));
const nonTimber=stairForSystem(source.stair,'grating');
assert.equal(nonTimber.quarterDepartureOffset,0);
const oldFile=structuredClone(source);
delete oldFile.stair.quarterDepartureOffset;
const old=readProject(oldFile);
assert.equal(old.stair.quarterDepartureOffset,0);
const laminate=readProject(json('../examples/kwartslag-gelamineerde-bordesboom.oss.json'));
for(const turnDirection of ['left','right']){
  const stair={...laminate.stair,turnDirection,quarterDepartureOffset:25};
  const g=generateStairGeometry(stair), workshop=buildWorkshop(g,{...laminate,stair});
  assert(g.stringers.filter(b=>b.lamination).length===2);
  assert.equal(g.landingConnections.length,4);
  assert(g.landingConnections.every(c=>c.contactAreaMm2>0));
  assert.deepEqual(workshop.riserJoinery.issues,[]);
}
console.log(JSON.stringify({originalFirstUpperMismatchMm:+(oldUpperFirst-sourceUpper[0]).toFixed(2),
  largestVectorNoseDifferenceMm:+worstVector.toFixed(2),largestCatalogueNoseDifferenceMm:+worstRaster.toFixed(2),
  finishedDimensionsMm:[1980,2191.6],leftRightIfcMeshes:true}));
