import { validateComponent } from '../component-validation.js';
import { beam, tube } from './solids.js';
import { trackFields, buildGangwayTrack, trackAxleExtension } from './gangway-track.js';
import { steelBeam } from './steel-design.js';

const number=(key,label,unit,value,min,max,step=1,group)=>({key,label,unit,type:'number',default:value,min,max,step,group});
const water='Waterstanden',loads='Constructie · belasting en grenzen',sect='Constructie · liggers',bear='Constructie · opleggingen';
const fields=[
  number('span','Horizontale asafstand bij referentiepeil','mm',4000,1500,10000),
  number('width','Dekbreedte','mm',1000,600,2000),
  number('offset','Rol-as boven scharnier bij referentiepeil','mm',-300,-1500,1500),
  {key:'deck',label:'Dekmateriaal',type:'select',default:'timber',options:[['timber','Hout'],['steel','Staal']]},
  number('waterLow','Laagste waterstand t.o.v. referentie','mm',-400,-5000,5000,1,water),
  number('waterHigh','Hoogste waterstand t.o.v. referentie','mm',500,-5000,5000,1,water),
  number('waterNow','Waterstand in 3D t.o.v. referentie','mm',0,-5000,5000,1,water),
  {key:'designBasis',label:'Projectgrondslag lasten, materiaal en productweerstanden',type:'text',default:'',maxLength:160,group:loads},
  number('maxSlope','Toelaatbare absolute helling','%',12,0.1,100,.1,loads),
  number('variableLoad','Verticale gebruikslast per m² dek','kN/m²',3,0,50,.1,loads),
  number('pointLoad','Alternatieve puntlast op één ligger','kN',2,0,50,.1,loads),
  number('extraDead','Extra permanente belasting per m² dek','kN/m²',0,0,20,.05,loads),
  number('designGammaG','Permanente belastingfactor UGT','–',1.35,1,3,.01,loads),
  number('designGammaQ','Veranderlijke belastingfactor UGT','–',1.5,1,3,.01,loads),
  number('designLimit','Doorbuigingsgrens L/n','n',300,50,1000,1,loads),
  number('sectionWidth','Kokerbreedte','mm',60,40,200,1,sect),
  number('sectionDepth','Kokerhoogte','mm',140,60,350,1,sect),
  number('sectionWall','Wanddikte','mm',5,2,20,.1,sect),
  number('sectionFyd','Rekenvloeigrens voor effectieve kokerdoorsnede','N/mm²',0,0,500,1,sect),
  number('momentRd','Onderbouwde buigweerstand per ligger','kNm',0,0,1000,.1,sect),
  number('shearRd','Onderbouwde dwarskrachtweerstand per ligger','kN',0,0,1000,.1,sect),
  number('axialRd','Onderbouwde druk-/trekweerstand per ligger (kleinste)','kN',0,0,5000,.1,sect),
  number('hingeRd','Verticale rekenweerstand per scharnier incl. bevestiging','kN',0,0,1000,.1,bear),
  number('rollerRd','Verticale rekenweerstand per rol incl. as en loopvlak','kN',0,0,1000,.1,bear),
  number('hingePinDiameter','Scharnierpendiameter','mm',35,10,90,1,bear),
  number('hingeEyeThickness','Dikte middenoog','mm',16,4,50,1,bear),
  number('hingeCheekThickness','Dikte scharnierwang (twee stuks)','mm',10,4,30,1,bear),
  number('hingePinTau','Onderbouwde rekenwaarde penafschuiving','N/mm²',0,0,500,1,bear),
  number('hingePinStress','Onderbouwde rekenwaarde buigspanning scharnierpen','N/mm²',0,0,600,1,bear),
  number('hingeBearingStress','Onderbouwde rekenwaarde vlakdruk oog en wang','N/mm²',0,0,600,1,bear),
  number('rollerAxleDiameter','Diameter rol-as','mm',30,10,75,1,bear),
  number('rollerBearingSpan','Hartafstand rol-aslagerwangen','mm',90,50,160,1,bear),
  number('rollerAxleStress','Onderbouwde rekenwaarde buigspanning rol-as','N/mm²',0,0,600,1,bear),
  number('pinSagLimit','Toelaatbare elastische doorbuiging scharnierpen','mm',0,0,50,.01,bear),
  number('axleSagLimit','Toelaatbare elastische doorbuiging rol-as','mm',0,0,50,.01,bear),
  ...trackFields,
  number('upliftLoad','Verticale opwaartse vlaklast (karakteristiek, afzonderlijk geval)','kN/m²',0,0,20,.05,loads),
  number('trackDownRd','Verticale drukweerstand per rolbaan bij ongunstigste wielstand','kN',0,0,1000,.01,bear),
  number('trackSubstrateRd','Drukweerstand arkconstructie incl. baanvoet per zijde','kN',0,0,1000,.01,bear),
  {...number('keeperRd','Verticale weerstand vanglip incl. baanwang en lasnaden per zijde','kN',0,0,1000,.01,bear),visibleWhen:p=>p.trackMode==='captured'},
  {...number('keeperAxleRd','Verticale weerstand vangas incl. beide lagerwangen per zijde','kN',0,0,1000,.01,bear),visibleWhen:p=>p.trackMode==='captured'},
  {...number('captureFactor','Projectfactor voor aangrijpen vanglip (1 = quasistatisch, 0 = open)','–',0,0,10,.05,bear),visibleWhen:p=>p.trackMode==='captured'},
  {...number('keeperSpread','Onderbouwde effectieve plaatbreedte in rolrichting','mm',0,0,500,1,bear),visibleWhen:p=>p.trackMode==='captured'},
  {...number('keeperFyd','Rekenvloeigrens vanglip','N/mm²',0,0,600,1,bear),visibleWhen:p=>p.trackMode==='captured'},
  {...number('trackAnchorRd','Verticale oplichtweerstand complete baanbevestiging incl. ark per zijde','kN',0,0,1000,.01,bear),visibleWhen:p=>p.trackMode==='captured'},
  number('hingeAnchorUpRd','Verticale oplichtweerstand compleet kadescharnier per zijde','kN',0,0,1000,.01,bear),
  number('trackMin','Begin bruikbaar roltraject vanaf scharnier','mm',3500,0,15000,1,bear),
  number('trackMax','Einde bruikbaar roltraject vanaf scharnier','mm',4500,0,15000,1,bear)
];
const defaults=Object.fromEntries(fields.map(f=>[f.key,f.default]));
const density=7850e-9, gravity=9.81;
const levelLabel=n=>Number(n.toFixed(2))+' mm';
function pose(p,length,level) {
  const sin=(p.offset+level)/length;
  const cos=Math.sqrt((1-sin)*(1+sin));
  return {sin,cos,horizontal:length*cos,grade:100*Math.abs(sin)/cos};
}
let gangwayForces;
export function registerGangwayForces(core) { gangwayForces=core; }

function referenceForces(p,L,track,states,b,h,t,bays,beamCenter,deckTop,captured,forceHigh) {
  const forceStates=[...states];
  if(captured && p.offset+forceHigh<L){
    for(const level of [forceHigh,Math.min(forceHigh,Math.max(p.waterLow,-p.offset))])
      forceStates.push({level,...pose(p,L,level)});
  }
  const extreme=forceStates.reduce((a,b)=>a.grade>=b.grade?a:b);
  const levelest=forceStates.reduce((a,b)=>a.grade<=b.grade?a:b);
  const area=b*h-(b-2*t)*(h-2*t),I=(b*h**3-(b-2*t)*(h-2*t)**3)/12;
  // Bound discrete weights by total weight at the adverse influence-line maximum (full rail and posts per side).
  const qG=area*density*gravity+p.extraDead*p.width/2000;
  const deckMass=L*p.width*30*(p.deck==='steel'?density:700e-9)/2;
  const railMass=(2*Math.PI*20**2*L+(bays+1)*Math.PI*18**2*1000)*density;
  // Conservative bounding prisms for fittings plus complete cylindrical pins; valid at every pose.
  const hr=p.hingePinDiameter/2,ar=p.rollerAxleDiameter/2;
  const bearingMass=track.movingMassKg+density*(50*10*Math.max(b,p.rollerBearingSpan+8)+
    Math.PI*hr**2*(p.hingeEyeThickness+2*p.hingeCheekThickness+10)+
    2*(hr+16)*(hr+16+70)*p.hingeEyeThickness+
    4*(hr+18)*(75+hr+18)*p.hingeCheekThickness+
    4*(ar+15)*115*8+
    Math.PI*(60**2*(p.rollerBearingSpan-12)+ar**2*(p.rollerBearingSpan+14)));
  const Gsingle=(deckMass+railMass+bearingMass)*gravity;
  // For a partially loaded deck the linear transverse reaction influence line is
  // negative outside the opposite stringer. Integrate that triangle explicitly.
  const negWidth=(b/2)**2/(2*(p.width-b));
  const qDown=p.variableLoad*(p.width/2+negWidth)/1000;
  const qUp=p.upliftLoad*(p.width/2+negWidth)/1000;
  const qDownOnOverhang=p.variableLoad*negWidth/1000;
  const qQ=Math.max(qUp,qDown);
  // A point on the edge overhang increases the near stringer load and can pull the far side up.
  const transverseOverhang=b/(2*(p.width-b));
  const P=p.pointLoad*1000*(1+transverseOverhang);
  const response=steelBeam(p,L,{I,W:2*I/h},qG,qQ,P,Gsingle,levelest.cos);
  const total=p.designGammaG*(qG*L+Gsingle)+p.designGammaQ*Math.max(qQ*L,P);
  // A vertical force offset above the bearing axis also applies a couple F*z*sin(theta).
  // Bound all such couples by absolute sums for both signs of the slope. Self weight of the
  // rail sits higher than the walking surface. The bound also covers eccentric support reactions.
  const absSin=Math.abs(extreme.sin);
  const eccentric=(p.designGammaG*(area*density*gravity*L*beamCenter+bearingMass*gravity*Math.max(80,track.movingMassHeightMm)+deckMass*gravity*deckTop+railMass*gravity*(deckTop+1020)+p.extraDead*p.width/2000*L*deckTop)+
    p.designGammaQ*Math.max(qQ*L,P)*deckTop)*absSin;
  const moment=(response.M+eccentric)/1e6;
  const support=response.reaction+eccentric/extreme.horizontal;
  // Only the exact continuous RHS member receives favourable permanent-load credit.
  // UDL Q and moving point Q are alternative cases. Taking the maximum adverse moment and also
  // the largest transverse uplift is conservative even when they do not occur together.
  const deadReaction=area*density*gravity*L/2;
  const adverseUp=p.designGammaQ*Math.max(p.pointLoad*1000*transverseOverhang,qDownOnOverhang*L/2,qUp*L/2);
  // x=s*cos(theta)-h*sin(theta). The height term unloads the roller for positive
  // slope and the hinge for negative slope. Negative loads reverse these signs.
  // Above-axis G and Q have separate first moment bounds; fittings can lie on
  // either side of the axis. Tan is monotone on the reachable arc.
  const fittingCouple=p.designGammaG*bearingMass*gravity*Math.max(80,track.movingMassHeightMm);
  const downwardCouple=p.designGammaG*(area*density*gravity*L*beamCenter+deckMass*gravity*deckTop+
    railMass*gravity*(deckTop+1020)+p.extraDead*p.width/2000*L*deckTop)
    +p.designGammaQ*Math.max(qDown*L,P)*deckTop;
  const upwardCouple=p.designGammaQ*Math.max(qUp*L,qDownOnOverhang*L,p.pointLoad*1000*transverseOverhang)*deckTop;
  function lowerAt(state,atRoller){
    const influence=(atRoller?1:-1)*state.sin/state.horizontal;
    return deadReaction-adverseUp-Math.abs(influence)*fittingCouple-
      Math.max(influence*downwardCouple,-influence*upwardCouple);
  }
  const minimumRoll=Math.min(...forceStates.map(state=>lowerAt(state,true)));
  const minimumHinge=Math.min(...forceStates.map(state=>lowerAt(state,false)));
  const favourableReaction=Math.min(minimumRoll,minimumHinge);
  const rollUp=Math.max(0,-minimumRoll)/1000,hingeUp=Math.max(0,-minimumHinge)/1000;
  const axial=(total+eccentric/extreme.horizontal)*absSin/1000;
  // |M| <= applied couple along the whole span gives delta <= |M|*L²/(8EI).
  const sag=response.delta+eccentric*L**2/(8*210000*I);
  const serviceReaction=steelBeam({...p,designGammaG:1,designGammaQ:1},L,{I,W:2*I/h},qG,qQ,P,Gsingle,levelest.cos).reaction+
    eccentric/extreme.horizontal;
  const pinArea=Math.PI*p.hingePinDiameter**2/4;
  const axleW=Math.PI*p.rollerAxleDiameter**3/32;
  const shaftDeflection=(span,d)=>serviceReaction*span**3/(48*210000*(Math.PI*d**4/64));
  const hingeSpacing=p.hingeEyeThickness+4+p.hingeCheekThickness;
  const captureForce=rollUp*Math.max(1,p.captureFactor);
  const lipLever=p.keeperOverlap+p.keeperSideGap;
  const local={captureForce,
    normalStress:moment*1e6*h/(2*I)+axial*1000/area,
    pinShear:support/(2*pinArea),
    eyeBearing:support/(p.hingePinDiameter*p.hingeEyeThickness),
    cheekBearing:support/(2*p.hingePinDiameter*p.hingeCheekThickness),
    axleBend:support*p.rollerBearingSpan/(4*axleW),
    pinBend:support*hingeSpacing*8/(Math.PI*p.hingePinDiameter**3),
    pinSag:1000*shaftDeflection(hingeSpacing,p.hingePinDiameter),
    axleSag:1000*shaftDeflection(p.rollerBearingSpan,p.rollerAxleDiameter),
    substrate:(support+p.designGammaG*track.fixedMassKg*gravity)/1000,
    stripStress:p.keeperSpread>0?
        6*captureForce*1000*lipLever/(p.keeperSpread*p.keeperThickness**2):null,
    keeperAxle:captureForce*1000*track.axleLeverMm/axleW};
  return {local,I,area,moment,support,axial,sag,favourableReaction,rollUp,hingeUp,serviceReaction};
}
function build(values={}) {
  const p={...defaults,...values},parts=[],metrics=[],issues=[],guides=[];
  const result={parts,metrics,issues,guides};
  const L=Math.hypot(p.span,p.offset);
  const error=text=>issues.push({level:'error',text});
  if (validateComponent) {
    issues.push(...validateComponent({op: 'build', kind: 'gangway', raw: p}));
  } else {
    for(const field of fields) {
      const v=p[field.key];
      if(field.type==='number' && !(Number.isFinite(v)&&v>=field.min&&v<=field.max))error('Controleer '+field.label+'.');
    }
    if(p.waterLow>p.waterHigh)error('De laagste waterstand ligt boven de hoogste.');
    if(p.waterNow<p.waterLow || p.waterNow>p.waterHigh)error('Kies voor de 3D-weergave een waterstand binnen het bereik.');
    if(Math.max(Math.abs(p.offset+p.waterLow),Math.abs(p.offset+p.waterHigh))>=L)error('De rol kan de ark niet bereiken binnen het opgegeven peilbereik.');
    if(2*p.sectionWall>=Math.min(p.sectionWidth,p.sectionDepth))error('De koker heeft geen vrije binnenmaat.');
    if(p.captureFactor>0 && p.captureFactor<1)error('Gebruik voor aangrijpen een projectfactor van ten minste 1 of laat deze open (0).');
    if(p.trackMin>=p.trackMax)error('Het begin van de rolbaan moet vóór het einde liggen.');
  }
  if(issues.length)return result;
  const {sin,cos}=pose(p,L,p.waterNow);
  const b=p.sectionWidth,h=p.sectionDepth,t=p.sectionWall;
  // Local z=0 is the support axis. Rotate every endpoint and section around the fixed quay pin.
  const at=(s,y,z)=>({x:cos*s-sin*z,y,z:sin*s+cos*z-150});
  const add=(id,label,kind,material,faces,meta={})=>parts.push({id,label,kind,material,faces,...meta});
  const beamCenter=h/2+65,deckTop=beamCenter+h/2+30;
  const planks=Math.ceil(L/130);
  for(let i=0;i<planks;i++){
    const a=L*i/planks+2,end=L*(i+1)/planks-2;
    add('deck'+i,'Dekdeel '+(i+1),'plate',p.deck,beam(at(a,p.width/2,deckTop-15),at(end,p.width/2,deckTop-15),p.width,30));
  }
  const bays=Math.ceil(L/1000);
  for(const [side,y] of [['L',b/2],['R',p.width-b/2]]){
    // A hollow box, with one continuous shell and the bore open at each end.
    const corners=(x,bb,hh)=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([sy,sz])=>at(x,y+sy*bb/2,beamCenter+sz*hh/2));
    const a=corners(0,b,h),z=corners(L,b,h),ai=corners(0,b-2*t,h-2*t),zi=corners(L,b-2*t,h-2*t),faces=[];
    for(let i=0;i<4;i++){const j=(i+1)%4;faces.push([a[i],a[j],z[j],z[i]],[ai[j],ai[i],zi[i],zi[j]],[a[j],a[i],ai[i],ai[j]],[z[i],z[j],zi[j],zi[i]]);}
    add(side+'beam','Kokerligger '+side,'member','galvanized',faces);
    for(const rail of [500,1000])add(side+'rail'+rail,'Reling '+side,'railing','galvanized',tube(at(0,y,deckTop+rail),at(L,y,deckTop+rail),20));
    for(let j=0;j<=bays;j++)add(side+'post'+j,'Staander '+side,'railing','galvanized',tube(at(j*L/bays,y,deckTop),at(j*L/bays,y,deckTop+1000),18));
    // Annular faces keep actual clearance around both pins. Rectangular cheek boundaries
    // are sampled along the same radial rays as the circular bore.
    function eye(key,title,x,yc,thickness,hole,outer,fixed=false) {
      const corners=[];
      for(let j=0;j<48;j++)corners.push(j*Math.PI/24);
      if(Array.isArray(outer)){
        for(const ex of [-outer[0],outer[0]])for(const ez of [-outer[1],outer[2]])
          corners.push((Math.atan2(ez,ex)+2*Math.PI)%(2*Math.PI));
      }
      const angles=corners.sort((a,b)=>a-b).filter((a,i,list)=>!i||a-list[i-1]>1e-8);
      const loops=[-1,1].map(s=>[false,true].map(inner=>angles.map(a=>{
        const c=Math.cos(a),v=Math.sin(a);
        const r=inner?hole:Array.isArray(outer)?Math.min(outer[0]/Math.abs(c),Math.abs((v>=0?outer[2]:outer[1])/v)):outer;
        return fixed?{x:x+c*r,y:yc+s*thickness/2,z:-150+v*r}:at(x+c*r,yc+s*thickness/2,v*r);
      })));
      const [[a,ai],[b,bi]]=loops,faces=[];
      for(let j=0;j<a.length;j++){
        const k=(j+1)%a.length;
        faces.push([a[j],b[j],b[k],a[k]],[ai[j],ai[k],bi[k],bi[j]],
          [a[j],a[k],ai[k],ai[j]],[b[k],b[j],bi[j],bi[k]]);
      }
      add(side+key,title+' '+side,'fastener','steel',faces);
    }
    const pinR=p.hingePinDiameter/2,eyeT=p.hingeEyeThickness,cheekT=p.hingeCheekThickness;
    const cheekY=eyeT/2+2+cheekT/2,pinLength=2*cheekY+cheekT+6;
    add(side+'Scharnier','Scharnierpen '+side,'fastener','steel',tube(at(0,y-pinLength/2,0),at(0,y+pinLength/2,0),pinR,48));
    eye('Oog','Scharnieroog',0,y,eyeT,pinR+.25,[pinR+16,pinR+16,65]);
    const seat=b+Math.max(0,p.rollerBearingSpan+8-b);
    add(side+'Rolplaat','Aansluitplaat rolwangen '+side,'plate','steel',beam(at(L-50,y,60),at(L,y,60),seat,10));
    for(const sign of [-1,1]) {
      eye('Wang'+sign,'Kadescharnierwang',0,y+sign*cheekY,cheekT,pinR+.25,[pinR+18,75,pinR+18],true);
      eye('Rolwang'+sign,'Lagerwang rol-as',L,y+sign*p.rollerBearingSpan/2,8,p.rollerAxleDiameter/2+.25,[p.rollerAxleDiameter/2+15,45,55]);
    }
    const wheelWidth=p.rollerBearingSpan-12, axleR=p.rollerAxleDiameter/2;
    eye('Looprol','Looprol',L,y,wheelWidth,axleR+.25,60);
    const axleLength=p.rollerBearingSpan+14;
    const extension=trackAxleExtension(p);
    add(side+'Rolas','Rol-as '+side,'fastener','steel',tube(at(L,y-axleLength/2-(side==='L'?extension:0),0),at(L,y+axleLength/2+(side==='R'?extension:0),0),axleR,48));
  }
  const critical=[...new Set([p.waterLow,p.waterHigh,Math.min(p.waterHigh,Math.max(p.waterLow,-p.offset))])];
  const states=critical.map(level=>({level,...pose(p,L,level)}));
  const steep=states.reduce((a,b)=>a.grade>=b.grade?a:b),flat=states.reduce((a,b)=>a.grade<=b.grade?a:b);
  const track=buildGangwayTrack(p,{add,at,L,states,steep,flat});
  const captured=p.trackMode==='captured';
  const forceHigh=p.waterHigh+(captured?p.keeperGap:0);
  const forceResult=gangwayForces ? gangwayForces({p,length:L,track:{movingMassKg:track.movingMassKg,movingMassHeightMm:track.movingMassHeightMm,
      fixedMassKg:track.fixedMassKg,axleLeverMm:track.axleLeverMm}}) :
    referenceForces(p,L,track,states,b,h,t,bays,beamCenter,deckTop,captured,forceHigh);
  const {local,moment,support,axial,sag,favourableReaction,rollUp,hingeUp}=forceResult;
  const {captureForce}=local;
  const checks=[],connections=[];
  if(captured && p.offset+forceHigh>=L)issues.push({level:'warning',text:'De vangstand is onbereikbaar. De getoonde krachten gelden alleen voor de bereikbare rijstanden.'});
  const beamIds=['Lbeam','Rbeam'];
  function row(id,label,phase,demand,capacity,unit,note,partIds=beamIds){
    const status=!Number.isFinite(capacity) || !Number.isFinite(demand)?'open':demand>capacity?'fail':'pass';
    checks.push({id,label,phase,demand,capacity,unit,note,partIds,status});
  }
  const envelope='Omhullende inclusief eventuele vrije vangslag. De rolas bereikt relatief tot het scharnier '+levelLabel(p.offset+p.waterLow)+' tot '+levelLabel(p.offset+forceHigh)+'.';
  row('slope','Helling over peilbereik','Geometrie',steep.grade,p.maxSlope,'%', 'Maatgevend peil '+levelLabel(steep.level)+'. Projectgrens.');
  row('bend','Buiging per ligger','UGT',moment,p.momentRd||null,'kNm',envelope);
  row('shear','Dwarskracht per ligger','UGT',support/1000,p.shearRd||null,'kN',envelope);
  row('axial','Normaalkracht per ligger','UGT',axial,p.axialRd||null,'kN',envelope);
  row('section-stress','Kokerdoorsnede · gecombineerde normaalspanning','UGT',local.normalStress,p.sectionFyd||null,'N/mm²','Bovengrens |M|/Wel + |N|/A voor effectieve elastische doorsnede. Lokale plaatknik en staafstabiliteit vragen onderbouwde weerstanden.');
  row('contact',captured?'Opwaartse steunreactie · vanglijn':'Vrij oplegcontact · mogelijke opwaartse reactie','Evenwicht',Math.max(0,-favourableReaction),captured?null:0,'N','Ondergrens verticale reactie per steun '+favourableReaction.toFixed(2)+' N. Alleen het gegarandeerde eigengewicht van de doorlopende koker is gunstig gerekend met factor 1,0. Punt op vrije zijrand en ongunstige koppels begrenzen de afname. Het teken betreft vrij contact zonder borging. Vergelijk bij ontlasting de afzonderlijke trektoetsen van scharnier en vangconstructie.');
  row('sag','Doorbuiging per ligger','BGT',sag,L/p.designLimit,'mm','Loodrecht op de ligger. Voor excentrische lastinleiding is de UGT-koppelomhullende ook in BGT aangehouden.');
  for(const [key,name,part,cap] of [['hinge','Scharnier inclusief bevestiging','Scharnier',p.hingeRd],['roller','Looprol inclusief as en loopvlak','Looprol',p.rollerRd]]){
    const ids=['L'+part,'R'+part];row(key,name,'UGT',support/1000,cap||null,'kN',envelope,ids);
    connections.push({id:key,label:name,partIds:ids,focusIds:ids,checkIds:[key],note:'Verticale reactie per zijde, inclusief alternatieve puntlast boven één ligger.'});
  }
  const pinIds=['LScharnier','RScharnier'];
  row('pin-shear','Penafschuiving in dubbele snede','UGT',local.pinShear,p.hingePinTau||null,'N/mm²','Twee symmetrische, volledig werkende afschuifvlakken per pen.',pinIds);
  row('eye-bearing','Vlakdruk middenoog','UGT',local.eyeBearing,p.hingeBearingStress||null,'N/mm²','Geprojecteerd contactoppervlak diameter × oogdikte. Toets netto doorsnede en uitscheuren afzonderlijk.',['LOog','ROog']);
  row('cheek-bearing','Vlakdruk scharnierwangen','UGT',local.cheekBearing,p.hingeBearingStress||null,'N/mm²','De twee gelijke lagerwangen dragen elk de helft van de penreactie.',['LWang-1','LWang1','RWang-1','RWang1']);
  row('axle-bend','Buiging rol-as tussen lagerwangen','UGT',local.axleBend,p.rollerAxleStress||null,'N/mm²','Vrij opgelegd op de wanghartlijnen. Centrale puntlast als bovengrens voor positieve buiging door het wiel.',['LRolas','RRolas']);
  // Simply supported round bar with a centred point force. Bounding the SLS eccentric component
  // with the factored envelope is intentionally conservative, also used in the main beam SLS.
  row('pin-bend','Buiging scharnierpen tussen lagerwangen','UGT',local.pinBend,p.hingePinStress||null,'N/mm²','Pen op de wanghartlijnen. Kracht van het middenoog als centrale puntlast.',pinIds);
  row('pin-sag','Elastische doorbuiging scharnierpen','BGT',local.pinSag,1000*p.pinSagLimit||null,'µm','Pen tussen hartlijnen van twee gelijke lagerwangen; middenoog als centrale puntlast.',pinIds);
  row('axle-sag','Elastische doorbuiging rol-as','BGT',local.axleSag,1000*p.axleSagLimit||null,'µm','Rol-as tussen lagerhartlijnen, centrale wiellast. Vergelijk met de projectspecifieke grens voor lageruitlijning.',['LRolas','RRolas']);
  checks.push(...track.checks);
  connections.push(...track.connections);
  metrics.push(...track.metrics);
  const baseNote='Omhullende per afzonderlijke zijde bij verwisselbare randlast. Toets op de ongunstigste positie langs de hele rolbaan.';
  for(const [side,label] of [['L','links'],['R','rechts']]){
    const rail=[side+'Rolbaan'], foot=[side+'Baanvoet'];
    const pin=[side+'Scharnier'], axle=[side+'Rolas'];
    const keeper=captured?[side+'Vanglip',side+'Baanwang']:rail;
    const tagged=(id,name,demand,capacity,unit,ids,note=baseNote)=>{
      row(id+'-'+side,name+' '+label,'UGT',demand,capacity,unit,note,ids);
      return id+'-'+side;
    };
    const contactRow=tagged('roller-uplift','Statische opwaartse reactie bij rol',rollUp,
      captured?p.keeperRd||null:0,'kN',keeper,baseNote+' Vrije rol zonder vanglip kan geen trek opnemen.');
    const ids=[
      contactRow,
      tagged('track-down','Druk onder wiel op rolbaan',support/1000,p.trackDownRd||null,'kN',rail),
      tagged('track-substrate','Neerwaartse last op ark',local.substrate,p.trackSubstrateRd||null,'kN',foot)
    ];
    if(captured){
      ids.push(tagged('capture-action','Rekenkracht bij aangrijpen vanglip',captureForce,
        p.captureFactor>0?p.keeperRd||null:null,'kN',keeper,
        'Statische opwaartse reactie maal projectfactor voor het aangrijpen. Bij ontbrekende factor is alleen de statische ondergrens getoond.'));
      ids.push(tagged('keeper-strip','Buigspanning uitkragende vanglip',local.stripStress,
        p.keeperFyd||null,'N/mm²',keeper,
        'Ingeklemde plaatstrip. Hele vanglast aan de vrije liprand. Effectieve breedte in rolrichting moet de plaatselijke krachtinleiding onder de as dekken. Controleer ook randposities.'));
      ids.push(tagged('track-anchor','Oplichten baanvoet en bevestiging',captureForce,p.trackAnchorRd||null,'kN',foot,
        'Weerstand voor het gehele detail bij de werkelijke excentrische vanglijn, inclusief hefboomwerking, ondergrond en maatgevende langspositie.'));
      ids.push(tagged('keeper-axle','Buiging uitkragende vangzijde rol-as',local.keeperAxle,
        p.rollerAxleStress||null,'N/mm²',axle,'Uitkragende pen. Moment aan buitenste lagerhartlijn bij de verste vanglijn.'));
      ids.push(tagged('keeper-bearing','Productweerstand uitkragende as en lagerwangen',captureForce,
        p.keeperAxleRd||null,'kN',axle,'Onderbouwde verticale productweerstand bij de getekende vanglijn, inclusief beide lagerwangen, asborging en aansluitplaat.'));
    }
    if (captured && rollUp>0 && !p.captureFactor) {
      for (const check of checks.filter(check=>ids.includes(check.id) && /^(roller-uplift|capture-action|keeper-|track-anchor)/.test(check.id))) {
        if(check.status==='pass')check.status='open';
        check.note+=' De statische vraag is een ondergrens tot de aangrijpfactor is vastgesteld.';
      }
    }
    const hingeId=tagged('hinge-uplift','Oplichten kadescharnier en ankers',hingeUp,p.hingeAnchorUpRd||null,'kN',pin);
    connections[0].checkIds.push(hingeId);
    connections.push({id:'baan-'+side,trackTravel:track.travel,label:'Rolbaan en borging '+label,partIds:parts.filter(part=>part.id.startsWith(side) && (part.supportFrame==='ark'||[side+'Looprol',side+'Rolas',side+'Rolwang-1',side+'Rolwang1'].includes(part.id))).map(part=>part.id),focusIds:[...rail,...keeper,...axle,side+'Looprol'],checkIds:[...ids,...track.checks.filter(check=>check.partIds.some(id=>id.startsWith(side))).map(check=>check.id)],note:baseNote});
  }
  connections[0].partIds.push('LOog','ROog','LWang-1','LWang1','RWang-1','RWang1');
  connections[0].checkIds.push('pin-shear','eye-bearing','cheek-bearing','pin-bend','pin-sag');
  connections[1].partIds.push('LRolas','RRolas','LRolwang-1','LRolwang1','RRolwang-1','RRolwang1');
  connections[1].checkIds.push('axle-bend','axle-sag');
  const trackDemand=Math.max(0,p.trackMin-steep.horizontal,flat.horizontal-p.trackMax);
  row('track','Rol buiten bruikbaar traject','Geometrie',trackDemand,0,'mm','Asposities '+levelLabel(steep.horizontal)+' tot '+levelLabel(flat.horizontal)+'.',['LLooprol','RLooprol']);
  if(captured){
    const contact=checks.find(c=>c.id==='contact');
    const captureRows=checks.filter(c=>/^(roller-uplift|track-anchor|keeper-axle|keeper-bearing|hinge-uplift|capture-action|keeper-strip)-[LR]$/.test(c.id));
    contact.status=!track.geometryOk || captureRows.some(c=>c.status==='fail')?'fail':
      favourableReaction>=0?'pass':captureRows.some(c=>c.status==='open')?'open':'pass';
    contact.note+=' Status volgt de geometrische dekking en afzonderlijke statische trektoetsen per oplegging.';
  }
  row('project','Samenwerking en steunpunten','Project',null,null,'','Verifieer interactie N/V/M en stabiliteit, rolcontact bij oplichten, horizontale krachten, arkbeweging, vermoeiing en anker-/oplegdetails voor het project.');
  const notes=['Getoetst waterstandsbereik '+levelLabel(p.waterLow)+' tot '+levelLabel(p.waterHigh)+' ten opzichte van het referentiepeil, rol-as op '+levelLabel(p.offset)+' bij dat peil.','Lineair elastische veldligger E = 210.000 N/mm² tussen vaste pen en horizontaal vrij rollende oplegging. De ark volgt de waterstand verticaal.','Statische verticale belasting. Vlaklast en puntlast zijn alternatieven. Bij een puntlast op de vrije dekrand vergroot het zijoverstek de grootste liggerlast. Het eigen gewicht omvat dek, kokers, relingen, staanders, pennen en rollen. Ontbrekende productweerstanden blijven open.'];
  notes.push('Opwaartse vlaklast is een afzonderlijk verticaal belastinggeval. Neem een projectspecifieke windbelasting op wanneer de situatie dat vereist. Krachtverdeling onderstelt een horizontaal stijve ark en voldoende dwarsverdeling van het dek. Vangweerstanden gelden inclusief de excentriciteit op de as en ondergrond.');
  if (favourableReaction < 0 && captured) notes.push('Bij ontlasting grijpt de vangconstructie na de ingestelde vrije slag aan. Bevestig vervorming, scheefstand tijdens overname van één zijde, dynamische aangrijping en zijdelingse arkbeweging met het projectdetail. Open productweerstanden geven geen vrijgave.');
  if (favourableReaction < 0 && !captured) notes.push('Positief rolcontact is niet aangetoond voor het hele bereik. De getoonde draagkracht- en doorbuigingstoetsen gelden zolang beide steunpunten contact houden.');
  result.structural={checks,connections,notes,status:checks.some(c=>c.status==='fail')?'fail':'open'};
  const metric=(label,value,unit)=>metrics.push({label,value,unit});
  metric('Helling getoonde stand',100*sin/cos,'%');
  metric('Vaste afstand scharnier–rol',L,'mm');
  metric('Roltraject over peilbereik',flat.horizontal-steep.horizontal,'mm');
  for(const s of states)metric('Helling bij waterstand '+levelLabel(s.level),s.grade,'%');
  return result;
}
export const gangway={id:'gangway',label:'Loopbrug woonark',fields,build};
