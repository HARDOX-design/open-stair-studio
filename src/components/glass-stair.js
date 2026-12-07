import { validateComponent } from '../component-validation.js';
import earcut from '../triangulate-plan.js';
import { box, prism, tube } from './solids.js';
import { glassDesignFields, floatingDesignFields, designGlass, designFloating } from './glass-design.js';

const measure=(key,label,value,min,max,unit='mm',step=1)=>({key,label,default:value,min,max,unit,step,type:'number'});
const choice=(key,label,value,options)=>({key,label,default:value,options,type:'select'});
const layout=(step=1)=>[measure('risers','Optredes inclusief aankomst',16,4,40,'st.'),
  measure('width','Breedte trede en bordes',1000,550,1800,'mm',step),measure('going','Aantrede',260,180,380,'mm',step),
  measure('landingDepth','Diepte aankomstbordes',900,450,1600),measure('railHeight','Handregel boven de neuslijn',980,750,1350)];
const automaticGlassDepth=p=>p.going-5;
const isFloorPlate=p=>p.glassArrival==='floorPlate';
const glassFields=[...layout(.01).flatMap(f=>f.key==='landingDepth'?[
  choice('glassArrival','Aansluiting verdiepingsvloer','landing',[['landing','Aankomstbordes'],['floorPlate','Smalle glazen eindplaat']]),
  {...f,visibleWhen:p=>!isFloorPlate(p)},
  {...measure('glassEndDepth','Diepte eindplaat vanaf de neus',79.52,10,1600,'mm',.01),visibleWhen:isFloorPlate},
  {...measure('glassFloorOverlap','Eindplaat boven de vloerrand',38.10,0,1500,'mm',.01),visibleWhen:isFloorPlate}
]:[f]),{...measure('glassPlateDepth','Glasplaatdiepte treden',0,0,760,'mm',.01),
  automatic:automaticGlassDepth},measure('layers','Glasplaten per trede of bordes',3,2,5,'st.'),
  measure('ply','Dikte per glasplaat',10,6,20),measure('film','Dikte lamineerfolie',1.52,.38,3.04,'mm',.01),
  choice('finish','Loopvlakafwerking','frit',[['frit','Keramische zeefdrukstroken aan de neus'],['plain','Helder, afwerking nader te bepalen']]),
  choice('carrier','Uitvoering trapbomen','glass',[['glass','Gelaagde glazen zaagtandwang'],['steel','Stalen zaagtandwang']]),
  measure('carrierDepth','Hoogte wang onder trede-einde',180,95,320),
  choice('guard','Glazen balustrade','both',[['both','Beide zijden'],['left','Links bij stijgen'],['right','Rechts bij stijgen'],['none','Zonder balustrade']]),...glassDesignFields];
const floatingFields=[...layout(),measure('thickness','Dikte houten trede',100,75,160),
  measure('armHeight','Hoogte stalen koker',50,30,100),measure('armWidth','Breedte stalen koker',40,25,75),
  measure('armWall','Wanddikte stalen koker',4,2,10),measure('tipCover','Hout voorbij de blinde uitsparing',36,15,100),
  measure('wallGap','Voeg tussen wandplaat en trede',12,8,40),measure('anchorEmbed','Inbedding wandankers',110,40,240),
  choice('wallSide','Draagwand bij stijgen','right',[['right','Rechts'],['left','Links']]),
  choice('guard','Leuning en balustrade','wall',[['wall','Handregel langs draagwand'],['free','Glazen balustrade aan vrije zijde'],['both','Wandhandregel en glazen balustrade'],['none','Zonder leuning']]),
  measure('armWeldLeg','Beenlengte rondomlopende hoeklas',4,2,8),...floatingDesignFields];
const P=(x,y,z)=>({x,y,z});
const mark=i=>String(i+1).padStart(2,'0');
const area=loop=>loop.reduce((v,[x,z],i)=>{const [u,w]=loop[(i+1)%loop.length];return v+x*w-u*z;},0)/2;
const rect=(x0,z0,x1,z1)=>[[x0,z0],[x1,z0],[x1,z1],[x0,z1]];

// Extrusion normal to the wall; interior contours are actual through-holes.
function extrudeXZ(outline,y0,y1,holes=[]) {
  const loops=[outline,...holes].map((r,i)=>(area(r)>0)===(i===0)?r:r.toReversed());
  const coords=loops.flat(),lo=coords.map(([x,z])=>P(x,y0,z)),hi=coords.map(([x,z])=>P(x,y1,z));
  let n=0;
  const holeStarts=loops.slice(0,-1).map(r=>n+=r.length);
  const idx=earcut(coords.flat(),holeStarts),faces=[];
  for(let j=0;j<idx.length;j+=3) {
    const tri=idx.slice(j,j+3);
    faces.push(tri.map(k=>lo[k]),tri.toReversed().map(k=>hi[k]));
  }
  let base=0;
  for(const loop of loops) {
    for(let i=0;i<loop.length;i++) {
      const a=base+i,b=base+(i+1)%loop.length;
      faces.push([lo[a],hi[a],hi[b],lo[b]]);
    }
    base+=loop.length;
  }
  return faces;
}
function bandXZ(x0,x1,z0,z1,depth,y0,y1) {
  return extrudeXZ([[x0,z0],[x1,z1],[x1,z1+depth],[x0,z0+depth]],y0,y1);
}
const circle=(x,z,r)=>Array.from({length:12},(_,i)=>[x+r*Math.cos(i*Math.PI/6),z+r*Math.sin(i*Math.PI/6)]);

function begin(fields,input) {
  const p={height:2880,...Object.fromEntries(fields.map(f=>[f.key,f.default])),...input};
  const parts=[],metrics=[],issues=[],guides=[],result={parts,metrics,issues,guides};
  if (validateComponent) {
    issues.push(...validateComponent({op: 'build', kind: fields === glassFields ? 'glass' : 'cantilever', raw: p}));
  } else {
    for(const f of fields) {
      const value=p[f.key];
      if(f.type==='select'?!f.options.some(([v])=>v===value):f.type==='text'?typeof value!=='string'||value.length>160:!Number.isFinite(value)||value<f.min||value>f.max||
        (f.step===1&&!Number.isInteger(value))) issues.push({level:'error',text:'Controleer '+f.label.toLowerCase()+'.'});
    }
    if(!Number.isFinite(p.height)||p.height<=0||p.height>10000) issues.push({level:'error',text:'Geef een vloerverschil tussen 0 en 10.000 mm op.'});
  }
  const floorPlate=isFloorPlate(p), arrivalDepth=floorPlate?p.glassEndDepth:p.landingDepth;
  const rise=p.height/p.risers,run=(p.risers-1)*p.going,end=run+arrivalDepth;
  const add=(id,label,kind,material,faces,properties)=>parts.push({id,label,kind,material,faces,...properties});
  const metric=(label,value,unit='mm')=>metrics.push({label,value,unit});
  const stations=Array.from({length:Number.isInteger(p.risers)&&p.risers>=4&&p.risers<=40?p.risers:0},(_,i)=>({i,
    x:i*p.going,d:i===p.risers-1?arrivalDepth:p.going-5,z:(i+1)*rise,
    prefix:i===p.risers-1?(floorPlate?'eindplaat':'bordes'):'trede-'+mark(i),kind:i===p.risers-1?'landing':'tread',
    label:i===p.risers-1?(floorPlate?'Eindplaat aan verdiepingsvloer':'Aankomstbordes'):'Trede '+mark(i)}));
  return {p,result,parts,issues,add,metric,stations,run,end,rise};
}

function addGuide(s) {
  const {p,run,end,rise,metric}=s;
  metric('Optrede',rise);metric('Aantrede',p.going);metric('Loopbreedte',p.width);
  if(isFloorPlate(p)){
    metric('Diepte glazen eindplaat',p.glassEndDepth);metric('Eindplaat boven de vloerrand',p.glassFloorOverlap);
    metric('Station sparingsrand vanaf instapneus',end-p.glassFloorOverlap);
    s.result.guides.push({label:'Sparingsrand bij eindplaat',points:[P(end-p.glassFloorOverlap,0,p.height),P(end-p.glassFloorOverlap,p.width,p.height)]});
  } else metric('Bordesdiepte',p.landingDepth);
  s.result.guides.push({label:'Klimlijn',points:[P(0,p.width/2,rise),P(run,p.width/2,p.height),P(end,p.width/2,p.height)]});
}

// A dry-glazed shoe with steel cheeks, bottom gasket and side gaskets.
// Supports attached to the host's actual seats are generated by each family.
function guardPanels(s,id,y,baseAt,footWidth=22) {
  const {p,add,run,end,stations}=s;
  const spans=[];
  for(let x=0;x<run;x+=3*p.going) spans.push([x,Math.min(run,x+3*p.going)]);
  spans.push([run,s.guardEnd??end]);
  spans.forEach(([start,finish],i)=>{
    const x0=start+3,x1=finish-3,z0=baseAt(x0),z1=baseAt(x1),key=id+'-'+mark(i);
    const paneAt=x=>Math.min(p.height,s.rise+x*s.rise/p.going)+p.railHeight-23;
    const top0=paneAt(x0),top1=paneAt(x1);
    const layer=(suffix,label,material,y0,y1)=>add(key+'-'+suffix,label,'plate',material,
      extrudeXZ([[x0,z0+9],[x1,z1+9],[x1,top1],[x0,top0]],y+y0,y+y1));
    layer('glas-1','Hekpaneel · eerste glaslaag','glass',-8.38,-.38);
    layer('folie','Hekpaneel · folie','interlayer',-.38,.38);
    layer('glas-2','Hekpaneel · tweede glaslaag','glass',.38,8.38);
    const band=(suffix,label,mat,y0,y1,low,thick)=>add(key+'-'+suffix,label,'member',mat,bandXZ(x0,x1,z0+low,z1+low,thick,y+y0,y+y1));
    band('schoen','Bodem glasprofiel','steel',-17,17,0,5);
    band('rubber','Glasband onder paneel','rubber',-8.38,8.38,5,4);
    for(const side of [-1,1]) {
      const interval=(a,b)=>side<0?[-b,-a]:[a,b];
      band('flens'+side,'Flens glasprofiel','steel',...interval(12,17),5,54);
      band('pakking'+side,'Zijpakking glasprofiel','rubber',...interval(8.38,12),9,48);
    }
    add(key+'-regel','Handregel boven glas','railing','steel',bandXZ(start,finish,paneAt(start),paneAt(finish),23,y-19,y+19));
  });
  for(const t of stations) {
    const supportStart=t.supportStart??t.x;
    const supportedDepth=(t.guardSupportEnd??t.supportEnd??t.x+t.d)-supportStart;
    const w=Math.min(24,supportedDepth-4);
    const x=Math.max(supportStart+2+w/2,supportStart+supportedDepth*.45),bottom=t.seatTop;
    add(id+'-voet-'+mark(t.i),'Staander glasprofiel','member','steel',extrudeXZ([
      [x-w/2,bottom],[x+w/2,bottom],[x+w/2,baseAt(x+w/2)],[x-w/2,baseAt(x-w/2)]],y-footWidth/2,y+footWidth/2));
  }
}

function glassBuild(input={}) {
  const s=begin(glassFields,input),{p,parts,issues,add,metric,stations,run,end,rise}=s;
  const thickness=p.layers*p.ply+(p.layers-1)*p.film;
  const depth=p.glassPlateDepth || automaticGlassDepth(p);
  // Keep the nose stations fixed. Each rising saw cut clears the rear of
  // the lower pane by at least 5 mm, including the cut for the upper landing.
  const setback=Math.max(0,depth-automaticGlassDepth(p));
  const supportDepth=depth-setback;
  const floorPlate=isFloorPlate(p);
  const carrierEnd=floorPlate?end-p.glassFloorOverlap:end;
  const endBearing=carrierEnd-run-setback;
  if (validateComponent) {
    issues.push(...validateComponent({op: 'build', kind: 'glass', raw: p, measured: {floorPlate, endBearing, supportDepth, depth, rise, thickness}}));
  } else {
    if(floorPlate && (endBearing<=4 || ((p.guard!=='none' || p.glassFloorOverlap>0) && endBearing<16)))
      issues.push({level:'error',text:'De eindplaat heeft vóór de vloerrand onvoldoende ruimte voor de oplegband of de gekozen hekvoet. Vergroot de eindplaatdiepte of verklein de overlap met de vloer.'});
    if(floorPlate && p.finish==='frit' && p.glassEndDepth<47)
      issues.push({level:'error',text:'De drie zeefdrukstroken passen niet op deze eindplaat. Kies helder glas of een grotere eindplaatdiepte.'});
    if(supportDepth<=4 || (p.guard!=='none' && .45*supportDepth<14) || (p.finish==='frit' && depth<47))
      issues.push({level:'error',text:'De plaatdiepte biedt te weinig ruimte voor de oplegband en de gekozen neusmarkering of balustrade.'});
    if(depth>=2*p.going)
      issues.push({level:'error',text:'Bij deze zaagtandwang moet de glasplaat eindigen vóór de tweede volgende tredeneus.'});
    if(rise<=thickness+40) issues.push({level:'error',text:'De optrede biedt onvoldoende hoogte voor glas, oplegschoen en onderstoel.'});
  }
  if(issues.length) return s.result;
  for(const t of stations) {
    if(t.kind==='tread') t.d=depth;
    t.supportStart=t.x+setback;
    t.supportEnd=t.kind==='landing'?carrierEnd:t.x+t.d;
    t.padLength=t.supportEnd-t.supportStart-4;
  }
  const terminal=stations.at(-1);
  const chairTail=floorPlate?Math.min(30,p.glassFloorOverlap):0;
  const chairPockets=[];
  if(floorPlate){
    s.guardEnd=carrierEnd;
    terminal.minWidth=p.glassFloorOverlap>0?p.width-.28:p.width;
    terminal.guardSupportEnd=carrierEnd;
    if(p.glassFloorOverlap>0){
      terminal.floorClearance=4;
      terminal.supportEnd=carrierEnd+chairTail;
      terminal.padLength=terminal.supportEnd-terminal.supportStart-4;
    }
  }
  const layerWidth=12,carrierWidth=p.carrier==='glass'?4*layerWidth+3*1.52:36;
  const glassGuardSides=p.guard==='both'?[0,1]:p.guard==='left'?[1]:p.guard==='right'?[0]:[];
  const guardY=side=>side?p.width+24:-24;
  // Upper sawtooth face follows each bearing. The soffit meets the lower
  // floor shoe on a finite horizontal bearing area and flattens at the landing.
  const seat=z=>z-thickness-4-8-4;
  const soffit=x=>Math.min(p.height,Math.max(0,(x-setback)*rise/p.going))-thickness-16-p.carrierDepth;
  const firstContact=setback+(15+thickness+16+p.carrierDepth)*p.going/rise;
  const lastCut=run+setback;
  const headLength=Math.min(140,(carrierEnd-lastCut)/(floorPlate?1:3));
  const anchorFace=floorPlate?carrierEnd:end+40;
  s.headBearingX=carrierEnd-headLength/2;
  s.headEccentricity=anchorFace-s.headBearingX;
  const bottom=[ [0,15] ];
  if(firstContact<lastCut-1e-7) bottom.push([firstContact,15],[lastCut,soffit(lastCut)]);
  bottom.push([carrierEnd,Math.max(15,soffit(lastCut))]);
  const saw=stations.flatMap((t,i)=>[[i===0?0:t.supportStart,seat(t.z)],[stations[i+1]?.supportStart??carrierEnd,seat(t.z)]]);
  const outline=[...bottom,...saw.toReversed()];
  for(const side of [0,1]) {
    const sideKey=side?'L':'R',y=side?p.width-22-carrierWidth:22;
    if(p.carrier==='glass') {
      let start=y;
      for(let j=0;j<4;j++) {
        add('wang-'+sideKey+'-glas-'+(j+1),'Glazen trapboom '+sideKey+' · laag '+(j+1),'member','glass',extrudeXZ(outline,start,start+layerWidth));
        start+=layerWidth;
        if(j<3) {add('wang-'+sideKey+'-folie-'+(j+1),'Trapboom '+sideKey+' · folie','plate','interlayer',extrudeXZ(outline,start,start+1.52));start+=1.52;}
      }
    } else add('wang-'+sideKey,'Stalen trapboom '+sideKey,'member','steel',extrudeXZ(outline,y,y+carrierWidth));
    const bearingLength=Math.min(180,firstContact),footLength=Math.max(80,bearingLength);
    const floorBolts=[footLength*.22,footLength*.78].flatMap(x=>[y-14,y+carrierWidth+14].map(u=>[x,u]));
    const foot=extrudeXZ(rect(0,y-27,footLength,y+carrierWidth+27),0,11,floorBolts.map(([x,u])=>circle(x,u,6.6)));
    add('vloerplaat-'+sideKey,'Geperforeerde voetplaat trapboom '+sideKey,'plate','steel',foot.map(f=>f.map(v=>P(v.x,v.z,11-v.y))));
    add('voetblok-'+sideKey,'Elastomeer voetoplegging '+sideKey,'plate','rubber',box(0,y,11,bearingLength,y+carrierWidth,15));
    floorBolts.forEach(([x,u],j)=>{
      add('voetanker-'+sideKey+j,'Voetanker trapboom '+sideKey,'fastener','steel',tube(P(x,u,-100),P(x,u,11),6,12),
        {fastenerType:'ANCHORBOLT',diameterMm:12,lengthMm:111,embedMm:100});
      add('voetankerkop-'+sideKey+j,'Zeskantkop voetplaat '+sideKey,'fastener','steel',tube(P(x,u,11),P(x,u,17),9,6));
    });
    const rearZ=Math.max(15,soffit(lastCut)),len=headLength;
    const arrivalLabel=floorPlate?'eindplaat':'bordes';
    add('kopoplegging-'+sideKey,'Aansluitconsole '+arrivalLabel+' '+sideKey,'plate','steel',box(carrierEnd-len,y-10,rearZ-16,anchorFace,y+carrierWidth+10,rearZ-4));
    add('kopblok-'+sideKey,'Elastomeer kopoplegging '+sideKey,'plate','rubber',box(carrierEnd-len,y,rearZ-4,carrierEnd,y+carrierWidth,rearZ));
    // The slotted/glazed assembly is carried at the floor edge by a steel
    // shelf. Rotate a perforated XZ plate into YZ at its rear, below the shelf.
    const topFlange=p.height-thickness-(chairTail>0?12:32);
    const mountZ=floorPlate?p.height-thickness-62:rearZ-62;
    const holes=floorPlate?[y-24,y+carrierWidth+24]:[y-3,y+carrierWidth+3];
    // The floor-plate console has two ears beside the cheek. The shelf
    // bears on the lower crosspiece; the anchor row sits in the slab edge.
    const flange=floorPlate?[
      [y-38,rearZ-48],[y+carrierWidth+38,rearZ-48],[y+carrierWidth+38,topFlange],
      [y+carrierWidth+10,topFlange],[y+carrierWidth+10,rearZ-16],
      [y-10,rearZ-16],[y-10,topFlange],[y-38,topFlange]
    ]:rect(y-18,mountZ-22,y+carrierWidth+18,rearZ-16);
    const mount=extrudeXZ(flange,0,10,holes.map(u=>circle(u,mountZ,6.6)));
    add('kopflens-'+sideKey,'Geperforeerde kopflens '+arrivalLabel+' '+sideKey,'plate','steel',
      mount.map(f=>f.map(v=>P(anchorFace-v.y,v.x,v.z))));
    holes.forEach((u,j)=>{
      add('kopanker-'+sideKey+j,'Vloerrandanker '+arrivalLabel+' '+sideKey,'fastener','steel',tube(P(anchorFace-10,u,mountZ),P(anchorFace+100,u,mountZ),6,12),
        {fastenerType:'ANCHORBOLT',diameterMm:12,lengthMm:110,embedMm:100});
      add('ankerkop-'+sideKey+j,'Zeskantkop '+arrivalLabel+' '+sideKey,'fastener','steel',tube(P(anchorFace-16,u,mountZ),P(anchorFace-10,u,mountZ),9,6));
    });
    for(const t of stations) {
      const suffix=t.prefix+'-'+sideKey,z=seat(t.z),x0=t.supportStart+2,x1=t.supportEnd-2;
      const extended=t===terminal && chairTail>0;
      add(suffix+'-onderband','Isolatie op wang '+sideKey,'plate','rubber',box(x0,y,z,extended?carrierEnd-2:x1,y+carrierWidth,z+4));
      const out=guardY(side);
      let y0=glassGuardSides.includes(side)?Math.min(y,out-11):y,y1=glassGuardSides.includes(side)?Math.max(y+carrierWidth,out+11):y+carrierWidth;
      if(extended){
        y0=Math.min(y0,y-38);y1=Math.max(y1,y+carrierWidth+38);
        // The heel of the seat is carried by two flange ears. Its welds meet
        // the underside of the seat and the front faces of both ears.
        const x=anchorFace-10, zSeat=z+4, weld=[[x-3,zSeat],[x,zSeat-3],[x,zSeat]];
        [[y-38,y-10],[y+carrierWidth+10,y+carrierWidth+38]].forEach(([a,b],i)=>
          add(suffix+'-oorlas-'+(i+1),'Hoeklas eindplaatstoel op consoleoor '+sideKey,'member','steel',extrudeXZ(weld,a,b)));
        if(x1>carrierEnd) chairPockets.push({endX:x1+2,minY:y0-2,maxY:y1+2,depth:thickness+16});
      }
      add(suffix+'-stoel','Oplegstoel '+sideKey,'plate','steel',box(x0,y0,z+4,x1,y1,z+12));
      add(suffix+'-glasband','Oplegband onder glas '+sideKey,'plate','rubber',box(x0,y,z+12,x1,y+carrierWidth,z+16));
      t.seatTop=z+12;
    }
  }
  for(const t of stations) {
    let z=t.z-thickness;
    const terminalPlate=floorPlate && t===terminal;
    const contour=terminalPlate && p.glassFloorOverlap>0 ? [
      [run,0],[carrierEnd-.60,0],[carrierEnd,.14],[end,.14],
      [end,p.width-.14],[carrierEnd,p.width-.14],[carrierEnd-.60,p.width],[run,p.width]
    ].map(([x,y])=>({x,y})) : null;
    const layerFaces=height=>contour?prism(contour,z,z+height):box(t.x,0,z,t.x+t.d,p.width,z+height);
    const panelSize=thickness=>({panelSize:{depth:t.d,width:p.width,thickness},...(terminalPlate?{
      panelRole:'floorPlate',floorEdgeStationMm:carrierEnd,floorOverlapMm:p.glassFloorOverlap}: {})});
    for(let j=0;j<p.layers;j++) {
      add(t.prefix+'-glas-'+(j+1),t.label+' · glaslaag '+(j+1),j===p.layers-1 && !terminalPlate?t.kind:'plate','glass',layerFaces(p.ply),panelSize(p.ply));
      z+=p.ply;
      if(j<p.layers-1) {add(t.prefix+'-folie-'+(j+1),t.label+' · lamineerfolie '+(j+1),'plate','interlayer',layerFaces(p.film),panelSize(p.film));z+=p.film;}
    }
    if(p.finish==='frit') for(let j=0;j<3;j++) {
      const x=t.x+18+12*j;
      add(t.prefix+'-zeefdruk-'+(j+1),t.label+' · keramische neusmarkering','plate','ceramic',box(x,15,t.z,x+5,p.width-15,t.z+.12));
    }
  }
  const baseAt=x=>Math.min(p.height,rise+x*rise/p.going)-thickness+22;
  glassGuardSides.forEach(side=>guardPanels(s,'hek-'+(side?'L':'R'),guardY(side),baseAt));
  addGuide(s);metric('Glasplaatdiepte treden',depth);metric('Totaaldikte tredeglas',thickness);metric('Breedte per oplegband',carrierWidth);
  if(floorPlate) {
    s.result.floorPlateInterface={floorX:carrierEnd, endX:end, width:p.width, recessDepth:thickness+4, anchorDepth:thickness+62, chairPockets};
    metric('Eindplaat vóór de sparingsrand',p.glassEndDepth-p.glassFloorOverlap);
    metric('Bandlengte onder de eindplaat',terminal.padLength);metric('Diepte vloersponning bij overlap',p.glassFloorOverlap?thickness+4:0);
    metric('Diepte stoelsponning bij console',chairPockets.length?thickness+16:0);
    metric('Hart kopanker onder vloerpeil',thickness+62);
  }
  metric('Vrije overspanning tussen oplegbanden',p.width-2*(22+carrierWidth));
  s.result.structural=designGlass(s,carrierWidth,Math.min(180,firstContact),headLength);
  issues.push({level:'info',text:'Bepaal glasopbouw, tussenlaag, restdraagvermogen, stroefheid, oplegdruk en bevestiging met de constructeur en glasleverancier.'});
  return s.result;
}

// A rectangular grid leaves real blind mortises for both tubes. Faces on
// shared cell boundaries are omitted, yielding one watertight timber body.
function timberShell(xs,ys,zs,through) {
  const faces=[],nx=xs.length-1,ny=ys.length-1,nz=zs.length-1;
  const full=(i,j,k)=>i>=0&&i<nx&&j>=0&&j<ny&&k>=0&&k<nz&&
    !((i%2===1)&&k===1&&(j===0||through));
  for(let i=0;i<nx;i++) for(let j=0;j<ny;j++) for(let k=0;k<nz;k++) if(full(i,j,k)) {
    const cube=box(xs[i],ys[j],zs[k],xs[i+1],ys[j+1],zs[k+1]);
    [[0,0,-1],[0,0,1],[0,-1,0],[1,0,0],[0,1,0],[-1,0,0]].forEach(([a,b,c],f)=>{
      if(!full(i+a,j+b,k+c)) faces.push(cube[f]);
    });
  }
  return faces;
}

// Closed triangular fillet around the outside perimeter of the tube at its root.
function armWeld(x,z,y,halfWidth,halfHeight,leg) {
  const ring=(dx,dz,at)=>rect(x-dx,z-dz,x+dx,z+dz).map(([u,h])=>P(u,at,h));
  const rings=[ring(halfWidth,halfHeight,y),ring(halfWidth+leg,halfHeight+leg,y),ring(halfWidth,halfHeight,y+leg)];
  return rings.flatMap((a,k)=>a.map((v,i)=>{
    const b=rings[(k+1)%3], j=(i+1)%4;
    return [v,b[i],b[j],a[j]];
  }));
}

function floatingBuild(input={}) {
  const s=begin(floatingFields,input),{p,issues,add,metric,stations,run,end,rise}=s;
  const woodenSkin=(p.thickness-p.armHeight-2)/2;
  if (validateComponent) {
    issues.push(...validateComponent({op: 'build', kind: 'cantilever', raw: p, measured: {woodenSkin, rise}}));
  } else {
    if(woodenSkin<10||2*p.armWall>=Math.min(p.armWidth,p.armHeight)) issues.push({level:'error',text:'De koker vraagt een open kern en aan boven- en onderzijde minstens 10 mm hout in dit model.'});
    if(rise<=p.thickness+15) issues.push({level:'error',text:'De optrede moet hoger zijn dan de houten huls met de vrije tussenruimte.'});
  }
  if(issues.length) return s.result;
  const free=['free','both'].includes(p.guard),plateT=12,root=plateT+p.wallGap,edge=root+p.width;
  for(const t of stations) {
    const {x,d,z,prefix}=t,mid=z-p.thickness/2;
    // The landing receives additional pairs wherever its panel is longer
    // than an ordinary tread. All plates are attached to the same bearing wall.
    const count=t.kind==='landing'?2*Math.ceil(d/(2*p.going)):2;
    const centers=Array.from({length:count},(_,i)=>x+d*(i+.5)/count);
    const ax=p.armWidth/2,az=p.armHeight/2,clear=1;
    const xs=[x,...centers.flatMap(u=>[u-ax-clear,u+ax+clear]),x+d];
    const ys=free?[root,edge]:[root,edge-p.tipCover,edge];
    const zs=[z-p.thickness,mid-az-clear,mid+az+clear,z];
    add(prefix,t.label+' · houten huls',t.kind,'timber',timberShell(xs,ys,zs,free));
    const halfPlate=Math.max(58,az+28),plateBottom=mid-halfPlate,plateTop=mid+halfPlate;
    t.armCount=count;
    t.rowSpacing=plateTop-plateBottom-34;
    for(let j=0;j<count;j+=2) {
      const start=x+d*j/count+4,finish=x+d*(j+2)/count-4,key=prefix+'-wandplaat-'+(j/2+1);
      const bs=[start+18,finish-18].flatMap(u=>[plateBottom+17,plateTop-17].map(h=>[u,h]));
      add(key,'Geperforeerde wandplaat '+t.label,'plate','steel',extrudeXZ(rect(start,plateBottom,finish,plateTop),0,plateT,bs.map(([u,h])=>circle(u,h,6.6))));
      bs.forEach(([u,h],b)=>{
        add(key+'-anker-'+b,'Wandanker '+t.label,'fastener','steel',tube(P(u,-p.anchorEmbed,h),P(u,plateT,h),6,12),
          {fastenerType:'ANCHORBOLT',diameterMm:12,lengthMm:p.anchorEmbed+plateT,embedMm:p.anchorEmbed});
        add(key+'-kop-'+b,'Zeskantkop wandanker','fastener','steel',tube(P(u,plateT,h),P(u,plateT+7,h),9.3,6));
      });
    }
    centers.forEach((u,i)=>{
      const outer=rect(u-ax,mid-az,u+ax,mid+az),v=p.armWall;
      const inner=rect(u-ax+v,mid-az+v,u+ax-v,mid+az-v);
      const endY=free?edge+7:edge-p.tipCover-2;
      add(prefix+'-arm-'+(i+1),'Rechthoekige draagkoker '+t.label,'member','steel',extrudeXZ(outer,plateT,endY,[inner]));
      add(prefix+'-las-'+(i+1),'Rondomlas koker aan wandplaat '+t.label,'fastener','steel',armWeld(u,mid,plateT,ax,az,p.armWeldLeg),
        {fastenerType:'WELD'});
      // Shims on the upper faces transfer bearing from hollow tread to tubes.
      add(prefix+'-opleg-'+(i+1),'Oplegstrook op draagkoker','plate','rubber',box(u-ax,root,mid+az,u+ax,free?edge:endY,mid+az+clear));
    });
    if(free) {
      add(prefix+'-juk','Kopplaat draagarmen voor balustrade','plate','steel',box(x+4,edge+7,mid-az,x+d-4,edge+18,mid+az));
      t.seatTop=mid+az;
    }
  }
  if(free) guardPanels(s,'vrij-hek',edge+12.5,x=>Math.min(p.height,rise+x*rise/p.going)+32,11);
  if(['wall','both'].includes(p.guard)) {
    const y=55,z0=rise+p.railHeight,top=p.height+p.railHeight;
    // Rectangular handrail with vertical mitre at the landing transition.
    add('wandregel-vlucht','Houten wandhandregel vlucht','railing','timber',bandXZ(0,run,z0-36,top-36,36,y,y+42));
    add('wandregel-bordes','Houten wandhandregel bordes','railing','timber',box(run,y,top-36,end,y+42,top));
    const posts=[0,...Array.from({length:Math.ceil(run/950)},(_,i)=>(i+1)*run/Math.ceil(run/950)),end-50];
    posts.forEach((x,i)=>{
      const u=Math.max(12,x),z=Math.min(top,z0+u*rise/p.going)-36;
      add('wandrozet-'+i,'Voet wandhandregel','plate','steel',tube(P(u,0,z-45),P(u,6,z-45),20));
      add('wanddrager-'+i,'Draagpen wandhandregel','member','steel',tube(P(u,6,z-45),P(u,y+20,z-45),7));
      add('wandsteun-'+i,'Stift onder wandhandregel','member','steel',tube(P(u,y+20,z-45),P(u,y+20,z),7));
    });
  }
  addGuide(s);s.result.guides[0].points=s.result.guides[0].points.map(p=>({...p,y:p.y+root}));
  metric('Uitkraging vanaf draagwand',edge);metric('Bovenhuid boven uitsparing',woodenSkin);
  metric('Inbedding wandanker',p.anchorEmbed);metric('Draagkokers',s.parts.filter(p=>p.id.includes('-arm-')).length,'st.');
  s.result.structural=designFloating(s,plateT);
  issues.push({level:'info',text:'Leg wandmateriaal, ankertype, verankering, lasverbindingen en de toets op doorbuiging en trillingen per project vast. Het model toont de bevestigingsgeometrie.'});
  if(p.wallSide==='left') {
    for(const part of s.parts) part.faces=part.faces.map(f=>f.map(p=>({...p,y:edge-p.y})).reverse());
    for(const g of s.result.guides) g.points=g.points.map(p=>({...p,y:edge-p.y}));
  }
  return s.result;
}

export const glassStair={id:'glass',label:'Glazen trap',fields:glassFields,build:glassBuild};
export const cantileverStair={id:'cantilever',label:'Boomloze wandtrap',fields:floatingFields,build:floatingBuild};
