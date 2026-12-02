import clip from 'polygon-clipping';
import {aaQuarterPlans,aaQuarterSettings} from './aa-quarter-settings.js';
import {goingBandWidth} from './going-band.js';
import {aaPostSolid} from './aa-post-solid.js';
import {touchesNewel} from './quarter-newels.js';

const pt=(x,y)=>({x,y});
const midpoint=(a,b)=>pt((a.x+b.x)/2,(a.y+b.y)/2);
const dot=(p,q)=>p.x*q.x+p.y*q.y;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const area=p=>p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a.x*b.y-a.y*b.x;},0)/2;
const ccw=p=>area(p)>0?p:p.toReversed();
const rect=(x0,y0,x1,y1)=>[pt(x0,y0),pt(x1,y0),pt(x1,y1),pt(x0,y1)];
const span=(p,key)=>Math.max(...p.map(a=>a[key]))-Math.min(...p.map(a=>a[key]));
const ring=p=>[p.map(v=>[v.x,v.y])];
const openRing=p=>p[0].slice(0,-1).map(([x,y])=>pt(x,y));
const svgPoints=p=>p.map(v=>v.x.toFixed(2)+','+v.y.toFixed(2)).join(' ');

// Keep the 90 mm posts and the cheek thicknesses at their true size when
// changing the run. Interpolate only the clear spans between those pieces.
function stationMap(s,source){
  const [L,D]=source.size,dl=s.outerLength-L,dd=s.outerDepth-D,dw=s.width-aaQuarterSettings[source.code].width;
  const entry=source.beams['Boom 1 Links'][1]-26, three=source.stringers===3;
  const x=[[0,0],...(source.posts.C || three?[[90,0]]:[]),[L-980,dl-dw],[L-890,dl-dw],[L-38,dl],[L,dl]];
  const y=[[0,0],[38,0],[entry,three?dd:dw],[entry+90,three?dd:dw],...(!three?[[D-117,dd]]:[]),[D-27,dd],[D,dd]];
  const knots={x,y};
  for(const pairs of [x,y]){
    pairs.sort((a,b)=>a[0]-b[0]);
    if(pairs.some(([a,u],i)=>i && a+u < pairs[i-1][0]+pairs[i-1][1]-.0001))return null;
  }
  return (axis,value)=>{
    const pairs=knots[axis];
    for(let i=1;i<pairs.length;i++){
      const [a,u]=pairs[i-1],[b,v]=pairs[i];
      if(value<=b && b-a>1e-6)return value+u+(v-u)*Math.max(0,(value-a)/(b-a));
    }
    return value+pairs.at(-1)[1];
  };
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
function frame(edge,map,offset,degrees){
  const mapped=p=>pt(map('x',p.x),map('y',p.y));
  const raw=line(mapped(edge.a),mapped(edge.b));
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
    const points=ccw(p.plan.map(([x,y])=>reflect(pt(map('x',x),map('y',y)))));
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y),length=span(points,'y'),width=span(points,'x');
    const lowerZ=p.bottom*s.floorHeight/2960,upperZ=p.top*s.floorHeight/2960,height=upperZ-lowerZ;
    return {id:s.mark+'-SP-'+name,corner:name,name:'Spil '+name,points,xMin:Math.min(...xs),xMax:Math.max(...xs),
      yMin:Math.min(...ys),yMax:Math.max(...ys),lowerZ,upperZ,length,width,height,housing:s.aaHousingDepth,clearance:0,
      blankVolume:length*width*height/1e9,svgPoints:svgPoints(points),connectedTreadIds:[],pockets:[]};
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
  const hand=s.turnDirection==='right'?-1:1,reflect=p=>pt(p.x,hand*p.y),mirror=loop=>ccw(loop.map(reflect));
  const faces=supportStations(src),rise=s.floorHeight/16,walkline=[],treads=[];
  const raw=src.outlines.map(outline=>cleanLoop(outline.map(([x,y])=>pt(x,y))));
  const boundaries=raw.map(mainEdges);
  const offset=i=>s.singleQuarterOffsets?.[i]??0,rotation=i=>s.singleQuarterRotations?.[i]??0;
  const front=i=>boundaries[i]?.[0]??line(pt(src.cap[0],src.cap[1]),pt(src.cap[3],src.cap[1]));
  const goingShift=i=>i<src.diagonal[0]-1?i*(s.going-220):
    i>=src.diagonal.at(-1)?(i-15)*(s.going-220):0;
  let exitRiserSeat,floorNosingPlan;
  for(let i=0;i<15;i++){
    const edges=boundaries[i],next=i+1,sourceNext=front(next);
    const nextNose=frame(sourceNext,map,offset(next)-s.nosing+goingShift(next),rotation(next));
    // The rear of the lower tread and the next nose share a single live
    // station. Resizing a run cannot scale the projection of the wel.
    const reference=[edges[0],{n:sourceNext.n,c:sourceNext.c+40}];
    const live=[frame(edges[0],map,offset(i)-s.nosing+goingShift(i),rotation(i)),
      {n:nextNose.n,c:nextNose.c+s.wel}];
    const project=p=>livePoint(p,reference,live,faces,map,s.aaHousingDepth);
    const contour=cleanLoop(raw[i].map(project));
    if(contour.length<3 || area(contour)<50)return fail('Ongeldige zaagcontour bij AA-trede '+(i+1)+'.');
    const frontEdge=[project(edges[0].a),project(edges[0].b)],start=midpoint(...frontEdge);
    const stop=cast(start,live[0].n,nextNose),depth=cast(start,live[0].n,live[1]);
    if(!(stop>0 && depth>0) || frontEdge.some(p=>dot(p,nextNose.n)>nextNose.c+.1))
      return fail('De neuslijnen kruisen bij AA-trede '+(i+1)+'. Controleer de verschuivingen en draaihoeken.');
    const end=pt(start.x+stop*live[0].n.x,start.y+stop*live[0].n.y);
    const points=mirror(contour),direction=reflect(live[0].n),a=area(points);
    treads.push({id:s.mark+'-TD-'+String(i+1).padStart(2,'0'),flightIndex:0,step:i+1,level:i+1,points,
      svgPoints:svgPoints(points),elevation:rise*(i+1),thickness:s.treadThickness,area:a,volume:a*s.treadThickness/1e9,
      center:reflect(midpoint(start,end)),direction,frontEdge:frontEdge.map(reflect),length:span(points,'x'),width:span(points,'y'),
      isWinder:Math.abs(live[0].n.x*live[1].n.y-live[0].n.y*live[1].n.x)>.001,
      depthAtWalkline:depth,goingAtWalkline:stop,narrowDepth:Math.max(0,Math.min(...frontEdge.map(p=>cast(p,live[0].n,live[1])))),
      eligibleAt170Mm:goingBandWidth(frontEdge,live[0].n,contour,170)});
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
  const inner=src.beams['Boom 1 Links'],outer=src.beams['Boom 2 Rechts'],exit=src.beams['Boom 2 Links'];
  const cornerX=exit?exit[3]:src.cap[0]+12;
  const rails=[[[0,38],[outer[0],38],[outer[0],src.size[1]]],
    [[0,inner[1]],[cornerX,inner[1]],[cornerX,src.size[1]]]].map(row=>row.map(([x,y])=>reflect(pt(map('x',x),map('y',y)))));
  return {map,treads,newels:stockPosts(s,src,map,reflect),walkline,rails,floorNosingPlan,exitRiserSeat};
}

export function finishAaPosts(layout,stair,stringers,stringerCuts){
  const cap=layout.floorNosingPlan,closure=layout.exitRiserSeat;
  const other=[{id:stair.mark+'-UIT-WS',points:cap,elevation:stair.floorHeight,thickness:stair.treadThickness},
    {id:stair.mark+'-V1-UIT-SB',points:closure.points,elevation:closure.upperZ,thickness:closure.upperZ-closure.lowerZ}];
  for(const p of layout.newels){
    const cuts=stringerCuts(p,stringers);
    for(const t of [...layout.treads,...other]){
      const bottom=t.elevation-t.thickness;
      if(t.elevation<=p.lowerZ || bottom>=p.upperZ)continue;
      const overlaps=clip.intersection(ring(t.points),ring(p.points)).map(openRing).filter(loop=>Math.abs(area(loop))>.01);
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
      clip.intersection(ring(points),ring(p.points)).map(openRing).filter(loop=>Math.abs(area(loop))>.01)
        .map(loop=>({partId,kind,points:loop,partnerPlan:points,lowerZ:Math.max(lowerZ,p.lowerZ),upperZ:Math.min(upperZ,p.upperZ)})));
    p.aaFinished=finished;p.meshFaces=finished.faces;p.volume=finished.volume;
  }
}
