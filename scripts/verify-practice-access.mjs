// Compare the reopened examples to selected dimensions on the four suppliers' sheets.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assembleWell,readWell,typeOf} from '../src/stairwell.js';
import {boundsOf} from '../src/components/solids.js';

const example=JSON.parse(readFileSync(new URL('../examples/houten-toegangstrappen-praktijk.oss.json',import.meta.url)));
const well=readWell(example.stairwell);
const assemblies=assembleWell(well);
assert.equal(assemblies.length,4);
for (const item of assemblies) assert(!item.issues.some(issue=>issue.level==='error'),item.instance.mark);
const model=(type,settings={})=>typeOf(type).build({...well.instances.find(i=>i.type===type).params,height:well.storeyHeight,...settings});
const part=(m,id)=>{const p=m.parts.find(p=>p.id===id);assert(p,id);return p;};
const span=(box,axis)=>box[axis+'max']-box[axis+'min'];
const near=(actual,target,tolerance=.001)=>assert(Math.abs(actual-target)<=tolerance,`${actual} differs from ${target} by more than ${tolerance}`);

// LWK 70 x 130 / H = 2800, dimensions on FAKRO LWK Komfort AT 2024 p. 2.
const loft=model('loft',{pose:'open'}),loftHalf=model('loft'),packed=model('loft',{pose:'packed'});
const cases=loft.parts.filter(p=>p.kind==='frame');
const caseBox=boundsOf(cases),tread=boundsOf([part(loft,'tread-1')]);
near(span(caseBox,'x'),1284); near(span(caseBox,'y'),680); near(span(caseBox,'z'),140);
const front=boundsOf([part(loft,'case-front')]),back=boundsOf([part(loft,'case-back')]);
near(front.xmin-back.xmax,1240);
near(boundsOf([part(loft,'case-right')]).ymin-boundsOf([part(loft,'case-left')]).ymax,640);
near(span(tread,'x'),80); near(span(tread,'z'),20); near(span(tread,'y'),340);
near(span(boundsOf([part(loft,'rail-1-L'),part(loft,'rail-1-R')]),'y'),380);
const mid=boundsOf([part(loftHalf,'rail-2-L')]),bottom=boundsOf([part(loftHalf,'rail-3-L')]);
near(span(mid,'z'),84); near(span(bottom,'x'),84); // World section = bare rail depth on the perpendicular axis.
assert(span(mid,'x')>900 && span(bottom,'z')>900);
const clearRun=boundsOf(loft.parts.filter(p=>p.moves)).xmax-caseBox.xmin;
const operating=Math.max(...loft.sweepZone.polygon.map(v=>v.x))-caseBox.xmin;
const foldedHeight=boundsOf(packed.parts).zmax-caseBox.zmin;
console.log('LWK C/R/K computed / published (mm):', [clearRun,operating,foldedHeight].map(x=>+x.toFixed(2)), '/', [1200,1560,270]);
// The clearance differences are recorded, not accepted as product accuracy.
near(clearRun,1186.72,.05); near(operating,1593.66,.05); near(foldedHeight,326);

// MUNK 033106, p. 1. Rung pitch measured along the two stiles.
const ladder=model('ladder'),steps=ladder.parts.filter(p=>p.kind==='tread');
assert.equal(steps.length,6);near(span(boundsOf(ladder.parts),'y'),420);
const rail=part(ladder,'ladderboom-links'),angle=75*Math.PI/180;
const perpendicular=rail.faces.flat().map(v=>v.x*Math.sin(angle)-v.z*Math.cos(angle));
near(Math.max(...perpendicular)-Math.min(...perpendicular),61);
near(span(boundsOf([rail]),'y'),27);
near(span(boundsOf([rail]),'z')/Math.sin(angle),1920,.5);
for (const [i,step] of steps.entries()) {
  const b=boundsOf([step]);near(span(b,'z'),40);near(span(b,'x'),21);
  if(i)near((b.zmax-boundsOf([steps[i-1]]).zmax)/Math.sin(angle),280);
}
assert(model('ladder',{rungPitch:480}).issues.some(i=>i.level==='error'));
assert(model('ladder',{endProtection:'padded'}).parts.some(p=>p.id==='ladderboom-links-voet'));

// Foppapedretti laScala 4.0: complete open envelope and upper standing level.
const portable=model('portable'),outer=boundsOf(portable.parts);
near(span(outer,'x'),890,.5);near(span(outer,'y'),640);near(span(outer,'z'),1780);
near(boundsOf([part(portable,'platform')]).zmax,980);
assert.equal(portable.parts.filter(p=>p.kind==='tread').length,3);

// Mebu documents a 70–80 mm wooden tread and 40 mm steel stub. Both hands.
for (const wallSide of ['left','right']) {
  const floating=model('cantilever',{wallSide});
  const shell=part(floating,'trede-01'),arm=part(floating,'trede-01-arm-1');
  assert.equal(shell.material,'timber');assert.equal(arm.material,'steel');
  near(span(boundsOf([shell]),'z'),80);near(span(boundsOf([arm]),'z'),40);
}
// The dedicated spiral is a folded-steel model with one tread per sleeve.
const spiral=typeOf('spiral').build({diameter:1400});
assert(spiral.parts.filter(p=>p.kind==='tread').every(p=>p.material==='galvanized'));
console.log('Four timber access designs reopened and measured; dedicated steel spiral distinguished from DOLLE timber system.');
