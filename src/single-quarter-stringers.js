import {supplierLayout} from './supplier-model.js';
import {quarterStringerSections} from './single-quarter-sections.js';
import {floorCut, includeMovedNoses, interpolate, sawnWinderPlank} from './sawn-winder-plank.js';

// Each saw line runs along one wall of the L. Its end stations follow the
// live spindle or corner shoulder, and intermediate stations follow the
// leading edge of the actual tread where that tread meets the cheek.
function sectionKnots(profile,axis,inside,hand,treads,first,last,stock) {
  const across=axis==='x'?'y':'x';
  const knots=[[profile.upper[0][0],first]];
  if(stock!=null)knots.push([38,stock]); // end of the cantilever into the transverse rebate
  for(const [level,source] of profile.noses){
    const corners=treads[level-1].points.filter(p=>Math.abs((across==='y'?hand:1)*p[across]-inside)<.002);
    if(!corners.length)continue;
    const station=Math.min(...corners.map(p=>(axis==='y'?hand:1)*p[axis]));
    const prev=knots.at(-1);
    if(source>prev[0]+.001 && station>prev[1]+.001 && station<last-.001)knots.push([source,station]);
  }
  knots.push([profile.upper.at(-1)[0],last]);
  return knots;
}

function unclippedHead(line){
  const [previous,level,end]=line.slice(-3);
  // The reference was already cut at finished floor level. Recover the
  // inclined arris under this cut to support a plumb rather than level head.
  const dz=(level[1]-previous[1])/(level[0]-previous[0]);
  return [...line.slice(0,-1),[end[0],level[1]+dz*(end[0]-level[0])]];
}

function unclippedFoot(line){
  const [start,bearing,next]=line;
  const dz=(next[1]-bearing[1])/(next[0]-bearing[0]);
  return [[start[0],bearing[1]+(start[0]-bearing[0])*dz],...line.slice(1)];
}

function underside(stair,profile,station,z){
  const referenceTop=interpolate(profile.upper,station);
  return referenceTop*stair.floorHeight/3000+(stair.stringerUpstand??0)-
    (referenceTop-z)*stair.stringerDepth/280;
}

export function singleQuarterStringerIssue(stair){
  const source=quarterStringerSections[stair.singleQuarterModel];
  for(const [role,profile] of Object.entries(source)){
    if(role.endsWith('entry')){
      const [station,z]=unclippedFoot(profile.lower)[0];
      if(underside(stair,profile,station,z)>=-.001)
        return 'De wangvoet verliest zijn vlakke vloeroplegging. Vergroot de wanghoogte of verlaag de bovenlijn.';
    }else if(stair.stringerTopFinish==='floor-flush'){
      const [station,z]=profile.lower.at(-1);
      if(underside(stair,profile,station,z)>=stair.floorHeight-.001)
        return 'De vloersnede zaagt de kop van de bovenvlucht door. Vergroot de wanghoogte of verlaag de bovenlijn.';
    }
  }
  return null;
}

export function buildSingleQuarterStringers(stair,variant,treads,mapStation){
  const source=quarterStringerSections[variant];
  const hand=stair.turnDirection==='right'?-1:1;
  const stock=stair.stringerThickness, rebate=stair.winderCornerRebate??12;
  const width=stair.width, xWall=stair.outerLength-stock, post=mapStation.post;
  const boards=[
    {role:'outer-entry',name:'Buitenwang ondervlucht',side:-hand,number:1,axis:'x',inside:stock,
      start:mapStation('x',0),end:xWall,shoulder:xWall},
    {role:'outer-exit',name:'Buitenwang bovenvlucht',side:-hand,number:2,axis:'y',inside:xWall,
      start:stock-rebate,end:stair.outerDepth,matingEnd:'start'},
    {role:'inner-entry',name:'Binnenwang ondervlucht tot de hoekspil',side:hand,number:1,axis:'x',inside:width-stock,
      start:mapStation('x',0),end:post.xMin,matingEnd:'end'},
    {role:'inner-exit',name:'Binnenwang bovenvlucht vanaf de hoekspil',side:hand,number:2,axis:'y',inside:stair.outerLength-width+stock,
      start:post.yMax,end:stair.outerDepth,matingEnd:'start'}
  ];
  const heightFactor=stair.floorHeight/3000, raise=stair.stringerUpstand??0;
  return boards.map(board=>{
    const {role,axis,inside,start,end,shoulder,side}=board, profile=source[role];
    let upper,lower;
    if(supplierLayout){
      const section=supplierLayout({kind:'section',stair,role,profile,board,treads:treads.map(t=>t.points)});
      if(section.issue)throw new Error(section.issue);
      ({upper,lower}=section);
    }else{
      const knots=sectionKnots(profile,axis,inside,hand,treads,start,end,role==='outer-exit'?stock:null);
      const moveStation=x=>interpolate(knots,x);
      const uncut=axis==='y'?unclippedHead(profile.upper):profile.upper;
      const top=includeMovedNoses(uncut,knots).map(([x,z])=>[moveStation(x),z*heightFactor+raise]);
      upper=stair.stringerTopFinish==='floor-flush'?floorCut(top,stair.floorHeight,true):top;
      const under=axis==='x'?unclippedFoot(profile.lower):profile.lower;
      lower=floorCut(includeMovedNoses(under,knots).map(([x,z])=>[moveStation(x),underside(stair,profile,x,z)]),0,false);
    }
    const world=(s,z,w)=>axis==='x'?
      {x:s,y:hand*inside+side*w,z}:{x:inside-side*hand*w,y:hand*s,z};
    const beam=sawnWinderPlank(stair,board,upper,lower,world,shoulder,rebate);
    if(board.matingEnd){
      const sign=board.matingEnd==='start'?1:-1;
      beam.sawnProfile.fitFace={point:world(sign===1?start:end,0,0),
        inward:axis==='x'?{x:sign,y:0,z:0}:{x:0,y:sign*hand,z:0}};
    }
    return beam;
  });
}
