import {stationLookup,supplierPlanes,supplierKnots} from './supplier-stations.js';
import {postStock,postHousingContours} from './post-contours.js';
import {treadContour} from './tread-contours.js';
import clip from './contour-boolean.js';
import {aaQuarterPlans,aaQuarterSettings} from './aa-quarter-settings.js';
import {supplierLayout,supplierTread} from './supplier-model.js';
import {aaPostSolid} from './aa-post-solid.js';
import {touchesNewel} from './quarter-newels.js';

const pt=(x,y)=>({x,y});
const midpoint=(a,b)=>pt((a.x+b.x)/2,(a.y+b.y)/2);
const dot=(p,q)=>p.x*q.x+p.y*q.y;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const area=p=>p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a.x*b.y-a.y*b.x;},0)/2;
const ccw=p=>area(p)>0?p:p.toReversed();
const rect=(x0,y0,x1,y1)=>[pt(x0,y0),pt(x1,y0),pt(x1,y1),pt(x0,y1)];
const ring=p=>[p.map(v=>[v.x,v.y])];
const openRing=p=>p[0].slice(0,-1).map(([x,y])=>pt(x,y));
const svgPoints=p=>p.map(v=>v.x.toFixed(2)+','+v.y.toFixed(2)).join(' ');

// Keep the 90 mm posts and the cheek thicknesses at their true size when
// changing the run. Interpolate only the clear spans between those pieces.
function stationMap(s,source){
  const [L,D]=source.size,dl=s.outerLength-L,dd=s.outerDepth-D,dw=s.width-aaQuarterSettings[source.code].width;
  const entry=source.beams['Boom 1 Links'][1]-26, three=source.stringers===3;
  const knots=supplierKnots(true,[L,D,s.outerLength,s.outerDepth,dw,entry,Number(three),Number(!!source.posts.C)],()=>{
    const x=[[0,0],...(source.posts.C || three?[[90,0]]:[]),[L-980,dl-dw],[L-890,dl-dw],[L-38,dl],[L,dl]];
    const y=[[0,0],[38,0],[entry,three?dd:dw],[entry+90,three?dd:dw],...(!three?[[D-117,dd]]:[]),[D-27,dd],[D,dd]];
    for(const pairs of [x,y]){
      pairs.sort((a,b)=>a[0]-b[0]);
      if(pairs.some(([a,u],i)=>i && a+u < pairs[i-1][0]+pairs[i-1][1]-.0001))return null;
    }
    return {x,y};
  });
  if (!knots) return null;
  return stationLookup(knots,true,(axis,value)=>{
    const pairs=knots[axis];
    for(let i=1;i<pairs.length;i++){
      const [a,u]=pairs[i-1],[b,v]=pairs[i];
      if(value<=b && b-a>1e-6)return value+u+(v-u)*Math.max(0,(value-a)/(b-a));
    }
    return value+pairs.at(-1)[1];
  });
}

// At each boundary of a cheek or post the factory tread has a 12 mm tongue.
// A diagonal cut is set back 2 mm *along the cheek*. Its end need not lie on
// the extension of the tread nose. Retain each measured setback on resizing.
function supportStations(src){
  const faces={x:[],y:[]};
  const add=(axis,pos,inward)=>faces[axis].push({face:pos,inward});
  for(const [name,b] of Object.entries(src.beams)){
    if(name==='Boom 1 Rechts')add('y',b[4],-1);
    if(name==='Boom 1 Links')add('y',b[1],1);
    if(name==='Boom 2 Rechts')add('x',b[0],1);
    if(name==='Boom 2 Links')add('x',b[3],-1);
  }
  for(const p of Object.values(src.posts)){
    for(const [i,axis] of ['x','y'].entries()){
      const values=p.plan.map(q=>q[i]);
      add(axis,Math.min(...values),1);add(axis,Math.max(...values),-1);
    }
  }
  return faces;
}

function bearing(axis,value,faces,map,depth){
  const exact=faces[axis].find(f=>Math.abs(value-f.face)<.015);
  const tongue=faces[axis].find(f=>Math.abs(value-f.face-12*f.inward)<.015);
  const support=exact??tongue;
  if(!support)return null;
  const penetration=exact?0:depth*support.inward;
  return {mouth:support.face,liveMouth:map(axis,support.face),value:map(axis,support.face)+penetration};
}

function line(a,b){
  const center=midpoint(a,b),len=dist(a,b),n=pt((b.y-a.y)/len,(a.x-b.x)/len);
  if(n.x+n.y<0){n.x=-n.x;n.y=-n.y;}
  return {a,b,center,n,c:dot(center,n)};
}
function frame([ax,ay,bx,by,degrees,offset]){
  const raw=line(pt(ax,ay),pt(bx,by));
  const theta=degrees*Math.PI/180,c=Math.cos(theta),s=Math.sin(theta);
  const n=pt(c*raw.n.x-s*raw.n.y,s*raw.n.x+c*raw.n.y);
  return {n,c:dot(raw.center,n)+offset};
}
function intersectAt(axis,coordinate,f){
  const other=axis==='x'?'y':'x';
  return Math.abs(f.n[other])>1e-8?(f.c-coordinate*f.n[axis])/f.n[other]:null;
}
function cleanLoop(loop){
  const rings=clip.union(ring(loop));
  if(rings.length!==1 || rings[0].length!==1)return [];
  return ccw(openRing(rings[0]));
}
function mainEdges(points){
  const edges=points.map((a,i)=>line(a,points[(i+1)%points.length]));
  const [a,b]=edges.sort((u,v)=>dist(v.a,v.b)-dist(u.a,u.b)).slice(0,2);
  return a.center.x+a.center.y < b.center.x+b.center.y ? [a,b]:[b,a];
}
function livePoint(p,edges,live,faces,map,depth){
  const sx=bearing('x',p.x,faces,map,depth),sy=bearing('y',p.y,faces,map,depth);
  if(sx && sy)return pt(sx.value,sy.value);
  const axis=sx?'x':'y',other=sx?'y':'x',support=sx??sy;
  if(!support)return pt(map('x',p.x),map('y',p.y));
  const choices=edges.flatMap((e,i)=>{
    const before=intersectAt(axis,support.mouth,e),after=intersectAt(axis,support.liveMouth,live[i]);
    if(before==null||after==null)return [];
    return [{gap:p[other]-before,next:after}];
  }).sort((a,b)=>Math.abs(a.gap)-Math.abs(b.gap));
  if(!choices.length)return pt(map('x',p.x),map('y',p.y));
  const {next,gap}=choices[0];
  return {[axis]:support.value,[other]:next+gap};
}

function cast(origin,normal,face){
  const denom=dot(normal,face.n);
  return denom>.0001?(face.c-dot(origin,face.n))/denom:0;
}
function rectPart(bounds,map,reflect,sideInset=0){
  const [x0,y0,,x1,y1]=bounds;
  return ccw(rect(map('x',x0)+sideInset,map('y',y0),map('x',x1)-sideInset,map('y',y1)).map(reflect));
}
function stockPosts(s,src,map,reflect){
  return Object.entries(src.posts).map(([name,p])=>{
    const mapped=p.plan.map(([x,y])=>reflect(pt(map('x',x),map('y',y))));
    const lowerZ=p.bottom*s.floorHeight/2960,upperZ=p.top*s.floorHeight/2960;
    const stock=postStock(mapped,lowerZ,upperZ);
    return {id:s.mark+'-SP-'+name,corner:name,name:'Spil '+name,...stock,
      lowerZ,upperZ,housing:s.aaHousingDepth,clearance:0,
      svgPoints:svgPoints(stock.points),connectedTreadIds:[],pockets:[]};
  });
}

export function aaQuarterLayout(s){
  const src=aaQuarterPlans[s.singleQuarterModel],fail=issue=>({issue});
  if(s.risers!==16 || s.riserBoards!=='none' || !s.floorNosing || s.stringerThickness!==38 ||
      s.stringerLeft!=='housed'||s.stringerRight!=='housed')return fail('Het AA-referentiemodel gebruikt 16 optredes, open treden, ingekroosde wangen van 38 mm en een welstuk met sluitbord.');
  if(![s.outerLength,s.outerDepth,s.floorHeight,s.width,s.going,s.treadThickness,s.riserThickness].every(n=>Number.isFinite(n)&&n>0)||
      ![s.nosing,s.wel,s.aaHousingDepth].every(Number.isFinite)||s.aaHousingDepth<0||s.aaHousingDepth>24||
      s.treadThickness<=7 || s.floorHeight/16<=s.treadThickness || s.wel<0 || s.wel>100)
    return fail('Controleer de maten van de AA-trap, de tredepositie en de insteek van 0 tot 24 mm.');
  const map=stationMap(s,src);
  if(!map)return fail('Er is onvoldoende ruimte tussen de AA-spillen en buitenwangen bij deze buitenmaten.');
  if(supplierLayout){
    const {size,cap,riser,diagonal,outlines}=src;
    const source={size,cap,riser,diagonal,outlines,posts:Object.entries(src.posts),beams:Object.entries(src.beams)};
    const model=supplierLayout({aa:true,stair:s,knots:map.knots,source});
    if(model.issue)return model;
    for(const p of model.newels)p.svgPoints=svgPoints(p.points);
    return {...model,map};
  }
  const hand=s.turnDirection==='right'?-1:1,reflect=p=>pt(p.x,hand*p.y),mirror=loop=>ccw(loop.map(reflect));
  const faces=supportStations(src),rise=s.floorHeight/16,walkline=[],treads=[];
  const raw=src.outlines.map(outline=>cleanLoop(outline.map(([x,y])=>pt(x,y))));
  for (const [k,axis] of ['x','y'].entries()) {
    map.preload?.(axis,[...raw.flatMap(row=>row.map(p=>p[axis])),
      ...Object.values(src.posts).flatMap(post=>post.plan.map(p=>p[k])),
      ...faces[axis].map(p=>p.face),src.cap[k],src.cap[k+3],src.riser[k],src.riser[k+3]]);
  }
  const mappedFaces=Object.fromEntries(Object.entries(faces).map(([axis,stations])=>
    [axis,stations.map(f=>({...f,liveMouth:map(axis,f.face)}))]));
  const boundaries=raw.map(mainEdges);
  const offset=i=>s.singleQuarterOffsets?.[i]??0,rotation=i=>s.singleQuarterRotations?.[i]??0;
  const front=i=>boundaries[i]?.[0]??line(pt(src.cap[0],src.cap[1]),pt(src.cap[3],src.cap[1]));
  const goingShift=i=>i<src.diagonal[0]-1?i*(s.going-220):
    i>=src.diagonal.at(-1)?(i-15)*(s.going-220):0;
  const planes=supplierPlanes(Array.from({length:16},(_,i)=>{
    const e=front(i);
    return [map('x',e.a.x),map('y',e.a.y),map('x',e.b.x),map('y',e.b.y),
      rotation(i),offset(i)-s.nosing+goingShift(i)];
  }),frame);
  let exitRiserSeat,floorNosingPlan;
  for(let i=0;i<15;i++){
    const edges=boundaries[i],next=i+1,sourceNext=front(next);
    const nextNose=planes[next];
    // The rear of the lower tread and the next nose share a single live
    // station. Resizing a run cannot scale the projection of the wel.
    const reference=[edges[0],{n:sourceNext.n,c:sourceNext.c+40}];
    const live=[planes[i],
      {n:nextNose.n,c:nextNose.c+s.wel}];
    const source=[...raw[i],edges[0].a,edges[0].b];
    const projected=treadContour({kind:'aa',source,mapped:source.map(p=>pt(map('x',p.x),map('y',p.y))),
      reference,live,faces:mappedFaces,depth:s.aaHousingDepth},
      ()=>source.map(p=>livePoint(p,reference,live,faces,map,s.aaHousingDepth)));
    const contour=cleanLoop(projected.slice(0,-2));
    if(contour.length<3 || area(contour)<50)return fail('Ongeldige zaagcontour bij AA-trede '+(i+1)+'.');
    const frontEdge=projected.slice(-2),start=midpoint(...frontEdge);
    const {going:stop,depth,narrow}=treadContour({kind:'aaDepths',origin:start,normal:live[0].n,
      edge:frontEdge,next:nextNose,back:live[1]},()=>({
      going:cast(start,live[0].n,nextNose),depth:cast(start,live[0].n,live[1]),
      narrow:Math.max(0,Math.min(...frontEdge.map(p=>cast(p,live[0].n,live[1]))))
    }));
    if(!(stop>0 && depth>0) || frontEdge.some(p=>dot(p,nextNose.n)>nextNose.c+.1))
      return fail('De neuslijnen kruisen bij AA-trede '+(i+1)+'. Controleer de verschuivingen en draaihoeken.');
    const end=pt(start.x+stop*live[0].n.x,start.y+stop*live[0].n.y);
    treads.push(supplierTread({aa:true,mark:s.mark,step:i+1,rise,thickness:s.treadThickness,
      right:s.turnDirection==='right',profile:contour,start,end,normal:live[0].n,rearNormal:live[1].n,
      edge:frontEdge,opening:frontEdge,goingContour:contour,going:stop,depth,narrow}));
    walkline.push(reflect(start));
    if(i===14){
      walkline.push(reflect(end));
      // The terminal board starts directly at the tread back; its top seats
      // 7 mm into the underside of the 80 mm floor nosing.
      const capRect=rectPart(src.cap,map,p=>p);
      const frontY=map('y',src.cap[1]),dx=s.aaHousingDepth-12;
      const x0=map('x',src.riser[0])-dx,x1=map('x',src.riser[3])+dx;
      const at=(x,y,ref)=>pt(x,intersectAt('x',x,ref) + y);
      if(Math.abs(live[1].n.y)<.5)return fail('De sluitbordlijn moet de beide oplegzijden van het welstuk snijden.');
      const seat=ccw([at(x0,0,live[1]),at(x1,0,live[1]),at(x1,s.riserThickness/live[1].n.y,live[1]),at(x0,s.riserThickness/live[1].n.y,live[1])]);
      const cap=capRect.map(p=>{
        const x=p.x-(p.x===capRect[0].x?dx:0);
        return p.y===frontY?at(x,0,nextNose):pt(x,p.y);
      });
      if(Math.min(...cap.map(p=>p.y))>=capRect[2].y || seat.some(p=>p.y>capRect[2].y+.01))return fail('Het sluitbord verlaat de ondergroef van het welstuk.');
      floorNosingPlan=mirror(cap);
      exitRiserSeat={points:mirror(seat),direction:reflect(live[1].n),lowerZ:15*rise-s.treadThickness,upperZ:s.floorHeight-s.treadThickness+7};
      treads.at(-1).exitRiserSeat=exitRiserSeat;
    }
  }
  return finalize({treads,walkline,floorNosingPlan,exitRiserSeat});
  function finalize(model){
    if(model.issue)return model;
    const inner=src.beams['Boom 1 Links'],outer=src.beams['Boom 2 Rechts'],exit=src.beams['Boom 2 Links'];
    const cornerX=exit?exit[3]:src.cap[0]+12;
    const rails=[[[0,38],[outer[0],38],[outer[0],src.size[1]]],
      [[0,inner[1]],[cornerX,inner[1]],[cornerX,src.size[1]]]].map(row=>row.map(([x,y])=>reflect(pt(map('x',x),map('y',y)))));
    return {...model,map,newels:stockPosts(s,src,map,reflect),rails};
  }
}

export function finishAaPosts(layout,stair,stringers,stringerCuts){
  const cap=layout.floorNosingPlan,closure=layout.exitRiserSeat;
  const other=[{id:stair.mark+'-UIT-WS',points:cap,elevation:stair.floorHeight,thickness:stair.treadThickness},
    {id:stair.mark+'-V1-UIT-SB',points:closure.points,elevation:closure.upperZ,thickness:closure.upperZ-closure.lowerZ}];
  for(const p of layout.newels){
    const cuts=stringerCuts(p,stringers);
    if(supplierLayout){
      const parts=[...layout.treads,...other].map(({id,step,elevation,thickness,points})=>
        ({id,step,elevation,thickness,points,kind:step?'tread':id===other[0].id?'floorNosing':'riser'}));
      const joins=supplierLayout({kind:'aaConnections',post:p,cuts,parts});
      if(joins.issue)throw new Error(joins.issue);
      p.connectedTreadIds=joins.connections;p.pockets=joins.pockets;p.aaMortises=joins.mortises;
      if(joins.details.length)p.aaDetailConnections=joins.details;
      const connected=new Set(joins.connections);
      for(const tread of layout.treads)if(connected.has(tread.id))
        (tread.newelConnections??=[]).push({newelId:p.id,depth:p.housing});
      const finished=aaPostSolid(p,joins.cuts);
      p.aaFinished=finished;p.meshFaces=finished.faces;p.volume=finished.volume;
      continue;
    }
    for(const t of [...layout.treads,...other]){
      const bottom=t.elevation-t.thickness;
      if(t.elevation<=p.lowerZ || bottom>=p.upperZ)continue;
      const overlaps=postHousingContours(t.points,p.points,true);
      if(!overlaps.length){
        if(t.step && !p.housing && touchesNewel(t.points,p)){
          p.connectedTreadIds.push(t.id);
          (t.newelConnections??=[]).push({newelId:p.id,depth:0});
        }
        continue;
      }
      if(t.step){
        p.connectedTreadIds.push(t.id);
        (t.newelConnections??=[]).push({newelId:p.id,depth:p.housing});
      } else (p.aaDetailConnections??=[]).push(t.id);
      for(const [i,loop] of overlaps.entries()){
        if(t.step)p.pockets.push({id:p.id+'-H-'+t.step+'-'+i,treadId:t.id,points:ccw(loop),
          lowerZ:bottom,upperZ:t.elevation,depth:p.housing});
      }
      cuts.push({partId:t.id,kind:t.step?'tread':t===other[0]?'floorNosing':'riser',
        points:t.points,lowerZ:bottom,upperZ:t.elevation});
    }
    const finished=aaPostSolid(p,cuts);
    p.aaMortises=cuts.flatMap(({partId,kind,points,lowerZ,upperZ})=>
      postHousingContours(points,p.points,true)
        .map(loop=>({partId,kind,points:loop,partnerPlan:points,lowerZ:Math.max(lowerZ,p.lowerZ),upperZ:Math.min(upperZ,p.upperZ)})));
    p.aaFinished=finished;p.meshFaces=finished.faces;p.volume=finished.volume;
  }
}
