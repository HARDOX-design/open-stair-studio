import { irisOpenings, cutSpacing } from './iris-panel.js';
import earcut from '../triangulate-plan.js';
import Drawing from '../workshop-dxf.js';
import { beam, tube, railSweep } from './solids.js';
import { nouveauPoint } from './nouveau-plan.js';

const numeric=(key,label,value,min,max,unit='mm')=>({key,label,type:'number',step:1,default:value,min,max,unit});
export const ironFields=[
  {key:'fabrication',label:'Uitvoering hekwerk',type:'select',default:'forged',options:[['forged','Gesmede ranken'],['laser','Lasergesneden bladpaneel'],['mixed','Laserplaat met opgebouwde smeedranken']]},
  {key:'piercing',label:'Snijmotief',type:'select',default:'leaves',visibleWhen:p=>p.fabrication!=='forged',
    options:[['leaves','Gevleugelde bladeren'],['rosette','Onderbroken rozetten'],['iris','Irisfries met kelken en bladnerven']]},
  {...numeric('cutRepeats','Motieven per vak',3,1,6,''),visibleWhen:p=>p.fabrication!=='forged'},
  {...numeric('minimumWeb','Minimale dam tussen snijcontouren',3,1,80),visibleWhen:p=>p.fabrication!=='forged'},
  {key:'borderMark',label:'Graveerrand',type:'select',default:'none',visibleWhen:p=>p.fabrication!=='forged',
    options:[['none','Zonder gravering'],['ribbon','Dubbele golvende bies']]},
  numeric('baySteps','Treden per hekwerkvak',3,1,6,''),
  numeric('guardHeight','Leuninghoogte',980,700,1400),
  {...numeric('rodDiameter','Rondstaafdiameter',14,8,24),visibleWhen:p=>p.fabrication!=='laser'},
  {...numeric('panelThickness','Plaatdikte',6,3,16),visibleWhen:p=>p.fabrication!=='forged'}
];

function bezier(control,n=24){
  return Array.from({length:n+1},(_,i)=>{
    const t=i/n,s=1-t;
    return [0,1].map(k=>s**3*control[0][k]+3*s*s*t*control[1][k]+3*s*t*t*control[2][k]+t**3*control[3][k]);
  });
}

// In the panel plane X is horizontal and Y is plumb, including flight rise.
// The templates describe flat panels spanning chords between physical posts.
export function makeIronPanels(params,point=nouveauPoint(params)){
  const p={...Object.fromEntries(ironFields.map(f=>[f.key,f.default])),...params};
  const panels=[],count=p.risers-1,rise=p.height/p.risers;
  for(const [side,r] of [['BI',p.radius+20],['BU',p.radius+p.width-20]]){
    const bays=Math.ceil(count/p.baySteps);
    for(let i=0;i<bays;i++){
      const start=Math.round(count*i/bays),end=Math.round(count*(i+1)/bays);
      const a=point(start,r,(start+1)*rise),b=point(end,r,(end+1)*rise);
      const length=Math.hypot(b.x-a.x,b.y-a.y),width=length-24,dy=b.z-a.z;
      const ux=(b.x-a.x)/length,uy=(b.y-a.y)/length;
      const world=([x,y],offset=0)=>({x:a.x+ux*(x+12)-uy*offset,y:a.y+uy*(x+12)+ux*offset,z:a.z+y});
      const H=p.guardHeight-132,local=(x,y)=>[x*width,100+H*y+dy*(12+x*width)/length];
      const routes=[];
      const route=(name,pts)=>routes.push({name,points:pts.map(([x,y])=>local(x,y))});
      for(let j=0;j<2;j++){
        // Keep opposing forge pieces in separate half-bays, leaving clearance for their full diameter.
        const reach=(.5-p.rodDiameter/width)/(p.motif==='scroll'?.86:.69);
        const mirror=([x,y])=>j?[1-reach*x,1-y]:[reach*x,y];
        const stem=bezier([[0,.05],[.46,-.01],[.14,.91],[.69,.75]]);
        route('Stengel '+(j+1),stem.map(mirror));
        if(p.motif==='scroll'){
          const tip=stem.at(-1),rad=.17;
          const spiral=Array.from({length:46},(_,k)=>{
            const t=k/45,angle=t*2.7*Math.PI,shrink=1-.86*t;
            return [tip[0]+rad*shrink*Math.sin(angle),tip[1]-rad*(1-shrink*Math.cos(angle))];
          });
          routes.at(-1).points.push(...spiral.slice(1).map(mirror).map(([x,y])=>local(x,y)));
        }else{
          const fork=stem[13],tip=stem.at(-1);
          route('Bladnerf '+(j+1),bezier([fork,[.40,.33],[.61,.39],tip]).map(mirror));
        }
      }
      const rim=[[0,0],[1,0],[1,1],[0,1]].map(([x,y])=>local(x,y));
      const holes=[];
      if(p.piercing==='iris')for(let j=0;j<p.cutRepeats;j++)holes.push(...irisOpenings(local,j,p.cutRepeats));
      else for(let j=0;j<p.cutRepeats;j++)for(let row=0;row<2;row++){
        if(p.piercing==='rosette'){
          const [cx,cy]=local((j+.5)/p.cutRepeats,(row+.5)/2);
          const slope=dy/length;
          const radius=Math.min(.39*width/p.cutRepeats,.19*H/Math.hypot(1,slope));
          const radial=(r,t)=>[cx+r*Math.cos(t),cy+r*Math.sin(t)];
          for(let petal=0;petal<4;petal++){
            const start=petal*Math.PI/2+.16, sweep=Math.PI/2-.32;
            const arc=(r,reverse)=>Array.from({length:13},(_,k)=>radial(r,start+sweep*(reverse?12-k:k)/12));
            holes.push([...arc(radius,true),...arc(radius*.64,false)]);
          }
          holes.push(Array.from({length:24},(_,k)=>radial(radius*.29,-2*Math.PI*k/24)));
          continue;
        }
        // Each lenticular opening occupies one cell with an uncut perimeter.
        const cell=([x,y])=>local((j+x)/p.cutRepeats,(row+y)/2);
        const outer=bezier([[.13,.14],[.10,.66],[.55,.91],[.87,.86]],18);
        const inner=bezier([[.87,.86],[.76,.49],[.48,.20],[.13,.14]],18);
        holes.push([...outer.slice(0,-1),...inner.slice(0,-1)].map(cell));
      }
      const marks=[];
      if(p.fabrication!=='forged' && p.borderMark==='ribbon'){
        for(const y of [.035,.965])for(const sign of [-1,1]){
          marks.push(Array.from({length:p.cutRepeats*48+1},(_,k)=>{
            const u=k/(p.cutRepeats*48);
            return local(.025+.95*u,y+sign*.012*Math.sin(2*Math.PI*p.cutRepeats*u));
          }));
        }
      }
      const web=p.fabrication==='forged'?null:cutSpacing([rim,...holes]);
      panels.push({marks,web,id:side+'-'+String(i+1).padStart(2,'0'),width,length,dy,start,end,a,b,world,local,rim,holes,routes,p,
        error:web!==null && web+1e-8<p.minimumWeb?'Dam tussen snijcontouren '+web.toFixed(2)+' mm is kleiner dan de gevraagde '+p.minimumWeb+' mm. Verminder het aantal motieven of vergroot het vak.':p.fabrication!=='forged' && width/p.cutRepeats<65?'Snijmotief te smal. Kies minder motieven of een breder vak.':width<=Math.max(80,5*p.rodDiameter)?'Vak is te smal. Vergroot de binnenstraal of het aantal treden per vak.':null});
    }
  }
  return panels;
}

function sheetFaces(panel){
  const loops=[panel.rim,...panel.holes],points=loops.flat();
  let n=loops[0].length;
  const starts=loops.slice(1).map(loop=>{const index=n;n+=loop.length;return index;});
  const tris=earcut(points.flat(),starts);
  // Local X cross plumb points towards the negative offset normal.
  const front=points.map(pt=>panel.world(pt,-panel.p.panelThickness/2));
  const back=points.map(pt=>panel.world(pt,panel.p.panelThickness/2));
  const faces=[];
  for(let i=0;i<tris.length;i+=3){
    const [a,b,c]=tris.slice(i,i+3);
    faces.push([front[a],front[b],front[c]],[back[c],back[b],back[a]]);
  }
  let offset=0;
  for(const loop of loops){
    for(let i=0;i<loop.length;i++){
      const a=offset+i,b=offset+(i+1)%loop.length;
      faces.push([front[b],front[a],back[a],back[b]]);
    }
    offset+=loop.length;
  }
  return faces;
}
function rodFaces(panel,points,offset){
  const R=panel.p.rodDiameter/2;
  const rings=points.map((q,i)=>{
    const prev=points[Math.max(0,i-1)],next=points[Math.min(points.length-1,i+1)];
    const dx=next[0]-prev[0],dy=next[1]-prev[1],l=Math.hypot(dx,dy);
    return Array.from({length:8},(_,k)=>{
      const theta=k*Math.PI/4,d=R*Math.cos(theta);
      return panel.world([q[0]-dy/l*d,q[1]+dx/l*d],offset-R*Math.sin(theta));
    });
  });
  const faces=[[...rings[0]].reverse(),rings.at(-1)];
  for(let i=1;i<rings.length;i++)for(let k=0;k<8;k++){
    const j=(k+1)%8,a=rings[i-1][k],b=rings[i-1][j],c=rings[i][j],d=rings[i][k];
    faces.push([a,b,c],[a,c,d]);
  }
  return faces;
}
export function nouveauRails(p,point=nouveauPoint(p)){
  const count=p.risers-1,rise=p.height/p.risers;
  // Even subdivisions per station include the S-curve inflection and every post.
  const steps=count*8;
  return [['BI',p.radius+20],['BU',p.radius+p.width-20]].map(([side,radius])=>{
    const path=Array.from({length:steps+1},(_,i)=>{
      const station=i/8;
      return point(station,radius,(station+1)*rise+p.guardHeight);
    });
    return {side,path};
  });
}
export function buildIronPanels(p,point,add,metric){
  const panels=makeIronPanels(p,point);
  const post=(id,a,base=a.z)=>add(id,'Hekstijl '+id,'railing','steel',tube({...a,z:base},{...a,z:a.z+p.guardHeight},12,16));
  for(const panel of panels){
    const {id,a,b,world,local}=panel;
    post(id+'-stijl',a);
    if(panel.end===p.risers-1)post(id+'-slotstijl',b,b.z-(p.height/p.risers));
    if(panel.error)continue;
    add(id+'-onderregel','Onderregel '+id,'railing','steel',beam(world(local(0,0)),world(local(1,0)),20,20));
    if(p.fabrication!=='forged')add(id+'-plaat','Bladpaneel '+id,'railing','steel',sheetFaces(panel));
    if(p.fabrication!=='laser'){
      const offset=p.fabrication==='mixed'?(p.panelThickness+p.rodDiameter)/2:0;
      for(const [i,route] of panel.routes.entries())add(id+'-rank-'+i,route.name+' '+id,'railing','steel',rodFaces(panel,route.points,offset));
    }
  }
  for(const {side,path} of nouveauRails(p,point)){
    add(side+'-handregel','Doorlopende handregel '+side,'railing','steel',railSweep(path,18));
  }
  metric('Hekwerkvakken',panels.length,'st.');
  return panels.filter(panel=>panel.error).map(panel=>({level:'error',text:panel.id+' · '+panel.error}));
}
export function ironDxf(panel){
  if(panel.error)throw new Error(panel.error);
  const drawing=new Drawing();
  drawing.setUnits('Millimeters');
  const layer=(name,color)=>{drawing.addLayer(name,color,'CONTINUOUS');drawing.setActiveLayer(name);};
  if(panel.p.fabrication!=='forged'){
    layer('LASER_INNER',1);for(const loop of panel.holes)drawing.drawPolyline(loop,true);
    layer('LASER_OUTER',7);drawing.drawPolyline(panel.rim,true);
  }
  if(panel.p.fabrication!=='laser'){
    layer('FORGE_CENTRELINE',3);
    for(const route of panel.routes)drawing.drawPolyline(route.points,false);
  }
  if(panel.marks?.length){
    layer('MARK_ENGRAVE',5);
    for(const mark of panel.marks)drawing.drawPolyline(mark,false);
  }
  return drawing.toDxfString();
}
