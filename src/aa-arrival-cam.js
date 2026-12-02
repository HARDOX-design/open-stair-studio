import {riserFaceResults} from './riser-face-cam.js';
import {compileTreadJob} from './tread-cam.js';

// The width of the floor nosing runs along the building X axis, also when
// its front is skewed. Use that same edge datum when flipping the stock.
export function aaArrivalCam(detail,model){
  if(!detail?.groovePlan?.length)return null;
  const outline=detail.planPoints, xs=outline.map(p=>p.x), ys=outline.map(p=>p.y);
  const x=Math.min(...xs),y=Math.min(...ys),z=model.stair.floorHeight;
  const origin={x,y,z}, thickness=detail.thicknessMm, underside=z-thickness;
  const local=p=>({x:p.x-x,y:p.y-y});
  const ring=outline.map(local);
  const sign=model.stair.turnDirection==='right'?-1:1;
  const nose=ring.map((a,i)=>[a,ring[(i+1)%ring.length]]).reduce((front,edge)=>
    sign*(edge[0].y+edge[1].y)<sign*(front[0].y+front[1].y)?edge:front);
  const worldContour=detail.groovePlan.map(p=>({...p,z:underside}));
  const depth=detail.grooveDepthMm;
  const riserId=model.stair.mark+'-V1-UIT-SB';
  const part={id:detail.id,kind:'tread',length:Math.ceil(Math.max(...xs)-x-1e-8),
    width:Math.ceil(Math.max(...ys)-y-1e-8),thickness,elevation:z,contour:ring,nose,
    boardFrame:{origin,xAxis:{x:1,y:0,z:0},yAxis:{x:0,y:1,z:0},zAxis:{x:0,y:0,z:1}},
    riserPockets:[{id:detail.id+'__'+riserId,hostId:detail.id,riserId,face:'underside',
      depth,inward:{x:0,y:0,z:1},worldContour,fullContour:true,openEdge:true,contactWorldContour:worldContour}]};
  const grooves=riserFaceResults(part,model);
  for(const {setup,job} of grooves){
    if(!job)continue;
    const r=model.cam.toolDiameter/2;
    if(job.operations.some(op=>[...op.raster,...op.finish].some(p=>
      p.x-r<-.001||p.y-r<-.001||p.x+r>setup.length+.001||p.y+r>setup.width+.001)))
      throw new Error('Vergroot de opspanrand van het welstuk voor de uitloop aan het open einde van de groef.');
  }
  const profile=compileTreadJob(part,model.treadCam,{number:model.project.number,revision:model.project.revision,stairMark:model.stair.mark});
  return {profile,grooves};
}
