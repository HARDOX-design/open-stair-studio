import assert from 'node:assert/strict';
import { tessellate } from '../src/ifc-tessellate.js';
import { generateStairGeometry, starterProject } from '../src/stair.js';
import { buildWorkshop } from '../src/workshop.js';
import { devriesDistributedSettings } from '../src/two-quarter-settings.js';
import { checkRiserBoardFit } from '../src/riser-board-fit.js';
import { compileRiserBoardJob } from '../src/riser-board-cam.js';

const subtract=(p,q)=>({x:p.x-q.x,y:p.y-q.y,z:p.z-q.z});
const dot=(p,q)=>p.x*q.x+p.y*q.y+p.z*q.z;
const key=p=>[p.x,p.y,p.z].map(v=>v.toFixed(6)).join('/');
const near=(a,b)=>Math.abs(a-b)<1e-5;
const past=(p,v,s)=>({x:p.x+v.x*s,y:p.y+v.y*s,z:p.z+v.z*s});
function local(frame,p) {
  const delta=subtract(p,frame.origin);
  return [frame.xAxis,frame.yAxis,frame.zAxis].map(axis=>dot(axis,delta));
}

let count=0,shortened=0;
for(const type of ['quarter_winder','half_winder']) for(const turnDirection of ['left','right']){
  // At +2/+4/+6 the riser ends straddle a 90° outer mitre. At +25,
  // several ends straddle the faceted *inner* mitres in the half turn.
  for(const nosing of [-60,0,2,4,6,25,100]){
    const model=structuredClone(starterProject);
    Object.assign(model.stair,{type,turnDirection,nosing,outerShape:'square',riserJoint:'housed',riserBoards:'closed',railSide:'none'});
    const w=buildWorkshop(generateStairGeometry(model.stair),model);
    assert.deepEqual(w.riserJoinery.issues,[]);
    const beams=new Map(w.housings.beams.map(b=>[b.id,b]));
    const boards=w.detailParts.filter(p=>p.role==='riser');
    assert.equal(boards.length,w.treads.length+1);
    for(const [i,board] of boards.entries()){
      const label=type+' '+turnDirection+' '+nosing+' '+board.id;
      const {coordinates,triangles}=tessellate(board,p=>[p.x,p.y,p.z]);
      const volume=triangles.reduce((sum,tri)=>{
        const [[ax,ay,az],[bx,by,bz],[cx,cy,cz]]=tri.map(index=>coordinates[index-1]);
        return sum+(ax*(by*cz-bz*cy)+ay*(bz*cx-bx*cz)+az*(bx*cy-by*cx))/6;
      },0)/1e9;
      assert(Math.abs(volume-board.volumeM3)<1e-9,label);
      const vertices=new Set(board.faces.flat().map(key));
      const hosts=new Set();
      for(const f of board.joineryFeatures){
        const tips=f.tongueWorldContour.map(p=>past(p,f.inward,f.tongueDepth));
        for(const corner of [...f.tongueWorldContour,...tips]){
          assert(vertices.has(key(corner)),label+' lip vertex');
          const [acrossThickness]=local(board.riserFrame,corner);
          assert(acrossThickness>=-1e-6 && acrossThickness<=board.thicknessMm+1e-6,label+' raw stock');
        }
        if(f.beamId){
          const beam=beams.get(f.beamId);
          assert(!hosts.has(beam.side),label+' duplicate support');
          hosts.add(beam.side);
          if(f.depth<model.joinery.depth) shortened++;
          for(const p of f.worldContour) for(const depth of [0,f.depth]){
            const [x,y,z]=local(beam.frame,past(p,f.inward,depth));
            assert(near(z,-depth),label+' depth');
            for(const plane of beam.stockPlanes){
              const gap=plane.d-plane.a*x-plane.b*y-plane.c*z;
              assert(gap>=-1e-6,label+' groove escapes beam');
              if(Math.abs(plane.c)<1-1e-6) assert(gap>=1-1e-6,label+' miter web');
            }
          }
        } else hosts.add(f.face);
        count++;
      }
      const expected=i===boards.length-1?['top']:i?['left','right','top','underside']:['left','right','underside'];
      assert.deepEqual([...hosts].sort(),expected,label);
    }
  }
}
assert(shortened>0);
console.log('Verdreven stootborden: '+count+' lippen in gesloten volumes, inclusief '+shortened+' plaatselijk verkorte verstekverbindingen.');

// Measure the front of the actual board against the sawn lower tread,
// independently of the part's declared rear-contact and pocket metadata.
let rearContacts=0;
for(const shape of [{type:'quarter_winder'},{type:'half_winder'},
  {type:'two_quarter_winder',middleSteps:2},devriesDistributedSettings]){
  for(const turnDirection of ['left','right']) for(const nosing of [-15,0,15]){
    const model=structuredClone(starterProject);
    Object.assign(model.stair,{wel:25},shape,{turnDirection,nosing,riserJoint:'rear-fixed',riserBoards:'closed'});
    model.joinery.type='none'; // Independent riser joinery with plain tread ends.
    const raw=generateStairGeometry(model.stair),shop=buildWorkshop(raw,model);
    const boards=shop.detailParts.filter(p=>p.role==='riser');
    assert.equal(boards.length,model.stair.risers);
    assert.deepEqual(shop.riserJoinery.issues,[]);
    for(const [i,board] of boards.entries()){
      const label=[shape.twoQuarterLayout??shape.type,turnDirection,nosing,board.id].join(' / ');
      const lower=raw.treads[i-1],upper=raw.treads[i],frame=board.riserFrame;
      const coordinates=points=>points.map(p=>local(frame,{...p,z:frame.origin.z}));
      const foot=coordinates(board.planPoints);
      assert(near(Math.min(...foot.map(p=>p[0])),0),label);
      assert(near(Math.max(...foot.map(p=>p[0])),model.stair.riserThickness),label+' · plankdikte');
      assert(near(frame.origin.z,lower?lower.elevation-lower.thickness:0),label+' · onderkant');
      const top=frame.origin.z+board.heightMm;
      assert(near(top,upper?upper.elevation-upper.thickness:model.stair.floorHeight),label+' · schouder');
      if(lower){
        const outline=coordinates(lower.points);
        assert(Math.max(...outline.map(p=>p[0]))<1e-5,label+' · ondertrede snijdt plank');
        const side=points=>points.filter(p=>near(p[0],0)).map(p=>p[1]);
        const back=side(outline),face=side(foot);
        assert(back.length>=2 && face.length>=2,label+' · achteraansluiting');
        assert(Math.min(...back)<=Math.min(...face)+1e-5 && Math.max(...back)>=Math.max(...face)-1e-5,
          label+' · zichtzijde ligt buiten de achterrand');
        rearContacts++;
      }
      const slots=board.joineryFeatures.filter(f=>f.hostKind==='tread');
      assert.deepEqual(slots.map(f=>[f.hostId,f.face]),upper?[[upper.id,'underside']]:[],label);
      for(const slot of slots){
        assert(slot.worldContour.every(p=>near(p.z,top)),label);
        assert(near(slot.depth,model.stair.riserGrooveDepth??8) && slot.tongueDepth<slot.depth,label);
      }
      const fit=checkRiserBoardFit(board,shop,model);
      assert.deepEqual(fit.problems,[],label);
      if(i===3 || i===boards.length-1){
        const job=compileRiserBoardJob(board);
        assert(near(job.stock.thickness,model.stair.riserThickness),label);
        assert(!job.setups.some(setup=>setup.id==='voet'),label+' · onterechte voetbewerking');
        if(upper) assert(job.setups.some(setup=>setup.id==='bovenkant'),label+' · ontbrekende bovenlip');
      }
    }
  }
}
console.log(rearContacts+' achteraansluitingen van verdreven stootborden inclusief tweekwart met spillen en verplaatste neus nagemeten.');
