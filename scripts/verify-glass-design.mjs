import assert from 'node:assert/strict';
import {glassStair,cantileverStair} from '../src/components/glass-stair.js';
import {boundsOf} from '../src/components/solids.js';
import {emptyWell,readWell} from '../src/stairwell.js';
import {glassEdgeEvidenceKey} from '../src/components/glass-edge-design.js';

const input={risers:4,height:720,guard:'none',designBasis:'Handberekening A',detailBasis:'Fictief testdetail A',
  designG:1,designQ:1,designP:1,designGammaG:1,designGammaQ:1,designLimit:40};
const glass={...input,carrier:'steel',glassFd:150,glassStrip:100,glassCarrierEI:300,glassCarrierMRd:8,
  glassHeadLever:20,glassHeadNRd:50,glassHeadVRd:50,glassSeatRd:5,glassFootRd:10,glassHeadRd:10};
const floating={...input,armFd:500,armVRd:10,skinStrip:80,skinFd:60,skinE:11000,
  weldMRd:5,weldVRd:8,wallRowNRd:40,wallGroupVRd:40,wallLever:75};
const byId=(s,id)=>{const row=s.checks.find(row=>row.id===id);assert.ok(row,id);return row;};
const close=(a,b)=>assert.ok(Number.isFinite(a) && Math.abs(a-b)<=Math.max(1e-9,Math.abs(b)*1e-9),a+' vs '+b);
for(const def of [glassStair,cantileverStair]) {
  const legacy=readWell({...emptyWell,instances:[{id:'old',mark:'A',type:def.id,storey:0,x:0,y:0,rotation:0,params:{}}]});
  assert.equal(legacy.instances[0].params.designBasis,'');
  const result=def.build(legacy.instances[0].params).structural;
  assert.equal(result.status,'open');
  assert.ok(result.checks.every(row=>row.status==='open'));
}
for(const [def,p] of [[glassStair,glass],[cantileverStair,floating]]) {
  const model=def.build(p),s=model.structural,partIds=new Set(model.parts.map(part=>part.id));
  const byPart=id=>model.parts.find(part=>part.id===id);
  for(const anchor of model.parts.filter(part=>part.fastenerType==='ANCHORBOLT')) {
    const bounds=boundsOf([anchor]),spans=['x','y','z'].map(axis=>bounds[axis+'max']-bounds[axis+'min']).sort((a,b)=>b-a);
    close(anchor.lengthMm,spans[0]);close(anchor.diameterMm,spans[1]);
  }
  if(def===glassStair) {
    const head=byPart('kopanker-L0'),foot=byPart('voetanker-L0');
    close(head.embedMm,boundsOf([head]).xmax-boundsOf([byPart('kopflens-L')]).xmax);
    close(foot.embedMm,boundsOf([byPart('vloerplaat-L')]).zmin-boundsOf([foot]).zmin);
  } else {
    const shaft=byPart('bordes-wandplaat-1-anker-0');
    close(shaft.embedMm,boundsOf([byPart('bordes-wandplaat-1')]).ymin-boundsOf([shaft]).ymin);
    assert.equal(byPart('bordes-las-1').fastenerType,'WELD');
  }
  assert.equal(new Set(s.connections.map(c=>c.id)).size,s.connections.length);
  assert.equal(new Set(s.checks.map(c=>c.id)).size,s.checks.length);
  for(const c of s.connections) {
    assert.ok(c.partIds.length && c.focusIds.length && c.checkIds.length);
    assert.ok(c.partIds.every(id=>partIds.has(id)),c.id);
    assert.ok(c.focusIds.every(id=>c.partIds.includes(id)),c.id);
    assert.ok(c.checkIds.every(id=>s.checks.some(row=>row.id===id)),c.id);
  }
  for(const row of s.checks) {
    assert.ok(row.partIds.length && row.partIds.every(id=>partIds.has(id)),row.id);
    for(const val of [row.demand,row.capacity]) assert.ok(val===null || Number.isFinite(val));
  }
  assert.ok(s.checks.some(row=>row.status==='pass'));
}

const gs=p=>glassStair.build({...glass,...p}).structural;
const g=gs({});
// Hand case: steel support axes at y=40 and 960 mm. Three plies,
// top ply dispensable. G strip = 0.10 N/mm and centred Q = 1000 N.
const M=240580, W=2*100*10**2/6, EI=70000*2*100*10**3/12;
close(byId(g,'treden-buiging').demand,M/W);
close(byId(g,'treden-doorbuiging').demand,M*920**2/(8*EI));
const Pedge=960/920;
close(byId(g,'treden-oplegdruk').demand,.255/2+Pedge);
close(byId(g,'bordes-oplegdruk').demand,.9/2+Pedge);
const overlap=gs({glassPlateDepth:275});
close(byId(overlap,'treden-oplegdruk').demand,.275/2+Pedge);
close(byId(overlap,'bordes-oplegdruk').demand,byId(g,'bordes-oplegdruk').demand);
assert.ok(byId(overlap,'wang-buiging').demand>byId(g,'wang-buiging').demand);
assert.ok(byId(overlap,'kop-L-reactie').demand>byId(g,'kop-L-reactie').demand);
assert.equal(byId(overlap,'treden-neusoplegging').status,'open');
assert.equal(byId(gs({glassPlateDepth:275,glassStrip:270}),'treden-buiging').status,'pass');
assert.equal(byId(gs({glassPlateDepth:250,glassStrip:270}),'treden-buiging').status,'open');
close(byId(g,'kop-L-trek').demand,byId(g,'kop-L-reactie').demand*110/20);
assert.equal(byId(gs({glassHeadLever:0}),'kop-L-interactie').status,'open');
assert.equal(byId(gs({glassStrip:300}),'treden-buiging').status,'open');
assert.equal(byId(gs({glassStrip:300}),'bordes-buiging').status,'pass');
assert.equal(byId(gs({glassFd:1,designBasis:''}),'treden-buiging').status,'fail');
assert.equal(byId(gs({detailBasis:''}),'voet-R-reactie').status,'open');
assert.equal(byId(g,'glas-resttoestand').status,'open');
close(byId(gs({layers:5}),'treden-buiging').demand,M/(2*W));
assert.equal(byId(gs({designQ:0}),'treden-oplegdruk').demand,null);
const gd=gs({designQ:20});
close(byId(gd,'bordes-oplegdruk').demand,.9/2+20*(.5+.04**2/(2*.92))*.9);

// Synthetic material and report values are solely for the regression cases.
// Two live load patterns: the whole Q at the tip and uniform Q on the strip.
const edgeModel={...glass,glassArrival:'floorPlate',going:254,glassPlateDepth:266.99,
  glassEndDepth:79.52,glassFloorOverlap:38.1,glassEdgeBasis:'Proefberekening randstrook',
  glassEdgeStrip:30,glassEdgeFd:95,glassEdgeBaseMovement:.7,glassEdgeStabilizingG:.8,
  glassResidualBasis:'Proefberekening resttoestand',glassResidualFd:85,glassResidualLimit:10};
const edge=gs(edgeModel), inputOf=(row,name)=>row.inputs.find(v=>v.label===name).value;
for(const [group,size] of [['treden',[19.99,2,245]],['eindplaat',[19.99,10.10,49.43]]]) {
  const stress=byId(edge,group+'-neusoplegging');
  for(const [j,name] of ['Vooroverstek tot glasband','Achteroverstek tot glasband','Opleglengte glasband'].entries())
    close(inputOf(stress,name),size[j]);
  const length=size[0],M=1000*length+.03*length**2/2,V=1000+.03*length;
  const stressBending=M/(2*30*100/6),shear=1.5*V/(2*30*10);
  // Characteristic polynomial for the maximum principal stress.
  close(stress.demand**2-stressBending*stress.demand,shear**2);
  const integral=1000*length**3/3+.03*length**4/8;
  const deflection=integral/(70000*2*30*1000/12)+M/((5/6)*(70000/3)*2*30*10);
  close(byId(edge,group+'-rand-doorbuiging').demand,.7+deflection);
  close(byId(edge,group+'-rand-rest-buiging').demand,stress.demand*2);
  close(byId(edge,group+'-rand-rest-doorbuiging').demand,.7+deflection*2);
}
const overturn=byId(edge,'treden-kantelen-neus');
close(overturn.demand,19.99/1000+1000*19.99**2/2e9);
close(overturn.capacity,.8*1000*(266.99-19.99)**2/2e9);
assert.equal(byId(edge,'eindplaat-kantelen-neus').status,'fail');
assert.equal(byId(gs({...edgeModel,glassEdgeStrip:37}),'treden-neusoplegging').demand,null);
assert.equal(byId(gs({...edgeModel,glassEdgeStabilizingG:20}),'treden-kantelen-neus').capacity,null);
assert.equal(byId(gs({...edgeModel,glassEdgeBaseMovement:0}),'treden-rand-doorbuiging').status,'open');
assert.equal(byId(gs({...edgeModel,glassEdgeBasis:''}),'treden-neusoplegging').status,'open');
assert.equal(byId(gs({...edgeModel,layers:2}),'treden-rand-rest-buiging').status,'open');
assert.equal(byId(gs({...edgeModel,glassEdgeFd:1}),'treden-neusoplegging').status,'fail');
const reversed=byId(gs({...edgeModel,glassFloorOverlap:58,glassEndDepth:120}),'eindplaat-neusoplegging');
assert.equal(inputOf(reversed,'Maatgevende rand'),'Achterrand');
const distributed=byId(gs({...edgeModel,designQ:100,designP:.001}),'treden-neusoplegging');
const liveMoment=101*.03*19.99**2/2,liveShear=101*.03*19.99;
close(distributed.demand**2-distributed.demand*liveMoment/(2*30*100/6),(1.5*liveShear/(2*30*10))**2);

const proof={...Object.fromEntries(glassStair.fields.map(f=>[f.key,f.default])),...edgeModel,
  glassEdgeTreadReport:'TEST-T rev A',glassEdgeTreadRd:2,glassEdgeTreadMovement:1.2,
  glassEdgeTreadResidualRd:1.5,glassEdgeTreadResidualMovement:2.2,
  glassEdgeArrivalReport:'TEST-E rev B',glassEdgeArrivalRd:.9,glassEdgeArrivalMovement:1.4,
  glassEdgeArrivalResidualRd:1.1,glassEdgeArrivalResidualMovement:4};
const stamp=(p,family)=>glassEdgeEvidenceKey(p,family==='Tread'?'tread':'arrival');
const approved={...proof,glassEdgeTreadStamp:stamp(proof,'Tread'),glassEdgeArrivalStamp:stamp(proof,'Arrival')};
const result=gs(approved);
assert.equal(byId(result,'treden-rand-plaatwerking').status,'pass');
assert.equal(byId(result,'treden-rand-rest-plaatvervorming').status,'pass');
assert.equal(byId(result,'eindplaat-rand-plaatwerking').status,'fail');
assert.equal(byId(result,'eindplaat-rand-rest-plaat-vloervrijloop').status,'fail');
assert.equal(byId(edge,'eindplaat-rand-plaatwerking').status,'open');
for(const changes of [{going:253},{designG:2},{height:760},{carrier:'glass'},{glassEndDepth:81},
  {glassEdgeFd:70},{glassEdgeStabilizingG:.6},
  {glassEdgeTreadRd:10},{glassEdgeTreadReport:'TEST-T rev B'},{designBasis:'Gewijzigde lastnota'}]) {
  assert.equal(byId(gs({...approved,...changes}),'treden-rand-plaatwerking').status,'open');
}
assert.equal(byId(gs({...approved,glassEdgeArrivalRd:1.3}),'treden-rand-plaatwerking').status,'pass');
for(const irrelevant of [{landingDepth:1300},{glassHeadNRd:2},{detailBasis:'Nieuwe productnota anker'},
  {glassEdgeArrivalReport:'TEST-E rev C'},{railHeight:1300},{glassEdgeStrip:25}]) {
  assert.equal(byId(gs({...approved,...irrelevant}),'treden-rand-plaatwerking').status,'pass');
}
assert.equal(byId(gs({...approved,glassArrival:'landing'}),'bordes-rand-plaatwerking').status,'open');
assert.equal(byId(gs({...approved,glassEdgeTreadMovement:0}),'treden-rand-plaatvervorming').status,'open');

const fs=p=>cantileverStair.build({...floating,...p}).structural;
const f=fs({});
// Tread 255 mm deep, two supports 127.5 mm apart. Point at free corner.
// Global four-anchor group carries 1 kN; the outer arm carries 1.5 kN.
const rootMoment=.1275*1012**2/2+1500*1012;
const sectionI=(40*50**3-32*42**3)/12;
close(byId(f,'treden-arm-buiging').demand,rootMoment/(sectionI/25));
close(byId(f,'treden-las-moment').demand,rootMoment/1e6);
close(byId(f,'treden-las-dwarskracht').demand,(.1275*1012+1500)/1000);
close(byId(f,'treden-wand-trek').demand,(.255*524+1024)/75);
close(byId(f,'treden-wand-afschuiving').demand,1.255+127.5/Math.hypot(105.5,41));
assert.equal(byId(fs({wallLever:83}),'treden-wand-trek').status,'open');
assert.equal(byId(fs({armVRd:.2}),'treden-arm-interactie').status,'fail');
assert.equal(byId(fs({weldMRd:.1}),'treden-las').status,'fail');
assert.equal(byId(fs({going:180,armWidth:75,armWeldLeg:8}),'treden-las-plaatrand').status,'fail');
assert.equal(byId(fs({wallGroupVRd:.1}),'treden-wand-interactie').status,'fail');
assert.equal(byId(fs({skinStrip:500}),'treden-huls-buiging').status,'open');
assert.equal(byId(fs({designP:0}),'treden-arm-buiging').demand,null);
assert.deepEqual(fs({wallSide:'left'}),f);
assert.ok(f.connections.some(c=>c.id==='bordes-wandplaat-2'));
assert.ok(fs({landingDepth:1600}).connections.some(c=>c.id==='bordes-wandplaat-4'));
assert.equal(byId(fs({guard:'free'}),'wand-balustrade').status,'open');
assert.equal(fs({wallRowNRd:.1,detailBasis:''}).status,'fail');
console.log('Glas en boomloos: handberekeningen voor treden, bordessen, kokers, lassen, kop- en wandankers, legacy-invoer en onderdeelkoppelingen geslaagd.');
