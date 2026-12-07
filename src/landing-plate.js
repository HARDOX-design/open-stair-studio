import clipping from './contour-boolean.js';
import { legacyFrontLip, riserPlaneOffset } from './timber-riser.js';

const rectangle = (x0,y0,x1,y1) => [[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]];
const plan = points => [points.map(p=>[p.x,p.y])];

export function unsupportedLandingCheeks(geometry) {
  const landing=geometry.landings[0];
  if(!landing) return [];
  const footprint=plan(landing.points);
  return geometry.stringers.filter(beam=>beam.flightIndex===1 && !beam.meshFaces.some(face=>
    face.every(p=>Math.abs(p.z-landing.elevation)<1e-7) &&
    clipping.intersection(plan(face),footprint).length>0));
}

// Work in the incoming flight's coordinates, with a canonical left turn.
// Across the incoming lane the nose follows the last tread; across the
// outgoing lane the sawn back edge meets the FRONT of the departing riser.
export function rearFixedLandingPoints(stair, station, width, length, gap, returnStart=station) {
  const nose=Number(stair.nosing)||0, half=width/2;
  const back=station-nose+riserPlaneOffset(stair);
  const entry=station-nose-legacyFrontLip(stair);
  const departOffset=back-station;
  let plate;
  if(stair.type==='landing') {
    plate=rectangle(entry,-half,station+length+departOffset,half);
  } else if(stair.type==='half_turn') {
    const split=(width+gap)/2;
    const incoming=rectangle(entry,-half,station+length,split);
    const returnEdge=returnStart-departOffset;
    plate=returnEdge<station+length
      ? clipping.union(incoming,rectangle(returnEdge,split,station+length,3*half+gap))
      : incoming;
  } else {
    const outgoingY=length-half+departOffset;
    const main=rectangle(Math.max(entry,station),-half,station+width,outgoingY);
    if(entry<station) {
      plate=clipping.union(main,rectangle(entry,-half,station,half));
    } else if(entry>station && outgoingY>half) {
      plate=clipping.union(main,rectangle(station,half,entry,outgoingY));
    } else plate=main;
  }
  // At each closed cheek the incoming stringer rises into the thickness of
  // the nosing. Saw the two returns up to the plumb end of that cheek.
  const mirror=stair.type!=='landing' && stair.turnDirection==='right';
  const sideDepth=Math.max(20,Number(stair.stringerThickness)||50);
  const cuts=[];
  if(back>entry) {
    if((mirror?stair.stringerRight:stair.stringerLeft)!=='cut')
      cuts.push(rectangle(entry,half-sideDepth,back,half));
    if((mirror?stair.stringerLeft:stair.stringerRight)!=='cut')
      cuts.push(rectangle(entry,-half,back,-half+sideDepth));
  }
  const shape=cuts.length?clipping.difference(plate,...cuts):clipping.union(plate);
  return (shape[0]?.[0]??[]).slice(0,-1).map(([x,y])=>({x,y}));
}
