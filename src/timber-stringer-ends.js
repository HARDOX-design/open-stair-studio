import {signedMeshVolume} from './components/solids.js';

const EPS=1e-6; // millimetres
const delta=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const key=p=>[p.x,p.y,p.z].map(v=>Math.round(v/EPS)).join(',');
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2});
const interpolate=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});

let stringerEndsCore;
export function registerStringerEndsCore(calculate) {
  stringerEndsCore=calculate;
}

// Cut the existing faceted timber, keeping the intermediate points where a
// mitred face's diagonal crosses the plane. The same edge in both faces
// then has precisely the same vertex in the exported solid.
function horizontalCut(polygons,z,keepBelow) {
  if(polygons.every(loop=>loop.every(p=>keepBelow?p.z<=z+EPS:p.z>=z-EPS))) return polygons;
  const border=new Map(), result=[];
  for(const polygon of polygons) {
    const loop=[];
    for(const [i,a] of polygon.entries()) {
      const b=polygon[(i+1)%polygon.length];
      const da=a.z-z,db=b.z-z;
      if(keepBelow?da<=EPS:da>=-EPS) loop.push(a);
      if((da>EPS && db< -EPS)||(da< -EPS && db>EPS)) {
        const point=interpolate(a,b,da/(da-db));
        loop.push({...point,z});
      }
    }
    if(loop.length<3) continue;
    result.push(loop);
    for(const [i,p] of loop.entries()) {
      const q=loop[(i+1)%loop.length];
      if(Math.abs(p.z-z)>EPS || Math.abs(q.z-z)>EPS) continue;
      const a=key(p),b=key(q);
      if(!border.delete(a+'|'+b)) border.set(b+'|'+a,[q,p]);
    }
  }
  const edges=new Map([...border.values()].map(([a,b])=>[key(a),[a,b]]));
  while(edges.size) {
    const first=edges.keys().next().value, cap=[];
    let cursor=first;
    while(edges.has(cursor)) {
      const [a,b]=edges.get(cursor);
      cap.push(a);
      edges.delete(cursor);
      cursor=key(b);
    }
    if(cursor===first && cap.length>=3) result.push(cap);
  }
  return result;
}

function blankExtent(vertices,axis) {
  const offsets=vertices.map(p=>dot(p,axis));
  return Math.max(...offsets)-Math.min(...offsets);
}

// A flat foot bears on the finished floor. Extra lead is measured horizontally
// in front of the existing inside cheek. The top can be levelled at the upper
// floor while retaining the plumb face that butts against the trimmer.
export function finishTimberStringer(beam,stair,{foot=false,head=false,trimHead=head}={}) {
  if(!foot&&!head&&!trimHead) return beam;
  if(stringerEndsCore) {
    const {vertices,faces,housingOutline,grainDirection,stockDepthDirection,frame,side,length,width,thickness}=beam;
    const {type,twoQuarterLayout,stringerFootExtension,stringerTopFinish,floorHeight}=stair;
    const patch=stringerEndsCore({
      beam:{vertices,faces,housingOutline,grainDirection,stockDepthDirection,frame,side,length,width,thickness},
      stair:{type,twoQuarterLayout,stringerFootExtension,stringerTopFinish,floorHeight},foot,head,trimHead
    });
    if(patch.points) patch.svgPoints=patch.points.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ');
    return Object.keys(patch).length ? {...beam,...patch} : beam;
  }
  const original=beam.vertices, [a,b,c,d]=original;
  const run=Math.hypot(b.x-a.x,b.y-a.y);
  if(!(run>EPS)) return beam;
  const along={x:(b.x-a.x)/run,y:(b.y-a.y)/run,z:0};
  const grain=beam.grainDirection??beam.frame.axis;
  const down=beam.stockDepthDirection??beam.frame.down;
  const pitch=(b.z-a.z)/run;
  const fixedEnvelope=stair.type==='two_quarter_winder' && stair.twoQuarterLayout==='dimensioned';
  const extension=foot&&!fixedEnvelope ? Number(stair.stringerFootExtension)||0 : 0;
  const flush=trimHead && stair.stringerTopFinish==='floor-flush';
  const floor=Number(stair.floorHeight);
  const endTreatment={};
  if(foot) endTreatment.foot={extensionMm:extension,bearingLengthMm:0,frontHeightMm:a.z-pitch*extension,fixedEnvelope};
  if(head) endTreatment.head={finish:stair.stringerTopFinish??'plumb',levelMm:flush?floor:b.z,flatLengthMm:0};
  let changed=false;
  let out=beam;
  let issue;
  if(foot && extension>0 && a.z-pitch*extension<=EPS) issue='De gekozen voetuitloop bereikt de vloer met de bovenkant van de wang. Verkort de uitloop.';
  if(flush && Math.min(...original.filter(p=>Math.hypot(p.x-b.x,p.y-b.y)<EPS).map(p=>p.z))>=floor-EPS)
    issue='De vloerlijn laat geen hout over aan de loodrechte kop. Vergroot de wanghoogte of verklein het voorhout.';
  if(!issue && (extension>EPS || (flush && Math.max(...original.map(p=>p.z))>floor+EPS))) {
    const front=p=>Math.hypot(p.x-a.x,p.y-a.y)<EPS || Math.hypot(p.x-d.x,p.y-d.y)<EPS;
    const shifted=original.map(p=> extension>0 && front(p) ? {
      x:p.x-extension*along.x,y:p.y-extension*along.y,z:p.z<=EPS?0:p.z-extension*pitch
    } : p);
    let polygons=beam.faces.map(loop=>loop.map(i=>shifted[i]));
    if(extension) polygons=horizontalCut(polygons,0,false);
    if(flush) polygons=horizontalCut(polygons,floor,true);
    const vertices=[], indices=new Map();
    const index=p=>{
      const id=key(p);
      if(!indices.has(id)){indices.set(id,vertices.length);vertices.push(p);}
      return indices.get(id);
    };
    // The four upper plan corners are used throughout the timber code for
    // the inside/outside face, x-axis and actual plumb end stations.
    for(const p of shifted.slice(0,4)) index(flush?{...p,z:Math.min(floor,p.z)}:p);
    const faces=polygons.map(loop=>loop.map(index));
    const lateral={x:-along.y,y:along.x,z:0};
    const inner=faces.find(face=>face.every(i=>Math.abs(dot(delta(vertices[i],a),lateral))<EPS));
    const outline=vertices.slice(0,4).map(({x,y})=>({x,y}));
    if(beam.side<0 && !beam.frame) outline.reverse();
    const stockLength=blankExtent(vertices,grain),stockWidth=blankExtent(vertices,down);
    const ridgeStart=midpoint(shifted[0],shifted[3]), ridgeEnd=midpoint(shifted[1],shifted[2]);
    // Place the rail posts on the portion that still follows the pitch.
    const railEnd=flush && ridgeEnd.z>floor && ridgeStart.z<floor
      ? interpolate(ridgeStart,ridgeEnd,(floor-ridgeStart.z)/(ridgeEnd.z-ridgeStart.z))
      : {...ridgeEnd,z:flush?Math.min(floor,ridgeEnd.z):ridgeEnd.z};
    out={...beam,vertices,faces,meshFaces:polygons,housingOutline:inner,grainDirection:grain,
      topEdge:[{...ridgeStart,z:flush?Math.min(ridgeStart.z,floor):ridgeStart.z},railEnd],
      points:outline,svgPoints:outline.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' '),
      length:beam.frame?beam.length+extension*Math.hypot(1,pitch):stockLength,
      width:beam.frame?beam.width:stockWidth,stockLength,stockWidth,
      volume:signedMeshVolume(vertices,faces)/1e9,blankVolume:stockLength*stockWidth*beam.thickness/1e9};
    changed=true;
  }
  const lengthsAt=z=>{
    const contour=out.housingOutline.map(i=>out.vertices[i]).filter(p=>Math.abs(p.z-z)<EPS);
    return contour.length>1 ? blankExtent(contour,along) : 0;
  };
  if(foot) {
    endTreatment.foot.bearingLengthMm=lengthsAt(0);
    if(!issue && extension>0 && endTreatment.foot.bearingLengthMm<EPS)
      issue='De gekozen voetuitloop laat geen vlakke zool op de vloer over. Vergroot de uitloop of de wanghoogte.';
  }
  if(head && flush) endTreatment.head.flatLengthMm=lengthsAt(floor);
  if(!changed && !foot && !head) return beam;
  return {...out,endTreatment,...(issue?{endTreatmentIssue:issue}:{})};
}

export function stringerEndIssues(geometry) {
  return geometry.stringers.filter(b=>b.endTreatmentIssue).map(b=>({
    level:'error',reference:'Geometrische invoer',title:'Boombeëindiging past niet',
    detail:b.id+' · '+b.endTreatmentIssue
  }));
}
