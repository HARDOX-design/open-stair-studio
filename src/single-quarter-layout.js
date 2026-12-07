import {stationLookup,supplierPlanes,supplierKnots} from './supplier-stations.js';
import {rayDepth, treadContour} from './tread-contours.js';
import {rectangularPost} from './post-contours.js';
import clip from './contour-boolean.js';
import {devriesSingleQuarterSettings,quarterFaceStations} from './single-quarter-settings.js';
import {supplierTread,supplierLayout} from './supplier-model.js';
import {finishNewels} from './quarter-newels.js';
import {singleQuarterStringerIssue} from './single-quarter-stringers.js';

const eps=1e-6;
const area=points=>points.reduce((sum,p,i)=>{
  const q=points[(i+1)%points.length];return sum+p.x*q.y-q.x*p.y;
},0)/2;
const point=(x,y)=>({x,y});
const mid=(a,b)=>point((a.x+b.x)/2,(a.y+b.y)/2);
const dist=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
const dot=(a,b)=>a.x*b.x+a.y*b.y;
const rect=(x0,y0,x1,y1)=>[point(x0,y0),point(x1,y0),point(x1,y1),point(x0,y1)];
const ring=p=>[p.map(q=>[q.x,q.y])];
const positive=p=>area(p)<0?p.toReversed():p;
const coordinates=(polygon)=>polygon[0].slice(0,-1).map(([x,y])=>point(x,y));

function newel(s,ref) {
  if(supplierLayout)return supplierLayout({kind:'newelBlank',stair:s,reference:ref});
  const corner=s.singleQuarterModel,prefix=corner+'Newel';
  const xcheek=s.outerLength-s.width+s.stringerThickness,ycheek=s.width-s.stringerThickness;
  const length=s[prefix+'Width'],width=s[prefix+'Depth'];
  const cx=xcheek+14-ref[prefix+'Depth']/2+s[prefix+'OffsetAcross'];
  const cy=ycheek-14+ref[prefix+'Width']/2+s[prefix+'OffsetAlong'];
  const xMin=cx-width/2,xMax=cx+width/2,yMin=cy-length/2,yMax=cy+length/2;
  const lowerZ=s[prefix+'Base'],upperZ=s[prefix+'Top'];
  return {corner,id:s.mark+'-SP-01',name:'Hoekspil',length,width,height:upperZ-lowerZ,lowerZ,upperZ,
    xMin,xMax,yMin,yMax,points:rectangularPost(xMin,yMin,xMax,yMax),housing:s[prefix+'Housing'],clearance:s[prefix+'Clearance']};
}

function stationMap(stair,ref,post) {
  const measured=newel(ref,ref);
  const dimensions=(s,p)=>[s.outerLength,s.outerDepth,s.width,s.stringerThickness,p.xMin,p.xMax,p.yMin,p.yMax];
  const pairs=supplierKnots(false,[...dimensions(ref,measured),...dimensions(stair,post)],()=>{
    const anchors=(s,p,axis)=>axis==='x'
      ? [0,p.xMin,s.outerLength-s.width+s.stringerThickness,p.xMax,s.outerLength-s.stringerThickness,s.outerLength]
      : [0,s.stringerThickness,p.yMin,s.width-s.stringerThickness,p.yMax,s.outerDepth];
    const pairs={};
    for(const axis of ['x','y']){
      const from=anchors(ref,measured,axis), to=anchors(stair,post,axis);
      pairs[axis]=from.map((v,i)=>[v,to[i]]);
    }
    return pairs;
  });
  const map=stationLookup(pairs,false,(axis,v)=>{
    const knots=pairs[axis];
    if(v<=knots[0][0])return knots[0][1];
    for(let i=1;i<knots.length;i++) if(v<=knots[i][0]+eps){
      const [a,b]=knots[i-1],[c,d]=knots[i];
      return b+(v-a)/(c-a)*(d-b);
    }
    return knots.at(-1)[1]+v-knots.at(-1)[0];
  });
  map.post=post;
  return map;
}

function dividingFace(s,map,coords,i) {
  const [x0,y0,x1,y1]=coords;
  const a=point(map('x',x0),map('y',y0)),b=point(map('x',x1),map('y',y1));
  // The two straight runs use the entered going, starting at the foot and
  // working back from the final closure. The intermediate fan is defined by
  // its two independently surveyed endpoints on the cheeks of the turn.
  if(i<5 || (s.singleQuarterModel==='upper' && i===5)) a.x=b.x=65+i*s.going;
  if(i>=11) a.y=b.y=s.outerDepth-s.riserThickness-(15-i)*s.going;
  const offset=(s.singleQuarterOffsets?.[i]??0)-s.nosing+s.wel-devriesSingleQuarterSettings[s.singleQuarterModel].wel;
  return [a.x,a.y,b.x,b.y,s.singleQuarterRotations?.[i]??0,offset];
}

function facePlane([ax,ay,bx,by,degrees,offset]) {
  const a=point(ax,ay),b=point(bx,by);
  const length=dist(a,b);
  let x=(b.y-a.y)/length,y=(a.x-b.x)/length;
  if(x+y<0){x=-x;y=-y;}
  const angle=degrees*Math.PI/180;
  const n=point(x*Math.cos(angle)-y*Math.sin(angle),x*Math.sin(angle)+y*Math.cos(angle));
  // Survey stations are measured on the front of a riser, 45 mm behind
  // its tread nose. Changing the wel moves the riser at a fixed nose datum.
  return {n,c:dot(mid(a,b),n)+offset};
}

function halfPlane(points,plane,d,sign) {
  const result=[];
  for(const [i,a] of points.entries()){
    const b=points[(i+1)%points.length],u=sign*(dot(a,plane.n)-plane.c-d),v=sign*(dot(b,plane.n)-plane.c-d);
    if(u>=0) result.push(a);
    if((u<0)!==(v<0)) result.push(point(a.x+(b.x-a.x)*u/(u-v),a.y+(b.y-a.y)*u/(u-v)));
  }
  return result;
}

function edgeOn(points,plane,d) {
  const edge=points.filter(p=>Math.abs(dot(p,plane.n)-plane.c-d)<eps);
  const tangent=point(-plane.n.y,plane.n.x);
  edge.sort((a,b)=>dot(a,tangent)-dot(b,tangent));
  return edge.length>=2?[edge[0],edge.at(-1)]:null;
}

function shortestSide(points,front,offset,back){
  const tag=(p,plane,d)=>Math.abs(dot(p,plane.n)-plane.c-d)<eps;
  const first=points.findIndex((p,i)=>tag(p,front,offset)&&tag(points[(i+1)%points.length],front,offset));
  if(first<0)return 0;
  const lengths=[0,0];
  let side=0;
  for(let j=0;j<points.length;j++){
    const i=(first+j)%points.length,a=points[i],b=points[(i+1)%points.length];
    if(tag(a,back,0)&&tag(b,back,0)){side=1;continue;}
    if(!tag(a,front,offset)||!tag(b,front,offset))lengths[side]+=dist(a,b);
  }
  return Math.min(...lengths);
}

export function singleQuarterLayout(s) {
  const ref=devriesSingleQuarterSettings[s.singleQuarterModel],corner=s.singleQuarterModel;
  const fail=issue=>({issue});
  if(s.risers!==16) return fail('Deze gemeten kwartstrap heeft zestien optredes. Kies de automatische kwartslag voor een ander aantal.');
  if(![s.floorHeight,s.width,s.outerLength,s.outerDepth,s.going,s.treadThickness,s.riserThickness,s.stringerDepth,s.stringerThickness].every(v=>Number.isFinite(v)&&v>0) ||
    s.width<=2*s.stringerThickness || s.outerLength<=s.width || s.outerDepth<=s.width ||
    !Number.isFinite(s.wel)||s.wel<0||s.wel>100||!Number.isFinite(s.nosing))
    return fail('Controleer buitenmaten, breedte, houtdikten, wel en tredepositie van de gemeten kwartstrap.');
  if(s.floorHeight/16<=s.treadThickness) return fail('De optrede moet hoger zijn dan de dikte van de trede.');
  if(!(s.winderCornerRebate>0 && s.winderCornerRebate<s.stringerThickness))
    return fail('De kopsponning in de buitenhoek moet tussen nul en de wangdikte liggen.');
  const beamIssue=singleQuarterStringerIssue(s);
  if(beamIssue)return fail(beamIssue);
  if(!s[corner+'NewelEnabled'] || s.stringerLeft!=='housed' || s.stringerRight!=='housed')
    return fail('De gemeten kwartstrap heeft twee ingekroosde wangen en een hoekspil nodig.');
  for(const a of [s.singleQuarterOffsets,s.singleQuarterRotations]){
    if(a!=null && (!Array.isArray(a) || (a.length!==0 && a.length!==16) || !a.every(Number.isFinite)))
      return fail('Geef een eindige verschuiving en draaihoek per grens van de zestien optredes.');
  }
  const post=newel(s,ref),t=s.stringerThickness,w=s.width,L=s.outerLength,D=s.outerDepth;
  const insideX=L-w+t,insideY=w-t;
  if(!(post.xMin<insideX-eps && post.xMax>insideX+eps && post.yMin<insideY-eps && post.yMax>insideY+eps &&
      post.xMin>0 && post.xMax<L-t && post.yMin>t && post.yMax<D))
    return fail('De hoekspil moet beide binnenwangen ontvangen en binnen de buitenwangen passen.');
  if(!(post.width>0 && post.length>0 && post.housing>=0 && post.housing*2<Math.min(post.width,post.length) &&
      post.clearance>=0 && post.clearance<s.floorHeight/16-s.treadThickness && post.upperZ>post.lowerZ))
    return fail('Controleer spilmaat, hoogte, insteek en passpeling bij de hoekspil.');
  const map=stationMap(s,ref,post), stations=quarterFaceStations[corner];
  const hand=s.turnDirection==='right'?-1:1,reflect=p=>point(p.x,hand*p.y);
  if(supplierLayout)return finalize(supplierLayout({stair:s,post,knots:map.knots,stations,wel:ref.wel,
    entry:ref.entrySteps,winders:ref.windersPerQuarter}));
  map.preload?.('x',stations.flatMap(([x,,u])=>[x,u]));
  map.preload?.('y',stations.flatMap(([,y,,v])=>[y,v]));
  const planes=supplierPlanes(stations.map((coords,i)=>dividingFace(s,map,coords,i)),facePlane);
  const limit=2*Math.max(L,D)+s.width;
  const stock=rect(-limit,-limit,limit,limit);
  const corridor=ring([point(-limit,t),point(L-t,t),point(L-t,limit),point(insideX,limit),point(insideX,insideY),point(-limit,insideY)]);
  const domain=depth=>clip.difference(corridor,ring(rect(post.xMin+depth,post.yMin+depth,post.xMax-depth,post.yMax-depth)));
  const exposed=domain(0),recessed=post.housing?domain(post.housing):exposed;
  const cut=(from,d0,to,d1,wood,backLimit)=>{
    const cuts=[{plane:from,offset:d0,sign:1},{plane:to,offset:d1,sign:-1}];
    if(backLimit) cuts.push({plane:backLimit,offset:0,sign:-1});
    const strip=treadContour({kind:'strip',stock,cuts},
      ()=>cuts.reduce((p,c)=>halfPlane(p,c.plane,c.offset,c.sign),stock));
    if(strip.length<3)return [];
    const pieces=clip.intersection(ring(strip),wood).map(coordinates);
    return pieces.sort((a,b)=>Math.abs(area(b))-Math.abs(area(a)))[0]??[];
  };
  const mirror=poly=>positive(poly.map(reflect));
  const wel=s.wel,rise=s.floorHeight/16;
  const treads=[],walkline=[];
  for(let i=0;i<15;i++){
    const id=s.mark+'-TD-'+String(i+1).padStart(2,'0');
    const f=planes[i],next=planes[i+1], profile=cut(f,-wel,next,0,recessed);
    const visible=cut(f,-wel,next,0,exposed), going=cut(f,-wel,next,-wel,exposed);
    const front=edgeOn(visible,f,-wel),back=edgeOn(going,next,-wel),opening=edgeOn(going,f,-wel);
    if(!front || !back || !opening || front.some(p=>dot(p,next.n)>next.c-wel+eps) ||
        back.some(p=>dot(p,f.n)<f.c-wel-eps))
      return fail('De neuslijnen kruisen elkaar of missen de wang bij trede '+(i+1)+'. Controleer grens, hoek en buitenmaten.');
    const start=mid(...opening),end=mid(...back),depth=rayDepth(start,f.n,visible,eps,true),step=rayDepth(start,f.n,going,eps,true);
    if(!(step>0 && Number.isFinite(step) && Number.isFinite(depth))) return fail('Er is geen beloopbaar vlak bij trede '+(i+1)+'.');
    // Near the post the distance between successive riser planes can be
    // smaller than the board thickness. Saw the hidden back corner along
    // the receiving tread's back edge, retaining the surveyed front face.
    const seated=(plane,backLimit)=>{
      const blank=cut(plane,0,plane,s.riserThickness,exposed);
      const direction=reflect(plane.n);
      if(!backLimit || blank.every(p=>dot(p,backLimit.n)<=backLimit.c+eps))
        return {points:mirror(blank),direction};
      const fitted=cut(plane,0,plane,s.riserThickness,exposed,backLimit);
      const edge=edgeOn(fitted,backLimit,0),removed=Math.abs(area(blank))-Math.abs(area(fitted));
      return {points:mirror(fitted),direction,
        ...(edge && removed>eps ? {riserCornerCut:{hostId:id,areaMm2:removed,edge:edge.map(reflect)}}:{})};
    };
    const seat=seated(f,s.riserJoint==='rear-butt'?next:undefined),exit=i===14?seated(next):null;
    if(seat.points.length<3 || (exit && exit.points.length<3)) return fail('Het stootbord verliest de aansluiting op de wang bij trede '+(i+1)+'.');
    const cutEdge=edgeOn(profile,f,-wel);
    if(!cutEdge)return fail('De trede verliest zijn voorrand door de ingestelde spilverbinding.');
    const narrowDepth=treadContour({kind:'surveyedSide',path:visible,front:f,offset:-wel,rear:next},
      ()=>shortestSide(visible,f,-wel,next));
    if(narrowDepth<eps)return fail('De zijaansluiting van trede '+(i+1)+' valt weg. Controleer de neuslijnen bij de hoekspil.');
    const tread=supplierTread({aa:false,mark:s.mark,step:i+1,rise,thickness:s.treadThickness,
      right:s.turnDirection==='right',profile,start,end,normal:f.n,rearNormal:next.n,
      edge:cutEdge,opening,goingContour:going,going:step,depth,narrow:narrowDepth,riserSeat:seat,
      ...(exit?{exitRiserSeat:exit}:{}),
      ...(i>=ref.entrySteps && i<ref.entrySteps+ref.windersPerQuarter?{
        windingDistribution:{quarter:corner,index:i-ref.entrySteps+1,frontOffsetMm:s.singleQuarterOffsets?.[i]??0,
          backOffsetMm:s.singleQuarterOffsets?.[i+1]??0}}:{})});
    if(!(tread.area>eps))return fail('De zaagcontour van trede '+(i+1)+' heeft geen oppervlak.');
    treads.push(tread);
    walkline.push(reflect(start));
    if(i===14)walkline.push(reflect(end));
  }
  const last=planes[15],cap=mirror(cut(last,-wel,last,s.riserThickness,exposed));
  const rails=[[point(0,t),point(L-t,t),point(L-t,D)],
    [point(0,insideY),point(post.xMin,insideY),point(post.xMin,post.yMin),point(post.xMax,post.yMin),
      point(post.xMax,post.yMax),point(insideX,post.yMax),point(insideX,D)]].map(line=>line.map(reflect));
  return finalize({treads,walkline,rails,floorNosingPlan:cap});
  function finalize(model){
    if(model.issue)return model;
    const {treads}=model;
    const newels=finishNewels([post],treads,reflect);
    const connected=new Set(newels[0].connectedTreadIds);
    if(!connected.size || treads.some(tr=>connected.has(tr.id) && (tr.elevation-tr.thickness-post.clearance/2<post.lowerZ-eps ||
        tr.elevation+post.clearance/2>post.upperZ+eps)))return fail('De hoekspil moet de aansluitende tredekoppen over hun volle hoogte omvatten.');
    return {...model,map,newels};
  }
}
