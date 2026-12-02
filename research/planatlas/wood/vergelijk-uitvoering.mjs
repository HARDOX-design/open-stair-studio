import assert from 'node:assert/strict';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {readProject} from '../../../src/project.js';
import {generateStairGeometry, stairFamilies, starterProject} from '../../../src/stair.js';
import {buildStairDetails} from '../../../src/stair-details.js';
import {devriesDistributedSettings, devriesIfcDepth} from '../../../src/two-quarter-settings.js';
import {componentCards, straightLandingCard, twoLandingsCard} from './praktijk-componentkaarten.mjs';

const file = name => new URL(name, import.meta.url);
const read = name => JSON.parse(readFileSync(file(name), 'utf8'));
const examples = '../../../examples/';
const project = name => readProject(read(examples+name));
const sources = read('praktijkplattegronden.json');
const original = row => 'https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/'+row.bestand.replace('_L.ifc','-IFC.zip');
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const number = n => n.toLocaleString('nl-NL', {maximumFractionDigits:1});
const wood = '#dfbd89', board = '#835e40', cheek = '#d4e2dc', accent = '#ae542d';
const svg = (drawing, label) => '<svg viewBox="0 0 360 215" xmlns="http://www.w3.org/2000/svg" font-size="12" fill="#34483c" role="img" aria-label="'+escape(label)+'"><title>'+escape(label)+'</title>'+drawing+'</svg>';
const textAt = (x,y,t,extra='') => '<text x="'+x+'" y="'+y+'" '+extra+'>'+escape(t)+'</text>';
const bounds = points => [0,1].map(i => [Math.min(...points.map(p=>p[i])),Math.max(...points.map(p=>p[i]))]);
const span = pair => pair[1]-pair[0];
const rect4 = (x1,y1,x2,y2) => [[x1,y1],[x2,y1],[x2,y2],[x1,y2]];
const polygon = (pts,color) => '<polygon points="'+pts.map(p=>p.map(v=>v.toFixed(2)).join(',')).join(' ')+'" fill="'+color+'" stroke="#35463e" stroke-width="1.1" stroke-linejoin="round"/>';
function hull(points) {
  const sorted = [...points].sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  const chain = vertices => {
    const side=[];
    for(const p of vertices){
      while(side.length>=2){
        const a=side.at(-2), b=side.at(-1);
        if((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])>0) break;
        side.pop();
      }
      side.push(p);
    }
    return side.slice(0,-1);
  };
  return [...chain(sorted),...chain(sorted.toReversed())];
}
function elevation(parts) {
  // Detail window at the same world coordinates and scale on both drawings.
  const point=([x,z])=>[290+(x-3358)*.6,35+(3000-z)*.6];
  const shapes=parts.map(({xy,color})=>polygon(xy.map(point),color)).join('');
  return svg('<svg x="18" y="16" width="324" height="163" viewBox="18 16 324 163">'+shapes+'</svg>'+
    textAt(287,24,'vloerpeil','text-anchor="end"')+[['Wang',cheek,18],['Trede',wood,91],['Stootbord',board,163],['Welstuk',accent,264]].map(([name,color,x])=>
      '<rect x="'+x+'" y="192" width="10" height="10" fill="'+color+'" stroke="#59635a"/>'+textAt(x+15,202,name)).join(''),
    'Vloeraansluiting in zijaanzicht, detail laatste optredes');
}
function straight(closed) {
  const name=(closed?'':'open-')+'steektrap-welstuk-de-vries.oss.json';
  const stair=project(name).stair, g=generateStairGeometry(stair);
  const reference=sources.find(r=>r.bestand.toLowerCase().startsWith(closed?'steektrap-dicht':'steektrap-open'));
  const actual=[{xy:hull(g.stringers[0].vertices.map(p=>[p.x,p.z])),color:cheek},
    ...g.treads.map(t=>({xy:rect4(Math.min(...t.points.map(p=>p.x)),t.elevation-t.thickness,Math.max(...t.points.map(p=>p.x)),t.elevation),color:wood})),
    ...buildStairDetails(stair,g).filter(p=>['riser','floorNosing'].includes(p.role)).map(p=>({
      xy:hull(p.faces.flat().map(v=>[v.x,v.z])), color:p.role==='floorNosing'?accent:board}))];
  const expected=[{xy:hull(reference.onderdelen.find(p=>p.wangprofiel).wangprofiel),color:cheek},
    ...reference.onderdelen.filter(p=>!p.wangprofiel).map(({min,max})=>({
      xy:rect4(min[0],min[2],max[0],max[2]),color:max[2]===3000?accent:max[2]-min[2]===38?wood:board}))];
  return {family:'straight',title:(closed?'Dichte':'Open')+' steektrap',verdict:'Vloeraansluiting op bronmaat',
    modelSvg:elevation(actual),sourceSvg:elevation(expected),sourceUrl:original(reference),sourceName:'De Vries · oorspronkelijk IFC',
    note:(closed?'De dichte trap heeft zestien stootborden. Vanaf de tweede optrede sluit elk bord aan tegen de achterkant van de trede eronder.':'Onder de vijftien treden blijft de trap open. Alleen bij de vloer zit een sluitbord.')+
      ' Het welstuk meet 58 × 804 × 38 mm. Van alle '+reference.onderdelen.length+' onderdelen zijn de buitenmaten en van beide wangen ook de profielhoeken binnen 0,02 mm teruggevonden in de BIM-uitvoer. Het bronmodel geeft geen freesdieptes.',
    example:examples+name};
}
function planPair(model,source) {
  const ext=[model,source].map(records=>bounds(records.flatMap(r=>r.xy)));
  const scale=Math.min(315/Math.max(...ext.map(bb=>span(bb[0]))),164/Math.max(...ext.map(bb=>span(bb[1]))));
  return [model,source].map((parts,i)=>{
    const [xx,yy]=ext[i];
    const pixel=([x,y])=>[180+(x-(xx[0]+xx[1])/2)*scale,98+(y-(yy[0]+yy[1])/2)*scale];
    let draw=parts.map(({xy,cap},j)=>polygon(xy.map(pixel),cap?accent:j%2?'#eedabb':wood)).join('');
    for(const j of [0,7,14]){
      const pts=parts[j].xy.map(pixel), centre=pts.reduce((a,p)=>[a[0]+p[0]/pts.length,a[1]+p[1]/pts.length],[0,0]);
      draw+='<circle cx="'+centre[0]+'" cy="'+centre[1]+'" r="8" fill="#29463d"/>'+textAt(centre[0],centre[1]+3,j+1,'text-anchor="middle" style="font-size:9px;fill:white"');
    }
    const x=18+500*scale;
    draw+='<path d="M18 192v6m0-3H'+x+'m0-3v6" fill="none" stroke="#314c40"/>'+textAt(18,211,'500 mm');
    return svg(draw,'Plattegrond van de tredebladen in volgorde van opstijgen');
  });
}
function winding(prefix,title,settings,rotate,note,example,verdict) {
  const source=sources.find(r=>r.bestand.startsWith(prefix));
  const stair={...starterProject.stair, width:966, risers:16, going:220, treadThickness:38,stringerThickness:38, nosing:0, wel:45,railSide:'none',turnDirection:'left',...settings};
  const layout=generateStairGeometry(stair);
  const view=([x,y])=>[-y,-x]; // forward up, left turn reads left on the page
  const model=layout.treads.map(p=>({xy:p.points.map(p=>view([p.x,p.y]))}));
  if(stair.floorNosing) {
    const cap=buildStairDetails(stair,layout).find(p=>p.role==='floorNosing');
    const top=cap?.faces.find(face=>face.every(p=>Math.abs(p.z-stair.floorHeight)<.001));
    if(top)model.push({xy:top.map(p=>view([p.x,p.y])),cap:true});
  }
  const reference=source.bladen.map((part,j)=>({xy:part.xy.map(p=>view(rotate(p))),cap:j===15}));
  const [modelSvg,sourceSvg]=planPair(model,reference);
  return {family:settings.type,title,verdict,modelSvg,sourceSvg,note,example,sourceUrl:original(source),sourceName:'De Vries · '+prefix+' (IFC)'};
}
function stations(rows) {
  const all=rows.flatMap(r=>r.marks);
  assert(all.every(Number.isFinite));
  let drawing='';
  for(const [i,{title,marks}] of rows.entries()){
    const y=56+i*86, px=n=>24+Math.max(-30,n)*.147;
    drawing+=textAt(18,y-20,title)+'<path d="M20 '+y+'h320" fill="none" stroke="#b9c6be"/>';
    for(const m of marks) drawing+='<path d="M'+px(m)+' '+(y-7)+'v16" stroke="'+(i?accent:'#24654f')+'" stroke-width="3"/>';
    drawing+=textAt(18,y+29,marks.map(number).join(' · '),'style="font-size:11px"');
  }
  return svg(drawing+textAt(18,204,'Neuslijnen in volgorde van opstijgen · mm'),'Gemeten posities van de tredeneuzen in de twee vluchten');
}
function landingCard(quarter) {
  const name=(quarter?'kwartslag':'halfslag')+'-bordes-stairplan.oss.json';
  const stair=project(name).stair;
  let sourceRows,modelRows,url;
  if(quarter) {
    const s=read('quarter-landing-stations.json').find(s=>s.hand==='rh');
    const adjusted={...stair,width:s.modelWidth,landingLength:s.modelWidth,nosing:s.entryToRear-5*stair.going-s.modelWidth};
    adjusted.quarterDepartureOffset=s.sideToFloor-6*stair.going-stair.wel-stair.riserThickness+adjusted.nosing-s.modelWidth;
    const t=generateStairGeometry(adjusted).treads;
    const dx=s.entryToRear/(s.entryNose-s.outerTop),dy=s.sideToFloor/Math.abs(s.floorEdge-s.outerSide);
    sourceRows=[s.lowerNoses.map(n=>(s.entryNose-n)*dx),s.upperNoses.map(n=>Math.abs(n-s.outerSide)*dy)];
    modelRows=[t.slice(0,5).map(p=>p.frontEdge[0].x+adjusted.nosing),t.slice(5).map(p=>-p.frontEdge[0].y+s.modelWidth/2)];
    url=s.source;
  } else {
    const s=read('half-landing-stations.json').find(s=>s.lowerCount===5 && s.hand==='LH');
    const a=s.lowerPx[0]-s.rearPx,b=s.floorEdgePx-s.rearPx;
    const scale=(a*s.entryToRearMm+b*s.floorToRearMm)/(a*a+b*b);
    sourceRows=[s.lowerPx,s.upperPx].map(xs=>xs.map(x=>(s.lowerPx[0]-x)*scale));
    const t=generateStairGeometry({...stair,turnDirection:'left'}).treads;
    modelRows=[t.slice(0,5),t.slice(5)].map(xs=>xs.map(p=>p.frontEdge[0].x-t[0].frontEdge[0].x));
    url='https://www.stairplan.com/stair-plan-pdfs/Stair-layouts-lh-half-landing-no-handrails.pdf#page=6';
  }
  const drawing=values=>stations(values.map((marks,i)=>({title:i?(quarter?'Bovenvlucht vanaf buitenwang':'Retourvlucht vanaf de instap'):'Ondervlucht vanaf de instap',marks})));
  return {title:quarter?'Kwartslag met bordes':'Halfslag met bordes',family:stair.type,
    verdict:quarter?'Eerste boventrede gecorrigeerd':'Zes retourtreden nagemeten',modelSvg:drawing(modelRows),sourceSvg:drawing(sourceRows),
    sourceUrl:url,sourceName:'Stairplan · '+(quarter?'S5QL6N, rechts, blad 7':'S5HL6N, links, blad 6'),example:examples+name,
    note:quarter?'De bovenvlucht kan nu langs de uittrede van het bordes verschuiven. Bij de vectoruitgave was de eerste bovenneus 30,44 mm uit positie. Na correctie is de grootste afwijking 0,56 mm. Hier staan de apart gepubliceerde catalogusmaten (858 mm over de bomen). Links en rechts geven daarin maximaal 3,03 mm verschil.':'De bovenste zes treden zijn ten opzichte van de instap en de bordesachterkant gemeten. De grootste verschillen op de twee maatbladen zijn 2,13 en 2,54 mm. De bordeshoogte is 1.200 mm. De tekening specificeert de verbinding van de bomen onder het bordes niet.'};
}
const diagrams = [
  straight(true),straight(false),landingCard(true),landingCard(false),
  ...['Bovenkwart','Onderkwart'].map(name=>{
    const filename=name.toLowerCase()+'-de-vries.oss.json';
    const rotate=name==='Bovenkwart'?([x,y])=>[-x,-y]:([x,y])=>[y,-x];
    return winding(name,'Verdreven '+name.toLowerCase(),project(filename).stair,rotate,
      'Trede 5 tot en met 11 sluiten aan op de hoekspil. De vier gezaagde wangen volgen de tredeneinden. De twee buitenwangen sluiten in een kopsponning van 12 mm aan. De vijftien tredecontouren wijken in de heropende BIM-modellen maximaal '+(name==='Bovenkwart'?'0,00145':'0,00083')+' mm af van het oorspronkelijke IFC.',
      examples+filename,'Verdrijving, hoekspil en vier wangen op bronmaat');
  }),
  winding('Spiltrap','Aaneengesloten verdreven halfslag',{type:'half_winder',floorHeight:2900,entrySteps:0,windersPerQuarter:5},([x,y])=>[y,-x],
    'De spiltrap van De Vries draait met houten tredekoppen langs een compacte kern. Bij Studio bepaalt een binnenstraal de draai van de halfslag. De tredeverdeling en ruimte bij de kern zijn daardoor verschillend. De ronde spiltrap met stapelbare houten bussen staat apart bij de componenten.',null,'Compacte kern wijkt af'),
  ...['Dicht','Open'].map(variant=>winding('Tweekwart-'+variant,'Tweekwart met tussenstuk · '+variant.toLowerCase(),
    variant==='Open'?project('open-tweekwart-praktijk.oss.json').stair:{...devriesDistributedSettings,outerDepth:devriesIfcDepth},([x,y])=>[y,-x],
    variant==='Dicht'?'Op de gemeten brondiepte van 992,105 mm komen de zaagcontouren van alle vijftien treden inclusief de uitsparingen voor de spillen binnen 0,001 mm overeen. Bij de uitgang heeft de fabrikant bovendien een welstuk.':'Op de open bronmaat van 3140 × 984,372 mm zijn beide kwarten ingemeten. De vijftien tredecontouren, twee spillen, vier wangen, het sluitbord en het welstuk zijn in IFC4 en IFCX teruggelezen. Trede 1 sluit met een haakse uitsparing aan op twee zijden van de onderspil. De contour wijkt maximaal 0,0004 mm af van het originele IFC.',
    examples+(variant==='Dicht'?'tweekwart-verdrijving.zip':'open-tweekwart-praktijk.oss.json'),variant==='Dicht'?'Vijftien zaagcontouren op bronmaat':'Vijftien zaagcontouren en vier wangen op bronmaat')),
];

// Both details use the original survey datum and the same window around the
// lower newel, so a moved boundary or notch remains visible in the comparison.
const openProject=project('open-tweekwart-praktijk.oss.json');
const openGeometry=generateStairGeometry(openProject.stair);
const openSurvey=read('../../../scripts/testdata/devries-open-tweekwart-contours.json');
function firstTreadDetail(outline,post) {
  const point=([x,y])=>[38+2.6*x,148-2.6*(y-914)];
  const [x,y,xx,yy]=post;
  const clip='<svg x="14" y="12" width="332" height="157" viewBox="14 12 332 157">'+
    polygon(rect4(x,y,xx,yy).map(point),cheek)+polygon(outline.map(point),wood)+
    textAt(104,99,'Onderspil')+textAt(239,152,'Trede 1')+'</svg>';
  return svg(clip+textAt(18,200,'Stuiknaad langs twee spilvlakken · bovenaanzicht'),'Detail van de keep in trede 1 bij de onderspil');
}
const lowerPost=openGeometry.newels[0].points;
const [postX,postY]=bounds(lowerPost.map(p=>[p.x,p.y]));
const sourcePost=openSurvey.newels[0];
diagrams.push({title:'Trede 1 aan de onderspil · open tweekwart',family:'two_quarter_winder',
  verdict:'50,372 mm aan de voorzijde en 25,688 mm langs de tweede zijde',
  modelSvg:firstTreadDetail(openGeometry.treads[0].points.map(p=>[p.x,p.y]),[postX[0],postY[0],postX[1],postY[1]]),
  sourceSvg:firstTreadDetail(openSurvey.treads[0],[...sourcePost.min.slice(0,2),...sourcePost.max.slice(0,2)]),
  note:'De totale nominale lengte van de stuiknaad is 76,060 mm. Beide BIM-formaten behouden de scherpe zaagcontour. De frees van Ø4 mm geeft de binnenhoek plaatselijk 0,586 mm ruimte. In de gesimuleerde freesuitvoer blijft op de twee spilvlakken 47,54 en 22,86 mm vlak contact over.',
  sourceUrl:openSurvey.source,sourceName:'De Vries · open tweekwart (IFC)',example:examples+'open-tweekwart-de-vries-028.zip'});
const link=(href,label)=>'<a href="'+escape(href)+'">'+escape(label)+'</a>';
function photo(url,description){
  return '<img loading="lazy" src="'+escape(url)+'" alt="'+escape(description)+'">';
}
diagrams.splice(2,0,{...straightLandingCard(),family:'landing'});
const classicalFile='klassieke-eiken-kwartslag.oss.json';
const traditional=generateStairGeometry(project(classicalFile).stair);
const first=traditional.treads[0], [fx,fy]=bounds(first.points.map(p=>[p.x,p.y]));
const title='Klassieke eiken kwartslag · instap';
const classical={title, family:'quarter_winder',verdict:'Gebogen bloktrede en stootbord ontbreken',
  modelSvg:svg(polygon(rect4(42,70,318,70+276*span(fx)/span(fy)),wood)+textAt(180,53,number(span(fy))+' mm','text-anchor="middle"')+textAt(180,188,'Eerste trede · '+number(span(fx))+' mm diep','text-anchor="middle"'),title),
  sourceSvg:photo('https://trappen-verschaeve.be/web/image/product.template/190544/image_1920','Projectfoto met de afgeronde bloktrede voorbij de beginpaal en het gebogen stootbord'),
  sourceUrl:'https://trappen-verschaeve.be/shop/1123-klassieke-trap-met-wrongstuk-190544',sourceName:'Verschaeve · foto van gerealiseerde trap 1123',example:examples+classicalFile,
  note:'Bij HT-01 zijn de trede en het stootbord aan de instap recht. Verschaeve laat de eerste trede aan één kant om de beginpaal lopen. Het stootbord volgt dezelfde bocht. Het afronden van het neusprofiel verandert die plattegrond in Studio niet.'};
diagrams.push(classical);
function outlineDrawing(shapes,caption) {
  const [xx,yy]=bounds(shapes.flatMap(s=>s.xy));
  const k=Math.min(310/span(xx),161/span(yy));
  const pixel=([x,y])=>[180+k*(x-(xx[0]+xx[1])/2),96+k*(y-(yy[0]+yy[1])/2)];
  return svg(shapes.map(s=>polygon(s.xy.map(pixel),s.color)).join('')+textAt(18,204,caption),caption);
}
const cut=generateStairGeometry(project('kwartbordes-keepboom.oss.json').stair);
const keep=cut.stringers.find(b=>b.flightIndex===0 && b.profile==='cut');
const cutShapes=[{xy:keep.section.map(p=>[p.x,-p.z]),color:cheek}];
for(const t of cut.treads.filter(t=>t.flightIndex===0)){
  const [xx]=bounds(t.points.map(p=>[p.x,p.y]));
  cutShapes.push({xy:rect4(xx[0],-t.elevation,xx[1],t.thickness-t.elevation),color:wood});
}
diagrams.push({family:'quarter_turn',title:'Keepboom · oplegging bij de instap',verdict:'Voet van de onderste boom op vloerpeil',
  modelSvg:outlineDrawing(cutShapes,'Zijaanzicht van de ondervlucht met keepboom'),
  sourceSvg:photo('https://www.pearstairs.co.uk/media/casestudies/f/i/field-front_1.jpg','Door Pear Stairs geplaatste houten kwartbordestrap in Liverpool'),
  sourceUrl:'https://www.pearstairs.co.uk/casestudies/casestudy-830',sourceName:'Pear Stairs · Fieldsend, Liverpool',example:examples+'kwartbordes-keepboom.oss.json',
  note:'Bij het Stairplan-voorbeeld met een uitgezaagde linkerboom stak de onderzijde 319,94 mm onder de vertrekvloer. De zaagcontour heeft nu een vlakke voet op peil nul. Bij het gebouwde voorbeeld zijn de zichtbare keepboom en de afgeronde, verbrede instaptrede herkenbaar. De zaagdiepten van Pear Stairs zijn onbekend.'});
const curveSettings=project('halfslag-gebogen-trapbomen.oss.json').stair;
const curvedQuarter=generateStairGeometry({...curveSettings,type:'quarter_winder'});
const curvedPlan=[...curvedQuarter.treads.map(t=>({xy:t.points.map(p=>[-p.y,-p.x]),color:wood})),
  ...curvedQuarter.stringers.map(b=>({xy:b.points.map(p=>[-p.y,-p.x]),color:'#759285'}))];
diagrams.push({family:'quarter_winder',title:'Gebogen wang · overgang naar de draai',verdict:'Verloop van de binnenwang zichtbaar',
  modelSvg:outlineDrawing(curvedPlan,'Bovenaanzicht van de gelamineerde kwartslag'),
  sourceSvg:photo('https://veijertrappen.nl/images/2024/11/Trapspil-met-gebogen-boom-en-leuning.webp','Detailfoto van de gebogen binnenboom met spil en houten handregel van Veijer Trappen'),
  sourceUrl:'https://veijertrappen.nl/sierlijke-gebogen-trap-met-rubberwood-en-smeedijzer/',sourceName:'Veijer Trappen · gebogen onderkwart',
  note:'Studio kan de ingefreesde boom in plattegrond laten meebuigen. Hier zijn de lamineerinstellingen uit HT-03 op een kwartslag toegepast. Bij Veijer sluiten de kuip, de spil en het wrongstuk van de handregel op elkaar aan. De exacte stralen, verbinding met de spil en opbouw van de echte wang zijn niet uit de foto te meten.'});
assert.deepEqual(new Set(diagrams.map(c=>c.family)),new Set(stairFamilies.map(f=>f.id)));
const extra=[...componentCards(),twoLandingsCard()];
const familyNames=Object.fromEntries(stairFamilies.map(f=>[f.id,f.label]));
const detailsByFile={
  'bim-steektrap-vergelijking':'Eerdere BIM-vergelijking zonder afzonderlijk welstuk. Gebruik HW-01 voor de gemeten vloeraansluiting.',
  'halfslag-gebogen-trapbomen':'Gelamineerde binnen- en buitenwang. Beoordeeld op verloop en neusdekking. Fabrieksstralen en mallen zijn onbekend.',
  'halfslag-infrezingen':'Vergelijking van de neusdekking en contour. Freesspeling volgt het project, de bron publiceert geen toleranties.',
  'halfslag-rechts':'Rechter uitvoering met verdreven treden. De fabrikant leverde een links model; rechts is geometrisch gespiegeld getoetst.',
  'klassieke-eiken-kwartslag':classical.verdict+'. Gedraaide palen en leuningovergangen zitten al in het voorbeeld.',
  'kwartslag-bordes-achterrand':'Achterrand, ingegroefd stootbord en aansluiting op het bordes intern op passing getoetst. Het bronblad geeft de neuslijnen.',
  'kwartslag-bordes-raamoplegging':'Houten raamwerk en randliggers doorgerekend in de modelproef. Maatvaste oplegdetails van een geleverd raam ontbreken.',
  'kwartslag-bordes-1350':'Tussenbordes op 1.350 mm. Werkblad, CNC-huizen en IFC4/IFCX zijn linksom en rechtsom nagemeten bij 8 × 168,75 mm onder en 10 × 153 mm boven.',
  'kwartslag-gelamineerde-bordesboom':'Overgang van gebogen wang naar bordes op vrijstand en contact getoetst. De fabrikantmaten van lamellen en mal ontbreken.',
  'houten-toegangstrappen-praktijk':'Vier onafhankelijke componenten. Zie de afzonderlijke maatvergelijkingen hieronder.',
  'rekenvoorbeeld-clt':'Tredeplaat op twee lijnopleggingen. De complete prefab CLT-vlucht verschilt constructief.',
  'trappenhuis-vlizotrap':'Oorspronkelijke vlizotrap. De maatvergelijking met de driedelige FAKRO betreft het nieuwe toegangstrappenproject.',
  'trappenhuis-spil':'De gespecialiseerde spiltrap heeft stalen treden. De houten uitvoering met bussen staat als ontbrekend systeem bij de componenten.',
};
function register() {
  return readdirSync(file(examples)).filter(n=>n.endsWith('.oss.json')).flatMap(n=>{
    const raw=read(examples+n),stem=n.replace('.oss.json',''),parts=raw.stairwell?.instances??[];
    const main=raw.stair?.type,structure=raw.engineering?.structureType??'timber';
    const hasAccess=parts.some(p=>['loft','cantilever','ladder','portable'].includes(p.type));
    if(!detailsByFile[stem] && !hasAccess && (structure!=='timber'||parts.length||!main)) return [];
    const card=diagrams.find(c=>c.example===examples+n);
    const note=detailsByFile[stem]??card?.verdict??'Samengesteld voorbeeld. De algemene houten trap of toegangsonderdelen zijn opgenomen in de vergelijkingen per familie.';
    const family=parts.length?(hasAccess?'Toegang en samengestelde ontwerpen':'Trappenhuis'):familyNames[main];
    return ['<tr><td>'+link(examples+n,raw.project?.name??stem)+'</td><td>'+escape(family)+'</td><td>'+escape(note)+'</td></tr>'];
  }).join('');
}
function renderCards(cards,prefix) {
  return cards.map((c,i)=>{
    assert(c.modelSvg && c.sourceSvg && c.sourceUrl && c.note && c.title && c.verdict);
    const fig=(cap,drawing)=>'<figure><figcaption>'+escape(cap)+'</figcaption>'+drawing+'</figure>';
    return '<article id="'+prefix+(i+1)+'"><h3>'+escape(c.title)+'</h3><strong>'+escape(c.verdict)+'</strong><div class="pair">'+
      fig('Open Stair Studio',c.modelSvg)+fig('Praktijkvoorbeeld',c.sourceSvg)+'</div><p>'+escape(c.note)+'</p><footer>'+
      link(c.sourceUrl,c.sourceName)+(c.example?link(c.example,c.example.endsWith('.zip')?'Voorbeeldbundel':'Voorbeeldproject'):'')+'</footer></article>';
  }).join('');
}
const css=`
:root{color-scheme:light;font-family:Segoe UI,system-ui,sans-serif;line-height:1.52;background:#f6f5ef;color:#22392f}
*{box-sizing:border-box}body{margin:0}main,header>div,nav>div{max-width:1060px;margin:auto;padding:0 30px}
header{background:#193e34;color:#fff;padding:42px 0 30px}header p{color:#d1e1d8;max-width:74ch;margin-bottom:0}
h1,h2,h3,p{margin-top:0}h1{font-size:clamp(30px,5vw,53px);line-height:1.09;letter-spacing:-.04em;margin-bottom:14px}
h2{font-size:27px;margin:40px 0 14px}h3{font-size:22px;margin:0;line-height:1.25}nav{background:#e5ebe3;border-bottom:1px solid #ccd6cc}
nav>div,footer{display:flex;flex-wrap:wrap;gap:9px 23px}nav a{padding:12px 0}a{color:#135b48;text-underline-offset:3px}
article{padding:23px 24px;background:white;border:1px solid #d3dbd0;border-radius:10px;margin:12px 0 20px;break-inside:avoid}
article strong{display:block;color:#6d5236;margin-top:4px;font-weight:600}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:16px 0}figure{margin:0;background:#faf9f4;border:1px solid #e0e1d7;min-width:0}
figcaption{border-bottom:1px solid #dfdfd4;font-size:13px;font-weight:600;color:#40574c;padding:7px 12px}
figure>svg,figure>img{display:block;width:100%;aspect-ratio:360/215;max-height:255px;object-fit:contain}article p{margin-bottom:13px;max-width:100ch}
footer{border-top:1px solid #e2e5db;padding-top:9px;font-size:14px}details{margin:12px 0 22px}summary{cursor:pointer;font-weight:600}ul{padding-left:23px}
table{width:100%;border-collapse:collapse;font-size:14px;background:white}th,td{text-align:left;vertical-align:top;border-bottom:1px solid #d5ddd3;padding:10px}
.scroll{overflow:auto;margin-bottom:35px}.links li{margin-bottom:9px}.toc{columns:2;margin-top:10px}.toc li{break-inside:avoid}
@media(max-width:620px){main,header>div,nav>div{padding:0 13px}header{padding:27px 0 22px}article{padding:13px 11px}.pair{grid-template-columns:1fr}.toc{columns:1}table{min-width:540px}}
@media print{header{color:#233c32;background:white;padding-top:0}header p{color:#233c32}nav,details{display:none}article{border-radius:0}figure>svg,figure>img{max-height:185px}a{color:inherit}}
`;
const toc=[...diagrams.map((c,i)=>['g'+(i+1),c.title]),...extra.map((c,i)=>['c'+(i+1),c.title])];
const html='<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Houten trappen in de praktijk · Open Stair Studio</title><style>'+css+'</style>'+
  '<header><div><h1>Houten trappen in de praktijk</h1><p>Open Stair Studio '+starterProject.version+' naast de originele tredecontouren, werktekeningen en uitgevoerde trappen. Bekijk per model de aansluiting die overeenkomt en de details die nog afwijken.</p></div></header>'+
  '<nav><div>'+link('#trappen','Houten trappen')+link('#toegang','Componenten en ontbrekende uitvoeringen')+link('#projecten','Voorbeeldprojecten')+'</div></nav><main>'+
  '<h2 id="trappen">Vlucht, bordes en vloeraansluiting</h2><p>De zeven trapfamilies uit Trapontwerp staan hieronder. De plattegronden van de verdreven trappen zijn per paar op dezelfde schaal getekend. De cijfers markeren de eerste, achtste en vijftiende trede. De tekeningen van De Vries komen uit zeven oorspronkelijke IFC-modellen. Fotografische vergelijkingen geven het zichtwerk weer. De originele foto opent via de projectbron.</p>'+
  '<details><summary>Ga naar een uitvoering</summary><ul class="toc">'+toc.map(([id,title])=>'<li>'+link('#'+id,title)+'</li>').join('')+'</ul></details>'+
  renderCards(diagrams,'g')+'<h2 id="toegang">Componenten en ontbrekende uitvoeringen</h2>'+renderCards(extra,'c')+
  '<h2>Wat aan gebouwd werk zichtbaar is</h2><ul class="links"><li>Voor een klassieke start met omkrullende leuning, uitgebogen trede én meelopend stootbord zijn aparte vormen nodig. HT-01 heeft gedraaide palen en een geprofileerde neus. '+link('https://stefspanhaak.nl/project/luxe-eiken-trap/','Uitgevoerde trap van Stef Spanhaak')+'</li>'+
  '<li>Bij de trap in Spanbroek loopt de wang door in gepaneelde kantstukken. Het kuipstuk is bol aan de buitenzijde en hol aan de binnenzijde. De profilering van de trede verschilt voor en achter. '+link('https://konijnhoutbewerking.nl/projectpage/portfolio-view/jaren-30/','Detailfoto’s van Konijn Houtbewerking')+'</li>'+
  '<li>Het gelamineerde voorbeeld is gecontroleerd op neusdekking. De maker in de Vercors toont mal, gefreesde huizen en proefmontage, maar publiceert geen werkplaatsmaten bij de foto’s. '+link('https://wooddesigner.org/farm-house-stair-building/','Werkplaatsfoto’s van de gelamineerde binnenwang')+'</li>'+
  '<li>Met 30 mm ingesteld voorhout blijft bij 1.400 onderzochte neuseinden ten minste 30 mm wang boven de neus. Plaatselijk loopt die maat bij de automatische en maatvaste modellen op tot 97 mm. Bij 69 gemeten neuseinden in drie fabrikantmodellen was het 16–50 mm. '+link('winders-praktijk.md','Meetresultaten per draai en wang')+'</li></ul>'+
  '<h2 id="projecten">Voorbeeldprojecten</h2><p>Open de .oss.json-bestanden via Start → Project openen. Bij Praktijkvoorbeelden vind je de twee steektrappen, het kwartbordes van Stairplan, het kwartbordes met keepboom, het bovenkwart en onderkwart met hoekspil, de open tweekwart en de houten toegangstrappen.</p>'+
  '<p>Onder Praktijkvoorbeelden staan ook vier bovenkwarten en drie onderkwarten van AA Trappen. De drie- en vierboomsuitvoeringen hebben bewerkbare tredecontouren en wanghuizen. '+link('../../../docs/aa-kwarttrappen.md','Bronmaten en gemeten passing per AA-kwarttrap')+'</p>'+
  '<div class="scroll"><table><thead><tr><th>Project</th><th>Uitvoering</th><th>Vergelijking</th></tr></thead><tbody>'+register()+'</tbody></table></div>'+
  '<footer>'+link('bordes-praktijk.md','Bordessen en opleggingen')+link('winders-praktijk.md','Verdreven trappen')+link('../../../docs/kwarttrappen-praktijk.md','Boven- en onderkwart bij verschillende leveranciers')+link('houten-componenten-praktijk.md','Toegangstrappen')+link('README.md','Tekeningenatlas en meetmethode')+'</footer></main></html>\n';
const target=file('uitvoeringsvergelijking.html');
if(process.argv.includes('--check')) assert.equal(readFileSync(target,'utf8').replaceAll('\r\n','\n'),html,'Genereer de praktijkvergelijking opnieuw.');
else writeFileSync(target,html);
console.log(diagrams.length+' vluchtvergelijkingen en '+extra.length+' componentvergelijkingen over '+stairFamilies.length+' houten trapfamilies.');
