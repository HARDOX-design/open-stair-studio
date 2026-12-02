export const singleQuarterDefaults = {
  singleQuarterModel:'automatic', singleQuarterOffsets:[], singleQuarterRotations:[], aaHousingDepth:12
};

export const isSurveyedQuarter = stair => stair.type==='quarter_winder' &&
  ['upper','lower'].includes(stair.singleQuarterModel);

const common = {
  type:'quarter_winder',width:966,floorHeight:3000,risers:16,going:220,nosing:0,wel:45,
  treadThickness:38,riserThickness:13,stringerThickness:38,stringerDepth:280,stringerUpstand:0,
  stringerTopFinish:'floor-flush',stringerFootExtension:0,winderCornerRebate:12,
  stringerLeft:'housed',stringerRight:'housed',riserBoards:'closed',riserJoint:'rear-butt',
  riserPosition:'auto',railSide:'none',wellatType:'none',noseProfile:'square',floorNosing:true,
  outerShape:'square',winderCurveSide:'none',landingCurveSide:'none',winderStringerProfile:'automatic',
  singleQuarterOffsets:Array(16).fill(0),singleQuarterRotations:Array(16).fill(0),
  lowerNewelEnabled:false,upperNewelEnabled:false
};
export const devriesSingleQuarterSettings = {
  upper:{...common,singleQuarterModel:'upper',outerLength:2171.102,outerDepth:2080,entrySteps:5,windersPerQuarter:5,
    upperNewelEnabled:true,upperNewelWidth:66,upperNewelDepth:114,upperNewelOffsetAlong:0,upperNewelOffsetAcross:0,
    upperNewelBase:0,upperNewelTop:3000,upperNewelHousing:0,upperNewelClearance:0},
  lower:{...common,singleQuarterModel:'lower',outerLength:2071.242,outerDepth:2180,entrySteps:4,windersPerQuarter:6,
    lowerNewelEnabled:true,lowerNewelWidth:114,lowerNewelDepth:66,lowerNewelOffsetAlong:0,lowerNewelOffsetAcross:0,
    lowerNewelBase:0,lowerNewelTop:3087.322,lowerNewelHousing:0,lowerNewelClearance:0}
};

// Ends of the visible riser faces in registered XY millimetres, before mirroring.
// Measured from both original IFCs by scripts/measure-single-quarters.py.
const firstFive=Array.from({length:5},(_,i)=>[65+220*i,928,65+220*i,38]);
const exit=(x,y)=>Array.from({length:5},(_,i)=>[x,y+220*i,x-890,y+220*i]);
export const quarterFaceStations={
  upper:[...firstFive,[1165,914,1165,38],[1201.753,914,1469.034,38],
    [1839.340,38,1230.161,914],[2133.102,247.922,1257.102,937.156],
    [2133.102,648.457,1257.102,952.689],[2133.102,967.010,1257.102,966.976],...exit(2133.102,1187)],
  lower:[...firstFive,[1144.226,914,1173.902,38],[1496.233,38,1157.242,936.537],
    [1919.481,38,1157.242,954.694],[2033.242,427.291,1157.242,979.334],
    [2033.242,778.674,1157.242,1002.694],[2033.242,1066.563,1143.242,1068.047],...exit(2033.242,1287)]
};
