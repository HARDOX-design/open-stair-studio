import { compileHousingJob } from './housing-cam.js';
import { verifyPlanPocket } from './plan-lamination-cam.js';
import { riserFaceSetups } from './riser-face-cam.js';
import { ccw, combine, CT, integerPath, offset } from './clipper-paths.js';

const tolerance = 0.001; // millimetres, for the assembled model and four-decimal NC coordinates
const distance = (p,q) => Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z);

// At the board's front plane, match the uphill-facing edges of the lower
// carrier to the downhill-facing edges of the riser. Trimming for a newel
// can split either edge. Point contact alone has no bearing area.
function bearingEdges(points,frame,uphill) {
  const {origin,xAxis,yAxis}=frame;
  const plan=points.map(p=>({
    u:(p.x-origin.x)*xAxis.x+(p.y-origin.y)*xAxis.y,
    v:(p.x-origin.x)*yAxis.x+(p.y-origin.y)*yAxis.y
  }));
  const edges=plan.map((a,i)=>[a,plan[(i+1)%plan.length]]);
  const winding=Math.sign(edges.reduce((sum,[a,b])=>sum+a.u*b.v-b.u*a.v,0));
  return edges.filter(([a,b])=>Math.abs(a.u)<tolerance && Math.abs(b.u)<tolerance &&
    winding*(b.v-a.v)*(uphill?1:-1)>tolerance)
    .map(([a,b])=>[Math.min(a.v,b.v),Math.max(a.v,b.v)]);
}

function rearContactFits(part,workshop) {
  const {hostId,overlapMm}=part.rearContact;
  const lower=workshop.treads.find(t=>t.id===hostId) ?? workshop.landings.find(l=>l.id===hostId);
  if(!lower || !part.riserFrame || !part.planPoints) return false;
  const bottom=part.riserFrame.origin.z;
  const overlap=Math.min(bottom+part.heightMm,lower.elevation)-Math.max(bottom,lower.elevation-lower.thickness);
  if(Math.abs(bottom-(lower.elevation-lower.thickness))>tolerance || Math.abs(overlap-overlapMm)>tolerance) return false;
  const board=bearingEdges(part.planPoints,part.riserFrame,false);
  return bearingEdges(lower.points,part.riserFrame,true).some(([lo,hi])=>
    board.some(([a,b])=>Math.min(hi,b)-Math.max(lo,a)>tolerance));
}

function receivingSetup(feature,workshop,model) {
  if (feature.hostKind==='stringer') return workshop.housings?.beams.find(b=>b.id===feature.hostId);
  const part=workshop.parts.find(p=>p.id===feature.hostId && p.kind===feature.hostKind);
  return riserFaceSetups(part,part?.kind==='tread'?model.treadCam.stockMargin:0).find(s=>s.face===feature.face);
}

function upperButtFits(board,workshop) {
  const upper=[...workshop.treads,...workshop.landings,...(workshop.detailParts??[])]
    .find(part=>part.id===board.upperButtHostId);
  if(!(upper?.points?.length>=3) || !board.buttContactPlan?.length || !board.planPoints?.length) return false;
  const z=Math.max(...board.faces.flat().map(p=>p.z));
  const gap=upper.elevation-upper.thickness-z;
  if(!Number.isFinite(gap) || Math.abs(gap)>tolerance) return false;
  const ring=points=>[ccw(integerPath(points))];
  // Only the sawn wood between the cheek faces bears on the upper carrier.
  const body=combine(ring(board.buttContactPlan),ring(board.planPoints),CT.ctIntersection);
  return body.length>0 && !combine(body,offset(ring(upper.points),tolerance),CT.ctDifference).length;
}

function withinFinishedBoard(p,board) {
  const {origin}=board.riserFrame;
  const z=p.z-origin.z;
  if(z< -tolerance || z>board.finishedHeightMm+tolerance) return false;
  const plan=board.planPoints;
  let inside=false;
  for(let i=0;i<plan.length;i++) {
    const a=plan[i],b=plan[(i+1)%plan.length],dx=b.x-a.x,dy=b.y-a.y;
    const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
    if(Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)<tolerance) return true;
    if((a.y>p.y)!==(b.y>p.y) && p.x<a.x+(p.y-a.y)*dx/dy) inside=!inside;
  }
  return inside;
}

// Re-run the receiving cut with the tongue from this board, in the
// receiving part's own fixture. This also checks the end mill's swept
// corners and the available stock behind a mitred stringer face.
export function checkRiserBoardFit(part,workshop,model) {
  const connections=[];
  const problems=new Set((workshop.riserJoinery?.issues??[])
    .filter(issue=>issue.level==='error' && (!issue.riserId || issue.riserId===part.id))
    .map(issue=>issue.message));
  const features=part.joineryFeatures??[];
  if(part.rearContact && !rearContactFits(part,workshop))
    problems.add('De voet van het stootbord sluit niet aan op de actuele achterrand van '+part.rearContact.hostId+'.');
  if(part.upperButtHostId && !upperButtFits(part,workshop))
    problems.add('De bovenrand van het stootbord sluit niet over de vrije breedte aan onder '+part.upperButtHostId+'.');
  const intended=(workshop.riserJoinery?.pockets??[]).filter(p=>p.riserId===part.id && !p.planCurved);
  if (features.length!==intended.length || intended.some(p=>!features.some(f=>f.pocketId===p.id)))
    problems.add('Het aantal lippen op dit bord komt niet overeen met de bijbehorende groeven.');
  const vertices=part.faces.flat();
  for(const pocket of workshop.riserJoinery?.pockets.filter(p=>p.riserId===part.id && p.planCurved)??[]) {
    try {
      const tongue=part.planTongues?.find(t=>t.pocketId===pocket.id);
      if(!tongue) throw new Error('De kop ontbreekt op de zaagcontour van het stootbord.');
      const beam=workshop.stringers.find(b=>b.id===pocket.hostId);
      const setup=workshop.housings.planBeams.find(b=>b.id===beam.id);
      const {depth}=verifyPlanPocket(beam,setup,pocket.id,model.treadCam);
      if(depth+tolerance<tongue.depth) throw new Error('De samengestelde groef is te ondiep voor de stootbordkop.');
      connections.push({hostId:beam.id,face:pocket.face,grooveDepth:depth,tongueDepth:tongue.depth,endClearance:depth-tongue.depth});
    } catch(error) {problems.add(pocket.hostId+' · '+error.message);}
  }
  for (const f of features) {
    try {
      const setup=receivingSetup(f,workshop,model);
      const pocket=setup?.pockets.find(p=>p.id===f.pocketId && p.riserId===part.id && p.face===f.face);
      if (!pocket) throw new Error('De bijbehorende groef ontbreekt in het ontvangende onderdeel.');
      const n=setup.frame.zAxis;
      if (Math.hypot(f.inward.x+n.x,f.inward.y+n.y,f.inward.z+n.z)>1e-6)
        throw new Error('De lip wijst niet loodrecht de groef in.');
      if(f.fullContour) {
        if(![f.tongueWorldContour,f.tipWorldContour].every(points=>points?.length>=3 && points.every(p=>withinFinishedBoard(p,part))))
          throw new Error('De volledige insteekcontour valt buiten het gezaagde stootbord.');
      } else if (!f.tongueWorldContour?.length || f.tongueWorldContour.some(p=>{
        const tip={x:p.x+f.inward.x*f.tongueDepth,y:p.y+f.inward.y*f.tongueDepth,z:p.z+f.inward.z*f.tongueDepth};
        return [p,tip].some(q=>!vertices.some(v=>distance(v,q)<tolerance));
      })) throw new Error('De lip op het stootbord wijkt af van de gemodelleerde schouder of kop.');
      const pockets=setup.pockets.map(p=>p===pocket?{...p,tongueWorldContour:f.tongueWorldContour,
        tipWorldContour:f.tipWorldContour,tongueDepth:f.tongueDepth}:p);
      const job=compileHousingJob({...setup,pockets},model.cam,{},f.pocketId);
      const grooveDepth=-Number(job.operations[0].levels.at(-1).toFixed(4));
      connections.push({hostId:f.hostId,face:f.face,grooveDepth,tongueDepth:f.tongueDepth,endClearance:grooveDepth-f.tongueDepth});
    } catch (error) {
      problems.add(f.hostId+' · '+error.message);
    }
  }
  return {connections,problems:[...problems]};
}
