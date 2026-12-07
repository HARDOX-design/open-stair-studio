export let elevationPoints = null;
export let modelViews = null;
export let modelSchedule = null;

export function scheduleMembers(parts) {
  return parts.map(({id,name,kind,side,flightIndex,length,width,stockLength,stockWidth,thickness,volume,blankVolume,pocketCount})=>
    ({id,name,kind,side,flightIndex,length,width,stockLength,stockWidth,thickness,volume,blankVolume,pocketCount}));
}

export function registerModelAssemblyCore(views, schedule, elevation) {
  elevationPoints = elevation;
  modelSchedule = schedule;
  modelViews = (treads,landings,stringers,newels,width,project,turns) => {
    const boards=[...treads,...landings].map(({points,elevation,thickness})=>project?{points,elevation,thickness}:{points});
    const beams=[...newels,...stringers].map(({points,meshFaces,frame,length,width,thickness})=>
      project?{points,meshFaces,frame,length,width,thickness}:{points});
    const result=views({boards,tread_count:treads.length,beams,width:Number(width)||0,project,turns});
    for(const face of result.isoFaces) face.points=face.points.map(([x,y])=>`${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    return result;
  };
}
