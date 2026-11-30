import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {starterProject,generateStairGeometry} from '../../../src/stair.js';

const records=JSON.parse(readFileSync(new URL('records.json',import.meta.url),'utf8'));
const sheets=records.filter(r=>r.source==='Stairplan' && r.url.includes('/Stair-layouts-Straight.pdf#') && r.treads!=null).sort((a,b)=>a.treads-b.treads);
assert.equal(sheets.length,13,'Dertien geïndexeerde steektrapbladen S1N–S13N nodig');
const [first,second,...holdout]=sheets;
// Infer the series' going and end allowance only from the first two printed
// dimensions. Predict the tread envelope on the other eleven drawings.
const going=second.dimensionsMm.planRun-first.dimensionsMm.planRun;
const allowance=first.dimensionsMm.planRun-going;
const rise=(second.dimensionsMm.floorHeight-first.dimensionsMm.floorHeight)/(second.treads-first.treads);
let worst=0;
for(const sheet of holdout){
  const stair={...starterProject.stair,type:'straight',width:858,going,wel:allowance,nosing:0,
    risers:sheet.treads+1,floorHeight:rise*(sheet.treads+1)};
  const model=generateStairGeometry(stair,{projectIsometric:false});
  const points=model.treads.flatMap(t=>t.points);
  const actual=Math.max(...points.map(p=>p.x))-Math.min(...points.map(p=>p.x));
  const top=Math.max(...model.treads.map(t=>t.elevation))+model.dimensions.rise;
  const delta=Math.max(Math.abs(actual-sheet.dimensionsMm.planRun),Math.abs(top-sheet.dimensionsMm.floorHeight));
  worst=Math.max(worst,delta);
  assert.equal(model.treads.length,sheet.treads,sheet.url);
  assert(delta<=.5,sheet.id+' verschil '+delta+' mm');
}
console.log('Stairplan steektrapserie. '+holdout.length+' onafhankelijke bladen, '+holdout.reduce((n,r)=>n+r.treads,0)+' getekende treden. Grootste afwijking in traploopmaat en verdiepingshoogte '+worst.toFixed(3)+' mm. Twee afzonderlijke kalibratiebladen.');
