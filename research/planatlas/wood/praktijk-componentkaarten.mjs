import {readFileSync} from 'node:fs';
import {readWell,typeOf} from '../../../src/stairwell.js';
import {boundsOf} from '../../../src/components/solids.js';
import {freshDesign} from '../../../src/project.js';
import {generateStairGeometry} from '../../../src/stair.js';

const accessFile='houten-toegangstrappen-praktijk.oss.json';
const cltFile='rekenvoorbeeld-clt.oss.json';
const examplePath=file=>'../../../examples/'+file;
const json=file=>JSON.parse(readFileSync(new URL(examplePath(file),import.meta.url),'utf8'));
const scaleNumber=n=>n.toLocaleString('nl-NL',{maximumFractionDigits:1});
const timber='#d6ae78',steel='#a4b4ba',ink='#293b3d',accent='#196854';
const line=(x1,y1,x2,y2,color=ink,dash='')=>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="1.5" stroke-dasharray="${dash}"/>`;
const rect=(x,y,w,h,fill=timber)=>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${ink}" stroke-width="1.4"/>`;
const txt=(x,y,text,anchor='start',size=13)=>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" fill="${ink}">${text}</text>`;
function sheet(title,content,caption) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 210" role="img" aria-label="${title}" font-family="Arial, sans-serif"><title>${title}</title><rect width="340" height="210" fill="#fbfaf6"/>${txt(14,22,title,'start',14)}${content}${txt(14,197,caption,'start',12)}</svg>`;
}
function metric(model,label) {
  return model.metrics.find(m=>m.label===label).value;
}
function extents(part) {
  const b=boundsOf([part]);
  return {x:b.xmax-b.xmin,y:b.ymax-b.ymin,z:b.zmax-b.zmin};
}
function footprintBars(values) {
  const labels=['C · uitloop','R · openen','K · pakket'];
  const graphic=values.map((v,i)=>{
    const y=54+45*i,width=v*.109;
    return txt(12,y+4,labels[i])+rect(95,y-8,width,14,i===2?timber:'#b8d9cc')+
      txt(102+width,y+4,scaleNumber(v),'start',12);
  }).join('');
  return sheet('Ruimtebeslag bij 2.800 mm plafondhoogte',graphic,'C en R vanaf kastachterkant, K verticaal · mm');
}
function profiles(depth,height,stileWidth,stileDepth,pitch) {
  const end=158,scale=1.42;
  const profile=(x,width,h,label)=>rect(x,end-h*scale,width*scale,h*scale)+
    txt(x+width*scale/2,end+18,label,'middle',12)+
    txt(x+width*scale/2,end-h*scale-9,`${scaleNumber(width)} × ${scaleNumber(h)} mm`,'middle');
  return sheet('Doorsneden van sport en ladderboom',
    profile(70,depth,height,'sport')+profile(213,stileWidth,stileDepth,'boom'),
    `Hartafstand van de sporten langs de boom · ${scaleNumber(pitch)} mm`);
}
function platform(depth,height,top,width) {
  const k=.071,x=87,y=176,d=k*depth,h=k*height,p=k*top;
  const body=rect(x,y-h,d,h,'#edf2ed')+line(x-12,y,x+d+15,y)+line(x,y-p,x+d,y-p,accent)+
    txt(x+d+10,y-p+4,`platform ${scaleNumber(top)}`)+txt(x+d+10,y-h+6,`hoogte ${scaleNumber(height)}`)+
    txt(x+2,y-h-8,`diepte ${scaleNumber(depth)}`);
  return sheet('Omhulling in opgestelde werkstand',body,`Buitenbreedte ${scaleNumber(width)} mm · zijaanzicht in mm`);
}
function cantilever(h,arm,source) {
  // Detail of the wall end. Lengths along the cantilever are schematic.
  const k=.62,y=112,left=85;
  const mount=source?rect(left-100*k,y-100*k,100*k,200*k,steel):
    rect(left-7,y-45,7,90,steel)+line(left-34,y-26,left,y-26)+line(left-34,y+26,left,y+26);
  const wood=rect(left+4,y-h*k/2,158,h*k);
  const tube=rect(left+4,y-arm*k/2,130,arm*k,steel);
  return sheet('Trede en stalen drager bij de wand',mount+wood+tube+
    txt(260,y-h*k/2+4,`${scaleNumber(h)} mm`)+txt(260,y+8,`${scaleNumber(arm)} mm`),
    source?'Hoofdkoker 100 × 200 mm · schematische snede':'Wandplaat per trede · schematische snede');
}
function clt(tread,span,source) {
  let drawing='';
  if(source) {
    const top='45,144 98,144 98,118 151,118 151,92 204,92 204,66 257,66';
    drawing=`<polygon points="${top} 257,109 45,173" fill="${timber}" stroke="${ink}" stroke-width="1.5"/>`+
      line(45,153,257,88)+line(45,162,257,97);
  } else {
    drawing=rect(54,104,226,17)+line(58,147,276,147,accent)+
      line(58,141,58,153,accent)+line(276,141,276,153,accent)+
      txt(166,139,`oplegassen ${scaleNumber(span)} mm`,'middle')+
      txt(166,88,`tredeplaat ${scaleNumber(tread)} mm`,'middle');
  }
  return sheet(source?'Geprefabriceerde CLT-vlucht':'Afzonderlijke CLT-trede',
    drawing,source?'Getrapte opbouw op doorlopende schuine plaat':'Dwarsdoorsnede tussen twee oplegassen');
}
function spiral(source) {
  if(!source)return sheet('Houten spiltrap',txt(170,98,'Houten trede en spilbus','middle',18)+
    txt(170,124,'ontbreken als modelonderdelen','middle',15),'De huidige spiltrap heeft gezette stalen treden.');
  const cx=105,cy=106,r=64;
  const circle=`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${ink}" stroke-width="1.5"/>`;
  const wedge=(deg)=>[cx+r*Math.cos(deg*Math.PI/180),cy-r*Math.sin(deg*Math.PI/180)];
  const [x1,y1]=wedge(29);
  const tread=`<path d="M${cx} ${cy} L${cx+r} ${cy} A${r} ${r} 0 0 0 ${x1} ${y1} Z" fill="${timber}" stroke="${ink}"/>`;
  return sheet('Plattegrond van een spiltrap Ø 1.400 mm',circle+tread+
    txt(181,94,'29° per trede')+txt(181,117,'stapelbare houten')+txt(181,136,'bussen aan de spil'),
    'Ook leverbaar in Ø 1.200 mm · principe van de draai');
}

export function componentCards() {
  const well=readWell(json(accessFile).stairwell);
  const components=Object.fromEntries(well.instances.map(i=>[i.type,{
    params:i.params,shape:typeOf(i.type).build({...i.params,height:well.storeyHeight})
  }]));
  const loft=components.loft.shape,ladder=components.ladder,portable=components.portable.shape;
  const cant=components.cantilever.shape,cltInput=json(cltFile);
  const sport=extents(ladder.shape.parts.find(p=>p.id==='sport-01'));
  const b=boundsOf(portable.parts);
  const sleeve=extents(cant.parts.find(p=>p.id==='trede-01'));
  const tube=extents(cant.parts.find(p=>p.id==='trede-01-arm-1'));
  return [
    {title:'Houten vlizotrap',modelSvg:footprintBars([
      metric(loft,'Uitloop vanaf buitenkant luikkast · C'),metric(loft,'Bedieningsruimte vanaf buitenkant luikkast · R'),
      metric(loft,'Gesloten pakket boven onderkant plafond')]),sourceSvg:footprintBars([1200,1560,270]),
      sourceUrl:'https://docs.gofakro.com/files/Product-structure/fakro/technical-specifications/loft-ladders-and-doors/LW/LWK%20Komfort%20AT%202024.pdf#page=2',
      sourceName:'FAKRO LWK Komfort · maatblad 2',verdict:'Pakket 56 mm hoger',
      note:'De vrije trede meet in beide uitvoeringen 340 × 80 × 20 mm. De modeltrap vraagt bij openen circa 34 mm extra ruimte en ingeklapt 56 mm extra hoogte.',example:examplePath(accessFile)},
    {title:'Houten aanlegladder',modelSvg:profiles(sport.x,sport.z,ladder.params.stileWidth,ladder.params.stileDepth,metric(ladder.shape,'Sportafstand langs de boom')),
      sourceSvg:profiles(21,40,27,61,280),sourceUrl:'https://www.munk-group.com/en/product-pdf-download/productDataSheet/54276',
      sourceName:'MUNK 033106 · maatblad',verdict:'Sportmaat en hartafstand komen overeen',
      note:'Zes sporten en een buitenbreedte van 420 mm komen overeen met het productblad. MUNK borgt de sporten met een pen. De aansluiting van de sport op de boom mist die bewerking in het model.',example:examplePath(accessFile)},
    {title:'Losse houten platformtrap',modelSvg:platform(b.xmax-b.xmin,b.zmax-b.zmin,metric(portable,'Platformhoogte'),b.ymax-b.ymin),
      sourceSvg:platform(890,1780,980,640),sourceUrl:'https://www.foppapedretti.it/en/wooden-ladder-lascala-4-0',
      sourceName:'Foppapedretti laScala 4.0 · vier treden',verdict:'Buitenmaten binnen 1 mm',
      note:'Het bovenste stavlak ligt op 980 mm. De fabrikant heeft een inklapmechaniek en wielen. Studio modelleert de opgestelde stand met spreidstangen.',example:examplePath(accessFile)},
    {title:'Boomloze houten trap',modelSvg:cantilever(sleeve.z,tube.z,false),sourceSvg:cantilever(80,40,true),
      sourceUrl:'https://www.mebutrappen.nl/trappen/trap-met-zwevende-treden/',sourceName:'Mebu Trappen · zwevende treden',
      verdict:'Wandconstructie wijkt af',note:'Mebu geeft 70–80 mm hout en 40 mm hoge draagkokers op. Het model heeft 80 mm hout. Mebu last de armen aan een doorlopende koker in de wand. Studio gebruikt afzonderlijke wandplaten.',example:examplePath(accessFile)},
    {title:'CLT-trap',modelSvg:clt(cltInput.stair.treadThickness,cltInput.engineering.spanMm,false),sourceSvg:clt(null,null,true),
      sourceUrl:'https://www.storaenso.com/-/media/documents/download-center/documents/product-brochures/wood-products/clt-stairs-by-stora-enso-technical-brochure-en.pdf#page=5',
      sourceName:'Stora Enso · CLT-stairs, blad 5',verdict:'Complete prefab vlucht ontbreekt',
      note:'Het rekenvoorbeeld beschrijft een afzonderlijke plaat met twee lijnopleggingen en fictieve productwaarden. Stora Enso levert een complete CLT-vlucht met een dragende schuine plaat en getrapte bovenbouw.',example:examplePath(cltFile)},
    {title:'Houten spiltrap',modelSvg:spiral(false),sourceSvg:spiral(true),sourceUrl:'https://www.dolle.de/spindeltreppen-winnipeg',
      sourceName:'DOLLE Winnipeg · foto’s en productmaten',verdict:'Houten uitvoering ontbreekt',
      note:'DOLLE beschrijft massiefhouten treden, losse houten spilbussen, metalen spijlen en een gesegmenteerde houten handregel. De bron geeft ook de staphoek en vereiste sparing per diameter.',example:''}
  ];
}

export function straightLandingCard() {
  const geometry=generateStairGeometry({...freshDesign().stair,type:'landing'});
  const landing=geometry.landings[0],parts=[...geometry.treads,landing];
  const xs=parts.flatMap(p=>p.points.map(v=>v.x));
  const minX=Math.min(...xs),k=288/(Math.max(...xs)-minX);
  const profile=p=>{
    const x=p.points.map(v=>v.x);
    return rect(24+k*(Math.min(...x)-minX),178-k*p.elevation,
      k*(Math.max(...x)-Math.min(...x)),k*p.thickness,p===landing?'#a9d0bf':timber);
  };
  const projection=parts.map(profile).join('');
  const photo='https://trappen-verschaeve.be/web/image/product.image/575/image_1024';
  // Render the maker's photo from their website. The caption and page
  // link still identify the observed project when the viewer is offline.
  const sourceGraphic=txt(170,103,'Projectfoto in de bronkoppeling','middle')+
    `<a href="${photo}" target="_blank" rel="noopener"><image href="${photo}" x="15" y="32" width="310" height="144" preserveAspectRatio="xMidYMid meet"><title>Gefotografeerd vanaf het bordes bij de witgeschilderde balustrade</title></image></a>`;
  return {title:'Rechte trap met tussenbordes',
    modelSvg:sheet('Zijaanzicht van het Studio-ontwerp',projection,
      `Bordes ${scaleNumber(landing.length)} × ${scaleNumber(landing.width)} mm op +${scaleNumber(landing.elevation)} mm`),
    sourceSvg:sheet('Verschaeve · project 1125',sourceGraphic,'Treden en balustrade gezien vanaf het bordes'),
    sourceUrl:'https://trappen-verschaeve.be/shop/1125-rechte-houten-trap-met-tussenbordes-190546',
    sourceName:'Trappen Verschaeve · gebouwde houten trap 1125',verdict:'Trapvorm herkend op projectfoto',
    note:'Verschaeve noemt een rechte trap met tussenbordes en rustiek eiken treden. De foto toont de aansluiting op bordesniveau. De bordesdiepte, de hoogte en de verborgen verbinding van de wangen met het bordesraam zijn bij dit project onbekend.',
    example:''};
}

export function twoLandingsCard() {
  const route=`<path d="M58 154 V92 H236 V154" fill="none" stroke="${timber}" stroke-width="25" stroke-linejoin="miter"/>`+
    rect(43,77,30,30,'#a9d0bf')+rect(221,77,30,30,'#a9d0bf')+
    txt(58,66,'bordes 1','middle')+txt(236,66,'bordes 2','middle')+
    txt(144,96,'tussenloop','middle',12);
  return {title:'Twee kwartbordessen',
    modelSvg:sheet('Houten hoofdfamilies',txt(170,94,'Drie vluchten met twee bordessen','middle',16)+
      txt(170,124,'ontbreken als één houten ontwerp','middle',15),'De tweekwartstrap draait op verdreven treden.'),
    sourceSvg:sheet('De Vries · open dubbelkwart in Dokkum',route,'Principe van de looprichting · zonder maatvoering'),
    sourceUrl:'https://www.devriestrappen.nl/projecten/project-essenhouten-trap-in-dokkum/',
    sourceName:'De Vries Trappen · gebouwd project Faber in Dokkum',verdict:'Houten familie met twee bordessen ontbreekt',
    note:'De Vries beschrijft twee tussenbordessen, een essenhouten loopbrug en open treden en wangen van 38 mm. De schets geeft de twee richtingswisselingen weer. De lengtes van de drie lopen, bordespeilen, onderliggende liggers en hun verbindingen ontbreken in de publicatie.',
    example:''};
}
