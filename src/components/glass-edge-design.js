import {glassCore} from './glass-plate-element.js';
import { v5 as uuidv5 } from 'uuid';

// Local glass strip directly above ONE side bearing. Dimensions are in mm,
// forces in N and loads in N/mm² after conversion from the project units.
const positive = n => Number.isFinite(n) && n > 0 ? n : NaN;
const input = (label,value,unit='') => ({label,value:Number.isNaN(value) ? null : value,unit});
const fmt = n => n.toLocaleString('nl-NL',{maximumFractionDigits:2});

export function glassEdgeEvidenceKey(p,group) {
  const family=group==='tread'?'glassEdgeTread':'glassEdgeArrival';
  // The report covers plate/contact response including movement of the
  // carriers. A changed design load or active support layout needs review.
  // Unused geometry, remote anchor capacities and other reports do not.
  const model=['height','risers','width','going','glassArrival','layers','ply','film','finish',
    'carrier','carrierDepth','glassCarrierEI','guard','designBasis','designG','designQ',
    'designP','designGammaG','designGammaQ','designLimit','glassFd','glassEdgeFd','glassEdgeStabilizingG',
    'glassResidualFd','glassResidualLimit','glassResidualBasis'];
  if(p.guard!=='none') model.push('railHeight');
  model.push(...(p.glassArrival==='floorPlate'?['glassEndDepth','glassFloorOverlap']:['landingDepth']));
  const values=model.map(key=>p[key]);
  const report=['Report','Rd','Movement','ResidualRd','ResidualMovement'].map(key=>p[family+key]);
  return uuidv5(JSON.stringify(['OpenStairStudio/laminated-glass-edge/1',group,
    p.glassPlateDepth || p.going-5,values,report]),uuidv5.URL);
}

// The root section is cut at the actual end of the elastomer. Its shear
// and moment follow from equilibrium of the projecting part, independently
// of any assumption of clamping the glass to the pad.
function stripResponse(permanent, distributed, point, arm, width, ply, plies) {
  if (glassCore) {
    const [stress,movement]=glassCore.glass_edge(permanent,distributed,point,arm,width,ply,plies);
    return {stress,movement};
  }
  const area=plies*width*ply, I=area*ply**2/12, W=area*ply/6;
  const E=70000, kGA=(5/6)*(E/3)*area;
  function response(q,P) {
    const M=q*arm**2/2+P*arm, V=q*arm+P;
    const sigma=M/W, shear=1.5*V/area;
    return {
      // Upper bound using maximum flexural stress and shear stress, even
      // though their individual maxima occur at different depths.
      stress:sigma/2+Math.hypot(sigma/2,shear),
      // Additional displacement relative to the root tangent, including
      // rectangular-section transverse shear. Root movement is added outside.
      movement:q*arm**4/(8*E*I)+P*arm**3/(3*E*I)+(q*arm**2/2+P*arm)/kGA
    };
  }
  const uniform=response((permanent+distributed)*width/1000,0);
  const concentrated=response(permanent*width/1000,point);
  return {stress:Math.max(uniform.stress,concentrated.stress),movement:Math.max(uniform.movement,concentrated.movement)};
}

export function glassEdgeChecks(r,p,t,carrierWidth,key,label,partIds) {
  const front=t.supportStart+2-t.x, rear=t.d-front-t.padLength;
  const arm=Math.max(front,rear);
  const G=positive(p.designG), q=positive(p.designQ), P=positive(p.designP)*1000;
  const width=p.glassEdgeStrip<=carrierWidth ? positive(p.glassEdgeStrip) : NaN;
  const fd=Math.min(positive(p.glassFd),positive(p.glassEdgeFd));
  const supportMovement=positive(p.glassEdgeBaseMovement);
  const minWidth=t.minWidth??p.width;
  const documented=Boolean(p.glassEdgeBasis?.trim());
  const inputs=[input('Vooroverstek tot glasband',front,'mm'),input('Achteroverstek tot glasband',rear,'mm'),
    input('Opleglengte glasband',t.padLength,'mm'),input('Breedte glasband',carrierWidth,'mm'),
    input('Maatgevende rand',rear>front?'Achterrand':'Neus'),input('Plaatdiepte',t.d,'mm'),
    input('Gk',G,'kN/m²'),input('qk',q,'kN/m²'),input('Qk',P/1000,'kN'),
    input('Factor permanente last UGT',p.designGammaG),input('Factor veranderlijke last UGT',p.designGammaQ),
    input('Randdetailrapport',p.glassEdgeBasis?.trim()||null)];
  const stripInputs=[...inputs,input('Ingevoerde effectieve strook',positive(p.glassEdgeStrip),'mm'),
    input('Laagdikte glas',p.ply,'mm'),input('E glas',70000,'MPa'),
    input('Bovengrens oplegverplaatsing aan rand',supportMovement,'mm')];
  const ids=[];
  const add=(suffix,title,phase,demand,capacity,unit,note,eligible,details,exclusive=false)=>{
    ids.push(r.check(key+'-'+suffix,label+' · '+title,phase,demand,capacity,unit,note,partIds,false,eligible,details,exclusive));
  };
  const reach='Vrije rand tot werkelijk rubbercontact: neus '+fmt(front)+' mm, achterrand '+fmt(rear)+' mm. ';
  const stripNote=reach+'Langsstrook direct boven één zijband. Volle Qk op de ongunstigste rand, of qk over het overstek, naast Gk. '+
    'Onderbouw de effectieve breedte voor de lastafdruk en de gekozen randbewerking (maximaal '+fmt(carrierWidth)+' mm). ';
  const state=(perm,qvar,point,n)=>stripResponse(perm,qvar,point,arm,width,p.ply,positive(n));
  const n=p.layers-1;
  const ultimate=state(p.designGammaG*G,p.designGammaQ*q,p.designGammaQ*P,n);
  const service=state(G,q,P,n);
  const intactInputs=[...stripInputs,input('Dragende glasbladen',n)];
  // MPa: edge strength is limited to the weakest declared design value.
  const stressNote='Slijtlaag buiten beschouwing. Glasbladen werken zonder folieschuifkoppeling. De hoofdtrekspanning omvat buiging en dwarskracht van de strook.';
  const movementNote='Elastische buiging en afschuiving ten opzichte van de raaklijn bij de bandrand, plus de opgegeven bovengrens voor zakking en rotatie omgerekend aan de belaste rand.';
  add('neusoplegging','lokale randspanning boven zijband','UGT',ultimate.stress,fd,'MPa',
    stripNote+stressNote,documented,intactInputs);
  add('rand-doorbuiging','verplaatsing rand boven zijband','BGT',service.movement+supportMovement,p.designLimit,'mm',
    stripNote+movementNote,documented,intactInputs);

  const remaining=n-1, residual=state(G,q,P,remaining);
  const afterBreak=remaining>0 && documented && Boolean(p.glassResidualBasis?.trim());
  const residualInputs=[...stripInputs,input('Overblijvende dragende glasbladen',remaining),
    input('Rapport resttoestand',p.glassResidualBasis?.trim()||null)];
  const restNote='Eén dragend blad is uitgevallen. Het restdetailrapport moet blijvende oplegging, gelijke lastenverdeling over de resterende bladen en de opgegeven verplaatsingsbijdrage dekken. ';
  add('rand-rest-buiging','lokale randspanning na glasbreuk','Resttoestand',residual.stress,
    Math.min(fd,positive(p.glassResidualFd)),'MPa',stripNote+restNote+stressNote,afterBreak,residualInputs);
  add('rand-rest-doorbuiging','randverplaatsing na glasbreuk','Resttoestand',
    residual.movement+supportMovement,p.glassResidualLimit,'mm',stripNote+restNote+movementNote,afterBreak,residualInputs);

  // Rigid-body equilibrium with compression-only supports. The edge of the
  // convex hull of the actual pads is the most favourable possible pivot.
  // Missing contact within that hull needs a plate/contact analysis.
  const stabilizing=p.glassEdgeStabilizingG<=G ? positive(p.glassEdgeStabilizingG) : NaN;
  for(const [name,title,lever,back,unstableWidth,stableWidth] of [
    ['neus','voorste bandrand',front,t.d-front,p.width,minWidth],
    ['achter','achterste bandrand',rear,t.d-rear,p.width,minWidth],
    ['zij','buitenste zijde glasband',22,minWidth-22,t.d,t.d]
  ]) {
    const destabilizing=p.designGammaG*G*unstableWidth*lever**2/(2e9)+p.designGammaQ*Math.max(
      q*unstableWidth*lever**2/(2e9),P*lever/1e6);
    const restoring=stabilizing*stableWidth*back**2/(2e9);
    const details=[...inputs,input('Vrije arm tot kantellijn',lever,'mm'),input('Lengte aan stabiele zijde',back,'mm'),
      input('Ongunstig belaste breedte',unstableWidth,'mm'),input('Blijvend dragende breedte',stableWidth,'mm'),
      input('Gunstige permanente rekenlast op glas',stabilizing,'kN/m²')];
    add('kantelen-'+name,'kantelevenwicht om '+title,'UGT',destabilizing,restoring,'kNm',
      'Momenten om de uiterste druklijn. Aan de overstekzijde staan ongunstige Gk en de grootste van vlaklast en vrije randpuntlast. '+
      'Het terugstellend moment komt uitsluitend uit de gunstige blijvende rekenlast op het glas achter de kantellijn. Trek uit de losse rubberband telt als nul. '+
      'De puntlast op de buitenhoek werkt tegelijk om een koprand en een zijrand. De drie evenwichtstoetsen gelden gezamenlijk.',
      documented,details);
  }
  const group=t.kind==='landing'?'arrival':'tread';
  const family=group==='arrival'?'glassEdgeArrival':'glassEdgeTread';
  const stamp=p[family+'Stamp'],report=p[family+'Report']?.trim();
  const active=Boolean(stamp && stamp===glassEdgeEvidenceKey(p,group) && report);
  const status=active?'Gekoppeld aan dit ontwerp':stamp?'Herbeoordelen voor dit ontwerp':'Nog niet gekoppeld';
  const proofInputs=[...inputs,input('Glasbladen totaal',p.layers),input('Laagdikte glas',p.ply,'mm'),
    input('Laagdikte folie',p.film,'mm'),input('Plaat-/contactrapport',report||null),input('Koppeling plaatbewijs',status)];
  const contactNote='Tussen de zijbanden ontbreekt een doorgaande steunlijn. Het rapport of de proef moet de hele beloopbare rand en vrije hoeken dekken, inclusief werkelijke contacten, wringing en eventuele oplichting. ';
  const loadNote='Vul de kleinste resterende verticale puntlastweerstand uit het rapport in, na toets van de voor dat lastgeval ongunstige permanente en veranderlijke vlaklastpatronen, inclusief onbelaste zones.';
  const displacementNote='Gebruik de grootste absolute verplaatsing van de hele belaste plaatrand in het rapport inclusief oplegvervorming. ';
  for(const broken of [false,true]) {
    const prefix=broken?'rand-rest-plaat':'rand-plaat';
    const eligible=active && Number.isFinite(G) && Number.isFinite(q) && Number.isFinite(P) &&
      (!broken || (remaining>0 && Boolean(p.glassResidualBasis?.trim())));
    const rd=positive(p[family+(broken?'ResidualRd':'Rd')]);
    const movement=positive(p[family+(broken?'ResidualMovement':'Movement')]);
    const reportInputs=[...proofInputs,input('Randpuntlastweerstand uit rapport',rd,'kN'),input('Randverplaatsing uit rapport',movement,'mm')];
    const limit=positive(broken?p.glassResidualLimit:p.designLimit);
    const clearance=t.floorClearance;
    const suffix=broken?' na glasbreuk':'';
    add(prefix+'werking','randmidden en vrije hoek'+suffix,broken?'Resttoestand':'UGT',
      (broken?1:p.designGammaQ)*P/1000,rd,'kN',status+'. '+contactNote+loadNote,eligible,reportInputs);
    add(prefix+'vervorming','randverplaatsing gehele plaat'+suffix,broken?'Resttoestand':'BGT',
      movement,limit,'mm',status+'. '+contactNote+displacementNote,eligible,reportInputs);
    if(clearance>0) {
      // The contact model assumes a free gap; contact at exactly the gap
      // closes it and therefore invalidates this support model.
      add(prefix+'-vloervrijloop','vrije ruimte boven vloersponning'+suffix,broken?'Resttoestand':'BGT',
        movement,clearance,'mm',status+'. Meet de vrije spleet en neem uitvoer- en maattoleranties mee. Het glas moet vrij blijven bij de maatgevende randverplaatsing.',
        eligible,reportInputs,true);
    }
  }
  return ids;
}
