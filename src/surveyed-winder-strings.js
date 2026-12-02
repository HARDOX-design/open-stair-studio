import {floorCut, includeMovedNoses, interpolate, sawnWinderPlank} from './sawn-winder-plank.js';
import {openStringerSections} from './open-stringer-sections.js';

// Measured stations of the tread noses on each receiving cheek. The saw
// lines travel with these stations when going, projection or division change.
const referenceNoses={
  entry:[[1,20],[2,334.671],[3,729.893]],
  outer:[[4,330.079],[5,702.698],[6,998.898],[7,1218.898],[8,1438.898],
    [9,1658.898],[10,1878.898],[11,2098.898],[12,2398.645],[13,2758.378]],
  exit:[[15,378.274],[14,782.243]],
  inner:[[7,1218.898],[8,1438.898],[9,1658.898],[10,1878.898],[11,2098.898]]
};
export function surveyedStringsAvailable(s) {
  return s.type==='two_quarter_winder' && s.twoQuarterLayout==='dimensioned' &&
    s.riserBoards==='none' && s.lowerNewelEnabled && s.upperNewelEnabled &&
    s.firstQuarterAngles?.length===5 && s.secondQuarterAngles?.length===5 &&
    s.middleSteps===5 && s.risers===16;
}
export function surveyedWinderStrings(stair,cuts) {
  const hand=stair.turnDirection==='right'?-1:1,stock=stair.stringerThickness;
  const {minX,posts}=cuts.route, low=posts.find(p=>p.corner==='lower'), high=posts.find(p=>p.corner==='upper');
  const outerX=minX+stair.outerDepth-stock,endY=stair.outerLength-stock;
  const rebate=stair.winderCornerRebate??12;
  const map=(x,y,z)=>({x,y:y*hand,z});
  const config={
    entry:{edge:[minX,outerX],world:(s,z,w)=>map(s,stock-w,z)},
    outer:{edge:[stock-rebate,endY+rebate],world:(s,z,w)=>map(outerX+w,s,z)},
    exit:{edge:[high.xMin,outerX],world:(s,z,w)=>map(s,endY+w,z)},
    inner:{edge:[low.yMax,high.yMin],world:(s,z,w)=>map(low.innerX-w,s,z)}
  };
  return ['entry','outer','exit','inner'].map((role,i)=>{
    const {edge,world}=config[role],profile=openStringerSections[role];
    const longitudinal=role==='inner'||role==='outer', side=role==='inner'?0:1;
    const knots=[[profile.upper[0][0],edge[0]]];
    if(role==='outer')knots.push([38,stock]);
    for(const [level,source] of referenceNoses[role]){
      const hit=cuts.noses[level-1].hits[side].point, station=longitudinal?hit.y:hit.x;
      const expected=world(station,0,0);
      if(Math.abs(hit.x-expected.x)+Math.abs(hand*hit.y-expected.y)<.002 &&
          station>knots.at(-1)[1]+.001 && station<edge[1]-.001) knots.push([source,station]);
    }
    if(role==='outer')knots.push([3102,endY]);
    knots.push([profile.upper.at(-1)[0],edge[1]]);
    const h=stair.floorHeight/2900,raise=stair.stringerUpstand||0;
    let uncutUpper=profile.upper;
    if(role==='exit'){
      const [[end],[bearing,z0],[next,z1]]=profile.upper;
      // The scanned part already has a floor cut. Extend the incoming facet
      // to the end plane to recover the inclined top for a plumb termination.
      uncutUpper=[[end,z0+(end-bearing)*(z1-z0)/(next-bearing)],...profile.upper.slice(1)];
    }
    const top=includeMovedNoses(uncutUpper,knots).map(([s,z])=>[interpolate(knots,s),z*h+raise]);
    const upper=stair.stringerTopFinish==='floor-flush'?floorCut(top,stair.floorHeight,true):top;
    const lower=floorCut(includeMovedNoses(profile.lower,knots).map(([s,z])=>{
      const top=interpolate(profile.upper,s);
      const height=z===0?0:top*h+raise-(top-z)*stair.stringerDepth/280;
      return [interpolate(knots,s),height];
    }),0,false);
    const names={entry:'Buitenwang onderkwart',outer:'Buitenwang langs de tussenloop',
      exit:'Buitenwang bovenkwart',inner:'Binnenwang tussen de spillen'};
    return sawnWinderPlank(stair,{role,name:names[role],side:(role==='inner'?1:-1)*hand,
      number:role==='inner'?1:i+1,reverse:role==='exit'},upper,lower,world,longitudinal?null:outerX,rebate);
  });
}
