import { box } from './solids.js';

const group = 'Rolbaan en opwaaibeveiliging';
const dimension = (key, label, value, min, max, visibleWhen) => ({
  key, label, unit:'mm', type:'number', step:1, default:value, min, max, group, visibleWhen
});
const captured = p => p.trackMode === 'captured';
export const trackFields = [
  {key:'trackMode',label:'Uitvoering rolbaan',type:'select',group,default:'captured',
    options:[['captured','Met vanglip boven verlengde rol-as'],['open','Open loopplaat zonder borging']]},
  dimension('trackWidth','Breedte loopplaat',140,40,400),
  dimension('trackPlate','Dikte loopplaat en voetplaat',10,4,50),
  dimension('trackEndReserve','Extra lengte voorbij onderdelen aan beide uiteinden',15,0,500),
  dimension('sideDrift','Benodigde dwarsverplaatsing naar beide zijden',5,0,100),
  dimension('keeperThickness','Dikte vanglip en opstaande wang',12,4,50,captured),
  dimension('keeperGap','Vrije opwaartse slag tot vanglip',4,0,50,captured),
  dimension('keeperOverlap','Nominale overlap vanglip met rol-as',25,1,160,captured),
  dimension('keeperMinOverlap','Vereiste resterende contactbreedte',10,1,100,captured),
  dimension('keeperSideGap','Nominale zijspeling tot wang en brugbeslag',12,1,150,captured)
];

function fitting(p) {
  const shaftTip = (p.rollerBearingSpan+14)/2;
  const outerEnvelope = Math.max(p.sectionWidth/2,shaftTip);
  const lipStart = outerEnvelope+p.keeperSideGap;
  const keeperTip = lipStart+p.keeperOverlap;
  return {shaftTip,lipStart,keeperTip,webFace:keeperTip+p.keeperSideGap};
}

export function trackAxleExtension(p) {
  return captured(p) ? fitting(p).keeperTip-fitting(p).shaftTip : 0;
}

let trackEnvelope;
export function registerGangwayTrack(core) { trackEnvelope=core; }

function referenceTrack(p,L,steep,flat,enabled,wheelR,axleR) {
  const lo=p.offset+p.waterLow, hi=p.offset+p.waterHigh+(enabled?p.keeperGap:0);
  const canCatch=Math.max(Math.abs(lo),Math.abs(hi))<L;
  const projection=z=>Math.sqrt((L-z)*(L+z));
  const minX=canCatch?Math.min(projection(lo),projection(hi)):null;
  const maxX=canCatch?projection(Math.min(hi,Math.max(lo,0))):null;
  const margin=(xmin,xmax,r)=>Math.min(xmin-p.trackMin,p.trackMax-xmax)-r;
  const wheelMargin=margin(steep.horizontal,flat.horizontal,wheelR);
  // Upper bound for the lowest point of the bearing cheek relative to the axis.
  // Larger width wheels or steep deck angles can make the cheek touch first.
  const toe=45, nose=axleR+15, criticalSin=nose/Math.hypot(nose,toe);
  const sMin=canCatch ? Math.abs(Math.min(hi,Math.max(lo,0)))/L : 0;
  const sMax=canCatch ? Math.max(Math.abs(lo),Math.abs(hi))/L : 1;
  const s=Math.max(sMin,Math.min(sMax,criticalSin));
  const cheekClear=wheelR-(toe*Math.sqrt(1-s*s)+nose*s);
  const positiveSin=canCatch ? Math.max(0,hi/L) : 1;
  const tilt=positiveSin/Math.sqrt(1-positiveSin*positiveSin);
  const frameClear=canCatch ? wheelR+55-Math.max(0,maxX-p.trackMin)*tilt : null;
  return {canCatch,minX,maxX,wheelMargin,captureMargin:canCatch?margin(minX,maxX,axleR):null,
    hardware:frameClear===null?null:Math.min(cheekClear,frameClear)};
}

export function buildGangwayTrack(p,{add,at,L,steep,flat}) {
  const checks=[],connections=[],metrics=[],rollerContactIds=[],keeperIds=[],anchorIds=[];
  function check(id,label,demand,capacity,unit,note,partIds) {
    checks.push({id,label,phase:'Geometrie',demand,capacity,unit,note,partIds,
      status:demand==null||capacity==null?'open':demand>capacity?'fail':'pass'});
  }
  const enabled=captured(p), fit=fitting(p), wheelR=60, axleR=p.rollerAxleDiameter/2;
  const trackTop=at(L,0,0).z-wheelR, plate=p.trackPlate;
  let fixedMassKg=0;
  for (const [side,y,sign] of [['L',p.sectionWidth/2,-1],['R',p.width-p.sectionWidth/2,1]]) {
    const rect=(id,label,kind,start,end,bottom,top)=>{
      const [y0,y1]=[y+sign*start,y+sign*end].sort((a,b)=>a-b);
      if(side==='L') fixedMassKg+=(p.trackMax-p.trackMin)*(y1-y0)*(top-bottom)*7850e-9;
      add(side+id,label+' '+side,kind,'galvanized',box(p.trackMin,y0,bottom,p.trackMax,y1,top),{supportFrame:'ark'});
      return side+id;
    };
    const half=p.trackWidth/2;
    const footOuter=enabled?Math.max(half,fit.webFace+p.keeperThickness):half;
    anchorIds.push(rect('Baanvoet','Voetplaat op arkdek','plate',-half,footOuter,trackTop-2*plate,trackTop-plate));
    rollerContactIds.push(rect('Rolbaan','Loopplaat','plate',-half,half,trackTop-plate,trackTop));
    if (enabled) {
      const underside=trackTop+wheelR+axleR+p.keeperGap;
      const webBottom=fit.webFace>=half?trackTop-plate:trackTop;
      // The web may straddle the edge of a wide track plate. A single level
      // footing carries its full width; eliminate the step under the web.
      if(fit.webFace<half && fit.webFace+p.keeperThickness>half)
        rect('Uitvulling','Uitvulstrip baanwang','plate',half,fit.webFace+p.keeperThickness,trackTop-plate,trackTop);
      keeperIds.push(rect('Baanwang','Opstaande baanwang','plate',fit.webFace,fit.webFace+p.keeperThickness,webBottom,underside));
      keeperIds.push(rect('Vanglip','Doorlopende vanglip','plate',fit.lipStart,fit.webFace+p.keeperThickness,underside,underside+p.keeperThickness));
    }
  }

  // At lift-off, z increases by up to the free gap. The shaft sweeps the same
  // circle about the quay hinge. Its horizontal reach is maximal at z=0.
  const motion=trackEnvelope ? trackEnvelope({p,length:L,steep:steep.horizontal,flat:flat.horizontal}) :
    referenceTrack(p,L,steep,flat,enabled,wheelR,axleR);
  const {canCatch,minX,maxX,wheelMargin,captureMargin,hardware}=motion;
  const travel={rollerMinX:steep.horizontal,rollerMaxX:flat.horizontal,captureMinX:minX,captureMaxX:maxX};
  check('track-ends','Eindreserve loopplaat voorbij volledige wielomtrek',p.trackEndReserve,wheelMargin,'mm',
    'Het hele wiel blijft boven de fysieke plaat tussen begin en einde, inclusief de gevraagde eindreserve.',rollerContactIds);
  check('track-tread','Zijdelingse reserve voor volledige wielbreedte',p.sideDrift,(p.trackWidth-(p.rollerBearingSpan-12))/2,'mm',
    'Getoetst aan beide randen van de loopplaat.',rollerContactIds);
  if(enabled){
    check('capture-reach','Verticale vangstand bereikbaar',canCatch?0:1,0,'–','Het rolaseinde moet vóór de verticale brugstand tegen de vanglip aankomen.',keeperIds);
    check('capture-ends','Eindreserve vanglip tijdens vrije opwaartse slag',p.trackEndReserve,
      captureMargin,'mm','Volledige pendiameter over het peilbereik en de vrije opwaartse slag.',keeperIds);
    check('capture-width','Resterende overlap bij zijdelingse verplaatsing',p.keeperMinOverlap,p.keeperOverlap-p.sideDrift,'mm',
      'Nominale asoverlap minus de volledige dwarsverplaatsing naar binnen.',keeperIds);
    check('capture-side','Vrijloop naast baanwang en binnenrand vanglip',p.sideDrift,p.keeperSideGap,'mm',
      'De wand ligt buiten de as. De rand van de lip ligt buiten alle andere bewegende onderdelen.',keeperIds);
  }
  check('track-hardware','Vrijloop bewegend beslag boven de loopplaat',0,hardware,'mm',
    'Ondergrens voor rolwangen, aansluitplaat en ligger bij alle waterstanden.',rollerContactIds);
  const shoreKeepout=Math.max(p.hingePinDiameter/2+18,75);
  check('track-shore','Afstand fysieke rolbaan tot kadebeslag',shoreKeepout,p.trackMin,'mm',
    'Conservatieve scheiding in de lengterichting tussen het beweeglijke arkbeslag en de scharnierophanging.',anchorIds);
  const geometryOk=checks.every(c=>c.status==='pass');
  metrics.push({label:'Minimale rol-aspositie vanaf kadescharnier',value:steep.horizontal,unit:'mm'},
    {label:'Maximale rol-aspositie vanaf kadescharnier',value:flat.horizontal,unit:'mm'});
  if(enabled&&canCatch)metrics.push({label:'Kleinste horizontale aspositie inclusief vrije slag',value:minX,unit:'mm'},
    {label:'Grootste horizontale aspositie inclusief vrije slag',value:maxX,unit:'mm'});
  return {geometryOk,checks,connections,metrics,travel,fixedMassKg,rollerContactIds,keeperIds,anchorIds,
    axleLeverMm:enabled?fit.keeperTip-p.rollerBearingSpan/2:0,
    movingMassKg:Math.PI*axleR**2*trackAxleExtension(p)*7850e-9,movingMassHeightMm:axleR};
}
