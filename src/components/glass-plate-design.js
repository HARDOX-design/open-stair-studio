import {getPlateResult} from './glass-plate-analysis.js';
import {E,nu,shearFactor} from './glass-plate-element.js';

const sites=[
  ['front-left','Neus · linkerhoek'],['front-middle','Neus · midden'],['front-right','Neus · rechterhoek'],
  ['back-left','Achterrand · linkerhoek'],['back-middle','Achterrand · midden'],['back-right','Achterrand · rechterhoek'],
  ['side-left-middle','Linker zijrand · midden'],['side-right-middle','Rechter zijrand · midden'],['field-middle','Plaatveld · midden'],['uniform','Vlaklast']
];
const positive=n=>Number.isFinite(n)&&n>0;
const worstStatus=items=>items.some(i=>i.status==='fail')?'fail':items.every(i=>i.status==='pass')?'pass':'open';
const units=(label,value,unit='')=>({label,value:typeof value==='number'&&!Number.isFinite(value)?null:value,unit});
const maxBy=(rows,key)=>rows.reduce((best,row)=>!best||row[key]>best[key]?row:best,null);
const areaWeight=(thicknessMm,densityKgM3)=>thicknessMm*densityKgM3*9.81e-6; // kN/m²
export const panelSelfWeight=p=>areaWeight(p.ply*p.layers,2500)+areaWeight(p.film*(p.layers-1),p.glassPlateFilmDensity);

// The floor plate has a 0.14 mm local setback along each side. Its smallest
// common rectangle is used and both supports retain their true transverse axes.
export function buildGlassPlatePlan(p,t,carrierWidth,key,label) {
  const width=t.minWidth??p.width;
  const front=t.supportStart+2-t.x;
  const selfWeight=panelSelfWeight(p);
  const plan={key,label,width,depth:t.d,padStart:front,padEnd:front+t.padLength,
    padInset:22-(p.width-width)/2,padWidth:carrierWidth,patch:p.glassPlatePatch,
    selfWeight,permanent:selfWeight+p.glassPlateExtraG,states:[],jobs:[]};
  const requests=new Map();
  for(const broken of [false,true]) {
    const plies=p.layers-(broken?2:1), state={
      id:broken?'residual':'intact',label:broken?'Na breuk':'Intact',plies,
      limits:{stressMPa:Math.min(p.glassFd,p.glassEdgeFd,...(broken?[p.glassResidualFd]:[])),
        deflectionMm:broken?p.glassResidualLimit:p.designLimit,contactPressureMPa:p.glassPlatePadRd}
    };
    let reason='';
    if(!plies) reason='Na breuk blijft geen dragend glasblad over.';
    else if(!positive(plan.patch) || plan.patch>Math.min(width,t.d)) reason='Geef een vierkante lastafdruk die volledig op deze plaat past.';
    else if(!positive(p.glassPlateBedding)) reason='Vul de effectieve verticale beddingstijfheid van de oplegging in.';
    else if(!positive(p.designQ) || !positive(p.designP)) reason='Vul de karakteristieke vlaklast qk en de afzonderlijke puntlast Qk in.';
    const runs=[];
    const addRun=(use,loadLabel,G,loadFactor)=>{
      const problem={width,depth:t.d,padStart:front,padEnd:plan.padEnd,padInset:plan.padInset,padWidth:carrierWidth,
        ply:p.ply,plies,bedding:p.glassPlateBedding,patch:plan.patch,areaLoad:G/1000,
        pointLoad:loadFactor*p.designP*1000,uniformLiveLoad:loadFactor*p.designQ/1000};
      const cacheKey=JSON.stringify(problem);
      if(runs.some(r=>r.key===cacheKey && r.use===use))return;
      const result=getPlateResult(cacheKey);
      if(!result)requests.set(cacheKey,{key:cacheKey,problem});
      runs.push({use,label:loadLabel,key:cacheKey,problem,result});
    };
    if(!reason) {
      if(!broken) {
        addRun('strength','UGT · ongunstige G',p.designGammaG*plan.permanent,p.designGammaQ);
        addRun('strength','UGT · gunstige G',p.glassPlateGammaGInf*selfWeight,p.designGammaQ);
      }
      // Bound dead load after breakage: full retained mass for the adverse
      // case, solely the unbroken structural sheets for stabilizing gravity.
      const use=broken?'residual':'service', prefix=broken?'Resttoestand':'BGT';
      addRun(use,prefix+' · alle vaste lasten',plan.permanent,1);
      if(broken)addRun(use,prefix+' · alleen resterend draagglas',areaWeight(p.ply*plies,2500),1);
      else if(p.glassPlateExtraG>0)addRun(use,prefix+' · alleen eigen gewicht',selfWeight,1);
    }
    state.cases=sites.map(([id,siteLabel])=>summarizeCase(id,siteLabel,reason,runs,state,p));
    const bad=state.cases.find(row=>row.quality==='unstable')??state.cases.find(row=>row.quality!=='solved');
    state.quality=bad?.quality??'solved';
    state.reason=bad?.reason??'Alle lastposities numeriek opgelost.';
    state.status=worstStatus(state.cases);
    plan.states.push(state);
  }
  plan.jobs=[...requests.values()];
  return plan;
}

function siteResultant(id,p) {
  const {depth:d,width:w,patch:a}=p;
  const x=id.startsWith('front-')?a/2:id.startsWith('back-')?d-a/2:d/2;
  const y=id.includes('left')?w-a/2:id.includes('right')?a/2:w/2;
  const uniform=id==='uniform', point=uniform?0:p.pointLoad, area=(p.areaLoad+(uniform?p.uniformLiveLoad:0))*d*w;
  const cx=(area*d/2+point*x)/(area+point),cy=(area*w/2+point*y)/(area+point);
  return Math.max(Math.abs(2*cx-p.padStart-p.padEnd)/(p.padEnd-p.padStart),Math.abs(2*cy-w)/(w-2*p.padInset));
}

function summarizeCase(id,label,reason,runs,state,p) {
  const base={id,label,status:'open',quality:'missing',reason};
  if(reason)return base;
  const leverRatio=Math.max(...runs.map(r=>siteResultant(id,r.problem)));
  if(leverRatio>=1)return {...base,status:'fail',quality:'unstable',leverRatio,
    reason:'De lastresultante bereikt of overschrijdt de buitenste druklijn. Een eindig drukkend draagvlak kan geen evenwicht leveren.'};
  if(runs.some(r=>!r.result))return {...base,quality:'pending',leverRatio,reason:'Plaatberekening nog niet uitgevoerd.'};
  const rows=runs.map(run=>({run,row:run.result.cases.find(c=>c.id===id)}));
  const invalid=rows.find(({row})=>!row?.stable||!row?.converged);
  if(invalid)return {...base,quality:'unconverged',leverRatio,
    reason:invalid.row?.reason??invalid.run.result.reason??'Numeriek evenwicht of netconvergentie onvoldoende.'};
  const strength=rows.filter(({run})=>run.use!=='service'), service=rows.filter(({run})=>run.use!=='strength');
  // The observed difference between the last two meshes guards a pass when
  // the current result is too close to its limit. It is not an error bound.
  function envelope(items,value,change){
    const data=items.map(({run,row})=>{
      const v=row[value], delta=row[change]??row.convergence;
      return {v,label:run.label,row,upper:v/Math.max(.01,1-delta)};
    });
    const governing=maxBy(data,'v');
    return {...governing,upper:Math.max(...data.map(d=>d.upper))};
  }
  const stress=envelope(strength,'principalBoundMPa','boundChange');
  const movement=envelope(service,'deflectionMm','displacementChange');
  const pressure=envelope(strength,'contactPressureMPa','pressureChange');
  const documented=Boolean(p.designBasis.trim()&&p.glassPlateContactBasis.trim()&&
    (state.id==='intact'||p.glassResidualBasis.trim()));
  const measures=[[stress,state.limits.stressMPa],[movement,state.limits.deflectionMm],[pressure,state.limits.contactPressureMPa]];
  const outsideLinearRange=Math.max(...rows.map(({row})=>row.deflectionMm))>.5*p.ply;
  const failed=measures.some(([m,limit])=>positive(limit)&&m.v>limit);
  const nearLimit=measures.some(([m,limit])=>positive(limit)&&m.v<=limit&&m.upper>=limit);
  const complete=measures.every(([m,limit])=>Number.isFinite(m.v)&&positive(limit));
  const status=outsideLinearRange?'open':failed?'fail':complete&&documented&&!nearLimit?'pass':'open';
  return {id,label,status,quality:outsideLinearRange?'out-of-range':'solved',leverRatio,
    reason:outsideLinearRange?'Verplaatsing groter dan de helft van één bladdikte. Onderzoek geometrisch niet-lineaire plaatwerking.':failed?'Grenswaarde overschreden.':
    nearLimit?'Grens binnen het verschil van de laatste twee netten.':!complete?'Materiaal-, verplaatsings- of oplegdrukgrens aanvullen.':
    !documented?'Onderbouwing van de invoer of de resttoestand ontbreekt.':'',
    stressMPa:stress.v,stressUpper:stress.upper,stressCase:stress.label,stressAt:stress.row.boundAt,
    deflectionMm:movement.v,movementUpper:movement.upper,movementCase:movement.label,movementAt:movement.row.movementAt,
    contactPressureMPa:pressure.v,pressureUpper:pressure.upper,pressureCase:pressure.label,
    bendingMPa:stress.row.stressMPa,shearMPa:stress.row.shearMPa,
    contactFraction:Math.min(...rows.map(({row})=>row.contactFraction)),
    convergence:Math.max(...rows.map(({row})=>row.convergence)),equilibriumError:Math.max(...rows.map(({row})=>row.equilibriumError))};
}

export function addGlassPlateChecks(r,p,t,plan,parts){
  const ids=[];
  for(const state of plan.states){
    const prefix=plan.key+'-plaat-'+state.id;
    const solved=state.cases.filter(c=>c.quality==='solved');
    const regular=solved.length===sites.length;
    const inputs=[units('Plaatmodel','Mindlin-plaat MITC4 op twee eenzijdige elastische banden'),
      units('Elasticiteitsmodulus glas',E,'MPa'),units('Poissongetal glas',nu,'–'),units('Schuifcorrectiefactor',shearFactor,'–'),
      units('Dragende glasbladen',state.plies),units('Bladdikte',p.ply,'mm'),units('Rekenbreedte',plan.width,'mm'),
      units('Grens lineaire plaatverplaatsing',.5*p.ply,'mm'),units('Volumieke massa tussenlaag',p.glassPlateFilmDensity,'kg/m³'),
      ...(plan.width<p.width?[units('Rekencontour','Ingeschreven rechthoek. Beoordeel de plaatselijke versmalling en randafwerking in het glasdetail.')]:[]),
      units('Plaatdiepte',plan.depth,'mm'),units('Begin bovenband vanaf neus',plan.padStart,'mm'),units('Einde bovenband vanaf neus',plan.padEnd,'mm'),
      units('Breedte bovenband',plan.padWidth,'mm'),units('Afdruk Qk',plan.patch,'mm'),units('Beddingstijfheid',p.glassPlateBedding,'N/mm³'),
      units('Eigengewicht glas en folie',plan.selfWeight,'kN/m²'),units('Gk incl. permanente afwerking',plan.permanent,'kN/m²'),
      ...(state.id==='residual'?[units('G gunstig na breuk, alleen resterende draagbladen',areaWeight(p.ply*state.plies,2500),'kN/m²')]:[]),
      units('Qk',p.designP,'kN'),units('qk',p.designQ,'kN/m²'),units('Factor G ongunstig',p.designGammaG),units('Factor G gunstig',p.glassPlateGammaGInf),
      units('Factor Q',p.designGammaQ),units('Onderbouwing oplegging',p.glassPlateContactBasis||null)];
    const note='Vier hoeklasten, vier randmiddens, één last in het veldmidden en de afzonderlijke gelijkmatig verdeelde belasting. G is per plaat bepaald. '+state.reason;
    function add(suffix,title,phase,value,upper,limit,unit,extra='',exclusive=false){
      const row=maxBy(solved,value);
      const demand=row?.[value]??NaN;
      const hi=solved.length?Math.max(...solved.map(c=>c[upper])):NaN;
      const documented=Boolean(p.glassPlateContactBasis.trim()&&(state.id==='intact'||p.glassResidualBasis.trim()));
      const exceeds=positive(limit)&&(exclusive?demand>=limit:demand>limit);
      const eligible=exceeds||(regular&&documented&&hi<limit);
      ids.push(r.check(prefix+'-'+suffix,plan.label+' · '+title+' · '+state.label,phase,demand,limit,unit,
        note+' '+extra,parts,false,eligible,[...inputs,units('Maatgevende lastpositie',row?.label??null),
          units('Rekenwaarde plus laatste netverschil',hi,unit)] ,exclusive));
    }
    add('spanning','hoofdtrekspanning',state.id==='intact'?'UGT':'Resttoestand','stressMPa','stressUpper',state.limits.stressMPa,'MPa','Buiging met bovengrens voor dwarskracht.');
    add('verplaatsing','plaatverplaatsing',state.id==='intact'?'BGT':'Resttoestand','deflectionMm','movementUpper',state.limits.deflectionMm,'mm','Ten opzichte van de ondergrond van de elastische bedding.');
    add('contactdruk','lokale oplegdruk',state.id==='intact'?'UGT':'Resttoestand','contactPressureMPa','pressureUpper',state.limits.contactPressureMPa,'MPa');
    const ratios=state.cases.map(c=>c.leverRatio).filter(Number.isFinite);
    const ratio=ratios.length?Math.max(...ratios):NaN;
    ids.push(r.check(prefix+'-evenwicht',plan.label+' · resultante binnen drukvlak · '+state.label,
      state.id==='intact'?'UGT':'Resttoestand',ratio,1,'–',note+' De grens van het draagvlak is exclusief.',parts,false,ratio>=1||regular,inputs,true));
    if(t.floorClearance>0){
      // Host and chair movement relative to the slab is independent of the
      // plate's deflection relative to its own springs.
      const seat=positive(p.glassEdgeBaseMovement)?p.glassEdgeBaseMovement:NaN;
      const row=maxBy(solved,'deflectionMm');
      const demand=(row?.deflectionMm??NaN)+seat;
      const hi=(solved.length?Math.max(...solved.map(c=>c.movementUpper)):NaN)+seat;
      const eligible=demand>=t.floorClearance||(regular&&hi<t.floorClearance&&Boolean(p.glassPlateContactBasis.trim()&&(state.id==='intact'||p.glassResidualBasis.trim())));
      ids.push(r.check(prefix+'-vloervrijloop',plan.label+' · vrije ruimte boven vloersponning · '+state.label,
        state.id==='intact'?'BGT':'Resttoestand',demand,t.floorClearance,'mm',
        note+' De berekende plaatverplaatsing en de projectbovengrens voor opleg- en consoleverplaatsing gelden samen.',parts,false,eligible,
        [...inputs,units('Oplegverplaatsing t.o.v. vloer',Number.isFinite(seat)?seat:null,'mm')],true));
    }
  }
  return ids;
}
