import { integerPath, millimetres, ccw, CT, combine, offset } from './clipper-paths.js';
import { prism } from './components/solids.js';
import { riserStock } from './timber-riser.js';
import { insideFinishedContour } from './housing-cam.js';
import { pointOnHousingFrame } from './housings.js';

const EPS=1e-6;
const up={x:0,y:0,z:1};
const dot=(p,q)=>p.x*q.x+p.y*q.y+(p.z??0)*(q.z??0);
const relative=(p,q)=>({x:p.x-q.x,y:p.y-q.y,z:(p.z??0)-(q.z??0)});
const moved=(p,d,s)=>({x:p.x+d.x*s,y:p.y+d.y*s,z:(p.z??0)+(d.z??0)*s});
const travel=(depth,clearance)=>depth-Math.min(depth/4,clearance/2);
const area=loop=>Math.abs(loop.reduce((s,a,i)=>{
  const b=loop[(i+1)%loop.length];
  return s+a.x*b.y-b.x*a.y;
},0))/2;
const ring=points=>[ccw(integerPath(points))];
const extent=(points,measure)=>{
  const values=points.map(measure);
  return [Math.min(...values),Math.max(...values)];
};
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);

// A stringer can have plumb or mitred ends and a horizontal bearing foot.
// Its footprint bounds which piece actually receives the board at a corner.
function hull(points) {
  const sorted=[...points].sort((a,b)=>a.x-b.x||a.y-b.y);
  const half=row=>{
    const result=[];
    for(const p of row) {
      while(result.length>1 && cross(result.at(-2),result.at(-1),p)<=EPS) result.pop();
      result.push(p);
    }
    return result.slice(0,-1);
  };
  return [...half(sorted),...half(sorted.toReversed())];
}

function clip(points,measure) {
  const output=[];
  points.forEach((a,i)=>{
    const b=points[(i+1)%points.length],da=measure(a),db=measure(b);
    if(da>=0) output.push(a);
    if(da*db<0) {
      const t=da/(da-db);
      output.push({x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y)});
    }
  });
  return output;
}

function tidyContour(points) {
  const loop=points.filter((p,i)=>Math.hypot(p.x-points.at(i-1).x,p.y-points.at(i-1).y)>1e-5);
  for(let i=loop.length-1; i>=0 && loop.length>3; i--) {
    const prev=loop.at(i-1),p=loop[i],next=loop[(i+1)%loop.length];
    if(Math.abs(cross(prev,p,next))<=1e-5*Math.hypot(next.x-prev.x,next.y-prev.y)) loop.splice(i,1);
  }
  return loop;
}

// Keep a clipped groove on the actual sawn edge after the integer boolean.
// Otherwise a few millionths of a millimetre can leave a paper-thin strip
// in a shared BIM edge or misclassify an open end as a stopped groove.
function onSawEdge(p,outline) {
  for(const q of outline) if(Math.hypot(q.x-p.x,q.y-p.y)<.0001) return q;
  for(const [i,a] of outline.entries()) {
    const b=outline[(i+1)%outline.length],dx=b.x-a.x,dy=b.y-a.y;
    const along=((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy);
    if(!(along>=0 && along<=1)) continue;
    const q={x:a.x+along*dx,y:a.y+along*dy};
    if(Math.hypot(q.x-p.x,q.y-p.y)<.0001) return q;
  }
  return null;
}

// A through edge at the foot or landing shoulder can put some of the fit
// allowance in air. Retain the stock over the full cutter travel, including
// timber behind an oblique end cut. Nominal face and bed contacts are checked
// separately against their actual cross sections.
function stockSection(job,contour,from,to) {
  if(job.partContour) {
    const pieces=combine(ring(contour),ring(job.partContour),CT.ctIntersection);
    return pieces.length===1 ? tidyContour(millimetres(pieces[0]).map(p=>onSawEdge(p,job.partContour)??p)) : [];
  }
  let section=contour;
  for(const {a,b,c,d} of job.stockPlanes) {
    if(Math.hypot(a,b)<EPS) continue;
    const limit=d+Math.max(c*from,c*to);
    section=clip(section,p=>limit-a*p.x-b*p.y);
  }
  return tidyContour(section);
}

function mountedEnds(part,beams,depth) {
  const plan=part.planPoints,axis=part.riserFrame.xAxis;
  const [front,back]=extent(plan,p=>dot(p,axis));
  const contacts=[];
  for(const {job,footprint} of beams) {
    const normal=job.frame.zAxis,along={x:-normal.y,y:normal.x};
    const depthAt=p=>-dot(relative(p,job.frame.origin),normal);
    const [start,end]=extent(footprint,p=>dot(p,along));
    const onEnd=plan.some((a,i)=>{
      const b=plan[(i+1)%plan.length];
      if(Math.abs(depthAt(a))>EPS||Math.abs(depthAt(b))>EPS) return false;
      const u=dot(a,along),v=dot(b,along);
      // The outward normal of this counter-clockwise edge faces the cheek.
      return u-v>EPS && Math.min(end,u)-Math.max(start,v)>EPS;
    });
    if(!onEnd) continue;
    let insert=clip(footprint,p=>depth-depthAt(p));
    insert=clip(insert,p=>dot(p,axis)-front);
    insert=clip(insert,p=>back-dot(p,axis));
    if(insert.length<3 || area(insert)<EPS) continue;
    contacts.push({job,insert,depthAt,along});
  }
  return contacts;
}

function supportMap(geometry,stair) {
  const supports=new Map();
  for(const flight of geometry.flights) {
    const treads=geometry.treads.filter(t=>t.flightIndex===flight.index);
    let lower=geometry.landings.find(p=>p.level===flight.firstRiser);
    for(const upper of treads) {
      supports.set(upper.id+'-SB',{flight,upper,lower});
      lower=upper;
    }
    const upper=geometry.landings.find(p=>p.level===flight.firstRiser+flight.risers);
    supports.set(stair.mark+'-V'+(flight.index+1)+'-UIT-SB',{flight,upper,lower});
  }
  return supports;
}

export function buildFullRiserJoinery(geometry,stair,housings,parts,grooveDepth,clearance) {
  const pockets=[],issues=[],supports=supportMap(geometry,stair);
  const buttTop=stair.riserJoint==='rear-butt';
  const beams=(housings?.beams??[]).filter(j=>j.profile!=='cut').map(job=>{
    const beam=geometry.stringers.find(b=>b.id===job.id);
    return {job,footprint:hull(beam.vertices??beam.meshFaces.flat())};
  });
  const prepared=parts.map(part=>{
    if(part.role!=='riser') return part;
    const {flight,upper,lower}=supports.get(part.id);
    const issue=(code,message,hostId)=>issues.push({level:'error',code,message:part.id+' · '+message,riserId:part.id,hostId});
    const base=part.riserFrame.origin.z,shoulder=base+part.heightMm;
    const high=shoulder+(upper && !buttTop?travel(grooveDepth,clearance):0);
    const depth=housings?.settings.depth??0,sideTravel=travel(depth,clearance);
    const flightBeams=beams.filter(b=>b.job.flightIndex===flight.index);
    const contacts=mountedEnds(part,flightBeams,sideTravel);
    let outline=ring(part.planPoints);
    for(const {insert,job,depthAt} of contacts) {
      // Bridge coincident integer-grid seams only at the mouth. Extending
      // along the board width preserves both faces of an oblique board.
      const side=part.riserFrame.yAxis;
      const across=Math.sign(dot(side,job.frame.zAxis))*.001;
      const overlap=insert.filter(p=>Math.abs(depthAt(p))<EPS).map(p=>moved(p,side,across));
      outline=combine(outline,ring(hull([...insert,...overlap])),CT.ctUnion);
    }
    if(contacts.length) {
      for(const post of geometry.newels??[]) {
        if(post.lowerZ<high && post.upperZ>base) outline=combine(outline,ring(post.points),CT.ctDifference);
      }
      if(outline.length!==1) {
        issue('riser-saw-contour','De eindcontour levert geen doorlopende stootbordplank op.');
        return part;
      }
    }
    const nominal=part.riserFrame;
    const projected=tidyContour(contacts.length?millimetres(outline[0]):part.planPoints).map(p=>{
      const along=dot(relative(p,nominal.origin),nominal.xAxis);
      const edge=along<part.thicknessMm/2?0:part.thicknessMm;
      return Math.abs(along-edge)<.0001 ? moved(p,nominal.xAxis,edge-along) : p;
    });
    // Projecting a radial head onto the saw plane can bring two distinct
    // integer-grid vertices onto the same line at the very same point.
    const plan=part.planTongues?.length?tidyContour(projected):projected;
    const height=high-base;
    const stock=riserStock(plan,part.riserFrame.xAxis,height,part.thicknessMm,base);
    const frame=stock.riserFrame,features=[],notes=[];
    if(upper && !upper.frontEdge && stair.landingFrame==='perimeter') {
      const members=geometry.landingFrame?.filter(beam=>beam.landingId===upper.id)??[];
      if(!members.length) issue('riser-landing-frame-size','Er is onvoldoende ruimte achter het stootbord voor het bordesraam.',upper.id);
      for(const member of members) {
        const [bottom,top]=extent(member.faces.flat(),p=>p.z);
        if(bottom>=high-EPS || top<=base+EPS) continue;
        if(combine(ring(plan),ring(member.points),CT.ctIntersection).length)
          issue('riser-landing-rim','Het stootbord doorsnijdt randligger '+member.id+'.',member.id);
      }
    }
    function register(host,kind,face,inward,depth,cut,root,tip,cutArea,extra={}) {
      const id=host.id+'__'+part.id+'__'+face;
      const feature={id,hostId:host.id,hostKind:kind,treadId:part.id,riserId:part.id,face,
        fullContour:true,inward,depth,worldContour:cut,tongueWorldContour:root,tipWorldContour:tip,
        tongueDepth:travel(depth,clearance),volumeM3:cutArea*depth/1e9,openEdge:false,...extra};
      if(kind==='stringer') {
        feature.beamId=host.id;
        feature.contour=cut.map(p=>{const v=relative(p,host.frame.origin);return {x:dot(v,host.frame.xAxis),y:dot(v,host.frame.yAxis)};});
        feature.openEdge=(host.laminated || (buttTop && host.sawn)) ? !insideFinishedContour(feature.contour,host.outline) : host.stockPlanes.some(({a,b,c,d})=>Math.abs(c)<1-EPS &&
          feature.contour.some(p=>a*p.x+b*p.y+Math.max(0,-c*depth)>=d-EPS));
      }
      pockets.push(feature);
      const local=[...root,...tip].map(p=>relative(p,frame.origin));
      features.push({...feature,pocketId:id,localTongueBox:[frame.xAxis,frame.yAxis,up].flatMap(axis=>extent(local,p=>dot(p,axis)))});
    }
    if(upper && !buttTop) {
      const host=housings?.treads.find(t=>t.id===upper.id)??upper;
      const hostPoly=ring(host.points);
      const material=combine(ring(plan),hostPoly,CT.ctIntersection);
      const groove=combine(offset(ring(plan),clearance/2),hostPoly,CT.ctIntersection);
      if(material.length!==1 || groove.length!==1) {
        issue('riser-groove-stock','De bovenkant vormt geen doorlopende groef in '+host.id+'.',host.id);
      } else {
        const atZ=(points,z)=>points.map(p=>({...p,z}));
        const root=tidyContour(millimetres(material[0])).map(p=>onSawEdge(p,plan)??p);
        const edges=tidyContour(millimetres(groove[0]));
        let openEdge=false;
        const cut=edges.map(p=>{
          const projected=onSawEdge(p,host.points);
          if(projected) openEdge=true;
          return projected??p;
        });
        let roof=host.thickness;
        if(host.frontEdge && ['bevel','round'].includes(stair.noseProfile)) {
          const r=stair.noseSize;
          const near=Math.max(0,Math.min(r,...cut.map(p=>dot(relative(p,host.frontEdge[0]),host.direction))));
          roof-=r-(stair.noseProfile==='round'?Math.sqrt(2*r*near-near*near):near);
        }
        if(grooveDepth>=roof-EPS) issue('riser-groove-roof','De ondergroef doorsnijdt het bovenvlak van '+host.id+'.',host.id);
        register(host,host.frontEdge?'tread':'landing','underside',up,grooveDepth,atZ(cut,shoulder),
          atZ(root,shoulder),atZ(root,high),area(cut),{openEdge});
      }
    } else if(!upper && !part.floorNosingId) notes.push('De bovenzijde sluit aan op de bouwkundige vloer.');
    for(const {job,insert,depthAt,along} of contacts) {
      const inward={x:-job.frame.zAxis.x,y:-job.frame.zAxis.y,z:0};
      const u=p=>dot(relative(p,job.frame.origin),along);
      const outlineAt=(points,z0,z1,offset=0)=>{
        const [a,b]=extent(points,u);
        const start=moved(job.frame.origin,inward,offset);
        return [[a,z0],[b,z0],[b,z1],[a,z1]].map(([v,z])=>({...moved(start,along,v),z}));
      };
      const actual=combine(ring(insert),ring(plan),CT.ctIntersection);
      if(!actual.length) continue;
      const end=millimetres(actual[0]),mouth=end.filter(p=>Math.abs(depthAt(p))<1e-4);
      const far=Math.max(...end.map(depthAt));
      const tip=end.filter(p=>Math.abs(depthAt(p)-far)<1e-4);
      if(mouth.length<2 || far<EPS) continue;
      const [u0,u1]=extent(end,u),allow=clearance/2;
      const cutBase=base-allow,cutTop=high+allow;
      let cut=outlineAt([moved(job.frame.origin,along,u0-allow),moved(job.frame.origin,along,u1+allow)],cutBase,cutTop);
      const root=outlineAt(mouth,base,high),endFace=outlineAt(tip,base,high,far);
      let cutArea=(u1-u0+clearance)*(cutTop-cutBase);
      if(buttTop) {
        const {origin,xAxis,yAxis}=job.frame;
        const onFace=points=>points.map(p=>{const v=relative(p,origin);return {x:dot(v,xAxis),y:dot(v,yAxis)};});
        const section=stockSection(job,onFace(cut),0,depth);
        if(section.length<3 || area(section)<EPS) {
          issue('riser-cheek-stock','De stootbordkop bereikt geen wanghout bij '+job.id+'.',job.id);
          continue;
        }
        for(const [points,inset] of [[root,0],[endFace,far]]) {
          const face=onFace(points);
          if(area(face)-area(stockSection(job,face,inset,inset))>.01) {
            issue('riser-cheek-edge','De volle stootbordkop valt gedeeltelijk buiten het wanghout van '+job.id+'. Controleer het wangverloop.',job.id);
            break;
          }
        }
        cut=section.map(p=>pointOnHousingFrame(job.frame,p));
        cutArea=area(section);
      }
      register(job,'stringer','inside',inward,depth,cut,root,endFace,cutArea,
        {tongueDepth:Math.min(sideTravel,far),sharedWithTreads:[lower?.id,upper?.id].filter(Boolean)});
    }
    if(buttTop && !geometry.dimensions.family.winder) {
      for(const {job} of flightBeams) {
        if(features.some(f=>f.hostId===job.id)) continue;
        if(upper) issue('riser-cheek-missing','De stootbordkop heeft geen aansluiting op '+job.id+'.',job.id);
        else notes.push('Het sluitbord valt buiten de kop van '+job.id+'.');
      }
    }
    return {...part,...stock,fullContour:true,finishedHeightMm:height,developedHeightMm:height,
      ...(buttTop?{upperButtHostId:upper?.id??part.floorNosingId,buttContactPlan:part.buttContactPlan??part.planPoints}:{}),
      profileName:buttTop?'Stootbord met volle wangkoppen, boven stuikend':'Stootbord met volle kop en bovenrand',faces:prism(plan,base,high),
      volumeM3:area(plan)*height/1e9,joineryFeatures:features,jointNotes:notes};
  });
  return {parts:prepared,pockets,issues};
}
