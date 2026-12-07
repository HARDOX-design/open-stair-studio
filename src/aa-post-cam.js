import { fixture } from './cnc-fixture.js';
import Drawing from './workshop-dxf.js';
import clip from './contour-boolean.js';
import {cncIdentifier,defaultCam,validateCamField} from './housing-cam.js';
import {newelStockFaces} from './newel-cam.js';

// Geometry is in millimetres. G54 lies on the *nominal* side plane of a
// profiled post; do not touch off Y or Z on the arris of the chamfer.
let aaNcCore;
export function registerAaNewelNcCore(calculate) { aaNcCore=calculate; }

const eps=1e-7;
const postingAllowance=.00015; // XY is posted to four decimals.
const wallTolerance=.045; // maximum intentional lateral stair-step on a drafted wall
const f=n=>String(Number(n.toFixed(4)));
const xy=p=>'X'+f(p.x)+' Y'+f(p.y);
const rect=(x0,y0,x1,y1)=>[[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]];
const area=multi=>Math.abs(multi.reduce((sum,poly)=>sum+poly.reduce((acc,ring)=>
  acc+ring.reduce((a,[x,y],i)=>{const [u,v]=ring[(i+1)%ring.length];return a+x*v-y*u;},0)/2,0),0));

function faces(post){
  return newelStockFaces(post).map(({id,label,origin,yAxis,normal,length,width,thickness})=>({
    id,label,frame:{origin,xAxis:{x:0,y:0,z:1},yAxis,zAxis:normal},length,width,thickness,operations:[]
  }));
}

function toSide([x,y],face){
  const {origin,yAxis,zAxis}=face.frame,dx=x-origin.x,dy=y-origin.y;
  return {s:dx*yAxis.x+dy*yAxis.y,d:-dx*zAxis.x-dy*zAxis.y};
}
function toWorld(s,d,face){
  const {origin,yAxis,zAxis}=face.frame;
  return [origin.x+s*yAxis.x-d*zAxis.x,origin.y+s*yAxis.y-d*zAxis.y];
}

// A completed corner house may be L-shaped. Each working side has a flat
// stop accessible from its own mouth. Find the horizontal span parallel to
// this stop on each change of the footprint, interpolating both draft edges.
function bands(side,depth,anchor){
  const events=[0,...side.map(p=>p.d).filter(d=>d>eps && d<depth-eps),depth].sort((a,b)=>a-b);
  const slices=[];
  for(let i=1;i<events.length;i++){
    const d0=events[i-1],d1=events[i],mid=(d0+d1)/2;
    if(d1-d0<eps)continue;
    const crossing=[];
    for(const [j,a] of side.entries()){
      const b=side[(j+1)%side.length];
      if((a.d<mid)===(b.d<mid))continue;
      const at=d=>a.s+(d-a.d)*(b.s-a.s)/(b.d-a.d);
      crossing.push({mid:at(mid),from:at(d0),to:at(d1)});
    }
    crossing.sort((a,b)=>a.mid-b.mid);
    if(crossing.length<2 || crossing.length%2)return [];
    // On a deep wrap the tip may split in two when sliced from one
    // direction. Follow the branch ending at this floor; the return is
    // reached from the adjoining side. Its area is accounted separately.
    let distance=Infinity,pair;
    for(let j=0;j<crossing.length;j+=2){
      const gap=Math.max(0,crossing[j].mid-anchor,anchor-crossing[j+1].mid);
      if(gap<distance){distance=gap;pair=[crossing[j],crossing[j+1]];}
    }
    slices.push({d0,d1,left:pair[0],right:pair[1]});
  }
  return slices;
}

function setupCandidates(loop,face){
  const calculated=fixture({kind:'aaCandidates',outline:loop,face});
  if(calculated) return calculated.map(({depth,slices,strips})=>({face,depth,slices,covered:clip.union(...strips)}));
  const side=loop.map(p=>toSide(p,face));
  if(Math.min(...side.map(p=>p.d))>eps)return [];
  const floors=[];
  for(const [i,a] of side.entries()){
    const b=side[(i+1)%side.length];
    // A projection seen end-on from the opposite side is not a useful datum.
    if(a.d>eps && a.d<=face.thickness/2 && Math.abs(a.d-b.d)<eps && Math.abs(a.s-b.s)>.001)
      floors.push({depth:a.d,anchor:(a.s+b.s)/2});
  }
  return floors.flatMap(({depth,anchor})=>{
    const slices=bands(side,depth,anchor);
    if(!slices.length)return [];
    const strips=slices.map(({d0,d1,left,right})=>[[
      toWorld(left.from,d0,face),toWorld(right.from,d0,face),toWorld(right.to,d1,face),toWorld(left.to,d1,face)]]);
    return [{face,depth,slices,covered:clip.union(...strips)}];
  });
}

function chooseSides(post,mortise,allFaces){
  // Intersect with the theoretical sharp-edged blank for cutter approach.
  // Intersecting with the chamfered wood would mask a real mouth behind
  // its 1.5 mm arris, especially on the slightly skewed manufacturer face.
  const raw=clip.intersection([mortise.partnerPlan.map(p=>[p.x,p.y])],rect(post.xMin,post.yMin,post.xMax,post.yMax));
  if(raw.length!==1 || raw[0].length!==1)throw new Error('Onbereikbare contour bij '+mortise.partId+'.');
  const selected=fixture({kind:'aaSides',outline:raw[0][0].slice(0,-1),faces:allFaces,
    target:mortise.points.map(p=>[p.x,p.y]),partId:mortise.partId,postId:post.id});
  if(selected) return selected.map(({faceIndex,depth,slices})=>({face:allFaces[faceIndex],depth,slices}));
  const candidates=allFaces.flatMap(face=>setupCandidates(raw[0][0].slice(0,-1),face));
  const target=[mortise.points.map(p=>[p.x,p.y])];
  // Prefer a single approach when the second opening belongs to the same
  // straight cut. A genuinely wrapped tread needs both faces.
  const covers=parts=>area(clip.difference(target,...parts.map(p=>p.covered)))<.00005;
  const choices=candidates.map(c=>[c]);
  for(const [i,a] of candidates.entries())for(const b of candidates.slice(i+1)){
    if(a.face.id!==b.face.id)choices.push([a,b]);
  }
  const reach=parts=>Math.max(...parts.map(p=>p.depth));
  choices.sort((a,b)=>reach(a)-reach(b)||a.length-b.length);
  for(const choice of choices)if(covers(choice))return choice;
  throw new Error('De insteek van '+mortise.partId+' is niet volledig bereikbaar vanaf de zijvlakken van '+post.id+'.');
}

// Largest rectangle that this other tenon occupies from the mouth down to
// the cutting plane. A side that opens on a neighbour may take the cutter
// laterally without scooping a dogbone out of their common bearing surface.
function sharedOpening({candidate,mortise},depth){
  if(depth>candidate.depth+eps)return null;
  const {face,slices}=candidate;
  let ymin=-Infinity,ymax=Infinity;
  for(const {d0,d1,left,right} of slices){
    if(d0>=depth)break;
    const t=Math.min(1,(depth-d0)/(d1-d0));
    ymin=Math.max(ymin,left.from,left.from+(left.to-left.from)*t);
    ymax=Math.min(ymax,right.from,right.from+(right.to-right.from)*t);
  }
  return {xmin:mortise.lowerZ-face.frame.origin.z,xmax:mortise.upperZ-face.frame.origin.z,ymin,ymax};
}
function welcomes(openings,x1,x2,y1,y2){
  return openings.some(b=>Math.min(x1,x2)>=b.xmin-eps && Math.max(x1,x2)<=b.xmax+eps
    && Math.min(y1,y2)>=b.ymin-eps && Math.max(y1,y2)<=b.ymax+eps);
}

function operation(candidate,mortise,cam,others){
  const {face,depth,slices}=candidate, {partId,kind}=mortise;
  if (aaNcCore) {
    const z=face.frame.origin.z;
    return aaNcCore({kind:'aaOperation',partId,partKind:kind,faceLabel:face.label,
      length:face.length,width:face.width,depth,slices,lower:mortise.lowerZ-z,upper:mortise.upperZ-z,
      cam,allowance:postingAllowance,tolerance:wallTolerance,
      others:others.map(({candidate,mortise})=>({depth:candidate.depth,slices:candidate.slices,
        lower:mortise.lowerZ-z,upper:mortise.upperZ-z}))});
  }
  if(depth>cam.fluteLength+eps)throw new Error('De snijlengte is te kort voor '+partId+' op vlak '+face.label+'.');
  const lower=mortise.lowerZ-face.frame.origin.z,upper=mortise.upperZ-face.frame.origin.z;
  const radius=cam.toolDiameter/2,r=radius-postingAllowance;
  const openFoot=lower<eps,openHead=upper>face.length-eps;
  const xmin=openFoot?-radius:lower+r,xmax=openHead?face.length+radius:upper-r;
  if(xmin>xmax || upper<=lower || lower<-eps || upper>face.length+eps)
    throw new Error('Controleer de freesdiameter en de hoogte van het huis voor '+partId+'.');
  const levels=[];
  // Read all depths from the tip back to the mouth. If a wall leans behind
  // the cutter entry, its deeper envelope must be projected to the mouth.
  // The limited allowance prevents silent overcuts on unsupported edits.
  let futureLeft=Infinity,futureRight=-Infinity;
  for(const {d0,d1,left,right} of slices.toReversed()){
    const sweep=Math.max(Math.abs(left.to-left.from),Math.abs(right.to-right.from));
    const count=Math.max(1,Math.ceil((d1-d0)/cam.stepDown),Math.ceil(sweep/wallTolerance));
    for(let j=count;j>=1;j--){
      const lo=(j-1)/count,hi=j/count;
      const s0=left.from+(left.to-left.from)*lo,s1=left.from+(left.to-left.from)*hi;
      const t0=right.from+(right.to-right.from)*lo,t1=right.from+(right.to-right.from)*hi;
      const start=Math.min(s0,s1,futureLeft),end=Math.max(t0,t1,futureRight);
      if(Math.max(s0,s1)-start>wallTolerance+.0001 || end-Math.min(t0,t1)>wallTolerance+.0001)
        throw new Error('De schuine huiswand voor '+partId+' is ondersneden op vlak '+face.label+'.');
      futureLeft=start;futureRight=end;
      const openLeft=start<eps,openRight=end>face.width-eps;
      const ymin=openLeft?-radius:start+r,ymax=openRight?face.width+radius:end-r;
      if(ymin>ymax)throw new Error('De frees is te breed voor '+partId+' op vlak '+face.label+'.');
      const perimeter=[];
      const depth=d0+(d1-d0)*hi;
      const neighbours=others.map(o=>sharedOpening(o,depth)).filter(Boolean);
      for(const [x,y,dx,dy,closedX,closedY] of [
        [xmin,ymin,1,1,!openFoot,!openLeft],[xmax,ymin,-1,1,!openHead,!openLeft],
        [xmax,ymax,-1,-1,!openHead,!openRight],[xmin,ymax,1,-1,!openFoot,!openRight]]){
        perimeter.push({x,y});
        if(closedX&&closedY){
          const cx=dx>0?lower:upper,cy=dy>0?start:end;
          if(welcomes(neighbours,cx,cx+dx*cam.toolDiameter,cy,cy-dy*radius))
            perimeter.push({x,y:cy},{x,y});
          else if(welcomes(neighbours,cx,cx-dx*radius,cy,cy+dy*cam.toolDiameter))
            perimeter.push({x:cx,y},{x,y});
          else{
            if(cam.cornerMode!=='dogbone')throw new Error('Kies hoekontlasting (dogbone) voor de rechte kop van '+partId+'.');
            const shift=r*(1-1/Math.sqrt(2));
            perimeter.push({x:x-dx*shift,y:y-dy*shift},{x,y});
          }
        }
      }
      perimeter.push(perimeter[0]);
      // Run the long passes parallel to the post. Clear every layer,
      // including the plane at the full, possibly fractional housing depth.
      const rows=Math.max(1,Math.ceil((ymax-ymin)/(cam.toolDiameter*cam.stepoverPercent/100)));
      const path=[...perimeter];
      for(let k=0;k<=rows;k++){
        const y=ymin+(ymax-ymin)*k/rows;
        path.push({x:k%2?xmax:xmin,y},{x:k%2?xmin:xmax,y});
      }
      levels.push({depth,path});
    }
  }
  const {left,right}=slices[0];
  const contour=rect(lower,left.from,upper,right.from)[0].map(([x,y])=>({x,y}));
  const bottom=slices.at(-1);
  const floorContour=rect(lower,bottom.left.to,upper,bottom.right.to)[0].map(([x,y])=>({x,y}));
  return {partId,kind,lower,upper,depth,contour,floorContour,levels:levels.reverse()};
}

export function compileAaPostJob(post,model){
  if(!post?.aaMortises || !post.aaFinished)throw new Error('Kies een bewerkbare spil uit een AA-kwarttrap.');
  const cam={};
  for(const key of Object.keys(defaultCam))cam[key]=validateCamField(key,model.cam?.[key]??defaultCam[key]);
  if(cam.plungeFeed>cam.cutFeed || cam.stepDown>cam.fluteLength)
    throw new Error('Controleer de insteekvoeding en de diepte per gang van de spilfrees.');
  const hand=model.stair.turnDirection==='right'?'rechtsom':'linksom';
  const fileStem=[model.project?.number,model.project?.revision&&'rev-'+model.project.revision,post.id,hand,'spilhuizen']
    .filter(Boolean).map(s=>cncIdentifier(s,80,true)).join('_');
  const allFaces=faces(post);
  const housings=allFaces.map(()=>[]);
  for(const m of post.aaMortises){
    for(const candidate of chooseSides(post,m,allFaces))
      housings[allFaces.indexOf(candidate.face)].push({candidate,mortise:m});
  }
  for(const [i,face] of allFaces.entries()){
    const cuts=housings[i];
    face.operations=cuts.map(c=>operation(c.candidate,c.mortise,cam,cuts.filter(other=>other!==c)));
  }
  return {postId:post.id,fileStem,stock:{plan:post.points,lowerZ:post.lowerZ,upperZ:post.upperZ},
    cam,wallToleranceMm:wallTolerance,cornerReliefMm:cam.toolDiameter/2*(1-1/Math.sqrt(2))+postingAllowance,
    setups:allFaces.filter(face=>face.operations.length)};
}

export function writeAaPostNc(job,setup){
  const {cam}=job,{origin,yAxis}=setup.frame;
  const lines=['(Open Stair Studio - AA newel mortises - '+cncIdentifier(job.fileStem)+')',
    '(Setup '+setup.id+' face up. Preprofiled chamfered stock. G54 Z0 on nominal side plane.)',
    '(X0 at foot, X+ toward head. Y0 at theoretical arris. Allow one tool diameter around the stock.)',
    '(World origin mm '+[origin.x,origin.y,origin.z].map(f).join(' ')+'. Y+ world XY '+f(yAxis.x)+' '+f(yAxis.y)+'.)',
    '(Centre-cut flat end mill diameter '+f(cam.toolDiameter)+' mm. Verify indexed position at each setup.)',
    'G21 G17 G90 G94 G97 G40 G49 G80 G61 G54','G0 Z'+f(cam.safeZ),'M3 S'+f(cam.spindleSpeed)];
  for(const op of setup.operations){
    lines.push('(Housing '+cncIdentifier(op.partId)+' '+op.kind+' depth '+f(op.depth)+' mm)');
    for(const {depth,path} of op.levels){
      lines.push('G0 '+xy(path[0]),'G1 Z-'+f(depth)+' F'+f(cam.plungeFeed));
      for(const [i,p] of path.slice(1).entries())lines.push('G1 '+xy(p)+(i===0?' F'+f(cam.cutFeed):''));
      lines.push('G0 Z'+f(cam.safeZ));
    }
  }
  return [...lines,'M5','M2',''].join('\n');
}

export function writeAaPostDxf(job,setup){
  const drawing=new Drawing();
  drawing.setUnits('Millimeters');
  function polygon(name,color,points){
    drawing.addLayer(name,color,'CONTINUOUS');
    drawing.setActiveLayer(name);
    drawing.drawPolyline(points,true);
  }
  polygon('OSS-SPIL-'+setup.id,7,rect(0,0,setup.length,setup.width)[0]);
  for(const [i,op] of setup.operations.entries()){
    const suffix=(i+1)+'-'+cncIdentifier(op.partId)+'-'+f(op.depth)+'mm';
    polygon('OSS-HUIS-'+suffix,3,op.contour.map(p=>[p.x,p.y]));
    if(op.floorContour.some((p,j)=>Math.abs(p.y-op.contour[j].y)>.0001))
      polygon('OSS-HUISBODEM-'+suffix,5,op.floorContour.map(p=>[p.x,p.y]));
  }
  return drawing.toDxfString();
}
