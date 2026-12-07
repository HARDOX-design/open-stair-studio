import {elevationPoints,modelSchedule,scheduleMembers} from './model-assembly.js';
import { ruleProfiles } from './bbl-profiles.js';
import { geometryErrors } from './stair-validity.js';
import { emptyWell } from './stairwell.js';
import { buildStairDetails, detailDefaults } from './stair-details.js';
import { timberDefaults } from './timber-settings.js';
import { newelDefaults, twoQuarterDefaults } from './two-quarter-settings.js';
import { housedRisers, legacyFrontLip, rearFixedRisers, riserPlaneOffset, supportsFloorNosing } from './timber-riser.js';
import { buildStairViews } from './stair-views.js';
import { buildLandingFrame } from './landing-frame.js';
import { rearFixedLandingPoints, unsupportedLandingCheeks } from './landing-plate.js';
import { quarterCheekClashes, trimLandingForStringers, usesLandingTrimmer } from './landing-stringers.js';
import { finishTimberStringer, stringerEndIssues } from './timber-stringer-ends.js';
import { laminatedBeam, unsupportedLaminationPart, usesLaminatedSide } from './laminated-stringer.js';
import { makeCutStringer } from './cut-stringer.js';
import { defaultCam } from './housing-cam.js';
import { defaultRiserCam, defaultRiserDetailCam } from './riser-board-settings.js';
import { defaultTreadCam } from './tread-cam.js';
import { defaultEngineering } from './engineering.js';
import { defaultHousingSettings } from './housings.js';
import { deriveWinder, generateWinderGeometry, isWinder } from './winder.js';
import {singleQuarterDefaults} from './single-quarter-settings.js';
import {isAaQuarter} from './aa-quarter-settings.js';

export const stairFamilies = [
  { id: 'straight', label: 'Steektrap', icon: '↗', flights: 1 },
  { id: 'quarter_turn', label: 'Kwartslag met bordes', icon: '↱', flights: 2 },
  { id: 'landing', label: 'Bordestrap', icon: '⌞', flights: 2 },
  { id: 'half_turn', label: 'Halfslag met bordes', icon: '↶', flights: 2 },
  { id: 'quarter_winder', label: 'Kwartslag met verdreven treden', icon: '◴', flights: 1, winder: true },
  { id: 'half_winder', label: 'Halfslag met verdreven treden', icon: '◑', flights: 1, winder: true },
  { id: 'two_quarter_winder', label: 'Tweekwartstrap met recht tussenstuk', icon: '↶', flights: 1, winder: true }
];

export { ruleProfiles } from './bbl-profiles.js';

export const starterProject = {
  schema: 'https://openaec.foundation/schemas/open-stair-studio/project-0.13.json',
  app: 'Open Stair Studio',
  version: '2026.50.1',
  stairEnabled: true,
  stairwell: structuredClone(emptyWell),
  treadCam: { ...defaultTreadCam },
  riserCam: { ...defaultRiserCam },
  riserDetailCam: { ...defaultRiserDetailCam },
  engineering: { ...defaultEngineering },
  joinery: { type: 'housed', ...defaultHousingSettings },
  cam: { ...defaultCam },
  project: { name: 'Woonhuis De Linde', number: 'OSS-2026-001', revision: 'A', client: '', location: '' },
  bim: { modelId: '4d34c660-42d9-4dbe-b053-47fdd9597f77', originX: 0, originY: 0, originZ: 0, originRotationDeg: 0, originAgreed: false },
  regulatory: { profile: 'NL_NEW_HOME', construction: 'new', occupancy: 'residential', egressOnly: false, headroom: null },
  building: { openingWidth: 1200, openingLength: 4600, upperLandingWidth: 900, upperLandingDepth: 900 },
  estimate: { timberPricePerM3: 2400, laborHours: 14, laborRate: 62, wasteFactor: 1.18, overheadPercent: 12, marginPercent: 20, treadStock: 'board', fastenerUnitPrice: 0 },
  stair: {
    ...detailDefaults,
    ...timberDefaults,
    ...twoQuarterDefaults,
    ...singleQuarterDefaults,
    ...newelDefaults,
    riserJoint: 'butt', riserGrooveDepth: 8,
    mark: 'TR-01', name: 'Hoofdtrap', type: 'straight', material: 'Eiken · massief',
    materialName:'', materialFeature:'', materialApplication:'', nlsfbCode:'', nlsfbLandingCode:'', nlsfbRailingCode:'',
    floorHeight: 2880, width: 900, going: 250, risers: 18, nosing: 25, cltWel: 0,
    landingLength: 1000, landingRiser: 0, landingElevationMm: 0, landingThickness: 40,
    landingFrame: 'none', landingFrameWidth: 70, landingFrameDepth: 160,
    landingScrewsPerJoint: 2, landingScrewDiameter: 8, landingScrewLength: 120, landingScrewShearRd: 0,
    landingTimberE: 0, landingTimberFmRd: 0, landingDeflectionRatio: 300,
    laneGap: 100, returnFlightOffset: 0, quarterDepartureOffset: 0, treadThickness: 40,
    windersPerQuarter: 4, turnDirection: 'left', entrySteps: -1, middleSteps: 5, outerShape: 'square',
    stringerDepth: 280, stringerThickness: 50, stringerUpstand: 0,
    stringerLeft: 'housed', stringerRight: 'housed', stringerOverhang: 20,
    stringer: 'Prismatische boom · concept', finish: 'Natuur geolied'
  },
  status: 'concept', units: 'mm'
};

const clampInt = (value, min, max) => Math.max(min, Math.min(max, Math.round(Number(value) || min)));
const familyFor = type => stairFamilies.find(family => family.id === type) ?? stairFamilies[0];
const profileFor = id => ruleProfiles.find(profile => profile.id === id) ?? ruleProfiles.at(-1);
const splitCounts = (total, count) => {
  const base = Math.floor(total / count);
  const remainder = total % count;
  return Array.from({ length: count }, (_, i) => base + (i < remainder ? 1 : 0));
};
let rustDeriveStair = null;
let rustCalculateEstimate = null;
let rustStraightTreads = null;
let rustStandardLandings = null;
let rustClosedStringer = null;

// The browser and Tauri WebView share the same Rust/WASM dimension kernel.
// The JavaScript calculation remains available to Node-based legacy checks.
export function registerStairCore(derive) {
  rustDeriveStair = derive;
}
export function registerEstimateCore(calculate) {
  rustCalculateEstimate = calculate;
}
export function registerStraightTreadCore(generate) {
  rustStraightTreads = generate;
}
export function registerStandardLandingCore(generate) {
  rustStandardLandings = generate;
}
export function registerClosedStringerCore(generate) {
  rustClosedStringer = generate;
}
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const scale = (a, amount) => ({ x: a.x * amount, y: a.y * amount });
const rectPoints = (minX, minY, maxX, maxY) => [
  { x: minX, y: minY }, { x: maxX, y: minY },
  { x: maxX, y: maxY }, { x: minX, y: maxY }
];
const pointString = points => points.map(point => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');

function makeFlights(stair, risers, height) {
  const family = familyFor(stair.type);
  const counts = splitCounts(risers, family.flights);
  const target = Number(stair.landingElevationMm);
  const fixedElevation = family.flights === 2 && risers >= 4 && target > 0 && target < height;
  const selected = Number(stair.landingRiser);
  if (family.flights === 2 && risers >= 4) {
    if (Number.isInteger(selected) && selected >= 2 && selected <= risers - 2) counts[0] = selected;
    else if (fixedElevation) counts[0] = clampInt(risers * target / height, 2, risers - 2);
    counts[1] = risers - counts[0];
  }
  const nominalRise = height / risers;
  const landingElevation = fixedElevation ? target : counts[0] * nominalRise;
  const width = Number(stair.width) || 0;
  const going = Number(stair.going) || 0;
  const landing = Math.max(width, Number(stair.landingLength) || width);
  const gap = Math.max(0, Number(stair.laneGap) || 0);
  const turnX = Math.max(0, counts[0] - 1) * going;
  const flight = (index, firstRiser, count, origin, direction) => {
    const baseElevation = index === 0 ? 0 : landingElevation;
    const topElevation = index === family.flights - 1 ? height : landingElevation;
    const rise = fixedElevation ? (topElevation - baseElevation) / count : nominalRise;
    return { index, label: `Vlucht ${index + 1}`, firstRiser, risers: count,
      treadCount: count - 1, origin, direction, baseElevation, topElevation, rise };
  };
  if (family.flights === 1) return [flight(0, 0, counts[0], { x: 0, y: 0 }, { x: 1, y: 0 })];
  const mirror=stair.turnDirection==='right' ? -1 : 1;
  if (stair.type === 'quarter_turn') return [
    flight(0, 0, counts[0], { x: 0, y: 0 }, { x: 1, y: 0 }),
    flight(1, counts[0], counts[1], { x: turnX + width / 2, y: mirror*(landing + (Number(stair.quarterDepartureOffset)||0) - width / 2) }, { x: 0, y: mirror })
  ];
  if (stair.type === 'landing') return [
    flight(0, 0, counts[0], { x: 0, y: 0 }, { x: 1, y: 0 }),
    flight(1, counts[0], counts[1], { x: turnX + landing, y: 0 }, { x: 1, y: 0 })
  ];
  return [
    flight(0, 0, counts[0], { x: 0, y: 0 }, { x: 1, y: 0 }),
    flight(1, counts[0], counts[1], { x: turnX + (Number(stair.returnFlightOffset) || 0), y: mirror*(width + gap) }, { x: -1, y: 0 })
  ];
}

export function deriveStair(stair) {
  if (isWinder(stair.type)) return deriveWinder(stair, familyFor(stair.type));
  if (rustDeriveStair) return rustDeriveStair(stair);
  const risers = clampInt(stair.risers, 2, 80);
  const height = Number(stair.floorHeight) || 0;
  const going = Number(stair.going) || 0;
  const width = Number(stair.width) || 0;
  const family = familyFor(stair.type);
  const flights = makeFlights(stair, risers, height);
  const treadCount = flights.reduce((sum, flight) => sum + flight.treadCount, 0);
  const landingLength = family.flights > 1 ? Math.max(width, Number(stair.landingLength) || width) : 0;
  // Follow the midline between flights using right-angle turns at the landing.
  // A return landing includes the traverse between the two flight centrelines.
  const traverse = stair.type === 'half_turn' ? width + Math.max(0, Number(stair.laneGap) || 0) : 0;
  const returnOffset = stair.type === 'half_turn' ? Number(stair.returnFlightOffset) || 0 : 0;
  // Cross halfway along the platform shared by both flights. Measure from
  // the incoming station to the crossing, then back to the departing one.
  const crossingStation=(Math.max(0,returnOffset)+landingLength)/2;
  const landingTravel=stair.type==='quarter_turn'
    ? width/2+flights[1].origin.y*flights[1].direction.y
    : crossingStation+traverse+(crossingStation-returnOffset);
  const totalRun = treadCount * going + landingTravel;
  const rise = risers ? height / risers : 0;
  const flightHeights = flights.map(flight => flight.topElevation - flight.baseElevation);
  return {
    family, risers, treadCount, flightCount: flights.length,
    flightRisers: flights.map(flight => flight.risers), flightHeights, flightRises: flights.map(flight => flight.rise),
    rise, totalRun, landingTravel, clearWidth:width-2*Number(stair.stringerThickness),
    pitch: Math.atan2(rise, going) * 180 / Math.PI, flights
  };
}

// Switching systems keeps the design inputs saved with their material.
// Only timber uses the timber return-flight joint and its offset.
export function stairForSystem(stair, structureType = 'timber') {
  if (structureType === 'timber') return stair;
  const cltWel = structureType === 'clt' ? stair.cltWel : 0;
  return {
    ...stair, floorNosing:false, riserJoint:'butt', wel:cltWel || null, returnFlightOffset:0, quarterDepartureOffset:0,
    ...(cltWel ? {riserBoards:'none'} : {}),
    stringerUpstand:0, stringerFootExtension:0, stringerTopFinish:'plumb',
    landingStringerJoint:'deck', landingCurveSide:'none', winderCurveSide:'none', winderStringerProfile:'automatic',singleQuarterModel:'automatic',
    lowerNewelEnabled:false, upperNewelEnabled:false
  };
}

export function generateStairGeometry(stair, options) {
  if (isWinder(stair.type)) return generateWinderGeometry(stair, familyFor(stair.type), options);
  const dimensions = deriveStair(stair);
  const width = Math.max(0, Number(stair.width) || 0);
  const going = Math.max(0, Number(stair.going) || 0);
  const landingLength = Math.max(width, Number(stair.landingLength) || width);
  const laneGap = Math.max(0, Number(stair.laneGap) || 0);
  const thickness = Math.max(10, Number(stair.treadThickness) || 40);
  const stringerThickness = Math.max(20, Number(stair.stringerThickness) || 50);
  const cutLeft=stair.stringerLeft==='cut', cutRight=stair.stringerRight==='cut';
  const overhang=Number(stair.stringerOverhang)||0;
  const leftEdge=cutLeft?width/2+overhang:width/2-stringerThickness;
  const rightEdge=cutRight?-width/2-overhang:-width/2+stringerThickness;
  const treadWidth=Math.max(1,leftEdge-rightEdge);
  const treadOffset=(leftEdge+rightEdge)/2;
  const groovedRisers=housedRisers(stair);
  const rearFixed=rearFixedRisers(stair);
  const rearSeat=groovedRisers ? Number(stair.riserThickness) : 0;
  const rearOffset=riserPlaneOffset(stair), frontLip=legacyFrontLip(stair);
  const effectiveDepth=going+rearOffset+frontLip;
  const physicalRun=effectiveDepth+rearSeat;
  const manualInset=stair.wel!=null && stair.riserBoards==='closed' && stair.riserPosition==='manual'
    ? Number(stair.riserTopInset)+Number(stair.riserBottomInset) : 0;
  const treads = rustStraightTreads ? rustStraightTreads(stair, dimensions) : [];
  const stringers = [];
  const landings = rustStandardLandings ? rustStandardLandings(stair, dimensions) : [];

  const addLanding = (id, points, level) => {
    const length = Math.max(...points.map(point => point.x)) - Math.min(...points.map(point => point.x));
    const boardWidth = Math.max(...points.map(point => point.y)) - Math.min(...points.map(point => point.y));
    const mirrored=stair.turnDirection==='right' && stair.type!=='landing';
    const actual=mirrored?points.map(point=>({x:point.x,y:-point.y})):points;
    if(mirrored && rearFixed) actual.reverse();
    const landingThickness = Number(stair.landingThickness) || thickness;
    const area=Math.abs(points.reduce((sum,p,i)=>{
      const q=points[(i+1)%points.length];
      return sum+p.x*q.y-p.y*q.x;
    },0))/2;
    landings.push({ id, level, elevation: dimensions.flights[0].topElevation, length, width: boardWidth, thickness: landingThickness,
      area, volume: area * landingThickness / 1e9, blankVolume:length*boardWidth*landingThickness/1e9,
      points:actual, svgPoints: pointString(actual) });
  };
  const firstFlight = dimensions.flights[0];
  const firstEnd = Math.max(0, firstFlight.risers - 1) * going;
  const nose = Number(stair.nosing) || 0;
  const landingEntry = stair.wel == null ? Math.min(firstEnd, firstEnd - nose) : firstEnd - nose;
  const boardThickness = stair.riserBoards==='closed' ? Number(stair.riserThickness)||0 : 0;
  const outgoingAllowance = Math.max(0,boardThickness+rearOffset-nose);
  // The departure edge follows the actual second flight, also for a shortened
  // quarter landing. Work in the unmirrored plan until addLanding().
  const quarterLength = stair.type==='quarter_turn' ? dimensions.landingTravel : landingLength;
  if (!rustStandardLandings) {
    if (rearFixed && dimensions.flights.length===2) {
      addLanding(`${stair.mark}-LB-01`,rearFixedLandingPoints(stair,firstEnd,width,quarterLength,laneGap,dimensions.flights[1].origin.x),firstFlight.risers);
    } else if (stair.type === 'quarter_turn') {
      addLanding(`${stair.mark}-LB-01`, rectPoints(landingEntry, -width / 2, firstEnd + width, quarterLength - width / 2 + outgoingAllowance), firstFlight.risers);
    } else if (stair.type === 'landing') {
      addLanding(`${stair.mark}-LB-01`, rectPoints(landingEntry, -width / 2, firstEnd + landingLength + outgoingAllowance, width / 2), firstFlight.risers);
    } else if (stair.type === 'half_turn') {
      const returnStart=dimensions.flights[1].origin.x;
      const outgoingEdge=returnStart+nose-rearOffset-boardThickness;
      const farY=width+laneGap+width/2;
      let points=rectPoints(Math.min(landingEntry,outgoingEdge),-width/2,firstEnd+landingLength,farY);
      if(outgoingEdge>=firstEnd+landingLength){
        points=rectPoints(landingEntry,-width/2,firstEnd+landingLength,(width+laneGap)/2);
      } else if((stair.wel!=null || returnStart!==firstEnd) && Math.abs(landingEntry-outgoingEdge)>1e-7){
        // The two lanes share a landing but run in opposite directions. Split
        // their front edges midway through the gap so both nosings stay true.
        const splitY=(width+laneGap)/2;
        points=[{x:landingEntry,y:-width/2},points[1],points[2],{x:outgoingEdge,y:farY},
          {x:outgoingEdge,y:splitY},{x:landingEntry,y:splitY}];
      }
      addLanding(`${stair.mark}-LB-01`,points,firstFlight.risers);
    }
  }
  const frameAssemblies=landings.map(landing=>buildLandingFrame(landing,stair));
  const landingFrame=frameAssemblies.flatMap(frame=>frame.members);
  const landingJoints=frameAssemblies.flatMap(frame=>frame.joints);
  const landingFasteners=frameAssemblies.flatMap(frame=>frame.fasteners);
  const onFrame=usesLandingTrimmer(stair);

  for (const flight of dimensions.flights) {
    const normal = { x: -flight.direction.y, y: flight.direction.x };
    if (!rustStraightTreads) for (let step = 0; step < flight.treadCount; step++) {
      const nose = Number(stair.nosing) || 0;
      const center = add(add(flight.origin, scale(flight.direction, step*going-nose-frontLip+physicalRun/2)),scale(normal,treadOffset));
      const halfRun = scale(flight.direction, physicalRun / 2);
      const halfWidth = scale(normal, treadWidth / 2);
      const level = flight.firstRiser + step + 1;
      // A leaning board takes up part of the upper walking surface of the
      // preceding tread. The terminal landing/floor riser is vertical.
      const visibleRun=effectiveDepth-(step+1<flight.treadCount?manualInset:0);
      const corners = [
        add(add(center, scale(halfRun, -1)), scale(halfWidth, -1)),
        add(add(center, halfRun), scale(halfWidth, -1)),
        add(add(center, halfRun), halfWidth),
        add(add(center, scale(halfRun, -1)), halfWidth)
      ];
      treads.push({ id: `${stair.mark}-TD-${String(treads.length + 1).padStart(2, '0')}`,
        flightIndex: flight.index, step: step + 1, level, elevation: flight.baseElevation + (step + 1) * flight.rise,
        frontEdge: [corners[0], corners[3]], area: physicalRun * treadWidth,
        goingAtWalkline: going, depthAtWalkline: visibleRun, narrowDepth: visibleRun,
        length: physicalRun, width: treadWidth, thickness,
        volume: (physicalRun * treadWidth * thickness) / 1e9,
        points: corners, svgPoints: pointString(corners), center, direction: flight.direction });
    }
    const depth = Number(stair.stringerDepth) || 280;
    // A shallow cheek can otherwise hang above the landing. Extend back to
    // where the underside meets the platform, then leave a level bearing toe.
    const upstand=Number(stair.stringerUpstand)||0;
    const frameFoot=onFrame && flight.index===1;
    const deckDepth=landings[0]?.thickness??thickness;
    const available=Math.max(0,Math.min(1,(depth-upstand)/flight.rise));
    const bearingEntry=1-available+Math.min(available/2,stringerThickness/going);
    // The level sole bears on the rim beneath the decking. Extend the toe
    // uphill/downhill datum only as far as required to reach this lower plane.
    let frameEntry=0;
    if(frameFoot && landingFrame.length) {
      const bearing=Math.min(going/2,stringerThickness);
      const rimFront=Math.max(...landingFrame.flatMap(member=>member.points.map(p=>
        (p.x-flight.origin.x)*flight.direction.x+(p.y-flight.origin.y)*flight.direction.y)));
      const toLevel=Math.max(0,1+(upstand+deckDepth-depth)/flight.rise)+bearing/going;
      const toRim=(bearing-nose-rimFront)/going;
      frameEntry=Math.max(0,Math.min(1+(upstand+deckDepth-1)/flight.rise,Math.max(toLevel,toRim)));
    }
    const entry=flight.index===0 ? 0 : frameFoot ? frameEntry : rearFixed ? bearingEntry : 1;
    const floorBoard=stair.floorNosing && supportsFloorNosing(stair) && flight===dimensions.flights.at(-1);
    const endStation = onFrame && flight.index===0 && landingFrame.length ?
      Math.min(...landingFrame.flatMap(m=>m.points.map(p=>p.x))) :
      flight.treadCount * going - (Number(stair.nosing) || 0) + rearOffset +
        (floorBoard ? stair.riserThickness : 0);
    if (rustClosedStringer) {
      const support=flight.index===0 ? 0 : flight.baseElevation -
        (frameFoot || !rearFixed ? deckDepth : 0);
      for (const side of [-1, 1]) {
        if (side>0 ? cutLeft : cutRight) {
          stringers.push(makeCutStringer(stair,flight,side,normal));
          continue;
        }
        const raw=rustClosedStringer({stair,flight,side,normal,entry,endStation,support,floorBoard});
        const beam=finishTimberStringer(raw,stair,{foot:flight.index===0,head:flight.index===dimensions.flightCount-1});
        stringers.push(onFrame && flight.index===0 && usesLaminatedSide(stair,side) && !beam.endTreatmentIssue
          ? laminatedBeam(beam,stair) : beam);
      }
      continue;
    }
    const startStation = -entry*going - (Number(stair.nosing)||0);
    const run = endStation-startStation;
    // On a closed straight flight the arris stays parallel to successive
    // noses until the fixed plumb end. A floor nosing extends it to the back
    // of the closing board. The optional flush cut is made on this blank.
    const headRun = floorBoard ? rearOffset + stair.riserThickness
      : stair.type === 'straight' && stair.riserBoards === 'closed' ? rearOffset : 0;
    const extraRise = going > 0 ? headRun * flight.rise / going : 0;
    const beamRise = (flight.treadCount+entry) * flight.rise + extraRise;
    const length = Math.hypot(run, beamRise);
    // The visible ends are plumb cuts at the tread/landing interfaces. A
    // square cut normal to the pitch leaves a projecting tip at either end.
    const axis = length > 0
      ? { x: flight.direction.x * run / length, y: flight.direction.y * run / length, z: beamRise / length }
      : { ...flight.direction, z: 0 };
    const down = { x: flight.direction.x * axis.z, y: flight.direction.y * axis.z, z: -Math.hypot(axis.x, axis.y) };
    for (const side of [-1, 1]) {
      if ((side>0?cutLeft:cutRight)) {
        stringers.push(makeCutStringer(stair,flight,side,normal));
        continue;
      }
      const beamStart = add(add(flight.origin,scale(flight.direction,-entry*going)), scale(normal, side * (width / 2 - stringerThickness / 2)));
      const topStart = flight.baseElevation + (1 - entry) * flight.rise + upstand;
      const origin = { ...add(beamStart, scale(down, depth / 2)), z: topStart + down.z * depth / 2 };
      const frame = { origin, axis, sideAxis: { ...normal, z: 0 }, down };
      const topEnd = flight.topElevation + upstand + extraRise;
      const verticalDepth = depth * length / run;
      const support = flight.index===0 ? 0 : flight.baseElevation -
        (frameFoot || !rearFixed ? deckDepth : 0);
      const bottomStart = Math.max(topStart - verticalDepth, support);
      const bottomEnd = Math.max(topEnd - verticalDepth, support);
      const pitch = (topEnd - topStart) / (endStation - startStation);
      const knee = Math.max(startStation, Math.min(endStation,
        startStation + (support - topStart + verticalDepth) / pitch));
      const hasFoot = knee > startStation + 1e-7 && knee < endStation - 1e-7;
      const center = add(add(flight.origin, scale(flight.direction, (startStation + endStation) / 2)),
        scale(normal, side * (width / 2 - stringerThickness / 2)));
      const halfRun = scale(flight.direction, (endStation - startStation) / 2);
      const halfWidth = scale(normal, stringerThickness / 2);
      const points = [
        add(add(center, scale(halfRun, -1)), scale(halfWidth, -1)),
        add(add(center, halfRun), scale(halfWidth, -1)),
        add(add(center, halfRun), halfWidth),
        add(add(center, scale(halfRun, -1)), halfWidth)
      ];
      const world = (station, lateral, z) => ({
        ...add(add(flight.origin, scale(flight.direction, station)), scale(normal, lateral)), z
      });
      const inner = side * (width / 2 - stringerThickness);
      const outer = side * width / 2;
      const vertices = hasFoot ? [
        world(startStation, inner, topStart), world(endStation, inner, topEnd),
        world(endStation, outer, topEnd), world(startStation, outer, topStart),
        world(startStation, inner, bottomStart), world(knee, inner, support),
        world(endStation, inner, bottomEnd), world(endStation, outer, bottomEnd),
        world(knee, outer, support), world(startStation, outer, bottomStart)
      ] : [
        world(startStation, inner, topStart), world(endStation, inner, topEnd),
        world(endStation, outer, topEnd), world(startStation, outer, topStart),
        world(startStation, inner, bottomStart), world(endStation, inner, bottomEnd),
        world(endStation, outer, bottomEnd), world(startStation, outer, bottomStart)
      ];
      const contour = hasFoot ?
        [[0,1,2,3],[9,8,5,4],[8,7,6,5],[4,5,6,1,0],
          [6,7,2,1],[7,8,9,3,2],[9,4,0,3]] :
        [[0,1,2,3],[7,6,5,4],[4,5,1,0],[5,6,2,1],
          [6,7,3,2],[7,4,0,3]];
      const faces = contour.map(face => side > 0 ? face : face.toReversed());
      const meshFaces = faces.map(face => face.map(index => vertices[index]));
      const stockCoords=vertices.map(p=>{
        const station=(p.x-flight.origin.x)*flight.direction.x+(p.y-flight.origin.y)*flight.direction.y-startStation;
        const height=p.z-topStart;
        return {u:(station*run+height*beamRise)/length,
          v:(height*run-station*beamRise)/length};
      });
      const extent=key=>Math.max(...stockCoords.map(p=>p[key]))-Math.min(...stockCoords.map(p=>p[key]));
      const stockLength=extent('u'),stockWidth=extent('v');
      const kneeTop = topStart + (knee - startStation) * pitch;
      const sectionArea = hasFoot ?
        (knee - startStation) * ((topStart - bottomStart) + (kneeTop - support)) / 2 +
          (endStation - knee) * verticalDepth :
        (endStation - startStation) * ((topStart - bottomStart) + (topEnd - bottomEnd)) / 2;
      const beam=finishTimberStringer({ id: `${stair.mark}-WG${flight.index + 1}-${side > 0 ? 'L' : 'R'}`,
        flightIndex: flight.index, side, frame, length, vertices, faces, meshFaces,
        housingOutline: hasFoot ? [0,1,6,5,4] : [0,1,5,4],
        width: depth, thickness: stringerThickness, volume: sectionArea * stringerThickness / 1e9,
        stockLength,stockWidth,blankVolume: stockLength * stockWidth * stringerThickness / 1e9,
        points, svgPoints: pointString(points) },stair,{foot:flight.index===0,head:flight.index===dimensions.flightCount-1});
      stringers.push(onFrame && flight.index===0 && usesLaminatedSide(stair,side) && !beam.endTreatmentIssue
        ? laminatedBeam(beam,stair) : beam);
    }
  }

  const frameJoint=onFrame ? trimLandingForStringers(landings[0],stringers,landingFrame) : null;
  const { planBox, footprint, isoFaces } = buildStairViews({ treads, landings, stringers }, width, options);

  const schedule=modelSchedule ? modelSchedule({treads:scheduleMembers(treads),beams:scheduleMembers(stringers),
    landings:scheduleMembers(landings),frame:scheduleMembers(landingFrame),labels:dimensions.flights.map(f=>f.label),
    tread:{id:`${stair.mark}-TD`,length:physicalRun,width:treadWidth,thickness}}) :
    standardSchedule(stair,dimensions,treads,landings,landingFrame,stringers,physicalRun,treadWidth,thickness);
  const {parts,volume,blankVolume}=schedule;
  return { dimensions, flights: dimensions.flights, treads, stringers, landings,
    landingFrame, landingJoints, landingFasteners, landingConnections:frameJoint?.connections??[],
    landingNotchesValid:frameJoint?.usable??true, planBox, footprint, isoFaces, parts, volume, blankVolume };
}

function standardSchedule(stair,dimensions,treads,landings,landingFrame,stringers,physicalRun,treadWidth,thickness) {
  const parts = [
    { id: `${stair.mark}-TD`, name: 'Trede · rechthoekig', quantity: treads.length,
      length: physicalRun, width: treadWidth, thickness,
      volume: treads.reduce((sum, tread) => sum + tread.volume, 0) },
    ...landings.map(landing => ({ id: landing.id, name: 'Bordesplaat · referentiemaat', quantity: 1,
      length: landing.length, width: landing.width, thickness: landing.thickness, volume: landing.volume })),
    ...landingFrame.map(member => ({id:member.id,name:member.name,kind:member.kind,quantity:1,
      length:member.length,width:member.width,thickness:member.thickness,volume:member.volume})),
    ...stringers.map(beam => ({
      id: beam.id, name: beam.name??`Ingekroosde boom ${beam.side > 0 ? 'links' : 'rechts'} · ${dimensions.flights[beam.flightIndex].label}`,
      quantity: 1, length: beam.stockLength??beam.length, width: beam.stockWidth??beam.width,
      thickness: beam.thickness, volume: beam.volume
    }))
  ];
  const volume = parts.reduce((sum, part) => sum + part.volume, 0);
  const blankVolume = volume + [...stringers,...landings].reduce((sum, beam) => sum +
    Math.max(0, (beam.blankVolume ?? beam.volume) - beam.volume), 0);
  return {parts,volume,blankVolume};
}

export function calculateEstimate(geometry, estimate = starterProject.estimate, cncAllowance = 0) {
  if (rustCalculateEstimate) return rustCalculateEstimate(geometry, estimate, cncAllowance);
  const blankVolume = (geometry.blankVolume ?? geometry.volume) + (estimate.treadStock === 'cnc' ? cncAllowance : 0);
  const materialVolume = blankVolume * Math.max(1, Number(estimate.wasteFactor) || 1);
  const materials = materialVolume * Math.max(0, Number(estimate.timberPricePerM3) || 0);
  const labor = Math.max(0, Number(estimate.laborHours) || 0) * Math.max(0, Number(estimate.laborRate) || 0);
  const hardware = (geometry.landingFasteners?.length??0)*Math.max(0,Number(estimate.fastenerUnitPrice)||0);
  const costPrice = materials + labor + hardware;
  const overhead = costPrice * Math.max(0, Number(estimate.overheadPercent) || 0) / 100;
  const salesBase = costPrice + overhead;
  const marginPercent = Math.min(99, Math.max(0, Number(estimate.marginPercent) || 0));
  const margin = salesBase * marginPercent / Math.max(1, 100 - marginPercent);
  return { volume: geometry.volume, blankVolume, materialVolume, materials, labor, hardware, overhead, margin, costPrice: salesBase, indicativePrice: salesBase + margin };
}

export function inspectStair(model, geometry) {
  const input = model.stair ?? model;
  const timber=(model.engineering?.structureType??'timber')==='timber';
  const stair = stairForSystem(input, model.engineering?.structureType);
  const regulatory = model.regulatory ?? { profile: 'UNSET' };
  const d = deriveStair(stair);
  const p = profileFor(regulatory.profile);
  const findings = geometryErrors(stair, d, model.engineering?.structureType);
  const addFinding = (level, title, detail, reference = p.article) => findings.push({ level, title, detail, reference });
  if (findings.some(item => item.level === 'error')) return findings;
  if(timber && stair.winderCurveSide && stair.winderCurveSide!=='none' && !['quarter_winder','half_winder'].includes(stair.type))
    addFinding('error','Bocht in plattegrond past niet bij dit traptype','Kies een verdreven kwartslag of halfslag voor de gebogen wang.','Geometrische invoer');
  if(timber && stair.landingCurveSide && stair.landingCurveSide!=='none') {
    const unavailable=!usesLandingTrimmer(stair) ||
      (usesLaminatedSide(stair,1) && stair.stringerLeft==='cut') ||
      (usesLaminatedSide(stair,-1) && stair.stringerRight==='cut');
    if(unavailable) addFinding('error','Gelamineerde bordesaansluiting ontbreekt','Kies een tussenbordes met houten raam, aansluiting op de randligger en een gesloten boom aan iedere geselecteerde zijde.','Geometrische invoer');
  }
  if(timber && (stair.stringerFootExtension>0 || stair.stringerTopFinish==='floor-flush')) {
    geometry??=generateStairGeometry(stair,{projectIsometric:false});
    findings.push(...stringerEndIssues(geometry));
  }
  if(timber && stair.type==='half_turn' && stair.returnFlightOffset && stair.landingFrame==='perimeter') {
    geometry??=generateStairGeometry(stair,{projectIsometric:false});
    if(!geometry.landingFrame.length)
      addFinding('error','Bordesraam past niet onder de retourvlucht','De twee vluchten houden onvoldoende gezamenlijke bordesdiepte over voor de randliggers. Verklein de verspringing, verklein de liggerbreedte of verleng het bordes.','Geometrische invoer');
  }
  if(timber && usesLandingTrimmer(stair)) {
    geometry??=generateStairGeometry(stair,{projectIsometric:false});
    for(const beam of geometry.stringers) if(beam.laminationError)
      addFinding('error','Gelamineerde boom past niet',beam.id+' · '+beam.laminationError,'Geometrische invoer');
    const curved=geometry.stringers.filter(b=>b.lamination);
    if(curved.length) {
      const risers=buildStairDetails({...stair,railSide:'none'},geometry).filter(p=>p.role==='riser');
      for(const beam of curved) {
        const part=unsupportedLaminationPart(beam,geometry,risers,stair.mark);
        if(part) addFinding('error','Kop valt buiten de gelamineerde wang',part+' wordt niet over de hele kop omvat door '+beam.id+'. Vergroot de wanghoogte of verklein de binnenstraal of de uitloop.','Geometrische invoer');
      }
    }
    if(!geometry.landingNotchesValid)
      addFinding('error','Bordesuitsparing onderbreekt het dek','De wangvoeten laten geen aaneengesloten bordesplaat over. Pas bordeslengte, boomhoogte of tredepositie aan.','Geometrische invoer');
    for(const c of geometry.landingConnections) if(c.contactAreaMm2<=1e-6)
      addFinding('error','Boom mist het bordesraam',c.beamId+' bereikt geen vlak van het bordesraam. Pas de randligger, bordeslengte of boomhoogte aan.','Geometrische invoer');
    if(stair.type==='quarter_turn') for(const pair of quarterCheekClashes(geometry.stringers))
      addFinding('error','Boomkop en wangvoet overlappen',pair.join(' en ')+' vragen op de binnenhoek dezelfde ruimte. Vergroot het bordes of pas de tredepositie aan.','Geometrische invoer');
  }
  if(timber && d.flightCount===2 && rearFixedRisers(stair)) {
    geometry??=generateStairGeometry(stair,{projectIsometric:false});
    for(const beam of unsupportedLandingCheeks(geometry).filter(b=>!usesLandingTrimmer(stair) || b.profile==='cut')) {
      addFinding('error','Wangvoet mist het bordes',beam.id+' heeft geen oplegvlak op de bordesplaat. Vergroot de wanghoogte of pas de bordeslengte of tredepositie aan.','Geometrische invoer');
    }
  }
  const differentRises = d.flightRises.some(rise => Math.abs(rise - d.flightRises[0]) > 1e-7);
  if (differentRises) addFinding('info', 'Optrede per vlucht',
    d.flights.map(f => `${f.label} heeft ${f.risers} optredes van ${f.rise.toFixed(1)} mm`).join('. ') + '.', 'Geometrische berekening');
  else if (d.rise > 0) addFinding('ok', 'Optrede gelijk verdeeld', `${d.risers} gelijke optredes van ${d.rise.toFixed(1)} mm, verdeeld over ${d.flightCount} vlucht${d.flightCount === 1 ? '' : 'en'}.`, 'Geometrische berekening');
  if (p.minWidth) {
    if (stair.width < p.minWidth) addFinding('error', 'Trapbreedte kleiner dan profielminimum', `${stair.width} mm is minder dan ${p.minWidth} mm. De Bbl-maat betreft de volle trapbreedte inclusief trapbomen.`, p.article);
    else addFinding('ok', 'Trapbreedte voldoet aan profielgrens', `${stair.width} mm ≥ ${p.minWidth} mm.`, p.article);
    if (isWinder(stair.type)) {
      const { treads } = geometry ?? generateStairGeometry(stair);
      const compare = (field, label, limit) => {
        if (!treads.length || treads.some(t => !Number.isFinite(t[field]))) {
          addFinding('info', label, 'De maat is niet op iedere trede bepaald.', p.article);
          return;
        }
        const worst = treads.reduce((a, b) => a[field] < b[field] ? a : b);
        const fits = worst[field] + 1e-7 >= limit;
        addFinding(fits ? 'ok' : 'error', label, `${worst.id} heeft de kleinste maat: ${worst[field].toFixed(1)} mm, loodrecht op de voorrand. Profielminimum ${limit} mm.`, p.article);
      };
      compare('goingAtWalkline', 'Aantrede bij de klimlijn', p.minGoing);
      if (p.minTreadDepth) compare('depthAtWalkline', 'Tredevlak bij de klimlijn', p.minTreadDepth);
      addFinding(d.walklineClearance + 1e-7 >= p.minWalkline ? 'ok' : 'error', 'Afstand van de klimlijn tot de trederand',
        `Kleinste afstand tot de zijkant van het gemodelleerde tredevlak: ${d.walklineClearance.toFixed(1)} mm. Profielminimum ${p.minWalkline} mm.`, p.article);
      if (p.minEnd) addFinding('info', 'Smalle einde beoordelen', `Controleer de minimale tredevlakmaat van ${p.minEnd} mm loodrecht op de voorrand. Het tredeblad geeft de lengte langs de wang.`, p.article);
    } else {
      const compare = (label, value, limit) => addFinding(value < limit ? 'error' : 'ok',
        label, `${value} mm ter plaatse van de klimlijn. Profielminimum ${limit} mm.`, p.article);
      compare('Aantrede', Number(stair.going), p.minGoing);
      if (p.minTreadDepth) {
        geometry ??= generateStairGeometry(stair, {projectIsometric:false});
        const {treads} = geometry;
        compare('Tredevlak', Math.min(...treads.map(t=>t.depthAtWalkline)), p.minTreadDepth);
      }
    }
    for (const flight of differentRises ? d.flights : d.flights.slice(0, 1)) {
      const location = differentRises ? ` (${flight.label})` : '';
      if (flight.rise > p.maxRise) addFinding('error', 'Optrede groter dan profielmaximum' + location, `${flight.rise.toFixed(1)} mm is meer dan ${p.maxRise} mm.`, p.article);
      else addFinding('ok', 'Optrede voldoet aan profielgrens' + location, `${flight.rise.toFixed(1)} mm ≤ ${p.maxRise} mm.`, p.article);
    }
    if (p.flightHeightDependsOnUse) {
      const height = Math.max(...d.flightHeights);
      addFinding('info', 'Hoogteverschil afhankelijk van gebruiksfunctie', `Grootste hoogteverschil per vlucht: ${height.toFixed(1)} mm. Controleer in tabel 4.24 of de grens van ${p.maxFlightHeight} mm geldt voor de gebruiksfunctie. De industriefunctie, overige gebruiksfunctie en een bouwwerk geen gebouw zijnde zijn uitgezonderd.`, 'Bbl tabel 4.24 en art. 4.26 lid 2');
    } else if (p.maxFlightHeight && d.flightHeights.some(height => height > p.maxFlightHeight)) addFinding('error', 'Hoogteverschil trap groter dan profielmaximum', `Een vlucht overbrugt meer dan ${p.maxFlightHeight} mm.`, p.article);
    else if (p.maxFlightHeight) addFinding('ok', 'Hoogteverschil blijft binnen profielmaximum', `Geen vlucht overbrugt meer dan ${p.maxFlightHeight} mm.`, p.article);
    if (regulatory.headroom !== null && regulatory.headroom !== undefined && regulatory.headroom !== '' && Number.isFinite(Number(regulatory.headroom))) {
      if (Number(regulatory.headroom) < p.minHeadroom) addFinding('error', 'Vrije hoogte kleiner dan profielminimum', `${regulatory.headroom} mm is minder dan ${p.minHeadroom} mm.`, p.article);
      else addFinding('ok', 'Vrije hoogte voldoet aan profielgrens', `${regulatory.headroom} mm ≥ ${p.minHeadroom} mm.`, p.article);
    } else addFinding('info', 'Vrije hoogte niet getoetst', `Voer vrije hoogte in of koppel gebouwcontext; profielgrens is ${p.minHeadroom} mm.`, p.article);
    if (d.flightCount > 1) {
      const exceedsHeight = p.maxFlightHeight != null && stair.floorHeight > p.maxFlightHeight;
      if (!exceedsHeight) {
        addFinding('info', 'Tussenbordes', 'De totale hoogte vraagt volgens dit profiel geen tussenbordes. Een vrijwillig tussenvlak mag als diepe trede worden beoordeeld. Eindigt hier een afzonderlijke trap, controleer dan de aansluitende vloer over de hele trapbreedte.', p.landingArticle);
      } else {
        geometry ??= generateStairGeometry(stair, {projectIsometric:false});
        const deck = geometry.landings[0];
        const requiredSize = `${p.landing} × ${p.landing} mm`;
        const tooSmall = Math.min(deck.length, deck.width) + 1e-7 < p.landing;
        const envelope = `Buitenmaten bordesplaat ${deck.length.toLocaleString('nl-NL')} × ${deck.width.toLocaleString('nl-NL')} mm.`;
        const application = p.flightHeightDependsOnUse ? ' Controleer of artikel 4.26 lid 2 is aangewezen voor deze gebruiksfunctie.' : '';
        const detail = tooSmall
          ? ` Een vrij vloervlak van ${requiredSize} past niet binnen deze plaat. Controleer of een aansluitende gebouwvloer de benodigde ruimte levert.`
          : ` Meet het vrije vloervlak van ${requiredSize} en de aansluiting over de volle trapbreedte in de gebouwplattegrond.`;
        addFinding(tooSmall && !p.flightHeightDependsOnUse ? 'error' : 'info', 'Tussenbordes', envelope + application + detail, p.landingArticle);
      }
    }
    const { upperLandingWidth, upperLandingDepth } = model.building ?? {};
    const known = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
    const tooSmall = [upperLandingWidth, upperLandingDepth].some(value => known(value) && Number(value) < p.landing);
    if (tooSmall || [upperLandingWidth, upperLandingDepth].every(known)) {
      const floorSize = tooSmall ? `Een opgegeven zijde is kleiner dan ${p.landing} mm.` : `Opgegeven bovenbordes ${upperLandingWidth} × ${upperLandingDepth} mm. De profielgrens is ${p.landing} × ${p.landing} mm.`;
      addFinding(tooSmall ? 'error' : 'ok', 'Bovenbordes volgens projectinvoer', floorSize + ' Controleer op de gebouwplattegrond of de vloer over de volle breedte aansluit op de bovenste trede.', p.landingArticle);
    } else {
      addFinding('info', 'Bovenbordes onvolledig ingemeten', 'Vul de breedte en diepte van de vrije ruimte op de bovenliggende vloer in en controleer de aansluiting over de volle trapbreedte.', p.landingArticle);
    }
    addFinding('info', 'Trapgatfit niet volledig beoordeeld', 'De sparingspositie, constructiedikte en vrije-hoogtecontour moeten in gebouwcontext worden gecontroleerd.', 'Gebouwcontext ontbreekt');
    addFinding('info', 'Toepassingsbereik controleren', `Actief profiel: ${p.label}. Controleer gebruiksfunctie, nieuwbouw/verbouw, vluchtroute, projectafwijkingen en eventuele maatwerkregels.`, p.article);
  } else if (p.id === 'NL_RENOVATION') {
    addFinding('info', 'Rechtens verkregen niveau vaststellen', 'Leg de rechtmatig aanwezige maatvoering vóór de ingreep vast en bepaal per gewijzigd onderdeel het vereiste niveau volgens artikel 5.4 en 5.5 en de toepasselijke uitzonderingen. De numerieke vergelijking blijft open.', p.article);
  } else addFinding('info', 'Geen normprofiel gekozen', 'Er worden alleen geometrische invoercontroles uitgevoerd; er is geen normatieve toetsstatus.', 'Profielinstelling');
  if (p.maxFlightHeight && model.engineering && (model.engineering.use === 'escape-only') !== (p.id === 'NL_NEW_EGRESS')) {
    addFinding('error', 'Gebruiksdoel en maatprofiel verschillen', 'Stem het gebruik in Engineering af op het Bbl-maatprofiel voor uitsluitend ontvluchten. De getoonde maatvergelijkingen gebruiken het gekozen profiel.', 'Gebruiksdoel en profiel');
  }
  addFinding('info', 'Constructieve verificatie open', 'Controleer sterkte, doorbuiging, verbindingen, materiaalgegevens en belastingscombinaties. Engineering toont de lastwerking voor de ingevoerde oplegging.', 'Eurocodes / projectberekening');
  if (model.engineering && model.engineering.structureType !== 'timber') {
    addFinding('info', 'Engineering van tredesysteem', 'De contouren beschrijven de reserveringsruimte van de trap. Leg de productopbouw, opleggingen en projectspecifieke verificaties vast in Engineering.', 'Engineeringdossier');
  } else if(isAaQuarter(stair)) {
    addFinding('info','Bewerkingen van de AA-kwarttrap','Open het tredeblad voor de zaagcontour met insteekkoppen. Het gecombineerde wangprogramma op het wangblad freest de bijbehorende huizen en de buitencontour.','Werkvoorbereiding');
  } else addFinding('info', 'Werkplaatsstatus: concept', ['housed','full-contour'].includes(model.joinery?.type)
    ? 'Bekijk per wang het freesvlak, de passing en de CNC-opspanning. Materiaalkeuze, machinebereik en opspanning vereisen beoordeling in de werkplaats.'
    : 'Dit project bevat de zichtcontour van de treden. Activeer de tredeverbinding onder Wangbladen om de insteeklippen uit te werken.', 'Werkvoorbereiding');
  return findings;
}

export function elevationPath(stair, width = 820, height = 520, d = deriveStair(stair)) {
  if (elevationPoints && Number.isFinite(Number(stair.floorHeight)) && Number.isFinite(Number(stair.going))) {
    const points = elevationPoints({
      width, height, floorHeight: Number(stair.floorHeight), going: Number(stair.going),
      totalRun: d.totalRun, flightCount: d.flightCount, landingTravel: d.landingTravel,
      stations: d.walklineStations, flights: d.flights
    });
    return points.map(([x, y], i) => `${i ? 'L' : 'M'} ${x} ${y}`).join(' ');
  }
  const pad = { left: 105, right: 132, top: 105, bottom: 110 };
  const sx = (width - pad.left - pad.right) / Math.max(d.totalRun, 1);
  const sy = (height - pad.top - pad.bottom) / Math.max(Number(stair.floorHeight), 1);
  const ox = pad.left;
  const oy = height - pad.bottom;
  const pts = [`M ${ox} ${oy}`];
  let station = 0;
  for (const flight of d.flights) {
    for (let i = 0; i < flight.risers; i++) {
      const treadStation = d.walklineStations?.[i] ?? (station + i * Number(stair.going));
      const x = ox + treadStation * sx;
      const elevation = i === flight.risers - 1 ? flight.topElevation : flight.baseElevation + (i + 1) * flight.rise;
      const y = oy - elevation * sy;
      pts.push(`L ${x} ${y}`);
      if (i < flight.treadCount) pts.push(`L ${ox + (d.walklineStations?.[i+1] ?? treadStation + Number(stair.going)) * sx} ${y}`);
    }
    station += flight.treadCount * Number(stair.going);
    if (flight.index < d.flightCount - 1) {
      station += d.landingTravel;
      const y = oy - flight.topElevation * sy;
      pts.push(`L ${ox + station * sx} ${y}`);
    }
  }
  return pts.join(' ');
}
