import { validateComponent } from './component-validation.js';
import { nouveau, gangway } from './components/architectural.js';
import { concrete } from './components/concrete.js';
import { steelStair, escapeStair } from './components/steel-stair.js';
import { glassStair, cantileverStair } from './components/glass-stair.js';
import { glassPlateCacheRevision } from './components/glass-plate-analysis.js';
import { portableStair, ladder } from './components/access-stairs.js';
import { checkEscapeCapacity } from './escape-capacity.js';
import { spiral } from './components/spiral.js';
import { loft } from './components/loft.js';
import { boundsOf, box } from './components/solids.js';
import { motionWarnings, placeZone } from './stairwell-sweep.js';
import { readLiftPlans } from './precast-plans.js';

export const componentTypes = [glassStair,cantileverStair,steelStair,escapeStair,portableStair,ladder,concrete,spiral,loft,nouveau,gangway];
export const typeOf = id => componentTypes.find(type => type.id === id);
export const emptyWell = { uid:null, width:3400, length:5600, storeyHeight:2880, slabThickness:200, heights:{}, instances:[] };
export const heightOn = (well,level) => well.heights?.[level] ?? well.storeyHeight;
export function elevationOf(well,level) {
  let elevation=0;
  for(let i=0;i<level;i++) elevation+=heightOn(well,i);
  return elevation;
}
export const kindNames = {tread:'Trede',landing:'Bordes',column:'Kolom',railing:'Leuningwerk',member:'Staaf',rebar:'Wapeningsstaaf',plate:'Plaat',fastener:'Bevestiging',flight:'Trapvlucht',hatch:'Luik',frame:'Kader'};
export const materialNames = {glass:'Glas',ceramic:'Keramische zeefdruk',interlayer:'Lamineerfolie',aluminium:'Aluminium',timber:'Hout',steel:'Staal',rebar:'Betonstaal',concrete:'Beton',galvanized:'Verzinkt staal',rubber:'Elastomeer'};
export const wellFields = [
  {key:'width',label:'Schachtbreedte Y',unit:'mm',min:400,max:30000},
  {key:'length',label:'Schachtlengte X',unit:'mm',min:400,max:30000},
  {key:'storeyHeight',label:'Hoogte per bouwlaag',unit:'mm',min:500,max:10000},
  {key:'slabThickness',label:'Vloerdikte',unit:'mm',min:50,max:1200}
];
export const placementFields = [
  {key:'storey',label:'Vertrekbouwlaag',unit:'',min:0,max:39,step:1},
  {key:'x',label:'Positie X',unit:'mm',min:-50000,max:50000},
  {key:'y',label:'Positie Y',unit:'mm',min:-50000,max:50000},
  {key:'rotation',label:'Draaiing om Z',unit:'°',min:-360,max:360}
];

function validated(field, value) {
  if (field.type === 'select') {
    if (field.options.some(([id]) => id === value)) return value;
  } else if (field.type === 'text') {
    if (typeof value === 'string' && value.length <= (field.maxLength ?? 160) && !/[\u0000-\u001f]/u.test(value)) return value.trim();
  } else if (Number.isFinite(value) && value >= (field.min ?? -Infinity) && value <= (field.max ?? Infinity) &&
    (field.step !== 1 || Number.isInteger(value))) return value;
  throw new Error(`Controleer de invoer voor ${field.label}.`);
}

function fromFields(fields, object) {
  return Object.fromEntries(fields.map(f => [f.key, validated(f, object[f.key] === undefined ? f.default : object[f.key])]));
}

export function readWell(raw) {
  if (validateComponent) return validateComponent({op: 'well', raw});
  if (!raw || !Array.isArray(raw.instances) || raw.instances.length > 80) throw new Error('Ongeldig trappenhuis of te veel componenten.');
  const well = fromFields(wellFields, {...emptyWell,...raw});
  if (raw.uid != null && (typeof raw.uid !== 'string' || !/^[\w-]{1,64}$/.test(raw.uid))) throw new Error('Ongeldige identificatie van het trappenhuis.');
  well.uid = raw.uid ?? null;
  if (well.slabThickness >= well.storeyHeight) throw new Error('De vloerdikte moet kleiner zijn dan de verdiepingshoogte.');
  const heights=raw.heights??{};
  if (typeof heights!=='object'||Array.isArray(heights)) throw new Error('Ongeldige bouwlaaghoogten.');
  well.heights={};
  for (const [level,value] of Object.entries(heights)) {
    if (!/^(0|[1-9]\d?)$/.test(level) || Number(level)>39 || value<=well.slabThickness) throw new Error('Ongeldige bouwlaag of hoogteverschil.');
    well.heights[level]=validated(wellFields.find(f=>f.key==='storeyHeight'),value);
  }
  const ids = new Set();
  const marks = new Set();
  well.instances = raw.instances.map(item => {
    const def = typeOf(item?.type);
    if (!def || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id) || typeof item.mark !== 'string' || !item.mark.trim() || !item.params) throw new Error('Onvolledig of dubbel trappenhuiscomponent.');
    ids.add(item.id);
    const mark=item.mark.trim().toLocaleUpperCase('nl-NL');
    if(marks.has(mark)) throw new Error('Elk trappenhuiscomponent heeft een eigen merk nodig: '+item.mark.trim()+'.');
    marks.add(mark);
    const instance={id:item.id, type:def.id, mark:item.mark.trim(), ...fromFields(placementFields,item), params:fromFields(def.fields,item.params)};
    if (item.liftPlans!==undefined) {
      if(def.id!=='concrete') throw new Error('Elementhijsplannen horen bij een prefab betontrap.');
      const plans=readLiftPlans(item.liftPlans);
      if(Object.keys(plans).length) instance.liftPlans=plans;
    }
    if (item.glassEdgeEvidence!==undefined) {
      const evidence=item.glassEdgeEvidence;
      if(def.id!=='glass' || !evidence || typeof evidence!=='object' || Array.isArray(evidence) ||
          Object.entries(evidence).some(([group,stamp])=>!['tread','arrival'].includes(group) ||
            typeof stamp!=='string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stamp)))
        throw new Error('Ongeldige koppeling tussen het glasrapport en de berekende plaat.');
      instance.glassEdgeEvidence={...evidence};
    }
    if(item.connectionGround!==undefined)instance.connectionGround=readConnectionGround(item.connectionGround);
    return instance;
  });
  return well;
}

export function newInstance(type, well, storey = 0, previous) {
  const def = typeOf(type);
  const params = previous ? {...previous.params} : Object.fromEntries(def.fields.map(f => [f.key, f.default]));
  if (!previous && ['glass','cantilever','portable'].includes(type)) params.guard='none';
  if (!previous && type==='glass') params.glassPlateMethod='internal';
  if (!previous && type==='steel') params.railSide='none';
  if (!previous && type==='spiral') params.guard='none';
  if (!previous && type==='concrete') params.guards='none';
  if (!previous && type==='loft') params.grip='none';
  if (type==='loft' && !previous) params.slabThickness = Math.max(60,Math.min(500,well.slabThickness));
  const liftPlans=previous?.liftPlans ? structuredClone(previous.liftPlans) : undefined;
  const connectionGround=previous?.connectionGround ? structuredClone(previous.connectionGround) : undefined;
  const bounds = boundsOf(def.build({...params,liftPlans,height:heightOn(well,storey)}).parts);
  const stem = {concrete:'BT',spiral:'SP',loft:'VZ',glass:'GL',cantilever:'BL',steel:'ST',escape:'VT',portable:'LP',ladder:'LD',nouveau:'AN',gangway:'LB'}[type];
  let n=1;
  const mark = n => stem+'-'+String(n).padStart(2,'0');
  while (well.instances.some(i => i.mark.toLocaleUpperCase('nl-NL') === mark(n))) n++;
  const item={id:crypto.randomUUID(),mark:mark(n),type,storey,
    x:previous?.x ?? (bounds ? Math.round((well.length-bounds.xmax-bounds.xmin)/2) : 0),
    y:previous?.y ?? (bounds ? Math.round((well.width-bounds.ymax-bounds.ymin)/2) : 0),
    rotation:previous?.rotation ?? 0,params,...(liftPlans?{liftPlans}:{}),...(connectionGround?{connectionGround}:{})};
  if (!previous && bounds) {
    const occupied=well.instances.filter(i=>i.storey===storey).map(i=>cachedAssembly(i,well).bounds).filter(Boolean);
    const xs=[item.x, -bounds.xmin, well.length-bounds.xmax, ...occupied.flatMap(b=>[b.xmax+100-bounds.xmin,b.xmin-100-bounds.xmax])];
    const ys=[item.y, -bounds.ymin, well.width-bounds.ymax, ...occupied.flatMap(b=>[b.ymax+100-bounds.ymin,b.ymin-100-bounds.ymax])];
    for(const x of xs) for(const y of ys) {
      const x0=x+bounds.xmin,x1=x+bounds.xmax,y0=y+bounds.ymin,y1=y+bounds.ymax;
      if(x0>=-.001 && y0>=-.001 && x1<=well.length+.001 && y1<=well.width+.001 &&
        !occupied.some(b=>x0<b.xmax && x1>b.xmin && y0<b.ymax && y1>b.ymin)) return {...item,x,y};
    }
  }
  return item;
}

export function pointTransform(instance, well) {
  const angle = instance.rotation*Math.PI/180, c = Math.cos(angle), s = Math.sin(angle);
  const datum=elevationOf(well,instance.storey);
  return ({x,y,z}) => ({x:instance.x+c*x-s*y, y:instance.y+s*x+c*y, z:z+datum});
}

// A rectangular shaft has four straight slab edges. A rebate belongs to one
// of those edges only when the end plate's floor datum is actually coincident.
function glassFloorJoint(detail, toWorld, well) {
  const a=toWorld({x:detail.floorX,y:0,z:0}), b=toWorld({x:detail.floorX,y:detail.width,z:0});
  const forward=toWorld({x:detail.floorX+1,y:0,z:0});
  const close=(a,b)=>Math.abs(a-b)<.01;
  const minY=Math.min(a.y,b.y),maxY=Math.max(a.y,b.y),minX=Math.min(a.x,b.x),maxX=Math.max(a.x,b.x);
  let edge;
  if(close(a.x,b.x) && minY>=-.01 && maxY<=well.width+.01) {
    if(close(a.x,well.length) && forward.x>a.x) edge='xmax';
    if(close(a.x,0) && forward.x<a.x) edge='xmin';
  }
  if(close(a.y,b.y) && minX>=-.01 && maxX<=well.length+.01) {
    if(close(a.y,well.width) && forward.y>a.y) edge='ymax';
    if(close(a.y,0) && forward.y<a.y) edge='ymin';
  }
  if(!edge) return null;
  const recesses=[];
  if(detail.endX>detail.floorX){
    for(const cut of [{endX:detail.endX+2,minY:-2,maxY:detail.width+2,depth:detail.recessDepth},...detail.chairPockets]){
      const corners=[detail.floorX,cut.endX].flatMap(x=>[cut.minY,cut.maxY].map(y=>toWorld({x,y,z:0})));
      recesses.push({xmin:Math.min(...corners.map(p=>p.x)),xmax:Math.max(...corners.map(p=>p.x)),
        ymin:Math.min(...corners.map(p=>p.y)),ymax:Math.max(...corners.map(p=>p.y)),depth:cut.depth});
    }
  }
  return {edge,recesses};
}

export function assembleComponent(instance, well) {
  const local = typeOf(instance.type).build({...instance.params,liftPlans:instance.liftPlans,height:heightOn(well,instance.storey),
    glassEdgeTreadStamp:instance.glassEdgeEvidence?.tread,glassEdgeArrivalStamp:instance.glassEdgeEvidence?.arrival});
  const toWorld = pointTransform(instance,well);
  const parts = local.parts.map(p => ({...p,instanceId:instance.id,faces:p.faces.map(f => f.map(toWorld))}));
  const bounds = boundsOf(parts);
  const issues = [...local.issues];
  if (instance.type==='loft' && instance.params.slabThickness !== well.slabThickness)
    issues.push({level:'warning',text:'Het lokale vloerpakket bij de luikkast wijkt af van de referentievloer van het trappenhuis. Controleer de aansluiting op het plafond.'});
  const detail=local.floorPlateInterface, floorJoint=detail?glassFloorJoint(detail,toWorld,well):null;
  const structural=applyConnectionGround(local.structural,instance.connectionGround,local.parts);
  if(detail) {
    const reasons=[];
    const recessDepth=detail.endX>detail.floorX?Math.max(detail.recessDepth,...detail.chairPockets.map(p=>p.depth)):0;
    if(!floorJoint) reasons.push('De sparingslijn van de eindplaat valt niet samen met een rechte rand van de referentievloer. Controleer plaatsing, draaiing en schachtmaat.');
    if(well.slabThickness<=recessDepth) reasons.push('De sponning voor glas of stoelen doorbreekt de referentievloer. Controleer de vloerdikte.');
    if(well.slabThickness<detail.anchorDepth+6) reasons.push('De kopankers van de eindplaat vallen deels onder de referentievloer. Controleer vloerdikte en ankerhoogte.');
    for(const reason of reasons) issues.push({level:'warning',text:reason});
    for(const check of structural.checks.filter(c=>c.id.endsWith('-vloervrijloop'))){
      check.inputs=[...(check.inputs??[]),
        {label:'Sparingslijn op rand referentievloer',value:floorJoint?'Ja':'Nee',unit:''},
        {label:'Dikte referentievloer',value:well.slabThickness,unit:'mm'},
        {label:'Diepste gemodelleerde sponning',value:recessDepth,unit:'mm'},
        {label:'Onderkant kopanker onder vloerpeil',value:detail.anchorDepth+6,unit:'mm'}];
      if(reasons.length) {
        check.status='open';
        check.note+=' '+reasons.join(' ');
      }
    }
    structural.status=structural.checks.some(c=>c.status==='fail')?'fail':structural.checks.some(c=>c.status==='open')?'open':'pass';
  }
  if (bounds && ((bounds.xmin < -.01 && floorJoint?.edge!=='xmin') || (bounds.ymin < -.01 && floorJoint?.edge!=='ymin')
      || (bounds.xmax > well.length+.01 && floorJoint?.edge!=='xmax') || (bounds.ymax > well.width+.01 && floorJoint?.edge!=='ymax')))
    issues.push({level:'warning',text:'De omhullende ligt buiten de vrije schacht. Controleer de aansluiting van luikkast, bordes en leuning op de vloer.'});
  let escape;
  if(instance.type==='escape'){
    const p=instance.params;
    const clear=local.metrics.find(m=>m.label==='Vrije doorgangsbreedte tussen hekwerk of wangen')?.value;
    escape=checkEscapeCapacity({use:'escape-only',escapeFunction:p.escapeFunction,escapePersons:p.escapePersons||null,escapeBasis:p.escapeBasis,
      escapeWidth:p.escapeWidth||null,escapeSection:'stair'}, {regulatory:{profile:'NL_NEW_EGRESS',construction:'new'},
      stair:{width:clear??0,stringerThickness:0,going:p.going,floorHeight:heightOn(well,instance.storey)}},
      {dimensions:{family:{winder:false}},treads:parts.filter(p=>p.kind==='tread')});
  }
  return {instance, parts, bounds, escape, floorJoint, structural, metrics:local.metrics, issues, sweepZone:local.sweepZone, precast:local.precast,
    guides:(local.guides??[]).map(g => ({...g,points:g.points.map(toWorld)}))};
}

const geometryCache=new WeakMap();
function cachedAssembly(instance,well,plateRevision=glassPlateCacheRevision()) {
  const key=[heightOn(well,instance.storey),elevationOf(well,instance.storey),well.length,well.width,well.slabThickness,
    instance.params.glassPlateMethod==='internal'?plateRevision:0].join('/');
  const cached=geometryCache.get(instance);
  if(cached?.key===key) return cached.value;
  const value=assembleComponent(instance,well);
  value.partBounds=value.parts.map(part=>boundsOf([part]));
  geometryCache.set(instance,{key,value});
  return value;
}
const intersects = (a,b) => a && b && a.xmax>b.xmin+.01 && b.xmax>a.xmin+.01 && a.ymax>b.ymin+.01 && b.ymax>a.ymin+.01 && a.zmax>b.zmin+.01 && b.zmax>a.zmin+.01;

export function assembleWell(well,plateRevision=glassPlateCacheRevision()) {
  const result=well.instances.map(i=>{const a=cachedAssembly(i,well,plateRevision);return {...a,issues:[...a.issues]};});
  if (validateComponent) {
    if (result.length < 2) return result;
    const raw = result.map(a => ({
      mark: a.instance.mark, bounds: a.bounds, zone: placeZone(a, well),
      parts: a.parts.map((p, i) => ({label: p.label, moves: !!p.moves, bounds: a.partBounds[i]}))
    }));
    for (const [i, j, text] of validateComponent({op: 'assembly', raw})) {
      result[i].issues.push({level: 'warning', text});
      result[j].issues.push({level: 'warning', text});
    }
    return result;
  }
  for (let i=0;i<result.length;i++) for (let j=i+1;j<result.length;j++) {
    const a=result[i], b=result[j];
    if(!intersects(a.bounds,b.bounds)) continue;
    let overlap;
    for(let k=0;k<a.parts.length && !overlap;k++) {
      const match=b.partBounds.findIndex(bounds=>intersects(a.partBounds[k],bounds));
      if(match>=0) overlap=[a.parts[k].label,b.parts[match].label];
    }
    if(overlap) {
      const text=`Onderdeelomhullenden overlappen bij ${a.instance.mark} (${overlap[0]}) en ${b.instance.mark} (${overlap[1]}). Controleer de aansluiting of verplaats het component.`;
      a.issues.push({level:'warning',text}); b.issues.push({level:'warning',text});
    }
  }
  motionWarnings(result,well);
  return result;
}

function subtractRecess(block, recess, top) {
  const [x,y,z,u,v,w]=block;
  const left=Math.max(x,recess.xmin),right=Math.min(u,recess.xmax),front=Math.max(y,recess.ymin),back=Math.min(v,recess.ymax);
  const bottom=Math.max(z,top-recess.depth);
  if(right-left<.001 || back-front<.001 || w<=bottom) return [block];
  return [[x,y,z,left,v,w],[right,y,z,u,v,w],[left,y,z,right,front,w],[left,back,z,right,v,w],
    [left,front,z,right,back,bottom]].filter(([a,b,c,d,e,f])=>d-a>.001 && e-b>.001 && f-c>.001);
}

export function floorParts(well, levels) {
  const parts=[], w=well.length, h=well.width, rim=240;
  for (const level of [...new Set(levels)].sort((a,b)=>a-b)) {
    const top=elevationOf(well,level);
    const recesses=(well.instances??[]).filter(i=>i.storey+1===level && i.type==='glass' && i.params.glassArrival==='floorPlate')
      .flatMap(i=>cachedAssembly(i,well).floorJoint?.recesses??[]);
    const strips = [[-rim,-rim,w+rim,0],[-rim,h,w+rim,h+rim],[-rim,0,0,h],[w,0,w+rim,h]];
    strips.forEach(([x,y,x1,y1],i)=>{
      let blocks=[[x,y,top-well.slabThickness,x1,y1,top]];
      for(const recess of recesses) blocks=blocks.flatMap(block=>subtractRecess(block,recess,top));
      blocks.forEach((b,k)=>parts.push({id:`vloer-${level}-${i}`+(k?'-'+k:''),label:'Referentievloer',kind:'plate',material:'context',faces:box(...b)}));
    });
  }
  return parts;
}

export function levelsFor(instances) {
  return [...new Set(instances.flatMap(i => [i.storey,i.storey+1]))].sort((a,b)=>a-b);
}
import {applyConnectionGround,readConnectionGround} from './connection-ground.js';
