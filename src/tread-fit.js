import { compileHousingJob, cutterReachesPoint } from './housing-cam.js';
import polygonClipping from './contour-boolean.js';
import { verifyPlanPocket } from './plan-lamination-cam.js';
import {ccw,combine,CT,integerPath,millimetres} from './clipper-paths.js';

// The posts write XY and Z to 0.0001 mm. This tolerance only absorbs NC rounding.
const ncTolerance = 0.001;
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const cross = (a, b) => a.x * b.y - a.y * b.x;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const edges = points => points.map((p, i) => [p, points[(i + 1) % points.length]]);
const nc = n => Number(n.toFixed(4));
const asWritten = p => ({ x: nc(p.x), y: nc(p.y) });

function segmentDistance(p, a, b) {
  const ab = sub(b, a);
  const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return Math.hypot(p.x - a.x - t * ab.x, p.y - a.y - t * ab.y);
}

function segmentGap(a, b, c, d) {
  const ab = sub(b, a), cd = sub(d, c), determinant = cross(ab, cd);
  if (Math.abs(determinant) > 1e-10) {
    const t = cross(sub(c, a), cd) / determinant;
    const u = cross(sub(c, a), ab) / determinant;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  return Math.min(segmentDistance(a, c, d), segmentDistance(b, c, d),
    segmentDistance(c, a, b), segmentDistance(d, a, b));
}

function polygonClearance(point, ccwLoop) {
  return Math.min(...edges(ccwLoop).map(([a, b]) => cross(sub(b, a), sub(point, a)) / distance(a, b)));
}

function insideRoundedPocket(p, ring, radius) {
  return polygonClearance(p, ring) >= 0 ||
    edges(ring).some(([a, b]) => segmentDistance(p, a, b) <= radius + ncTolerance);
}

function clearedCorners(operation, radius) {
  // For these rectangular mortises the only uncut areas around the radius-offset
  // ring lie in four corner rectangles. A relief cutter disk which covers all
  // four corners of one rectangle covers the entire rectangle by convexity.
  const { points } = operation.loop;
  if (points.length !== 4 || operation.relief.length !== 4) return false;
  return points.every((vertex, i) => {
    const near = asWritten(operation.ring[i]);
    const feet = [points[(i + 3) % 4], points[(i + 1) % 4]].map(other => {
      const side = sub(other, vertex);
      const t = dot(sub(near, vertex), side) / dot(side, side);
      return { x: vertex.x + t * side.x, y: vertex.y + t * side.y };
    });
    const center = asWritten(operation.relief[i]);
    return [vertex, near, ...feet].every(p => distance(p, center) <= radius + ncTolerance);
  });
}

function inBeamFrame(board, p, z, beam) {
  const world = {
    x: board.origin.x + board.xAxis.x * p.x + board.yAxis.x * p.y,
    y: board.origin.y + board.xAxis.y * p.x + board.yAxis.y * p.y,
    z: board.origin.z + z
  };
  const delta = { ...sub(world, beam.origin), z: world.z - beam.origin.z };
  const projection = axis => dot(delta, axis) + delta.z * axis.z;
  return { x: projection(beam.xAxis), y: projection(beam.yAxis), z: projection(beam.zAxis) };
}

function checkConnection(part, tongue, beam, housingCam, job, cutterPath) {
  if (!beam) throw new Error('De gekoppelde wang ontbreekt.');
  const housingJob = compileHousingJob(beam, housingCam, {}, tongue.pocketId);
  const op = housingJob.operations[0];
  if (op.treadId !== part.id) throw new Error('Het wanghuis is gekoppeld aan een andere trede.');
  const cutTongue = job.tongues.find(t => t.pocketId === tongue.pocketId);
  if(tongue.fullContour) {
    if(!cutTongue?.fullContour || !tongue.headSection?.length ||
        cutTongue.points.length!==tongue.points.length)
      throw new Error('De volledige tredekop ontbreekt op het tredeblad.');
    const within=p=>job.contour.some((a,i)=>segmentDistance(p,a,job.contour[(i+1)%job.contour.length])<=ncTolerance) ||
      job.contour.reduce((inside,a,i)=>{
        const b=job.contour[(i+1)%job.contour.length];
        return (a.y>p.y)!==(b.y>p.y) && p.x<a.x+(p.y-a.y)*(b.x-a.x)/(b.y-a.y) ? !inside : inside;
      },false);
    if(cutTongue.points.some((p,i)=>distance(sub(p,job.offset),tongue.points[i])>ncTolerance || !within(p)))
      throw new Error('De ingekroosde tredekop valt buiten de geprogrammeerde zaagcontour.');
    const xyz=tongue.points.map(p=>inBeamFrame(part.boardFrame,p,0,beam.frame));
    const depthClearance=-nc(op.levels.at(-1))+Math.min(...xyz.map(p=>p.z));
    if(depthClearance< -ncTolerance || Math.max(...xyz.map(p=>p.z))>ncTolerance)
      throw new Error('De ingekroosde kop past niet op diepte in de actuele wang.');
    const section=tongue.headSection.map(p=>inBeamFrame(part.boardFrame,p,p.z,beam.frame));
    if(section.some(p=>Math.abs(p.z)>ncTolerance))
      throw new Error('De tredekop en het binnenvlak van de wang liggen niet op dezelfde positie.');
    const edgeClearance=Math.min(...section.map(p=>polygonClearance(p,op.loop.points)));
    if(edgeClearance< -ncTolerance) throw new Error('De kopcontour overschrijdt de gefreesde wangopening.');
    const radius=housingJob.cam.toolDiameter/2;
    if(!section.every(p=>cutterReachesPoint(op,p,radius)))
      throw new Error('De gekozen frees bereikt een hoek van de volledige tredekop niet.');
    return {edgeClearance:Math.max(0,edgeClearance),depthClearance:Math.max(0,depthClearance)};
  }
  if (!cutTongue || tongue.points.length !== 4 || cutTongue.points.length !== 4) throw new Error('De insteeklip ontbreekt in de freesopstelling.');
  if (cutTongue.points.some((p, i) => distance(sub(p, job.offset), tongue.points[i]) > ncTolerance)) {
    throw new Error('De positie van de lip wijkt af van het tredeblad.');
  }
  const lipEdges = edges(cutTongue.points);
  const radius = job.parameters.toolDiameter / 2;
  if (cutterPath.some(([a, b]) => lipEdges.some(([c, d]) => segmentGap(a, b, c, d) < radius - ncTolerance))) {
    throw new Error('De freesbaan snijdt in de insteeklip.');
  }
  // Check both roots. A simple external profile offset leaves a radius of
  // material here, preventing the shoulder from seating against the inside face.
  for (const root of [cutTongue.points[0], cutTongue.points[3]]) {
    if (!cutterPath.some(([a, b]) => segmentDistance(root, a, b) <= radius + ncTolerance)) {
      throw new Error('Resthout aan de lipschouder verhindert dat de trede tegen de wang aansluit.');
    }
  }
  const face = tongue.points.map(p => inBeamFrame(part.boardFrame, p, 0, beam.frame));
  if ([face[0], face[3]].some(p => Math.abs(p.z) > ncTolerance) ||
      [face[1], face[2]].some(p => Math.abs(p.z + tongue.depth) > ncTolerance)) {
    throw new Error('De lip en het binnenvlak hebben een afwijkend aanslagvlak of insteekrichting.');
  }
  const vertices = [0, -part.thickness].flatMap(z => tongue.points.map(p => inBeamFrame(part.boardFrame, p, z, beam.frame)));
  const depthClearance = -nc(op.levels.at(-1)) + Math.min(...vertices.map(v => v.z));
  if (depthClearance < -ncTolerance) throw new Error('De lip raakt de bodem voordat de schouder aanligt.');
  const edgeClearance = Math.min(...vertices.map(p => polygonClearance(p, op.loop.points)));
  if (edgeClearance < -ncTolerance) throw new Error('De lengte of dikte van de lip overschrijdt de nominale wangopening.');
  const ring = op.ring.map(asWritten);
  const housingRadius = housingJob.cam.toolDiameter / 2;
  if (!vertices.every(p => insideRoundedPocket(p, ring, housingRadius)) && !clearedCorners(op, housingRadius)) {
    throw new Error('De ronde binnenhoek van het gefreesde wanghuis raakt de lip. Kies hoekontlasting, een kleinere wangfrees of meer passpeling.');
  }
  return { edgeClearance: Math.max(0, edgeClearance), depthClearance: Math.max(0, depthClearance) };
}

// The fixture origin is on the oversize blank. Rebuild the machined board's
// nominal world-space footprint and test it against the solid post at this
// level, including the material removed by its finished mortise.
function checkNewel(part, post, job, cutterPath) {
  if(!post || !part.boardFrame) throw new Error('De spil of het planknulpunt ontbreekt.');
  const frame=part.boardFrame,radius=job.parameters.toolDiameter/2;
  const world=job.contour.map(q=>{
    const p=sub(q,job.offset);
    return {x:frame.origin.x+frame.xAxis.x*p.x+frame.yAxis.x*p.y,
      y:frame.origin.y+frame.xAxis.y*p.x+frame.yAxis.y*p.y};
  });
  const ring=points=>points.map(p=>[nc(p.x),nc(p.y)]);
  const blank=[ring(post.points)];
  if(part.elevation<=post.lowerZ || part.elevation-part.thickness>=post.upperZ ||
      !edges(world).some(([a,b])=>edges(post.points).some(([c,d])=>segmentGap(a,b,c,d)<=ncTolerance))) {
    throw new Error('De trede bereikt het aansluitvlak van de spil niet.');
  }
  const pockets=post.pockets.filter(p=>p.treadId===part.id);
  const edgeGaps=pockets.flatMap(p=>[part.elevation-part.thickness-p.lowerZ,p.upperZ-part.elevation]);
  if(edgeGaps.some(gap=>gap< -ncTolerance)) throw new Error('Het spilhuis omvat de trededikte niet.');
  const solid=pockets.length?polygonClipping.difference(blank,...pockets.map(p=>[ring(p.points)])):blank;
  const overlap=polygonClipping.intersection([ring(world)],solid);
  // Intersection areas below a rounding strip one NC increment wide are noise.
  for(const [outer] of overlap) {
    const twiceArea=outer.reduce((sum,[x,y],i)=>{const q=outer[(i+1)%outer.length]; return sum+x*q[1]-q[0]*y;},0);
    if(Math.abs(twiceArea)/2>.0002*(post.xMax-post.xMin+post.yMax-post.yMin)) throw new Error('De tredecontour doorsnijdt de spil naast het tredehuis.');
  }
  // A butt notch or housed shoulder can be concave. An uncompensated
  // internal radius leaves solid timber at the sharp mating corner.
  for(const [i,p] of world.entries()) {
    if(p.x<post.xMin-ncTolerance||p.x>post.xMax+ncTolerance||p.y<post.yMin-ncTolerance||p.y>post.yMax+ncTolerance)continue;
    const current=job.contour[i],previous=job.contour[(i+world.length-1)%world.length],next=job.contour[(i+1)%world.length];
    if(cross(sub(current,previous),sub(next,current))>=-ncTolerance)continue;
    if(!cutterPath.some(([a,b])=>segmentDistance(current,a,b)<=radius+ncTolerance)) throw new Error('Resthout in de binnenhoek van de trede raakt de spil.');
  }
  return {postId:post.id,edgeClearance:edgeGaps.length?Math.min(...edgeGaps):null,requiresFinishing:pockets.length>0};
}

// Compare the head from the tread program (transformed out of G54) with the
// opening and bottom of its own stringer. A corner tread can enter two outer
// stringers. Project each head along that stringer's normal independently.
function aaSeatConnections(part,workshop,job){
  const frame=part.boardFrame;
  const contour=job.contour.map(q=>{
    const p=sub(q,job.offset);
    return {x:frame.origin.x+p.x*frame.xAxis.x+p.y*frame.yAxis.x,y:frame.origin.y+p.x*frame.xAxis.y+p.y*frame.yAxis.y};
  });
  const treadPath=[ccw(integerPath(contour))],connections=[];
  for(const beam of workshop.stringers){
    const survey=beam.sawnProfile;
    const pockets=survey?.aaHousings?.filter(q=>q.partId===part.id)??[];
    if(!pockets.length) continue;
    const heads=combine(treadPath,[ccw(integerPath(beam.points))],CT.ctIntersection).map(millimetres);
    for(const pocket of pockets){
      const origin=pocket.worldContour[0],n=survey.normal;
      const along=p=>(p.y-origin.y)*n.x-(p.x-origin.x)*n.y;
      const inward=p=>(origin.x-p.x)*n.x+(origin.y-p.y)*n.y;
      const head=heads.find(loop=>loop.some(p=>pocket.seatedPlan.some(q=>distance(p,q)<ncTolerance)));
      const link={kind:'aaSeat',beamId:beam.id,pocketId:pocket.id,depth:pocket.depth};
      if(!head){
        connections.push({...link,status:'blocked',message:'De trede bereikt dit wanghuis niet.'});
        continue;
      }
      const end=pocket.worldContour.map(along),stations=head.map(along),z=pocket.worldContour.map(p=>p.z);
      const edgeClearance=Math.min(Math.min(...stations)-Math.min(...end),Math.max(...end)-Math.max(...stations),
        part.elevation-part.thickness-Math.min(...z),Math.max(...z)-part.elevation);
      const depthClearance=pocket.depth-Math.max(...head.map(inward));
      const pass=Math.min(edgeClearance,depthClearance)>=-ncTolerance;
      connections.push({...link,edgeClearance,depthClearance,status:pass?'pass':'blocked',
        message:pass?'Tredekop past op maat in de opening en op diepte.':'De geprogrammeerde tredekop overschrijdt de opening of de bodem van het wanghuis.'});
    }
  }
  return connections;
}

export function verifyTreadFit(part, workshop, housingCam, job) {
  const connections = [];
  const newels=[];
  const beamIds = new Set(part.tongues.map(tongue => tongue.beamId));
  const flight = workshop.treads.find(t => t.id === part.id)?.flightIndex;
  const planJobs=workshop.housings?.planBeams??[];
  const requiredSides = new Set([...(workshop.housings?.beams ?? []),...planJobs]
    .filter(b => b.flightIndex === flight && b.profile !== 'cut').map(b => b.side));
  const fittedSides = new Set(part.tongues.map(tongue => tongue.side));
  if(part.postSupportSide && part.newelJoints?.length) fittedSides.add(part.postSupportSide);
  const issues = (workshop.housings?.issues ?? [])
    .filter(issue => issue.level === 'error' && (issue.treadId ? issue.treadId === part.id : !issue.beamId || beamIds.has(issue.beamId)))
    .map(issue => issue.message);
  if (!job || job.partId !== part.id || -nc(job.levels.at(-1)) < part.thickness) {
    issues.push('Een geldige doorgaande freesbaan voor deze trede ontbreekt.');
  } else if (workshop.housings && workshop.housings.settings?.type!=='none' &&
      ([...requiredSides].some(side => !fittedSides.has(side)) ||
       !part.boardFrame)) {
    issues.push('De trede heeft onvoldoende gekoppelde insteeklippen of mist het planknulpunt.');
  } else {
    if(workshop.stringers?.some(b=>b.sawnProfile?.aaHousings)){
      for(const link of aaSeatConnections(part,workshop,job)){
        connections.push(link);
        if(link.status==='blocked') issues.push(link.beamId+' · '+link.message);
      }
    }
    const path = job.path.map(asWritten);
    const cutterPath = path.slice(1).map((p, i) => [path[i], p]);
    for (const joint of part.newelJoints??[]) {
      try {
        newels.push(checkNewel(part,workshop.newels?.find(p=>p.id===joint.postId),job,cutterPath));
      } catch(error) { issues.push(joint.postId+' · '+error.message); }
    }
    for (const tongue of part.tongues) {
      const link = { pocketId: tongue.pocketId, beamId: tongue.beamId };
      const beam = workshop.housings?.beams.find(b => b.id === link.beamId);
      try {
        if(tongue.planCurved) {
          const host=workshop.stringers.find(b=>b.id===link.beamId);
          const setup=planJobs.find(b=>b.id===link.beamId);
          const cut=verifyPlanPocket(host,setup,tongue.pocketId,job.parameters);
          if(tongue.depth>cut.depth+ncTolerance) throw new Error('De insteek overschrijdt de gezamenlijke freesdiepte van de lamellen.');
          connections.push({...link,status:'pass',depthClearance:cut.depth-tongue.depth,
            message:'Zichtvenster met punt-V-frees en insteek gecontroleerd over '+cut.layers+' lamel(len).'});
          continue;
        }
        const measured = checkConnection(part, tongue, beam, housingCam, job, cutterPath);
        connections.push({ ...link, ...measured, status: 'pass', message: tongue.fullContour?
          'De volledige tredekop past in het gefreesde wanghuis.' : 'Lip en schouder passen in de gefreesde wang.' });
      } catch (error) {
        connections.push({ ...link, status: 'blocked', message: error.message });
        issues.push(link.beamId + ' · ' + error.message);
      }
    }
  }
  const status = issues.length ? 'blocked' : connections.length || newels.length ? 'pass' : 'unconnected';
  const message = issues[0] ?? (connections.some(c=>c.kind==='aaSeat')?'Insteekdiepte, mondbreedte en hoogte van de tredekop vergeleken met de bijbehorende AA-wanghuizen.':
    newels.length?'Spilaansluiting en hoekvrijheid van de trede gecontroleerd.':
    connections.length ? (part.tongues.some(t=>t.fullContour)?'De volledige tredekoppen passen volgens de berekende freesbanen.':
      'Alle lippen passen volgens de berekende freesbanen.') : 'Losse trede zonder gekoppelde wanghuizen.');
  return { status, connections, newels, message, issues };
}
