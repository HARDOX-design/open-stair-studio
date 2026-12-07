import Drawing from './workshop-dxf.js';
import { individualTreads } from './workshop.js';
import { newelFaceSetups } from './newel-cam.js';
import {ccw,combine,CT,integerPath,millimetres} from './clipper-paths.js';

const mmFormat = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2, useGrouping: false });
export const mm = value => Number.isFinite(value) ? mmFormat.format(value) : '—';
export const stockText = sizes => sizes.map(mm).join(' × ');
export const groupNames = { tread: 'Treden', floorNosing:'Welstukken', riser: 'Stootborden', nosingStrip: 'Wellatten', quarterNewel: 'Spillen', newel: 'Trappalen', baluster: 'Spijlen', handrail: 'Leuningdelen' };
const profileNames = { square: 'Haakse neus', round: 'Afgeronde bovenneus', bevel: 'Afgeschuinde bovenneus' };

export function timberSheetParts(geometry, details) {
  const supports=new Map([...geometry.treads,...geometry.landings,...details.filter(p=>p.role==='floorNosing')].map(p=>[p.id,p]));
  const treads = individualTreads(geometry).map(p => ({
    id: p.id, type: 'tread', name: p.name, profile: profileNames[p.noseDetail?.kind ?? 'square'],
    stock: [p.length, p.width, p.thickness], netVolume: p.volume, length: null, part: p
  }));
  const railing = details.filter(p => p.stockVolumeM3 > 0 && Object.hasOwn(groupNames,p.role)).map(p => ({
    id: p.id, type: p.role, name: p.label, profile: p.profileName ?? p.label,
    stock: [p.stockLengthMm, p.stockWidthMm, p.stockThicknessMm],
    netVolume: p.volumeM3, length: p.lengthMm, part: p,
    ...(p.rearContact ? {lower:supports.get(p.rearContact.hostId),
      upper:supports.get(p.upperButtHostId??p.joineryFeatures?.find(f=>f.face==='underside')?.hostId)} : {})
  }));
  const posts=(geometry.newels??[]).map(p=>({
    id:p.id,type:'quarterNewel',name:p.name??(p.corner==='lower'?'Onderspil':'Bovenspil'),
    profile:p.aaFinished?'Stijl met afgeschuinde hoeken':'Rechthoekige spil',stock:[p.height,p.length,p.width],
    netVolume:p.volume,length:p.upperZ-p.lowerZ,part:p
  }));
  return [...treads, ...posts, ...railing];
}

const point = (x, y) => ({ x, y });
const line = (points, mode = 'wood', closed = true) => ({ points, mode, closed });
const diagram = (title, paths, note) => ({ title, paths, note });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const subtract = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (p, s) => ({ x: p.x * s, y: p.y * s, z: p.z * s });
function unit(v) { return scale(v, 1 / Math.hypot(v.x, v.y, v.z)); }

function treadViews(p) {
  const top = diagram('Bovenaanzicht', [
    line(p.contour), ...(p.tongues ?? []).map(t => line(t.points, 'joint')),
    line(p.nose, 'edge', false)
  ], p.tongues?.[0]?.fullContour ? 'Voorrand in blauw, ingekroosde tredekoppen in groen.' :
    p.tongues?.length ? 'Voorrand in blauw, insteeklippen in groen.' : 'De blauwe lijn geeft de voorrand aan.');
  const d = p.noseDetail, t = p.thickness;
  const cut = Math.min(Math.max(45, (d?.sizeMm ?? 0) * 2 + 15), p.depthAtWalkline ?? p.width);
  const form = d?.section?.map(q => point(q.inset, t - q.depth)) ?? [point(0, t)];
  const section = line([point(0, 0), ...form, point(cut, t), point(cut, 0)]);
  if (d?.kind === 'round') {
    // Exact 90-degree convex arc in the exported closed LWPOLYLINE.
    section.dxf = [[0, 0], [0, t - d.sizeMm, -Math.tan(Math.PI / 8)], [d.sizeMm, t], [cut, t], [cut, 0]];
    if (Math.abs(t - d.sizeMm) < 1e-8) section.dxf.shift();
  }
  return [top, diagram('Doorsnede loodrecht op de neus', [section],
    (d?.kind === 'round' ? 'Bovenrand R ' + mm(d.sizeMm) + ' mm.' :
     d?.kind === 'bevel' ? 'Bovenrand ' + mm(d.sizeMm) + ' × 45°.' : 'Haakse bovenrand.') +
     ' Afgebeeld tot ' + mm(cut) + ' mm achter de voorrand.')];
}

function uprightViews(p, index) {
  const stations = p.profileStations;
  const station = stations[Math.min(index, stations.length - 1)];
  const half = (s, side) => {
    const transverse = side * s.widthMm / 2;
    return point(s.atMm + (s.grade ?? 0) * transverse, transverse);
  };
  const outline = [...stations.map(s => half(s, 1)), ...[...stations].reverse().map(s => half(s, -1))];
  const sectionLine = line([half(station, 1), half(station, -1)], 'edge', false);
  const section=line(station.contour);
  if(station.section==='rond') {
    const r=station.widthMm/2, b=Math.tan(Math.PI/8);
    section.dxf=[[r,0,b],[0,r,b],[-r,0,b],[0,-r,b]];
  }
  return [
    diagram('Profielverloop langs de as', [line(outline), sectionLine],
      'Stations vanaf de voet op de hartlijn. De blauwe lijn markeert de getoonde doorsnede.'),
    diagram('Doorsnede op station ' + mm(station.atMm) + ' mm', [section],
      station.section + ' · ' + stockText([station.widthMm, station.depthMm]) + ' mm. ' +
      (Math.abs(station.grade??0)>1e-7?'Projectie van het schuine eindvlak langs de as.':'Gemeten dwars op de as.'))
  ];
}

// Project the actual centreline onto its plane of curvature. For a straight
// handrail use the vertical plane through the axis so the station length is true.
function railViews(p) {
  const path = p.axisPath, origin = path[0], axis = unit(subtract(path[1], origin));
  const points = path.map(v => subtract(v, origin));
  const normal = points.map(v => subtract(v, scale(axis, dot(v, axis))))
    .sort((a, b) => dot(b, b) - dot(a, a))[0];
  const vertical = { x: 0, y: 0, z: 1 };
  const crossAxis = dot(normal, normal) > 1e-10 ? unit(normal) : unit(subtract(vertical, scale(axis, axis.z)));
  const projection = points.map(v => point(dot(v, axis), dot(v, crossAxis)));
  const centreline=line(projection,'edge',false);
  if(p.railPiece==='transition' && projection.length>2 && p.bendAngleDeg>0){
    const a=projection[0],m=projection[Math.floor(projection.length/2)],b=projection.at(-1);
    const turn=Math.sign((m.x-a.x)*(b.y-m.y)-(m.y-a.y)*(b.x-m.x));
    centreline.dxf=[[a.x,a.y,turn*Math.tan(p.bendAngleDeg*Math.PI/720)],[b.x,b.y]];
  }
  return [
    diagram(p.railPiece === 'transition' ? 'Hartlijn in het buigvlak' : 'Hartlijn van het leuningdeel',
      [centreline], 'De as loopt van de beginkop naar de eindkop.'),
    diagram('Handlijst · dwarsdoorsnede', [line(p.profileContour)], 'Loodrecht op de leuningas. De bovenkant van het profiel ligt boven in de tekening.')
  ];
}

// Silhouette of a convex tongue projected onto one of the board's working planes.
function silhouette(points) {
  const sorted = [...points].sort((a,b) => a.x-b.x || a.y-b.y);
  const half = sequence => {
    const chain=[];
    for (const c of sequence) {
      while (chain.length>1) {
        const [a,b]=chain.slice(-2);
        if ((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)>1e-7) break;
        chain.pop();
      }
      chain.push(c);
    }
    return chain.slice(0,-1);
  };
  return [...half(sorted),...half(sorted.reverse())];
}

function winderRiserViews(p) {
  const frame=p.riserFrame;
  const local = v => {
    const d=subtract(v,frame.origin);
    return {x:dot(d,frame.xAxis),y:dot(d,frame.yAxis),z:dot(d,frame.zAxis)};
  };
  const feet=p.planPoints.map(v=>local({...v,z:frame.origin.z}));
  const body=[...feet,...feet.map(v=>({...v,z:p.finishedHeightMm??p.heightMm}))];
  const lips=(p.joineryFeatures??[]).map(f => {
    const tip=f.tipWorldContour??f.tongueWorldContour.map(v=>({
      x:v.x+f.tongueDepth*f.inward.x, y:v.y+f.tongueDepth*f.inward.y, z:v.z+f.tongueDepth*f.inward.z
    }));
    return [...f.tongueWorldContour,...tip].map(local);
  });
  const project=(view,a,b)=>view.map(v=>point(v[a],v[b]));
  const view=(a,b,outline)=>[line(outline),...lips.map(lip=>line(silhouette(project(lip,a,b)),'joint'))];
  const top=view('y','x',project(feet,'y','x'));
  let note=p.fullContour?'Zaagcontour van de hele plank, inclusief de koppen die in de bomen vallen.':'Kopvlakken en lippen in plankcoördinaten. Horizontaal naar links bij oplopen, verticaal naar de achterkant.';
  if(p.riserCornerCut) {
    const edge=project(p.riserCornerCut.edge.map(q=>local({...q,z:frame.origin.z})),'y','x');
    top.push(line(edge,'cut',false));
    const endpoints=edge.map(q=>'('+mm(q.x)+' / '+mm(q.y)+')').join(' en ');
    note='Zaagsnede aan de spilzijde door de volle plankhoogte. De eindpunten liggen op '+endpoints+' mm (lengte / dikte vanaf de ruwplanknul).';
  }
  return [
    diagram('Stootbord · bovenaanzicht',top,note),
    diagram('Stootbord · vooraanzicht',view('y','z',silhouette(project(body,'y','z'))),
      p.fullContour?'Hoogte vanaf de voet tot de volle bovenrand. Groen geeft het ingelaten hout aan.':'Hoogten vanaf de voet van het stootbord. De groene contouren geven de lippen aan.')
  ];
}

// The lower rear arris is coincident with the front of the board over its
// bearing height. Upper groove and tongue positions are projected from their
// actual machining contours into the vertical section at mid-tongue.
function rearContactView({part,lower,upper:upperHost}) {
  const {rearContact, heightMm:h, thicknessMm:t, riserFrame:frame} = part;
  const upper=part.joineryFeatures?.find(f=>f.face==='underside');
  const local=(p,axis)=>(p.x-frame.origin.x)*axis.x+(p.y-frame.origin.y)*axis.y;
  const centrePoints=upper?.tongueWorldContour??part.planPoints;
  const centre=centrePoints.reduce((sum,p)=>sum+local(p,frame.yAxis),0)/centrePoints.length;
  // Odd/even crossings keep separated intervals of a notched landing separate.
  function crossings(polygon) {
    const cuts=[];
    polygon.forEach((a,i)=>{
      const b=polygon[(i+1)%polygon.length],y0=local(a,frame.yAxis),y1=local(b,frame.yAxis);
      if ((y0>centre)===(y1>centre)) return;
      const r=(centre-y0)/(y1-y0),x0=local(a,frame.xAxis);
      const z=a.z===undefined ? 0 : a.z+r*(b.z-a.z)-frame.origin.z;
      cuts.push(point(x0+r*(local(b,frame.xAxis)-x0),z));
    });
    return cuts.sort((a,b)=>a.x-b.x);
  }
  function support(host,low,high,notch=[]) {
    if (!host) return [];
    const span=crossings(host.points);
    for (let i=0;i+1<span.length;i+=2) {
      if (span[i].x>low+.001 || span[i+1].x<high-.001) continue;
      const x0=Math.max(span[i].x,-3*host.thickness),x1=Math.min(span[i+1].x,t+3*host.thickness);
      if (x1<=x0) continue;
      const top=host.elevation-frame.origin.z,base=top-host.thickness;
      const roof=[];
      // Slice the actual profiled top facets, including a bevel or a round nose.
      for (const face of host.meshFaces??[]) {
        const planArea=face.reduce((sum,p,i)=>{const q=face[(i+1)%face.length];return sum+p.x*q.y-p.y*q.x;},0);
        if (planArea<=1e-7) continue;
        const hits=crossings(face),a=hits[0],b=hits.at(-1);
        if (!a || b.x-a.x<1e-7 || b.x<x0 || a.x>x1) continue;
        for (const x of [Math.max(a.x,x0),Math.min(b.x,x1)])
          roof.push(point(x,a.y+(b.y-a.y)*(x-a.x)/(b.x-a.x)));
      }
      roof.sort((a,b)=>b.x-a.x);
      const unique=roof.filter((p,j)=>!j || roof[j-1].x-p.x>1e-6);
      const profile=unique.length ? unique : [point(x1,top),point(x0,top)];
      return [line([point(x0,base),...notch,point(x1,base),...profile],'support')];
    }
    return [];
  }
  const finishedHeight=part.finishedHeightMm??h;
  const paths=[line([point(0,0),point(t,0),point(t,finishedHeight),point(0,finishedHeight)])];
  let note='De grijze vlakken tonen de aansluitende delen ter plaatse van het stootbord. De blauwe achterrand van '+
    rearContact.hostId+' heeft een contacthoogte van '+mm(rearContact.overlapMm)+' mm.';
  paths.unshift(...support(lower,0,0));
  if (upper) {
    const span=points=>points.map(p=>dot(subtract(p,frame.origin),frame.xAxis));
    const mouth=part.fullContour?crossings(upper.worldContour).map(p=>p.x):span(upper.worldContour);
    const tongue=part.fullContour?crossings(upper.tongueWorldContour).map(p=>p.x):span(upper.tongueWorldContour);
    const a=Math.min(...tongue), b=Math.max(...tongue);
    if(!part.fullContour) paths.push(line([point(a,h),point(b,h),point(b,h+upper.tongueDepth),point(a,h+upper.tongueDepth)],'joint'));
    const x0=Math.min(...mouth), x1=Math.max(...mouth);
    const notch=[point(x0,h),point(x0,h+upper.depth),point(x1,h+upper.depth),point(x1,h)];
    paths.unshift(...support(upperHost,x0,x1,notch));
    paths.push(line(part.fullContour ? notch : [point(0,h),...notch,point(t,h)],'edge',false));
    note+=part.fullContour ? ' Bovenrand '+mm(t)+' mm dik in '+upper.hostId+', groef '+mm(x1-x0)+' mm breed en '+mm(upper.depth)+' mm diep.'
      : ' Bovenlip in '+upper.hostId+', groefdiepte '+mm(upper.depth)+' mm.';
  } else if (part.upperButtHostId && upperHost?.points) {
    paths.unshift(...support(upperHost,0,t));
    paths.push(line([point(0,h),point(t,h)],'edge',false));
    note+=' De bovenrand sluit stuikend aan op '+upperHost.id+' op +'+mm(upperHost.elevation-upperHost.thickness)+' mm.';
  }
  paths.push(line([point(0,0),point(0,rearContact.overlapMm)],'edge',false));
  return {...diagram('Montagedoorsnede bij de achterrand',paths,note),showEnvelope:false};
}

export function timberViews(row, stationIndex = 0) {
  const views=partViews(row,stationIndex);
  return row.part.rearContact ? [...views,rearContactView(row)] : views;
}

function aaPostFaceView(post, face) {
  const {origin, normal, yAxis} = face;
  const transverse = p => (p.x-origin.x)*yAxis.x + (p.y-origin.y)*yAxis.y;
  // One long factory edge tapers slightly in plan. Select its real plane
  // before projecting the finished triangles onto the machine's XY plane.
  const edges = post.points.map((a,i) => {
    const b = post.points[(i+1)%post.points.length];
    const dx = b.x-a.x, dy = b.y-a.y, length = Math.hypot(dx,dy);
    return {a,b,dx,dy,length,dist:((a.x+b.x)*normal.x+(a.y+b.y)*normal.y)/2};
  });
  const edge = edges.filter(e=>e.length && Math.abs(e.dx*normal.x+e.dy*normal.y)<.01*e.length)
    .sort((a,b)=>b.dist-a.dist)[0];
  const onFace = p => Math.abs(edge.dx*(p.y-edge.a.y)-edge.dy*(p.x-edge.a.x))<.0001*edge.length;
  const surface = post.aaFinished.faces.filter(triangle=>triangle.every(onFace))
    .map(triangle=>ccw(integerPath(triangle.map(p=>point(p.z-post.lowerZ,transverse(p))))));
  const y0 = Math.min(transverse(edge.a),transverse(edge.b));
  const y1 = Math.max(transverse(edge.a),transverse(edge.b));
  const blank = [point(0,y0),point(face.length,y0),point(face.length,y1),point(0,y1)];
  const openings = combine([ccw(integerPath(blank))],surface,CT.ctDifference);
  return diagram('Bewerkte stijl · vlak '+face.label, [line(blank),...openings.map(r=>line(millimetres(r),'joint'))],
    'Gezien vanaf de frees. Voet links, X+ naar de kop. Groen markeert de huisopeningen tussen de kantbrekingen.');
}

function partViews(row, stationIndex) {
  if(row.type==='floorNosing') {
    const [length,depth,thickness]=row.stock;
    const rect=(width,height)=>line([point(0,0),point(width,0),point(width,height),point(0,height)]);
    const {planPoints,groovePlan,grooveDepthMm}=row.part;
    if(planPoints?.length && groovePlan?.length){
      const minX=Math.min(...planPoints.map(p=>p.x)),maxY=Math.max(...planPoints.map(p=>p.y));
      const bottom=p=>point(p.x-minX,maxY-p.y);
      return [diagram('Onderzijde welstuk',[line(planPoints.map(bottom)),line(groovePlan.map(bottom),'joint')],
        'Binnencontour is de sluitbordgroef van '+mm(grooveDepthMm)+' mm diep. X in de lengterichting.'),
        diagram('Kopse doorsnede',[rect(depth,thickness)],'Dikte aan het onbewerkte einde.')];
    }
    return [diagram('Bovenaanzicht welstuk',[rect(length,depth)],'Voorrand onder. Achterrand gelijk met de rug van het sluitbord.'),
      diagram('Doorsnee naar verdiepingsvloer',[rect(depth,thickness)],'Bovenzijde op afgewerkt vloerpeil.')];
  }
  if (row.type === 'tread') return treadViews(row.part);
  if (row.type === 'quarterNewel') {
    const post=row.part;
    if(post.aaFinished){
      const views=[diagram('Kopdoorsnede onbewerkte stijl',[line(post.points.map(p=>point(p.x-post.xMin,p.y-post.yMin)))],'Doorsnede van het uitgangshout.')];
      for(const face of newelFaceSetups(post)) views.push(aaPostFaceView(post,face));
      return views;
    }
    const rect=(x0,y0,x1,y1,mode)=>line([point(x0,y0),point(x1,y0),point(x1,y1),point(x0,y1)],mode);
    const faces=newelFaceSetups(post).map(face=>diagram(post.id+' · vlak '+face.label,[
      rect(0,0,face.length,face.width,'wood'),...face.pockets.flatMap(p=>p.strips.map(s=>rect(p.lower,s.from,p.upper,s.to,'joint')))
    ],'X vanaf de spilvoet. Dwarsrichting in het model ('+face.yAxis.x+', '+face.yAxis.y+').'));
    const dx=post.xMax-post.xMin,dy=post.yMax-post.yMin;
    return [...faces,...post.pockets.map(p=>diagram(post.id+' · huis '+p.treadId,[
      rect(0,0,dx,dy,'wood'),line(p.points.map(v=>point(v.x-post.xMin,v.y-post.yMin)),'joint')
    ],'Horizontale doorsnede van '+mm(p.lowerZ-post.lowerZ)+' tot '+mm(p.upperZ-post.lowerZ)+' mm vanaf de voet.'))];
  }
  if (row.type === 'handrail') return railViews(row.part);
  if (row.type === 'riser' || row.type === 'nosingStrip') {
    if (row.type==='riser' && row.part.planPoints && (row.part.riserCornerCut || row.part.fullContour || (row.part.direction && row.part.joineryFeatures?.length))) return winderRiserViews(row.part);
    const p=row.part, top=diagram('Plankvoet · bovenaanzicht',[line(p.faceContour)],'Lokale X langs de voorrand. Y loopt van de zichtzijde naar achteren.');
    if (row.type==='nosingStrip') return [top,diagram('Wellat · dwarsdoorsnede',[line(p.profileContour)],'Gemeten loodrecht op de lengteas van de wellat.')];
    if (p.joineryFeatures?.length) {
      const rectangle=(u0,v0,u1,v1,mode)=>line([point(u0,v0),point(u1,v0),point(u1,v1),point(u0,v1)],mode);
      const front=[rectangle(0,0,p.lengthMm,p.heightMm,'wood')];
      const side=[rectangle(0,0,p.thicknessMm,p.heightMm,'wood')];
      for(const {localTongueBox:[x0,x1,y0,y1,z0,z1]} of p.joineryFeatures) {
        front.push(rectangle(y0,z0,y1,z1,'joint'));
        side.push(rectangle(x0,z0,x1,z1,'joint'));
      }
      return [diagram('Aanzicht op stootbord en lippen',front,'X loopt naar links bij stijgen. Nulpunt op voet en schouder van het stootbord.'),
        diagram('Zijaanzicht lippen',side,'X loopt van de zichtzijde naar de achterkant. De lip ligt tussen de twee schouders.')];
    }
    const t=p.stockThicknessMm,h=p.stockWidthMm;
    return [top,diagram('Stootbord · dwarsdoorsnede',[line(p.profileContour??[point(0,0),point(t,0),point(t,h),point(0,h)])],
      p.profileContour?(p.developedHeightMm>p.heightMm+1e-6?'De doorsnede en ruwplank volgen de ontwikkelde lengte van het schuine stootbord.':'De doorsnede toont de hoogte van het verticale stootbord.'):
        'Verticale richting geeft de plankhoogte. Horizontale richting geeft de dikte.')];
  }
  return uprightViews(row.part, stationIndex);
}

export function viewBounds(view) {
  const points = view.paths.flatMap(p => p.points);
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

// The SVG is printed in a fixed metric viewport. The selected scale and the
// projected dimensions therefore also hold when measured on a full-size print.
export function layoutTimberView(view, width=120) {
  const b = viewBounds(view), spanX = b.x1 - b.x0, spanY = b.y1 - b.y0;
  const height = 65, drawWidth = width - 25, drawHeight = height - 15;
  const ratio = Math.max(spanX / drawWidth, spanY / drawHeight, 1);
  const magnitude = 10 ** Math.floor(Math.log10(ratio));
  const denominator = ([1, 2, 2.5, 4, 5, 7.5, 10].find(n => n * magnitude >= ratio - 1e-8) ?? 10) * magnitude;
  const left = (drawWidth - spanX / denominator) / 2 + 4, bottom = (drawHeight + spanY / denominator) / 2 + 4;
  const project = p => point(left + (p.x - b.x0) / denominator, bottom - (p.y - b.y0) / denominator);
  return { width, height, denominator, spanX, spanY, a: project(point(b.x0, b.y0)), b: project(point(b.x1, b.y1)),
    paths: view.paths.map(p => ({ ...p, svg: p.points.map(v => { const q = project(v); return q.x + ',' + q.y; }).join(' ') })) };
}

export function timberDetailDxf(row, views) {
  const drawing = new Drawing();
  drawing.setUnits('Millimeters');
  const layers = { wood: 'OSS-OMTREK', joint: row.type==='quarterNewel'?'OSS-SPILHUIS':'OSS-INSTEEKLIP', edge: 'OSS-REFERENTIE', support:'OSS-AANSLUITENDE-DELEN', cut:'OSS-SPILKOP-SNEDE' };
  if(views.some(view=>view.paths.some(p=>p.mode==='cut'))) drawing.addLayer(layers.cut,1,'CONTINUOUS');
  if (views.some(view=>view.paths.some(p=>p.mode==='support'))) drawing.addLayer(layers.support,8,'CONTINUOUS');
  for (const [name, color] of [[layers.wood, 7], [layers.joint, 3], [layers.edge, 5], ['OSS-PROFIEL', 2], ['OSS-MERK', 7]]) {
    drawing.addLayer(name, color, 'CONTINUOUS');
  }
  let nextX = 0;
  views.forEach((view, i) => {
    const b = viewBounds(view), delta = i === 0 ? 0 : nextX - b.x0;
    for (const shape of view.paths) {
      drawing.setActiveLayer(i === 1 && row.type!=='quarterNewel' ? 'OSS-PROFIEL' : layers[shape.mode]);
      // dxf-writer accepts an arc bulge on the starting vertex.
      const raw = shape.dxf ?? shape.points.map(p => [p.x, p.y]);
      drawing.drawPolyline(raw.map(([x, y, bulge]) => bulge ? [x + delta, y, bulge] : [x + delta, y]), shape.closed);
    }
    drawing.setActiveLayer('OSS-MERK');
    drawing.drawText(b.x0 + delta, b.y1 + 12, 4, 0, row.id + ' | ' + view.title + ' | mm');
    nextX = delta + b.x1 + 80;
  });
  return drawing.toDxfString();
}
