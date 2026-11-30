import assert from 'node:assert/strict';
import { generateStairGeometry, starterProject } from '../src/stair.js';
import { buildWorkshop } from '../src/workshop.js';
import { checkRiserBoardFit } from '../src/riser-board-fit.js';
import { editSession, freshDesign, readProject, startSession, undoSession } from '../src/project.js';

const close=(a,b,label)=>assert.ok(Math.abs(a-b)<1e-6,`${label}: ${a} / ${b}`);
const model=structuredClone(starterProject);
assert.equal(freshDesign().stair.riserJoint,'full-contour');
const empty=readProject({...model,stairEnabled:false,stair:null});
assert.equal(empty.stairEnabled,false);
assert.equal(editSession(startSession(empty),'stair','type','quarter_turn').model.stair.riserJoint,'full-contour');
Object.assign(model.stair,{riserBoards:'closed',wel:25,noseProfile:'round',landingThickness:65,landingRiser:5});
const changed=editSession(startSession(model),'stair','riserJoint','rear-fixed');
assert.deepEqual(readProject(JSON.parse(JSON.stringify(changed.model))),changed.model);
assert.equal(undoSession(changed).model.stair.riserJoint,'butt');
const build=stair=>buildWorkshop(generateStairGeometry(stair),{...model,stair});

let cases=0;
for(const type of ['straight','landing','quarter_turn','half_turn']) {
  for(const turnDirection of ['left','right']) for(const [nosing,wel] of [[-35,0],[0,25],[40,45]]) {
    const stair={...changed.model.stair,type,turnDirection,nosing,wel};
    const w=build(stair);
    assert.deepEqual(w.riserJoinery.issues,[],type+' '+turnDirection+' '+nosing);
    const boards=w.detailParts.filter(p=>p.role==='riser');
    assert.equal(boards.length,stair.risers);
    assert(!w.riserJoinery.pockets.some(p=>p.face==='top'));
    for(const f of w.flights) {
      const treads=w.treads.filter(t=>t.flightIndex===f.index);
      const bottomLanding=w.landings.find(l=>l.level===f.firstRiser);
      const topLanding=w.landings.find(l=>l.level===f.firstRiser+f.risers);
      for(let i=0;i<=treads.length;i++) {
        const upper=treads[i]??topLanding,lower=treads[i-1]??bottomLanding;
        const id=i<treads.length?treads[i].id+'-SB':stair.mark+'-V'+(f.index+1)+'-UIT-SB';
        const b=boards.find(p=>p.id===id),frame=b.riserFrame;
        const front=frame.origin.x*f.direction.x+frame.origin.y*f.direction.y;
        close(frame.origin.z,lower?lower.elevation-lower.thickness:0,id+' foot');
        close(frame.origin.z+b.heightMm,upper?upper.elevation-upper.thickness:stair.floorHeight,id+' shoulder');
        assert.equal(b.rearContact?.hostId,lower?.id);
        if(lower) {
          close(b.rearContact.overlapMm,lower.thickness,id+' vertical contact');
          // Find a real sawn edge at the front plane, with the rear face
          // crossing the centre of the riser (including a notched landing).
          const centre=frame.origin.x*frame.yAxis.x+frame.origin.y*frame.yAxis.y+(stair.width-2*stair.stringerThickness)/2;
          assert(lower.points.some((a,j)=>{
            const c=lower.points[(j+1)%lower.points.length];
            const along=p=>p.x*f.direction.x+p.y*f.direction.y;
            const across=p=>p.x*frame.yAxis.x+p.y*frame.yAxis.y;
            return Math.abs(along(a)-front)<1e-6 && Math.abs(along(c)-front)<1e-6 &&
              Math.min(across(a),across(c))<centre && Math.max(across(a),across(c))>centre;
          }),id+' lower rear face at the middle of the board');
        }
        const lips=b.joineryFeatures.filter(feature=>feature.face==='underside');
        assert.equal(lips.length,upper?1:0,id+' upper host');
        if(upper) {
          const lip=lips[0];
          assert.equal(lip.hostId,upper.id);
          close(lip.depth,stair.riserGrooveDepth,id+' pocket depth');
          for(const p of lip.worldContour) close(p.z,upper.elevation-upper.thickness,id+' underside');
          close(Math.max(...b.faces.flat().map(p=>p.z)),upper.elevation-upper.thickness+lip.tongueDepth,id+' tongue tip');
          close(lip.depth-lip.tongueDepth,model.joinery.clearance/2,id+' end clearance');
        }
        // Recompile both joints at a landing and check the ungrooved terminal board.
        if(upper===topLanding || lower?.id===bottomLanding?.id)
          assert.deepEqual(checkRiserBoardFit(b,w,{...model,stair}).problems,[],id);
      }
    }
    cases++;
  }
}

const stair=changed.model.stair,original=build(stair),moved=build({...stair,nosing:stair.nosing+15});
const terminal=original.detailParts.find(p=>p.id.endsWith('-UIT-SB'));
assert.equal(terminal.joineryFeatures.length,0);
assert(checkRiserBoardFit(terminal,moved,model).problems.some(s=>s.includes('achterrand')));
console.log(cases+' gesloten steek- en bordestrappen: achtercontact, bovenlip, CNC-passing, vloergrenzen en projectherstel gecontroleerd.');
