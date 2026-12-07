import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { componentTypes, emptyWell, readWell } from '../src/stairwell.js';
import { readProject } from '../src/project.js';
import { readConnectionGround } from '../src/connection-ground.js';
import { defaultEngineering, validateEngineeringField } from '../src/engineering.js';
import { readLiftPlans } from '../src/precast-plans.js';
import { registerRustCore } from '../src/stair-core-register.js';

function outcome(read, value) {
  try { return {value: read(value)}; }
  catch (error) { return {error: error.message}; }
}
const cases = [];
function check(read, input) {
  const expected = outcome(read, input);
  cases.push(() => assert.deepEqual(outcome(read, input), expected, read.name+' '+JSON.stringify(input)));
}
const instance = type => ({id:'a', mark:' A ', type, x:0, y:0, rotation:0, storey:0, params:{}});
for (const type of componentTypes) {
  const base = instance(type.id);
  check(readWell, {...emptyWell, instances:[base]});
  for (const field of type.fields) {
    const values = field.type === 'select' ? [field.options.at(-1)[0], '???'] :
      field.type === 'text' ? ['\uFEFFafwerking\uFEFF', '🎨'.repeat(81), 'x\ny'] :
      [field.min,field.max,typeof field.max === 'number' ? field.max+1 : null, '1'];
    for (const value of values.filter(v => v !== undefined)) {
      check(readWell, {...emptyWell, instances:[{...base,params:{[field.key]:value}}]});
    }
  }
}
const glass = instance('glass');
for (const change of [{mark:''},{type:'?'},{x:'0'},{storey:0.5},{liftPlans:{}},
  {glassEdgeEvidence:{tread:'bad'}},{glassEdgeEvidence:{arrival:'00000000-0000-5000-8000-000000000000'}}]) {
  check(readWell,{...emptyWell,instances:[{...glass,...change}]});
}
check(readWell,{...emptyWell,instances:[glass,{...glass,id:'b',mark:'a'}]});
for(const heights of [{'01':2880},{0:200},{0:1800},{39:4000},{40:3000},[]]) check(readWell,{...emptyWell,heights});
const anchor={type:'timber',reference:'a',grade:'b',edgeMm:40,spacingMm:80,tensionRd:2,shearRd:4};
for(const patch of [{},{type:'bad'},{spacingMm:'80'},{edgeMm:-1},{grade:'x'.repeat(161)}]) check(readConnectionGround,{a:{...anchor,...patch}});
for(const input of [null,{},[],{'vlucht-1':{liftStationAX:600}}, {onbekend:{}},{bovenbordes:{verkeerd:1}}]) check(readLiftPlans,input);
for (const [key, original] of Object.entries(defaultEngineering)) {
  for (const v of [original, null, 'onbekend', 0, -1, 0.5, Number.POSITIVE_INFINITY])
    check(value => validateEngineeringField(key,value),v);
}
for (const type of componentTypes.filter(t=>t.id!=='nouveau')) {
  const num = type.fields.find(f=>f.type==='number');
  const select = type.fields.find(f=>f.type==='select');
  const read = overrides => type.build(overrides).issues;
  if (num) check(read, {[num.key]:num.max+10000});
  if (num && select) check(read, {[num.key]:-1,[select.key]:'???'});
}
for(const name of ['trappenhuis-beton','trappenhuis-spil','trappenhuis-vlizotrap']){
  const project=JSON.parse(readFileSync(new URL('../examples/'+name+'.oss.json',import.meta.url),'utf8'));
  check(readProject,project);
}
for(const v of [NaN,Infinity,-Infinity]){
  check(readConnectionGround,v);
  for(const key of ['uid','heights']) check(readWell,{...emptyWell,[key]:v});
  check(readWell,{...emptyWell,instances:[{...glass,connectionGround:v}]});
  check(readWell,{...emptyWell,heights:{0:v}});
}
for(const v of ['', '  ', '0x10','0b10','0o10',[],[100],{},[900], true, '\u0085','\ufeff']) {
  check(readWell,{...emptyWell,heights:{0:v}});
}
for(const mark of ['\u0085a\u0085','\ufeffa\ufeff','i\u0307','Straße','A😀']){
  check(readWell,{...emptyWell,instances:[{...glass,mark}]});
}
await registerRustCore(readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm',import.meta.url)));
for (const verify of cases) verify();
console.log(cases.length+' componentinvoerproeven met identieke waarden en weigeringen over '+componentTypes.length+' families.');
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as IFC from 'web-ifc';
import {createStairwellIfc} from '../src/stairwell-ifc.js';

const dir=mkdtempSync(join(tmpdir(),'oss-platform-fit-'));
const api=new IFC.IfcAPI();
await api.Init();
try {
  for(const [angle,height,steps,treadDepth] of [[35,650,4,125],[72,1475,8,180]]){
    const base=instance('portable');
    const well=readWell({...emptyWell,uid:'portable-fit',width:6000,length:6000,
      instances:[{...base,mark:'LP',x:2000,y:3000,params:{accessHeight:height,angle,steps,treadDepth}}]});
    const path=join(dir,angle+'.ifc');
    writeFileSync(path,await createStairwellIfc({name:'Opstap passing',number:'FIT',revision:'A'},well));
    const m=api.OpenModel(readFileSync(path));
    try {
      const byId=new Map();
      const ref=h=>api.GetLine(m,h.value);
      function world(coords,placement){
        let [x,y,z]=coords;
        for(let loc=ref(placement);loc;loc=loc.PlacementRelTo && ref(loc.PlacementRelTo)){
          const basis=ref(loc.RelativePlacement);
          const [X,Y,Z]=ref(basis.Location).Coordinates.map(v=>v.value);
          const [c,s]=basis.RefDirection?ref(basis.RefDirection).DirectionRatios.map(v=>v.value):[1,0];
          [x,y,z]=[X+c*x-s*y,Y+s*x+c*y,z+Z];
        }
        return [x,y,z];
      }
      const ids=api.GetAllLines(m);
      for(let n=0;n<ids.size();n++){
        const obj=api.GetLine(m,ids.get(n));
        if(!obj.Tag?.value?.startsWith?.('LP/') || !obj.Representation) continue;
        const rep=ref(ref(obj.Representation).Representations[0]),mesh=ref(rep.Items[0]);
        assert.equal(mesh.type,IFC.IFCTRIANGULATEDFACESET);
        assert.equal(mesh.Closed.value,true);
        const points=ref(mesh.Coordinates).CoordList.map(row=>world(row.map(q=>q.value),obj.ObjectPlacement));
        byId.set(obj.Tag.value.slice(3),points);
      }
      const range=(points,k)=>[Math.min(...points.map(p=>p[k])),Math.max(...points.map(p=>p[k]))];
      const near=(a,b)=>assert.ok(Math.abs(a-b)<.00001,`${a} vs ${b}`);
      const top=byId.get('platform');
      near(range(top,2)[1],height);
      for(const side of ['links','rechts']){
        const stile=byId.get('voorboom-'+side),foot=byId.get('voorboom-'+side+'-voet');
        near(range(foot,2)[0],0);
        const [sole,seat]=range(stile,2);
        near(range(foot,2)[1],sole);
        near(seat,range(top,2)[0]);
        const endAt=z=>range(stile.filter(p=>Math.abs(p[2]-z)<1e-5),0);
        const low=endAt(sole),high=endAt(seat);
        for(let i=1;i<steps;i++){
          const tread=byId.get('trede-'+String(i).padStart(2,'0'));
          const [z0,z1]=range(tread,2);
          near(z1,i*height/steps);
          near(range(tread,1)[side==='links'?0:1],range(stile,1)[side==='links'?1:0]);
          for(const z of [z0,z1]){
            const u=(z-sole)/(seat-sole),[x0,x1]=low.map((x,j)=>x+(high[j]-x)*u);
            const [t0,t1]=range(tread,0);
            assert.ok(Math.min(x1,t1)-Math.max(x0,t0)>0,'Trede raakt de voorboom over de volle trededikte');
          }
        }
      }
    } finally {api.CloseModel(m);}
  }
} finally {rmSync(dir,{recursive:true,force:true});}
console.log('Twee fysieke IFC-bestanden van de platformtrap teruggelezen en voetcontact, platformoplegging en zijdelingse passing van alle treden nagemeten.');
