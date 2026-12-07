import { fixture, rectangularStock } from './cnc-fixture.js';
import { pocketCam } from './pocket-core.js';
import { profileProgram } from './profile-nc.js';
import { compensatedProfilePath } from './clipper-paths.js';
import { camRanges, cncIdentifier, defaultCam, validateCamField } from './housing-cam.js';

export const defaultTreadCam = {
  toolDiameter: defaultCam.toolDiameter, fluteLength: 50, stepDown: defaultCam.stepDown,
  cutFeed: defaultCam.cutFeed, plungeFeed: defaultCam.plungeFeed, spindleSpeed: defaultCam.spindleSpeed,
  safeZ: defaultCam.safeZ, stockMargin: 12, breakthrough: 0.3
};
export const treadCamRanges = Object.fromEntries(Object.keys(defaultTreadCam).map(key => [
  key, key === 'stockMargin' ? [0, 250] : key === 'breakthrough' ? [0.01, 5] : camRanges[key]
]));

export function validateTreadCamField(key, value) {
  if (!Object.hasOwn(defaultTreadCam, key)) throw new Error('Onbekende freesinstelling voor de trede.');
  if (key !== 'stockMargin' && key !== 'breakthrough') return validateCamField(key, value);
  const [min, max] = treadCamRanges[key];
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${key === 'stockMargin' ? 'Opspanovermaat per zijde' : 'Doorsteek'} moet tussen ${min} en ${max} mm liggen.`);
  }
  return value;
}

const EPS = 1e-7;
const delta = (a, b) => ({ x: a.x-b.x, y: a.y-b.y });
const shift = (a, unit, d) => ({ x: a.x+unit.x*d, y: a.y+unit.y*d });
const dot = (a, b) => a.x*b.x+a.y*b.y;
const cross = (a, b) => a.x*b.y-a.y*b.x;
const dist = (a, b) => Math.hypot(a.x-b.x, a.y-b.y);
const unit = v => { const n = Math.hypot(v.x,v.y); return { x:v.x/n, y:v.y/n }; };
const right = v => ({ x: v.y, y: -v.x });
const area = points => points.reduce((sum,p,i) => sum + cross(p, points[(i+1)%points.length]), 0)/2;
const finite = p => Number.isFinite(p?.x) && Number.isFinite(p?.y);

function pointToEdge(p, a, b) {
  const ab = delta(b,a);
  const t = Math.max(0, Math.min(1, dot(delta(p,a),ab)/(dot(ab,ab) || 1)));
  return dist(p,shift(a,ab,t));
}

function edgeGap(a, b, c, d) {
  const ab = delta(b,a), cd = delta(d,c), ac = delta(c,a);
  const determinant = cross(ab,cd);
  if (Math.abs(determinant) > EPS) {
    const t = cross(ac,cd)/determinant, u = cross(ac,ab)/determinant;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  return Math.min(pointToEdge(a,c,d),pointToEdge(b,c,d),pointToEdge(c,a,b),pointToEdge(d,a,b));
}

function contourOf(points) {
  if (!Array.isArray(points) || points.length < 3 || !points.every(finite)) throw new Error('Ongeldige tredecontour.');
  const loop = points.filter((p,i) => i === 0 || dist(p,points[i-1]) > EPS);
  if (loop.length > 1 && dist(loop[0],loop.at(-1)) < EPS) loop.pop();
  if (loop.length < 3 || Math.abs(area(loop)) < EPS) throw new Error('De tredecontour heeft geen oppervlak.');
  for (let i=0; i<loop.length; i++) {
    for (let j=i+2; j<loop.length; j++) {
      if (i === 0 && j === loop.length-1) continue;
      if (edgeGap(loop[i],loop[(i+1)%loop.length],loop[j],loop[(j+1)%loop.length]) < EPS) {
        throw new Error('De tredecontour snijdt of raakt zichzelf.');
      }
    }
  }
  return area(loop) < 0 ? loop.reverse() : loop;
}

// Intersections of successive tangents circumscribe the corner arc. Each leg
// stays at least one cutter radius from the tip, including very acute winders.
function convexJoin(p, before, after, turn, radius) {
  const start = Math.atan2(before.y,before.x);
  // A nominal right angle formed by rotated workshop coordinates may be
  // a few ulps either side of 90 degrees. Keep the same tangent stations.
  const sectors = turn/(Math.PI/4);
  const nearest = Math.round(sectors);
  const count = Math.max(1, Math.abs(sectors-nearest)<1e-12 ? nearest : Math.ceil(sectors));
  const angle = turn/count;
  const points = [shift(p,before,radius)];
  for (let i=0; i<count; i++) {
    const mid = start+(i+.5)*angle;
    points.push(shift(p,{ x: Math.cos(mid), y: Math.sin(mid) },radius/Math.cos(angle/2)));
  }
  points.push(shift(p,after,radius));
  return points;
}

function tongueFlank(corner, prev, next, tongues) {
  for (const tongue of tongues) {
    for (const [root,tip] of [[0,1],[3,2]]) {
      if (dist(corner,tongue.points[root]) > EPS) continue;
      if (dist(prev,tongue.points[tip]) < EPS) return { pocketId:tongue.pocketId, incoming:true };
      if (dist(next,tongue.points[tip]) < EPS) return { pocketId:tongue.pocketId, incoming:false };
      throw new Error('De flank van een insteeklip ontbreekt in de tredecontour.');
    }
  }
  return null;
}

function overlapsInWood(a, b, radius, contour) {
  if (dist(a,b) >= 2*radius-EPS) return false;
  // The common lens may sit entirely in waste. It enters the wood only if
  // an edge crosses its interior or the lens itself is inside the contour.
  const mid = shift(a,delta(b,a),.5);
  let inside = false;
  for (let i=0; i<contour.length; i++) {
    const p = contour[i], q = contour[(i+1)%contour.length];
    if ((p.y > mid.y) !== (q.y > mid.y) && mid.x < p.x+(q.x-p.x)*(mid.y-p.y)/(q.y-p.y)) inside = !inside;
    const edge = delta(q,p), length = dist(p,q), direction = unit(edge);
    let low = 0, high = length;
    for (const center of [a,b]) {
      const toCenter = delta(center,p);
      const perpendicular = Math.abs(cross(toCenter,direction));
      if (perpendicular >= radius-EPS) { high = low; break; }
      const along = dot(toCenter,direction), span = Math.sqrt(radius**2-perpendicular**2);
      low = Math.max(low,along-span);
      high = Math.min(high,along+span);
    }
    if (high-low > EPS) return true;
  }
  return inside;
}

// Intersect the actual G1 relief sweep (a line segment swept by the mill)
// with the shoulder line. Project the circular ends and the two tangent sides.
function cutInterval(root, axis, relief) {
  const local = point => {
    const v = delta({x:Number(point.x.toFixed(4)), y:Number(point.y.toFixed(4))},root);
    return {x:dot(v,axis), y:cross(axis,v)};
  };
  const a=local(relief.entry), b=local(relief.center), r=relief.radius;
  if (Math.min(a.y,b.y) >= r-EPS || Math.max(a.y,b.y) <= -r+EPS) return null;
  const xs = [];
  for (const end of [a,b]) {
    if (Math.abs(end.y) <= r) {
      const span=Math.sqrt(r*r-end.y*end.y);
      xs.push(end.x-span,end.x+span);
    }
  }
  if (Math.abs(b.y-a.y) > EPS) {
    const direction = unit(delta(b,a));
    for (const side of [-r,r]) {
      const t = -(a.y + side*direction.x)/(b.y-a.y);
      if (t >= 0 && t <= 1) xs.push(a.x-side*direction.y+t*(b.x-a.x));
    }
  }
  return xs.length ? [Math.min(...xs),Math.max(...xs)] : null;
}

function checkShoulder(contour, index, walk, reliefs) {
  const n=contour.length, root=contour[index];
  const next=i => (i+walk+n)%n;
  let end=next(index);
  const axis=unit(delta(contour[end],root));
  // A redundant collinear point is not the end of the bearing surface.
  while (end !== index) {
    const onward=delta(contour[next(end)],contour[end]);
    if (Math.abs(cross(axis,onward)) > EPS || dot(axis,onward) <= 0) break;
    end=next(end);
  }
  const length=dist(root,contour[end]);
  const cuts=reliefs.map(r => cutInterval(root,axis,r)).filter(c => c && c[1] > 0 && c[0] < length)
    .sort(([a],[b]) => a-b);
  let cursor=0, bearing=0;
  for (const [from,to] of cuts) {
    bearing=Math.max(bearing,from-cursor);
    cursor=Math.max(cursor,to);
  }
  bearing=Math.max(bearing,length-cursor);
  // Two rounded endpoint positions can each move by one NC coordinate unit.
  // This only distinguishes positive face contact from point/line contact.
  if (bearing <= .0002) throw new Error('Er blijft geen vlakke schouder naast de insteeklip over. Vergroot de schoudermaat of kies een kleinere frees.');
  return bearing;
}

// Offset the complete sawn outline before adding the short relief moves.
// Adjacent circular chords can be shorter than a cutter radius. Offsetting
// each chord in isolation then walks backwards across the tongue flank.
function curvedTongueOutline(contour,tongues,radius) {
  const inputs={contour,tongues,radius};
  const fitted=pocketCam({kind:'curvedRoots',...inputs});
  if (fitted) {
    const path=compensatedProfilePath(contour,radius,fitted.map(r=>r.center));
    return pocketCam({kind:'curvedTongue',...inputs,roots:fitted,path});
  }
  const n=contour.length, roots=[];
  for(const tongue of tongues) {
    const points=tongue.points,half=points.length/2;
    const pairs=tongue.planCurved?[[0,points.length-1],[half-1,half]]:[[0,1],[3,2]];
    const middle={x:points.reduce((s,p)=>s+p.x,0)/points.length,y:points.reduce((s,p)=>s+p.y,0)/points.length};
    for(const [r,t] of pairs) {
      const root=points[r],tip=points[t],ideal=unit(delta(tip,root));
      let best;
      // The actual shoulder is cut on a chord of the design arc. Its root
      // can differ from the analytical station by the chord tolerance.
      for(const [i,p] of contour.entries()) {
        if(dist(p,root)>.08)continue;
        for(const walk of [-1,1]) {
          const next=contour[(i+n+walk)%n],edge=unit(delta(next,p));
          const score=dot(edge,ideal);
          if(score>.999 && (!best || score>best.score))best={i,walk,score};
        }
      }
      if(!best)throw new Error('De kopse flank van '+tongue.pocketId+' ontbreekt op het tredeblad.');
      const {i,walk}=best,corner=contour[i],side=right(ideal);
      const sign=dot(delta(middle,root),side)>0?-1:1;
      const center=shift(corner,side,sign*(radius+.0001));
      const shoulder=[],shoulderEdges=new Set();
      let j=i,previous;
      do {
        const k=(j-walk+n)%n,p=contour[j],q=contour[k],along=unit(delta(q,p));
        if(previous && dot(along,previous)<.985)break;
        shoulder.push({p,q,along});
        shoulderEdges.add(walk===-1?j:k);
        previous=along;j=k;
      }while(j!==i && dist(corner,contour[j])<=2*radius+30);
      roots.push({corner,center,radius,pocketId:tongue.pocketId,shoulder,shoulderEdges});
    }
  }
  // On the unbent side a tread can also span a true stringer mitre. Its
  // concave corner needs a small bisector relief to seat against both flats.
  for(const [i,corner] of contour.entries()) {
    if(roots.some(r=>dist(r.corner,corner)<.08))continue;
    const prev=(i+n-1)%n,next=(i+1)%n;
    const a=unit(delta(corner,contour[prev])),b=unit(delta(contour[next],corner));
    if(Math.atan2(cross(a,b),dot(a,b))>=-.09)continue;
    const before=right(a),after=right(b),dir=unit({x:before.x+after.x,y:before.y+after.y});
    roots.push({corner,center:shift(corner,dir,radius+.0001),radius,pocketId:null,shoulder:[],shoulderEdges:new Set([prev,i])});
  }
  const path=compensatedProfilePath(contour,radius,roots.map(r=>r.center));
  const cuts=[];
  for(const r of roots) {
    const {center,shoulderEdges}=r;
    let entry;
    for(let i=0;i<path.length-1;i++) {
      const p=path[i],edge=delta(path[i+1],p),t=Math.max(0,Math.min(1,dot(delta(center,p),edge)/(dot(edge,edge)||1)));
      const q=shift(p,edge,t),distance=dist(center,q);
      if(distance>radius*2+.02 || (entry && distance>=entry.distance))continue;
      // Only the scribed bearing shoulder may be relieved. The actual NC
      // sweep must clear every tongue and every other sawn edge.
      if(tongues.some(tongue=>tongue.points.some((a,j)=>edgeGap(center,q,a,tongue.points[(j+1)%tongue.points.length])<radius-.001)))continue;
      if(contour.some((a,j)=>!shoulderEdges.has(j) && edgeGap(center,q,a,contour[(j+1)%n])<radius-.001))continue;
      entry={i,t,q,distance};
    }
    if(!entry)throw new Error('De hoekontlasting bij '+(r.pocketId??'het wangverstek')+' past niet met deze frees.');
    r.entry=entry.q;cuts.push({...entry,relief:r});
  }
  for(const r of roots) {
    if(!r.pocketId)continue;
    // Certify positive residual bearing along the actual curved shoulder
    // after all excursions, including their circular end caps.
    let left=0;
    for(const {p,q,along} of r.shoulder) {
      const length=dist(p,q);
      const intervals=roots.map(o=>cutInterval(p,along,o)).filter(Boolean).sort((a,b)=>a[0]-b[0]);
      let cursor=0;
      for(const [a,b] of intervals) {
        if(b<=0 || a>=length)continue;
        left+=Math.max(0,a-cursor);cursor=Math.max(cursor,Math.min(length,b));
      }
      left+=Math.max(0,length-cursor);
    }
    if(left<=.001)throw new Error('Er blijft geen dragende schouder naast '+r.pocketId+' over.');
    r.remainingShoulderLength=left;
  }
  const bySegment=Map.groupBy(cuts,c=>c.i);
  const route=path.flatMap((p,i)=>[p,...(bySegment.get(i)??[]).sort((a,b)=>a.t-b.t).flatMap(c=>[c.q,c.relief.center,c.q])]);
  return {path:route,reliefs:roots.map(({shoulder,shoulderEdges,...r})=>r)};
}

function planOutline(contour, tongues, radius) {
  const joins = pocketCam({kind:'treadJoins',contour,tongues,radius}) ?? contour.map((corner,i) => {
    const prev = contour[(i+contour.length-1)%contour.length], next = contour[(i+1)%contour.length];
    const incoming = unit(delta(corner,prev)), outgoing = unit(delta(next,corner));
    const before = right(incoming), after = right(outgoing);
    const turn = Math.atan2(cross(incoming,outgoing),dot(incoming,outgoing));
    if (Math.abs(turn) < EPS) return { points:[shift(corner,before,radius)] };
    if (Math.PI-Math.abs(turn) < EPS) throw new Error('De tredecontour bevat een teruglopende kant.');
    if (turn > 0) return { points:convexJoin(corner,before,after,turn,radius) };

    // Normal offsets intersect in the exterior wedge. At a tongue root,
    // continue tangent to the tongue flank: the extra cut is in the tread
    // body and the complete bearing tongue survives. At an ordinary reflex
    // corner use the bisector for the smallest symmetric corner relief.
    const bisector = unit({ x:before.x+after.x, y:before.y+after.y });
    const entry = shift(corner,bisector,radius/dot(before,bisector));
    const flank=tongueFlank(corner,prev,next,tongues);
    const reliefAxis = flank ? (flank.incoming ? before : after) : bisector;
    const center = shift(corner,reliefAxis,radius);
    const relief = { corner,entry,center,radius,pocketId:flank?.pocketId ?? null };
    return { points:[entry,center,entry], relief, shoulderWalk:flank ? (flank.incoming ? 1 : -1) : 0 };
  });

  const reliefs=joins.flatMap(join=>join.relief ? [join.relief] : []);
  for (const [index,join] of joins.entries()) {
    if (join.shoulderWalk) join.relief.remainingShoulderLength=checkShoulder(contour,index,join.shoulderWalk,reliefs);
  }

  const path = pocketCam({kind:'treadPath',contour,tongues,radius,joins,reliefs});
  if (path) return {path,reliefs};

  const segments = [];
  const segment = (a,b,reliefIndex=-1) => {
    if (dist(a,b) > EPS) segments.push({a,b,reliefIndex});
  };
  for (const [i,join] of joins.entries()) {
    for (let j=1; j<join.points.length; j++) segment(join.points[j-1],join.points[j],join.relief ? i : -1);
    segment(join.points.at(-1),joins[(i+1)%joins.length].points[0]);
  }
  for (const [i,relief] of reliefs.entries()) {
    for (const other of reliefs.slice(i+1)) {
      if (overlapsInWood(relief.center,other.center,radius,contour)) {
        throw new Error('Twee hoekontlastingen grijpen in elkaar. Kies een kleinere frees of verplaats de schouders.');
      }
    }
  }
  for (const {a,b,reliefIndex} of segments) {
    for (let j=0; j<contour.length; j++) {
      // The relief alone may trim the two immediately adjacent sides.
      const k = (j+1)%contour.length;
      if (reliefIndex === j || reliefIndex === k) continue;
      if (edgeGap(a,b,contour[j],contour[k]) < radius-EPS) {
        throw new Error('De frees raakt een aangrenzende contourkant. Kies een kleinere diameter of vergroot de afstand tussen de schouders.');
      }
    }
    if (reliefIndex >= 0) {
      // Test the fourth side as well: it is the base inside the tread.
      for (const tongue of tongues) {
        if (tongue.points.some((p,j) => edgeGap(a,b,p,tongue.points[(j+1)%4]) < radius-EPS)) {
          throw new Error('De hoekontlasting raakt een insteeklip. Kies een kleinere frees.');
        }
      }
    }
  }
  // Plunge into straight waste beside a long edge, away from tongue roots.
  let first = 0;
  for (let i=1; i<segments.length; i++) {
    if (segments[i].reliefIndex < 0 && dist(segments[i].a,segments[i].b) > dist(segments[first].a,segments[first].b)) first=i;
  }
  const edge = segments[first];
  const start = shift(edge.a,delta(edge.b,edge.a),.5);
  const ordered = [...segments.slice(first),...segments.slice(0,first)];
  return { path:[start,...ordered.map(s=>s.b),start], reliefs };
}

const f = n => Number(n.toFixed(4)).toString();
// Use the same verified cutter compensation at the shoulders of a sawn
// stringer tenon as at the square-rooted ends of an individual tread.
export const relievedStockProfile=(points,radius)=>planOutline(contourOf(points),[],radius).path;

export function treadFileStem(part, metadata = {}) {
  return [cncIdentifier(metadata.number,32,true),metadata.revision && 'rev-'+cncIdentifier(metadata.revision,16,true),
    cncIdentifier(part.id,64,true),'trede-bovenvlak'].filter(Boolean).join('_');
}

export function compileTreadJob(part, settings = defaultTreadCam, metadata = {}) {
  const parameters = {};
  for (const key of Object.keys(defaultTreadCam)) {
    parameters[key] = validateTreadCamField(key, settings[key] === undefined ? defaultTreadCam[key] : settings[key]);
  }
  if (!part || ![part.length,part.width,part.thickness].every(v => Number.isFinite(v) && v > 0)) {
    throw new Error('De trede mist geldige plankmaten.');
  }
  const {toolDiameter,stockMargin,breakthrough,fluteLength,plungeFeed,cutFeed,stepDown} = parameters;
  const radius = toolDiameter/2, totalDepth = part.thickness + breakthrough;
  if (fluteLength < totalDepth) throw new Error('De snijlengte is te kort voor de trededikte plus de doorsteek.');
  if (plungeFeed > cutFeed || stepDown > fluteLength) throw new Error('Controleer de insteekvoeding en de diepte per gang.');
  const stock = rectangularStock(part.length,part.width,part.thickness,stockMargin);
  const offset = { x:stockMargin, y:stockMargin };
  const place = p => ({x:p.x+offset.x,y:p.y+offset.y});
  const net=contourOf(part.contour);
  const placed=fixture({kind:'placeTread',length:part.length,width:part.width,margin:stockMargin,contour:net,
    tongues:(part.tongues??[]).map(({points,fullContour})=>({points,fullContour}))});
  const contour = placed?.contour ?? net.map(place);
  if (!placed && contour.some(p => p.x < stockMargin-EPS || p.y < stockMargin-EPS ||
      p.x > part.length+stockMargin+EPS || p.y > part.width+stockMargin+EPS)) {
    throw new Error('De contour valt buiten de ruwmaat van het tredeblad.');
  }
  const tongues = (part.tongues ?? []).map((tongue,index) => {
    if(placed) return {...tongue,points:placed.tongues[index]};
    if (!Array.isArray(tongue.points) || (tongue.fullContour?tongue.points.length<3:tongue.points.length!==4) || !tongue.points.every(finite)) {
      throw new Error('De insteeklip heeft geen bruikbare hoekpunten.');
    }
    const points = tongue.points.map(place);
    if(!tongue.fullContour && !points.every(p => contour.some(vertex=>dist(p,vertex)<EPS))) throw new Error('Een lip ontbreekt op de tredecontour.');
    return { ...tongue,points };
  });
  if (part.tongueCount != null && part.tongueCount !== tongues.length) throw new Error('De lippenlijst is onvolledig.');
  const useCurvedProfile=tongues.some(t=>t.planCurved) && tongues.every(t=>t.fullContour) && part.planFullHead;
  const {path,reliefs}=useCurvedProfile?{path:compensatedProfilePath(contour,radius),reliefs:[]}:
    tongues.some(t=>t.planCurved)?curvedTongueOutline(contour,tongues,radius):
    planOutline(contour,tongues.filter(t=>!t.fullContour),radius);
  if (path.some(p => p.x-radius < -EPS || p.y-radius < -EPS ||
      p.x+radius > stock.length+EPS || p.y+radius > stock.width+EPS)) {
    throw new Error('De frees verlaat de opspanplank. Vergroot de overmaat per zijde of kies een kleinere diameter.');
  }
  const passes = Math.ceil(totalDepth/stepDown);
  if (!Array.isArray(part.nose) || part.nose.length !== 2 || !part.nose.every(finite)) throw new Error('De voorrand van de trede ontbreekt.');
  const nose=fixture({kind:'placePoints',margin:stockMargin,points:part.nose}) ?? part.nose.map(place);
  return { partId:part.id, metadata,parameters,stock,offset,contour,nose,tongues,path,reliefs,totalDepth,
    ...(part.windingDistribution ? {windingDistribution:part.windingDistribution} : {}),
    ...(part.newelJoints?.length ? {newelJoints:part.newelJoints} : {}),
    ...(part.riserPockets?.length?{priorGrooves:part.riserPockets.map(p=>({id:p.id,face:p.face,depth:p.depth,riserId:p.riserId}))}:{}),
    ...(part.noseDetail?{secondaryOperation:{feature:'upperNosing',kind:part.noseDetail.kind,sizeMm:part.noseDetail.sizeMm,
      section:part.noseDetail.section,edge:nose,instruction:part.noseDetail.operation,includedInProgram:false}}:{}),
    levels:Array.from({length:passes},(_,i)=>-Number(((i+1)*totalDepth/passes).toFixed(4))),
    fileStem:treadFileStem(part,metadata), boardFrame:part.boardFrame ?? null };
}

export function writeTreadLinuxCnc(job) {
  const {parameters:cam,stock,path,levels} = job;
  const lines = [
    '(Open Stair Studio - LinuxCNC 3-axis - tread outside profile)',
    '(File '+job.fileStem+')',
    '(G54 origin lower left of oversize stock. Z0 on top. X along grain. Y+ towards back of tread.)',
    '(Stock L'+f(stock.length)+' W'+f(stock.width)+' T'+f(stock.thickness)+' mm. Margin '+f(stock.margin)+' mm per side. Breakthrough '+f(cam.breakthrough)+' mm.)',
    '(Centre-cut end mill D'+f(cam.toolDiameter)+' mm. Flute '+f(cam.fluteLength)+' mm. Tool length offset OFF. No G52/G92 offsets.)',
    '(Spoilboard. Secure tread and offcut independently for the entire through cut. No tabs.)'
  ];
  if (job.windingDistribution) {
    const {quarter,index,frontOffsetMm,backOffsetMm} = job.windingDistribution;
    lines.push('(Winder '+quarter+' quarter, tread '+index+'. Riser line offsets front '+f(frontOffsetMm)+' / back '+f(backOffsetMm)+' mm.)');
  }
  for (const joint of job.newelJoints??[]) {
    lines.push('(Tread outline includes newel '+cncIdentifier(joint.postId)+' / '+(joint.depth>0?'housing depth '+f(joint.depth)+' mm':'butt joint')+'.)');
  }
  for(const groove of job.priorGrooves??[]) {
    lines.push('(Machine riser groove before outside profile: '+cncIdentifier(groove.id)+' / separate '+groove.face+' setup / depth '+f(groove.depth)+' mm.)');
  }
  if(job.secondaryOperation) {
    const op=job.secondaryOperation;
    lines.push('(Secondary operation required after this outline program: upper nosing '+
      (op.kind==='round'?'roundover R':'45 degree chamfer ')+f(op.sizeMm)+' mm. '+
      (job.tongues.some(t=>t.fullContour)?'Continue profile across the full tread heads.':'Keep tongues full thickness.')+')');
  }
  return profileProgram(lines, cam, path, levels, [], true);
}

export function writeTreadCamJson(job, fit = null) {
  return JSON.stringify({
    format:'OpenStairStudio.TreadCAM', version:1, units:'mm', controller:'LinuxCNC', fixture:'G54',
    datum:'Lower-left corner of oversize stock in top view. Z0 on tread top. Board XY + offset = machine XY.',
    workholding:'Secure tread and offcut independently on a spoilboard for the full through cut.',
    ...job, fit
  },null,2);
}
