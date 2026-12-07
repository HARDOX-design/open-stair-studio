import {supplierLayout} from './supplier-model.js';
import sections from './aa-stringer-sections.json' with {type:'json'};
import {sawnWinderPlank,interpolate} from './sawn-winder-plank.js';
import {cutFullContourStock} from './full-contour-solid.js';
import {ccw,combine,CT,integerPath,millimetres} from './clipper-paths.js';

const roles=['outer-entry','outer-exit','inner-entry','inner-exit'];
const names=['Buitenwang ondervlucht','Buitenwang bovenvlucht','Binnenwang ondervlucht','Binnenwang bovenvlucht'];
const intersection=(first,second)=>combine([ccw(integerPath(first))],[ccw(integerPath(second))],CT.ctIntersection).map(millimetres);
const area=p=>Math.abs(p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a.x*b.y-b.x*a.y;},0))/2;
const round=n=>Math.round(n*1e4)/1e4;

function blank(stair,layout,role,profile){
  const hand=stair.turnDirection==='right'?-1:1, outer=role.startsWith('outer'), entry=role.endsWith('entry');
  const side=outer?-hand:hand,axis=entry?'x':'y',cross=entry?'y':'x';
  // The active support stations are registered to the nearest micron.
  const mm=n=>Math.round(n*1000)/1000;
  layout.map.preload?.(axis,[...profile.upper,...profile.lower].map(([s])=>mm(s)));
  const face=layout.map(cross,mm(profile.inside));
  const world=(s,z,d)=>entry?{x:s,y:hand*face+side*d,z}:{x:face-side*hand*d,y:hand*s,z};
  let upper,lower,shoulder;
  if(supplierLayout){
    const mapped=line=>line.map(([s])=>layout.map(axis,mm(s)));
    const section=supplierLayout({kind:'section',aa:true,stair,role,profile,
      mappedUpper:mapped(profile.upper),mappedLower:mapped(profile.lower)});
    if(section.issue)throw new Error(section.issue);
    ({upper,lower,shoulder}=section);
  }else{
    const heightScale=stair.floorHeight/2960;
    const mapLine=(line,top)=>line.map(([s,z])=>{
      const upper=interpolate(profile.upper,s);
      // The depth control scales the section perpendicular to the original saw line.
      const scaled=upper*heightScale-(upper-z)*heightScale*(stair.stringerDepth/280);
      return [layout.map(axis,mm(s)),Math.max(0,Math.min(stair.floorHeight,(top?z*heightScale:scaled)+(stair.stringerUpstand??0)))];
    });
    upper=mapLine(profile.upper,true),lower=mapLine(profile.lower,false);
    // The source plates overlap at the return. The 12 mm lead of the upper
    // flight therefore needs a real rebate on the inside of the lower flight.
    if(role==='outer-entry'){
      shoulder=upper.at(-1)[0]-stair.stringerThickness;
      const trim=line=>{
        const tip=[shoulder,interpolate(line,shoulder)];
        line.splice(line.findIndex(([s])=>s>=shoulder-.0002),line.length,tip);
      };
      trim(upper);trim(lower);
    }
  }
  const beam=sawnWinderPlank(stair,{role,side,number:entry?1:2,name:names[roles.indexOf(role)]},
    upper,lower,world,shoulder,12);
  beam.sawnProfile.aaSection={axis,sign:entry?1:hand,upper,lower};
  if(role==='outer-exit')beam.sawnProfile.fitFace={point:world(upper[0][0],0,0),inward:{x:0,y:hand,z:0}};
  return beam;
}

function housing(beam,part){
  const {normal,outline}=beam.sawnProfile;
  const origin=outline[0],along={x:-normal.y,y:normal.x};
  const s=p=>(p.x-origin.x)*along.x+(p.y-origin.y)*along.y;
  const depth=p=>(origin.x-p.x)*normal.x+(origin.y-p.y)*normal.y;
  const world=(u,z)=>({x:origin.x+along.x*u,y:origin.y+along.y*u,z});
  const netSection=outline.map(p=>({x:s(p),y:p.z}));
  const pockets=[];
  for(const seat of intersection(part.points,beam.points)){
    if(area(seat)<.01)continue;
    const d=Math.min(beam.thickness,round(Math.max(...seat.map(depth))));
    if(d<.002)continue;
    const lo=Math.min(...seat.map(s)),hi=Math.max(...seat.map(s));
    const section=[{x:lo,y:part.lower},{x:hi,y:part.lower},{x:hi,y:part.upper},{x:lo,y:part.upper}];
    if(!intersection(section,netSection).some(p=>area(p)>.01))continue;
    pockets.push({id:beam.id+'__'+part.id,partId:part.id,kind:part.kind,depth:d,
      seatedPlan:seat,worldContour:section.map(p=>world(p.x,p.y))});
  }
  return pockets;
}

// Adjacent tread and closure housings can share both depth and part of an
// edge. Union their outlines in the cheek plane before making a cutter:
// two coincident 3D walls can survive a Boolean as a zero-width filament.
function cutters(profile){
  const {axis}=profile.aaSection,other=axis==='x'?'y':'x',face=profile.outline[0][other];
  const inward={x:-profile.normal.x,y:-profile.normal.y,z:0};
  return [...Map.groupBy(profile.aaHousings,p=>p.depth)].flatMap(([depth,pockets])=>{
    const contours=pockets.map(p=>ccw(integerPath(p.worldContour.map(q=>({x:q[axis],y:q.z})))));
    return combine(contours,[],CT.ctUnion).map(loop=>({inward,pocket:{depth,worldContour:
      millimetres(loop).map(p=>({[axis]:p.x,[other]:face,z:p.y}))}}));
  });
}

export function buildAaQuarterStringers(stair,treads,layout){
  const src=sections[stair.singleQuarterModel];
  const parts=treads.map(t=>({id:t.id,kind:'tread',points:t.points,lower:t.elevation-t.thickness,upper:t.elevation}));
  parts.push({id:stair.mark+'-UIT-WS',kind:'floorNosing',points:layout.floorNosingPlan,
    lower:stair.floorHeight-stair.treadThickness,upper:stair.floorHeight});
  const closure=layout.exitRiserSeat;
  parts.push({id:stair.mark+'-V1-UIT-SB',kind:'riser',points:closure.points,lower:closure.lowerZ,upper:closure.upperZ});
  return roles.filter(role=>src[role]).map(role=>{
    const beam=blank(stair,layout,role,src[role]),profile=beam.sawnProfile;
    let tools;
    if(supplierLayout){
      const joints=supplierLayout({kind:'aaBeamJoints',parts,posts:layout.newels.map(({id,points})=>({id,points})),
        beam:{id:beam.id,thickness:beam.thickness,points:beam.points},normal:profile.normal,
        outline:profile.outline,axis:profile.aaSection.axis});
      if(joints.issue)throw new Error(joints.issue);
      profile.aaHousings=joints.pockets;profile.aaPostIds=joints.posts;tools=joints.cutters;
    }else{
      profile.aaHousings=parts.flatMap(p=>housing(beam,p));
      profile.aaPostIds=layout.newels.filter(p=>intersection(p.points,beam.points).some(loop=>area(loop)>.01)).map(p=>p.id);
      tools=cutters(profile);
    }
    if(profile.aaHousings.length){
      const finished=cutFullContourStock(beam,tools);
      beam.aaFinished=finished;
      beam.meshFaces=finished.faces;
      beam.volume=finished.volume;
    }
    return beam;
  });
}

export function aaPostStringerCuts(post,beams){
  if(supplierLayout){
    const cuts=supplierLayout({kind:'aaPostBeams',post:{points:post.points},beams:beams
      .filter(b=>b.sawnProfile.aaPostIds.includes(post.id))
      .map(b=>({id:b.id,points:b.points,section:b.sawnProfile.aaSection}))});
    if(cuts.issue)throw new Error(cuts.issue);
    return cuts.cuts;
  }
  return beams.filter(b=>b.sawnProfile.aaPostIds.includes(post.id)).flatMap(b=>{
    const {axis,sign,upper,lower}=b.sawnProfile.aaSection;
    const pos=p=>p[axis]*sign;
    return intersection(post.points,b.points).filter(p=>area(p)>.01).map(points=>{
      const from=Math.min(...points.map(pos)),to=Math.max(...points.map(pos));
      // The tops and bottoms of the tenons are horizontal over the seated
      // stock. At the post face the IFC datum rounding can sample the
      // take-off of the sloping shoulder by a few micrometres.
      const lowerZ=Math.min(...[from,to].map(s=>interpolate(lower,s)));
      const upperZ=Math.max(...[from,to].map(s=>interpolate(upper,s)));
      return {partId:b.id,kind:'stringer',points:b.points,lowerZ,upperZ,inward:{x:0,y:0,z:1},
        pocket:{worldContour:points.map(p=>({...p,z:lowerZ+.1})),depth:upperZ-lowerZ-.1}};
    });
  });
}
