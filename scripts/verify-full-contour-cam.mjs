import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {compileHousingJob,writeLinuxCnc} from '../src/housing-cam.js';
import {riserFaceSetups} from '../src/riser-face-cam.js';
import {checkRiserBoardFit} from '../src/riser-board-fit.js';
import {compileRiserBoardJob} from '../src/riser-board-cam.js';

// Read the controller's explicitly emitted feed moves at the final depth.
// Cutter coverage here is independent of the offset and fit routines.
function atDepth(program,z) {
  let position,level;
  const segments=[];
  for(const line of program.split('\n')) {
    const dz=/^G[01] Z(-?[\d.]+)/.exec(line);
    if(dz) level=+dz[1];
    const xy=/^G([01]) X(-?[\d.]+) Y(-?[\d.]+)/.exec(line);
    if(!xy) continue;
    const point=[+xy[2],+xy[3]];
    if(position && xy[1]==='1' && Math.abs(level-z)<.0001) segments.push([position,point]);
    position=point;
  }
  assert(segments.length>0);
  return segments;
}
function swept(segments,x,y,radius) {
  return segments.some(([[ax,ay],[bx,by]])=>{
    const dx=bx-ax,dy=by-ay;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(ax+t*dx-x,ay+t*dy-y)<=radius+.001;
  });
}
const xy=(x,y)=>({x,y}),rect=(x,y,X,Y)=>[xy(x,y),xy(X,y),xy(X,Y),xy(x,Y)];
const identity={origin:{x:0,y:0,z:0},xAxis:{x:1,y:0,z:0},yAxis:{x:0,y:1,z:0},zAxis:{x:0,y:0,z:1}};
const shape=rect(40,20,58,100);
const groove={id:'TD__SB',treadId:'SB',riserId:'SB',fullContour:true,openEdge:true,contour:shape,depth:8,
  tongueWorldContour:shape.map(p=>({...p,z:0})),tipWorldContour:shape.map(p=>({...p,z:-7.8}))};
const stock={id:'TD',length:120,width:120,thickness:40,frame:identity,outline:rect(0,0,120,120),
  partContour:rect(10,20,110,100),stockPlanes:[{a:1,b:0,c:0,d:120}],pockets:[groove]};
const cut=compileHousingJob(stock,{cornerMode:'rounded'});
const sweptSlot=atDepth(writeLinuxCnc(cut),-8);
for(let y=20;y<=100;y+=.5) for(let x=40;x<=58;x+=1)
  assert(swept(sweptSlot,x,y,3),'open contour must be cut to both edges');
for(let y=20.01;y<100;y+=.5) for(const x of [39.98,58.02])
  assert(!swept(sweptSlot,x,y,3),'runout must stay in waste');
assert.equal(cut.operations[0].relief.length,0);
const blind={...stock,pockets:[{...groove,openEdge:false}]};
assert.throws(()=>compileHousingJob(blind,{cornerMode:'rounded'}),/hoekontlasting/);
assert.throws(()=>compileHousingJob(blind,{toolDiameter:24}),/kleinere diameter/);
assert.throws(()=>compileHousingJob({...stock,pockets:[groove,{...groove,id:'unrelated'}]}),/raken elkaar/);
assert.throws(()=>compileHousingJob({...stock,pockets:[{...groove,tipWorldContour:shape.map(p=>({...p,z:-10}))}]}),/einddiepte/);

function inSetup(p,frame) {
  const v={x:p.x-frame.origin.x,y:p.y-frame.origin.y,z:p.z-frame.origin.z};
  const dot=a=>a.x*v.x+a.y*v.y+a.z*v.z;
  return xy(dot(frame.xAxis),dot(frame.yAxis));
}
function checkMouth(setup,pocket,cam) {
  const job=compileHousingJob(setup,cam,{},pocket.id);
  const cuts=atDepth(writeLinuxCnc(job),-pocket.depth);
  const contour=(pocket.contactWorldContour??pocket.tongueWorldContour).map(p=>inSetup(p,setup.frame));
  for(let i=0;i<contour.length;i++) {
    const a=contour[i],b=contour[(i+1)%contour.length];
    const n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/2));
    for(let j=0;j<n;j++) assert(swept(cuts,a.x+(b.x-a.x)*j/n,a.y+(b.y-a.y)*j/n,cam.toolDiameter/2),
      pocket.id+' · entire mating edge must fit the emitted NC');
  }
}
const sample=readProject(JSON.parse(readFileSync(new URL('../examples/kwartslag-bordes-achterrand.oss.json',import.meta.url))));
let jobs=0;
for(const type of ['quarter_turn','quarter_winder','half_winder','two_quarter_winder']) for(const hand of ['left','right']) {
  const model=structuredClone(sample);
  model.joinery.type='full-contour';
  Object.assign(model.stair,{type,turnDirection:hand,nosing:hand==='left'?-20:35,riserJoint:'full-contour',noseProfile:'round'});
  const w=buildWorkshop(generateStairGeometry(model.stair),model);
  const beam=w.housings.beams.find(b=>b.pockets.some(p=>p.sharedWithTreads?.length));
  const side=beam.pockets.find(p=>p.sharedWithTreads?.some(id=>beam.pockets.some(other=>other.treadId===id&&!other.riserId)));
  const head=beam.pockets.find(p=>!p.riserId && p.contactWorldContour.length>5 && side.sharedWithTreads.includes(p.treadId));
  assert(head && side,'adjoining complete tread and riser housings');
  for(const p of [head,side]) {checkMouth(beam,p,model.cam);jobs++;}
  const upper=w.parts.find(p=>p.kind===(type==='quarter_turn'?'landing':'tread') && p.riserPockets?.some(q=>q.face==='underside'));
  const setup=riserFaceSetups(upper,model.treadCam.stockMargin)[0],pocket=setup.pockets[0];
  checkMouth(setup,pocket,model.cam);jobs++;
  const board=w.detailParts.find(b=>b.id===pocket.riserId);
  assert.deepEqual(checkRiserBoardFit(board,w,model).problems,[],board.id);
  const boardJob=compileRiserBoardJob(board,model.riserCam);
  assert(boardJob.setups.every(s=>!['bovenkant','voet'].includes(s.id)),'whole board seats without reduced top or foot');
}

// On this job the 65 mm deck is thicker than the 40 mm treads.
// Check the first outgoing board's cut stock, then read the toolpath for
// the corresponding housing from each of the two second-flight stringers.
for (const turnDirection of ['left','right']) {
  const model=structuredClone(sample);
  Object.assign(model.stair,{turnDirection,landingElevationMm:1350,landingRiser:0});
  const shop=buildWorkshop(generateStairGeometry(model.stair),model);
  const boardId=model.stair.mark+'-TD-08-SB';
  const board=shop.detailParts.find(b=>b.id===boardId);
  const job=compileRiserBoardJob(board,model.riserCam);
  const bottom=1350-65, shoulder=1350+153-40;
  assert.equal(board.riserFrame.origin.z,bottom);
  assert.equal(board.heightMm,shoulder-bottom);
  assert(Math.abs(job.stock.height-(shoulder-bottom+8-.2))<1e-7);
  assert.deepEqual(checkRiserBoardFit(board,shop,model).problems,[]);
  const beams=shop.housings.beams.filter(b=>b.flightIndex===1);
  assert.equal(beams.length,2);
  for (const beam of beams) {
    const pocket=beam.pockets.find(p=>p.riserId===boardId);
    checkMouth(beam,pocket,model.cam);
    jobs++;
  }
}

// A correctly cut cheek still cannot seat a board against a lifted or shifted tread.
const wattjes=readProject(JSON.parse(readFileSync(new URL('../examples/kwartslag-bordes-1350-wattjes.oss.json',import.meta.url))));
for (const hand of ['left','right']) {
  const model=structuredClone(wattjes);
  model.stair.turnDirection=hand;
  const shop=buildWorkshop(generateStairGeometry(model.stair),model);
  const board=shop.detailParts.find(b=>b.id==='HT-01-TD-08-SB');
  const upper=shop.treads.find(t=>t.id===board.upperButtHostId);
  assert.deepEqual(checkRiserBoardFit(board,shop,model).problems,[]);
  for(const displaced of [
    {...upper,elevation:upper.elevation+1},
    {...upper,points:upper.points.map(p=>({x:p.x+40*upper.direction.x,y:p.y+40*upper.direction.y}))}
  ]) {
    const changed={...shop,treads:shop.treads.map(t=>t===upper?displaced:t)};
    assert(checkRiserBoardFit(board,changed,model).problems.some(message=>message.includes('bovenrand')));
  }
}

// This oblique nose puts the tool's nearest runout in waste. A corner
// reached only from that lobe leaves a scallop inside the mating contour.
const oblique=structuredClone(sample);
Object.assign(oblique.stair,{type:'two_quarter_winder',turnDirection:'right',nosing:-35,wel:25,
  landingRiser:0,entrySteps:-1,riserJoint:'full-contour'});
oblique.joinery.type='full-contour';
const winding=buildWorkshop(generateStairGeometry(oblique.stair),oblique);
const td5=winding.parts.find(t=>t.id.endsWith('-TD-05'));
const underside=riserFaceSetups(td5,oblique.treadCam.stockMargin)[0];
checkMouth(underside,underside.pockets[0],oblique.cam);
console.log((jobs+1)+' volledige kop- en bovencontouren in herlezen LinuxCNC-banen. Randuitloop, ronde tredekoppen en aansluitende boomhuizen gecontroleerd.');
