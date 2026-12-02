import plans from './aa-quarter-plans.json' with {type:'json'};
import stock from './aa-quarter-stock.json' with {type:'json'};

export const aaQuarterPlans=Object.fromEntries(plans.map(plan=>[plan.code,{...plan,...stock[plan.code]}]));
export const aaQuarterCodes=Object.keys(aaQuarterPlans);
export const isAaQuarter=stair=>stair?.type==='quarter_winder' && Object.hasOwn(aaQuarterPlans,stair.singleQuarterModel);
export const aaQuarterSettings=Object.fromEntries(Object.values(aaQuarterPlans).map(p=>[p.code,{
  type:'quarter_winder',singleQuarterModel:p.code,outerLength:p.size[0],outerDepth:p.size[1],
  width:Math.round(p.beams['Boom 1 Links'][4]),floorHeight:2960,risers:16,going:220,wel:40,nosing:0,
  aaHousingDepth:12,treadThickness:38,stringerThickness:38,riserThickness:13,
  stringerDepth:280,stringerUpstand:0,stringerFootExtension:0,stringerTopFinish:'floor-flush',
  stringerLeft:'housed',stringerRight:'housed',riserBoards:'none',riserJoint:'butt',riserPosition:'auto',
  floorNosing:true,noseProfile:'square',wellatType:'none',railSide:'none',outerShape:'square',
  landingCurveSide:'none',winderCurveSide:'none',winderStringerProfile:'automatic',winderCornerRebate:12,
  entrySteps:p.diagonal[0]-1,windersPerQuarter:p.diagonal.length,lowerNewelEnabled:false,upperNewelEnabled:false,
  singleQuarterOffsets:Array(16).fill(0),singleQuarterRotations:Array(16).fill(0)
}]));
