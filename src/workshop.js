import { buildHousings } from './housings.js';
import { buildWinderSchedule, treadPart } from './winder-parts.js';
import { profileTimberTread } from './timber-tread-profile.js';
import {cutStringerJob} from './cut-stringer.js';
import { buildStairDetails } from './stair-details.js';
import { buildRiserJoinery } from './riser-joinery.js';
import { rearButtCheekHousings, usesRiserGrooves } from './timber-riser.js';
import { cutFullContourStock,hasSawnNose } from './full-contour-solid.js';
import { machinedLandingConnections } from './landing-stringers.js';
import { planHousingJob, applyPlanTreadHousings, applyPlanRiserEnds, buildPlanFinishedSolid, finishPlanSightPockets } from './plan-laminated-joinery.js';
import { fitPlanLamellaDepth } from './plan-laminated-stringer.js';

// Older straight-flight projects keep their grouped cutting list. Their individual
// pieces can still be opened in the workshop and machined without a housed joint.
export function individualTreads(workshop) {
  const scheduled = workshop.parts.filter(part => part.kind === 'tread');
  return scheduled.length || workshop.housings ? scheduled : workshop.treads.map(treadPart);
}

export function treadStockAllowance(treads, margin) {
  return treads.reduce((sum, p) => {
    const extraArea = (p.length + 2 * margin) * (p.width + 2 * margin) - p.length * p.width;
    return sum + extraArea * p.thickness / 1e9;
  }, 0);
}

export function referenceTreadRows(geometry, cltWel = null) {
  const mm = value => Number(value.toFixed(2));
  return [['Trede', 'Bovenkant mm', 'Nominale dikte mm', 'Bruto contour m²', ...(cltWel == null ? [] : ['Diepte op looplijn mm', 'Ingestelde wel mm'])],
    ...geometry.treads.map(p => [p.id, mm(p.elevation), mm(p.thickness), Number((p.area / 1e6).toFixed(5)),
      ...(cltWel == null ? [] : [mm(p.depthAtWalkline), mm(cltWel)])])];
}

function pocketVolume(pocket) {
  const twiceArea = pocket.contour.reduce((sum, a, i, points) => {
    const b = points[(i + 1) % points.length];
    return sum + a.x * b.y - b.x * a.y;
  }, 0);
  return Math.abs(twiceArea) * pocket.depth / 2e9;
}

export function buildWorkshop(geometry, model, designDetails) {
  if (model.engineering && model.engineering.structureType !== 'timber') return geometry;
  if(geometry.stringers.some(b=>b.sawnProfile?.aaHousings)){
    // AA heads already include their seated stock. Applying generic shoulder
    // tongues again would duplicate that stock on a previously finished tread.
    return {...geometry,finishedTimber:new Map(geometry.stringers.filter(b=>b.aaFinished).map(b=>[b.id,b.aaFinished]))};
  }
  const housed=model.joinery.type!=='none';
  const buttCheeks=rearButtCheekHousings(model.stair,model.joinery);
  const housedRisers=usesRiserGrooves(model.stair) || buttCheeks;
  if((housed || housedRisers) && geometry.stringers.some(b=>b.planLamination && b.planLamination.layerThicknessMm>model.joinery.depth)) {
    geometry={...geometry,stringers:geometry.stringers.map(beam=>beam.planLamination?
      fitPlanLamellaDepth(beam,model.stair,model.joinery.depth):beam)};
  }
  const cutBeams=geometry.stringers.filter(beam=>beam.profile==='cut');
  const bent=geometry.stringers.filter(beam=>beam.planLamination);
  const housedSawn=housed && geometry.stringers.some(beam=>beam.sawnProfile);
  if(!housed&&!housedRisers&&!cutBeams.length&&!bent.length&&!geometry.stringers.some(b=>b.lamination)&&!['round','bevel'].includes(model.stair.noseProfile)) return geometry;
  const flat=bent.length?{...geometry,stringers:geometry.stringers.filter(beam=>!beam.planLamination)}:geometry;
  const housings = bent.length && (!flat.stringers.length || !(housed || housedRisers)) ?
    {settings:model.joinery,beams:[],issues:[],treads:geometry.treads} :
    housed || housedRisers ? buildHousings(flat, model.joinery, housed, model.stair) : cutBeams.length?
    {settings:model.joinery,beams:cutBeams.map(cutStringerJob),treads:geometry.treads,issues:[]}:null;
  if(bent.length) {
    housings.planBeams=bent.map(planHousingJob);
    if(housed) housings.treads=housings.treads.map((tread,i)=>
      applyPlanTreadHousings(tread,geometry.treads[i],housings.planBeams,model.joinery,model.stair));
    if(housedRisers) designDetails=applyPlanRiserEnds(geometry,housings.planBeams,model.joinery,model.stair,
      designDetails ?? buildStairDetails(model.stair,geometry));
    for(const job of housings.planBeams) finishPlanSightPockets(job);
    housings.issues.push(...housings.planBeams.flatMap(job=>job.issues));
  }
  const riserJoinery = housedRisers ? buildRiserJoinery(geometry, model.stair, housings,
    designDetails ?? buildStairDetails(model.stair,geometry)) : null;
  if(riserJoinery && bent.length) riserJoinery.pockets.push(...housings.planBeams.flatMap(job=>job.pockets.filter(p=>p.riserId)));
  const byHost = Map.groupBy(riserJoinery?.pockets ?? [], pocket => pocket.hostId);
  const byRiser = Map.groupBy(riserJoinery?.pockets ?? [], pocket => pocket.riserId);
  for (const beam of housings?.beams ?? []) {
    for (const pocket of byHost.get(beam.id) ?? []) {
      beam.pockets.push({...pocket, beamId:beam.id, treadId:pocket.riserId});
    }
    if (riserJoinery) beam.issues.push(...riserJoinery.issues.filter(i=>i.level==='error'));
  }
  const treads = (housings?.treads??geometry.treads).map(tread => ({
    ...profileTimberTread(tread,model.stair),
    goingAtWalkline: tread.goingAtWalkline ?? model.stair.going,
    depthAtWalkline: tread.depthAtWalkline ?? tread.length,
    narrowDepth: tread.narrowDepth ?? tread.length
  }));
  const setups = new Map((housings?.beams??[]).map(beam => [beam.id, beam]));
  const finishedTimber=new Map();
  for(const [index,beam] of bent.entries()) {
    const job=housings.planBeams[index];
    try {
      finishedTimber.set(beam.id,buildPlanFinishedSolid(beam,job.pockets));
    } catch(error) {
      const issue={level:'error',code:'plan-solid',hostId:beam.id,message:beam.id+' · '+error.message};
      job.issues.push(issue);
      housings.issues.push(issue);
    }
  }
  const fullContour=model.joinery.type==='full-contour' || (housedRisers && model.stair.riserJoint==='full-contour') || buttCheeks;
  const landingCheeks=new Set((geometry.landingConnections??[]).map(connection=>connection.beamId));
  const cutHosts=fullContour ? [...flat.stringers,...treads,...geometry.landings] :
    [...flat.stringers.filter(beam=>landingCheeks.has(beam.id) || (bent.length && housed) || (housedSawn && beam.sawnProfile)),...treads.filter(hasSawnNose)];
  for(const host of cutHosts) {
    const job=setups.get(host.id);
    const pockets=job?.pockets??byHost.get(host.id)??[];
    if(!pockets.length && !hasSawnNose(host)) continue;
    try {
      const cuts=pockets.map(pocket=>({pocket,inward:pocket.inward ?? {
        x:-job.frame.zAxis.x,y:-job.frame.zAxis.y,z:-job.frame.zAxis.z}}));
      finishedTimber.set(host.id,cutFullContourStock(host,cuts));
    } catch(error) {
      const issue={level:'error',code:'cut-solid',hostId:host.id,message:host.id+' · '+error.message};
      housings.issues.push(issue);
      if(job)job.issues.push(issue);
      if(riserJoinery)riserJoinery.issues.push(issue);
    }
  }
  const landingConnections=machinedLandingConnections(geometry,finishedTimber);
  for(const connection of landingConnections) {
    if(connection.grossContactAreaMm2>0 && !connection.contacts.length)
      housings.issues.push({level:'error',code:'landing-contact-cut',hostId:connection.beamId,
        message:connection.beamId+' heeft na het frezen geen raakvlak meer met het bordesraam.'});
  }
  const names = new Map(geometry.parts.map(part => [part.id, part.name]));
  const beams = geometry.stringers.map(beam => {
    const pockets = (setups.get(beam.id) ?? housings?.planBeams?.find(job=>job.id===beam.id))?.pockets ?? [];
    return {
      ...beam, name: beam.name ?? names.get(beam.id), pocketCount: pockets.length,
      volume: finishedTimber.get(beam.id)?.volume ?? (beam.volume - pockets.reduce((sum, pocket) => sum + pocketVolume(pocket), 0)),
      blankVolume: beam.blankVolume ?? beam.volume
    };
  });
  const schedule = buildWinderSchedule(treads, beams, geometry.newels);
  for (const landing of geometry.landings) {
    schedule.parts.push({ ...landing, name: names.get(landing.id), kind: 'landing', quantity: 1, blankVolume: landing.blankVolume??landing.volume });
    schedule.volume += landing.volume;
    schedule.blankVolume += landing.blankVolume??landing.volume;
  }
  for (const member of geometry.landingFrame ?? []) {
    schedule.parts.push({...member,quantity:1,blankVolume:member.volume});
    schedule.volume += member.volume;
    schedule.blankVolume += member.volume;
  }
  if (riserJoinery) {
    for (const part of schedule.parts) {
      const pockets = byHost.get(part.id);
      if (!pockets) continue;
      part.riserPockets = pockets;
      if (part.kind === 'stringer') continue; // Its total includes every pocket on the inside face.
      const solid=finishedTimber.get(part.id);
      const removed=solid ? part.volume-solid.volume : pockets.reduce((sum,p) => sum+p.volumeM3,0);
      part.volume -= removed;
      schedule.volume -= removed;
    }
    const detailParts = riserJoinery.parts.map(part => byRiser.has(part.id)
      ? {...part, riserPockets:byRiser.get(part.id)} : part);
    return {...geometry,...schedule,treads,housings,riserJoinery,detailParts,finishedTimber,landingConnections};
  }
  return { ...geometry, ...schedule, finishedTimber, landingConnections, ...(housings?{housings}:{}),
    ...(bent.length||housedSawn||model.joinery.type==='full-contour'||['round','bevel'].includes(model.stair.noseProfile)?{treads}:{}) };
}
