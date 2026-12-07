let calculate;
export function registerLandingResistanceCore(fn) { calculate = fn; }

// Preliminary equal-share demand for the four landing-frame joints. This is
// not a Eurocode timber joint design or a host-anchor verification.
export function checkLandingJoints(model,geometry) {
  const landing=geometry.landings?.[0];
  const joints=geometry.landingJoints??[];
  const fasteners=geometry.landingFasteners??[];
  if(!landing||!joints.length)return {status:'not-applicable',reasons:[],fasteners:0};
  const reasons=[];
  const areaM2=(landing.area??landing.length*landing.width)/1e6;
  const areaLoad=model.engineering?.loadArea;
  const pointLoad=model.engineering?.loadPoint;
  const permanentLoad=model.engineering?.deadArea;
  const gammaG=model.engineering?.gammaG;
  const gammaQ=model.engineering?.gammaQ;
  if(!(areaLoad>0&&Number.isFinite(areaLoad)&&pointLoad>0&&Number.isFinite(pointLoad)))
    reasons.push('Vul een positieve, eindige vlaklast en puntlast in het Engineeringdossier in.');
  if(!(permanentLoad>=0&&Number.isFinite(permanentLoad)))reasons.push('Leg de permanente belasting inclusief eigen gewicht van het bordes vast.');
  if(!(gammaG>=1&&gammaQ>=1&&Number.isFinite(gammaG)&&Number.isFinite(gammaQ)))
    reasons.push('Leg de UGT-factoren voor permanente en veranderlijke belasting vast.');
  if(!fasteners.length)reasons.push('Er zijn geen schroeven met geldige boorpunten op de stuiknaden.');
  const screwsPerJoint=joints.map(joint=>fasteners.filter(screw=>screw.jointId===joint.id).length);
  if(screwsPerJoint.some(count=>count===0))reasons.push('Ten minste één stuiknaad heeft geen schroeven; controleer de boorpunten per naad.');
  const declaredRd=Number(model.stair.landingScrewShearRd);
  if(!(declaredRd>0&&Number.isFinite(declaredRd)))reasons.push('Leg de eindige ontwerpwaarde van de schuifweerstand per schroef vast voor dit product en deze houtverbinding.');
  const elasticModulus=Number(model.stair.landingTimberE);
  const bendingRd=Number(model.stair.landingTimberFmRd);
  const deflectionRatio=Number(model.stair.landingDeflectionRatio);
  if(!(elasticModulus>0&&bendingRd>0&&Number.isFinite(elasticModulus)&&Number.isFinite(bendingRd)))
    reasons.push('Leg eindige E-modulus en ontwerpbuigsterkte van de randliggers vast.');
  if(!(deflectionRatio>0&&Number.isFinite(deflectionRatio)))reasons.push('Leg een positieve doorbuigingsgrens L/n vast.');
  const validLoads=Number.isFinite(areaM2)&&areaM2>0&&[areaLoad,pointLoad,permanentLoad].every(Number.isFinite)
    &&areaLoad>0&&pointLoad>0&&permanentLoad>=0;
  if(!Number.isFinite(areaM2)||areaM2<=0)reasons.push('De bordesoppervlakte moet positief en eindig zijn.');
  const members=(geometry.landingFrame??[]).map(({id,length,width,thickness})=>({id,length,width,thickness}));
  for (const member of members) {
    if(![member.length,member.width,member.thickness].every(v=>Number.isFinite(v)&&v>0))
      reasons.push(`Randligger ${member.id} heeft geen geldige doorsnede of overspanning.`);
  }
  const input={members,screwsPerJoint,areaM2,areaLoad,pointLoad,permanentLoad,gammaG,gammaQ,declaredRd,elasticModulus,bendingRd,deflectionRatio};
  const {over,...results}=calculate ? calculate(input) : reference(input,validLoads);
  return {status:over?'over':reasons.length?'open':'within-input',
    reasons,areaM2,...results,declaredRd,fasteners:fasteners.length,screwsPerJoint,elasticModulus,bendingRd,deflectionRatio,
    scope:'G + vlaklast en G + puntlast zijn afzonderlijke gevallen; de grootste belasting per toets is maatgevend. De voorlopige verdeling gebruikt vier eenvoudig opgelegde randliggers en een gelijk aandeel per schroef. De elastische doorbuiging gebruikt karakteristieke lasten. Plaatafdracht, excentriciteit, trek, uittrekken, verbindingstijfheid, randafstanden volgens productgoedkeuring en gebouwankers zijn niet getoetst.'};
}

function reference({members,screwsPerJoint,areaM2,areaLoad,pointLoad,permanentLoad,gammaG,gammaQ,declaredRd,elasticModulus,bendingRd,deflectionRatio},validLoads) {
  const characteristicCases=validLoads?{
    area:(permanentLoad+areaLoad)*areaM2,
    point:permanentLoad*areaM2+pointLoad
  }:null;
  const designCases=characteristicCases&&[gammaG,gammaQ].every(Number.isFinite)&&gammaG>=1&&gammaQ>=1?{
    area:(gammaG*permanentLoad+gammaQ*areaLoad)*areaM2,
    point:gammaG*permanentLoad*areaM2+gammaQ*pointLoad
  }:null;
  const totalLoad=characteristicCases?Math.max(...Object.values(characteristicCases)):null;
  const designLoad=designCases?Math.max(...Object.values(designCases)):null;
  const governingCase=designCases?(designCases.point>designCases.area?'puntlast':'vlaklast'):null;
  const jointDemand=designLoad===null?null:designLoad/screwsPerJoint.length;
  const screwDemand=jointDemand===null||screwsPerJoint.some(count=>count===0)?null:
    jointDemand/Math.min(...screwsPerJoint);
  const utilization=screwDemand===null||!(declaredRd>0&&Number.isFinite(declaredRd))?null:screwDemand/declaredRd;
  const memberChecks=members.map(member=>{
    const span=member.length;
    const qG=validLoads?permanentLoad*areaM2*1000/(4*span):null;
    const qQ=validLoads?areaLoad*areaM2*1000/(4*span):null;
    const p=validLoads?pointLoad*1000/4:null;
    const q=qG==null?null:qG+qQ;
    const moment=designCases==null?null:Math.max(
      (gammaG*qG+gammaQ*qQ)*span**2/8,
      gammaG*qG*span**2/8+gammaQ*p*span/4);
    const sectionModulus=member.width*member.thickness**2/6;
    const inertia=member.width*member.thickness**3/12;
    const bendingStress=moment==null||!(sectionModulus>0)?null:moment/sectionModulus;
    const deflection=q==null||p==null||!(elasticModulus>0&&Number.isFinite(elasticModulus))||!(inertia>0)?null:Math.max(
      5*q*span**4/(384*elasticModulus*inertia),
      5*qG*span**4/(384*elasticModulus*inertia)+p*span**3/(48*elasticModulus*inertia));
    const deflectionLimit=deflectionRatio>0&&Number.isFinite(deflectionRatio)?span/deflectionRatio:null;
    return {id:member.id,span,q,p,moment,bendingStress,deflection,deflectionLimit,
      bendingUtilization:bendingStress==null||!(bendingRd>0&&Number.isFinite(bendingRd))?null:bendingStress/bendingRd,
      deflectionUtilization:deflection==null||!(deflectionLimit>0)?null:deflection/deflectionLimit};
  });
  const over=utilization>1||memberChecks.some(member=>member.bendingUtilization>1||member.deflectionUtilization>1);
  return {over,memberChecks,totalLoad,designLoad,governingCase,characteristicCases,designCases,jointDemand,screwDemand,utilization};
}
