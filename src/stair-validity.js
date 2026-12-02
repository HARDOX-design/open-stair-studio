import { isWinder, winderIssues } from './winder.js';
import { effectiveWel, legacyFrontLip, usesRiserGrooves, riserPlaneOffset, wellatBackCut } from './timber-riser.js';

export function treadClearanceIssue(stair, d, system='timber') {
  const rise=Math.min(...d.flightRises);
  const free=rise-stair.treadThickness;
  const mm=n=>n.toLocaleString('nl-NL',{maximumFractionDigits:3})+' mm';
  if (!(Number.isFinite(free) && rise>0)) return null;
  if (system==='timber' && stair.riserBoards==='closed' && free<=0) {
    return { title:'Geen ruimte voor gesloten stootborden',
      detail:`De kleinste optrede is ${mm(rise)} en de trede is ${mm(stair.treadThickness)} dik. De vrije stootbordhoogte is ${mm(free)}. Verlaag de trededikte of vergroot de optrede.` };
  }
  return null;
}

export function geometryErrors(stair, d, system='timber') {
  const findings = [];
  const add = (title, detail) => findings.push({ level: 'error', title, detail, reference: 'Geometrische invoer' });
  const clearance=treadClearanceIssue(stair,d,system);
  if(clearance) add(clearance.title,clearance.detail);
  const minRise=Math.min(...d.flightRises);
  const availableWel=stair.wel!=null || (usesRiserGrooves(stair) && stair.riserPosition!=='manual')
    ? effectiveWel(stair) : stair.nosing-stair.riserThickness;
  if(stair.wel!=null && !(Number.isFinite(stair.wel) && stair.wel>=0 && stair.wel<=100))
    add('Ongeldige wel','Kies een wel tussen 0 en 100 mm.');
  if(system==='timber' && stair.riserBoards==='closed' && stair.wellatType==='chamfered' &&
    (stair.wellatWidth>availableWel || stair.wellatHeight>minRise-stair.treadThickness))
    add('Wellat past niet onder de trede','Controleer de breedte van de wel en de vrije hoogte tussen de treden.');
  if(system==='timber' && stair.riserBoards==='closed' && stair.wellatType==='chamfered' &&
    wellatBackCut(stair,minRise-stair.treadThickness)>stair.wellatWidth-Math.min(3,stair.wellatWidth/2,stair.wellatHeight/2)+1e-7)
    add('Wellat past niet tegen het schuine stootbord','De schuine achterzijde raakt de vellingkant. Kies een bredere of lagere wellat, of verminder de helling van het stootbord.');
  if(system==='timber' && ['round','bevel'].includes(stair.noseProfile) && !(stair.noseSize>0 && stair.noseSize<stair.treadThickness))
    add('Neusprofiel past niet in de trede','Kies een profielmaat tussen nul en de trededikte zodat er een rechte voorzijde onder het profiel blijft.');
  if (![stair.floorHeight, stair.width, stair.going, stair.risers].every(value => Number.isFinite(Number(value)) && Number(value) > 0)) {
    add('Ongeldige of ontbrekende maat', 'Hoogte, breedte, aantrede en aantal optredes moeten geldige positieve getallen zijn.');
  }
  if (!Number.isInteger(Number(stair.risers)) || Number(stair.risers) < d.flightCount * 2) {
    add('Te weinig optredes voor deze trapfamilie', `Deze trap heeft minimaal ${d.flightCount * 2} optredes nodig om alle vluchten op te bouwen.`);
  }
  if (Number(stair.width) <= 2 * Number(stair.stringerThickness)) {
    add('Geen ruimte voor de treden', 'De buitenwerkse breedte moet groter zijn dan de som van beide trapboomdiktes.');
  }
  if(system==='timber'&&stair.riserBoards==='closed'&&stair.riserPosition==='manual'&&!isWinder(stair.type)){
    const height=minRise-Number(stair.treadThickness),top=Number(stair.riserTopInset),bottom=-Number(stair.riserBottomInset);
    const horizontalThickness=height>0?Number(stair.riserThickness)*Math.hypot(1,(top-bottom)/height):Infinity;
    const bottomSetback=Number(stair.riserBottomInset)+(stair.wel!=null?top:0);
    if(bottomSetback<horizontalThickness)
      add('Stootbord steekt voorbij ondertrede','De onderaansluiting moet minstens de stootborddikte binnen de achterrand van de ondertrede liggen.');
    if((stair.wel!=null?0:top)+horizontalThickness>Number(stair.going))
      add('Stootbord past niet onder boventrede','Verklein de bovenaansluiting of vergroot de trede zodat het stootbord onder de trede past.');
    if(bottomSetback>Number(stair.going)+riserPlaneOffset(stair))
      add('Stootbord mist ondertrede','De onderaansluiting ligt vóór de onderste trede. Verklein de ondermaat of vergroot de trede.');
  }
  if((stair.stringerLeft==='cut'||stair.stringerRight==='cut') &&
    Number(stair.stringerThickness)+Number(stair.stringerOverhang)<10)
    add('Trede mist keepboom','De trederand ligt te ver binnen de boom: er blijft minder dan 10 mm oplegvlak op de keep over.');
  if(isWinder(stair.type)&&(stair.stringerLeft==='cut'||stair.stringerRight==='cut'))
    add('Keepboom bij verdreven treden','De keepverdeling van een verdreven trede vraagt een afzonderlijke raildoorsnede. Kies voor deze trap twee ingekroosde segmentbomen.');
  if (d.flightCount > 1 && Number(stair.landingLength) < Number(stair.width)) {
    add('Bordeslengte te klein voor deze trapfamilie', 'Voor dit model moet de bordeslengte minstens gelijk zijn aan de buitenwerkse trapbreedte.');
  }
  if (system==='timber' && stair.type==='quarter_turn' && stair.quarterDepartureOffset &&
      d.landingTravel - (Number(stair.nosing)||0) - legacyFrontLip(stair) <= stair.width/2) {
    add('Bovenste vlucht kruist de inkomende looplijn','De eerste neus van de bovenste vlucht moet voorbij de hartlijn van de onderste vlucht liggen. Vergroot de bordeslengte of de verspringing.');
  }
  if (system==='timber' && stair.type==='half_turn' && stair.returnFlightOffset &&
      Number(stair.returnFlightOffset)+(Number(stair.nosing)||0)+legacyFrontLip(stair)>=Number(stair.landingLength)) {
    add('Retourvlucht mist het bordes','De eerste tredeneus van de retourvlucht moet vóór de achterrand van het bordes liggen. Verklein de verspringing of vergroot de bordeslengte.');
  }
  if (system==='timber' && stair.riserBoards==='closed' && d.flightCount>1 && Number(stair.landingThickness)>=d.flightRises[0])
    add('Geen ruimte voor stootbord onder bordes','De bordesdikte moet kleiner zijn dan de optrede zodat het stootbord op de onderzijde van het bordes kan aansluiten.');
  if (d.flightCount>1 && stair.landingElevationMm!=null && (!Number.isFinite(stair.landingElevationMm) || stair.landingElevationMm<0 || stair.landingElevationMm>=stair.floorHeight))
    add('Ongeldige bordeshoogte','Het vrije bordespeil moet tussen de ondervloer en de verdiepingsvloer liggen.');
  if(d.flightCount>1 && stair.landingRiser && (stair.landingRiser<2 || stair.landingRiser>stair.risers-2)){
    add('Bordespeil buiten vluchtbereik','Kies minstens twee optredes onder en boven het bordes.');
  }
  if(d.flightCount>1 && stair.landingFrame==='perimeter' &&
    2*Number(stair.landingFrameWidth)>=Math.min(Number(stair.width),Number(stair.landingLength))){
    add('Bordesraam past niet','Kies een smallere randligger of vergroot het bordes.');
  }
  if(d.flightCount>1&&stair.landingFrame==='perimeter'&&stair.landingScrewsPerJoint>0&&
    (!(stair.landingScrewLength>stair.landingFrameWidth+2*stair.landingScrewDiameter) ||
      !(stair.landingScrewLength<stair.width-stair.landingFrameWidth) ||
      stair.landingFrameDepth-50<(stair.landingScrewsPerJoint-1)*3*stair.landingScrewDiameter)){
    add('Bordesschroeven passen niet','Controleer schroeflengte, indringing, onderlinge afstand en randafstand van de randliggers.');
  }
  if (isWinder(stair.type)) {
    for (const message of winderIssues(stair)) add('Verdrijving aanpassen', message);
  }
  return findings;
}
