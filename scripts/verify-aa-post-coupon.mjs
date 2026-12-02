import assert from 'node:assert/strict';
import {aaQuarterExample,readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {compileAaPostJob,writeAaPostNc} from '../src/aa-post-cam.js';
import {canAaPostCoupon,compileAaPostCoupon,writeAaCouponNc,writeAaCouponDxf} from '../src/aa-post-coupon.js';

const near=(a,b,tol=1e-5)=>assert(Math.abs(a-b)<=tol,`${a} vs ${b} (±${tol})`);
function readPasses(nc){
  let at=[0,0],active,house='';
  const passes=[];
  for(const line of nc.split('\n')){
    if(line.startsWith('(Housing '))house=line.split(' ')[1];
    if(/^G[01] X/.test(line)){
      const m=/X([-\d.]+) Y([-\d.]+)/.exec(line);
      at=m.slice(1).map(Number);
      if(active)active.push(at);
    }else if(line.startsWith('G1 Z-')){
      active=[at];passes.push({house,depth:Math.abs(parseFloat(line.slice(4))),path:active});
    }else if(line.startsWith('G0 Z'))active=null;
  }
  assert(nc.trimEnd().endsWith('M2') && passes.length);
  return passes;
}

function globalPoint(frame,x,y,z){
  return Object.fromEntries(['x','y','z'].map(k=>[k,frame.origin[k]+frame.xAxis[k]*x+frame.yAxis[k]*y+frame.zAxis[k]*z]));
}
function midCrossings(path,y){
  return path.flatMap(([x0,y0],i)=>{
    if(!i)return [];
    const [x1,y1]=path[i-1];
    return (y0<y)===(y1<y)?[]:[x0+(y-y0)*(x1-x0)/(y1-y0)];
  });
}
function onSegment(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/len));
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}

let count=0,postPasses=0,riserPlanes=0;
for(const hand of ['left','right']){
  for(const [depth,rotation,nose] of [[12,0,0],[8,.12,2],[16,-.12,-2],[24,0,0]]){
    const model=readProject(aaQuarterExample('AA-BK-3110'));
    Object.assign(model.stair,{turnDirection:hand,aaHousingDepth:depth,nosing:nose});
    model.stair.singleQuarterRotations[15]=rotation;
    if(depth===24)model.cam.fluteLength=30;
    const g=generateStairGeometry(model.stair),post=g.newels.find(p=>p.corner==='B');
    assert(!canAaPostCoupon(g.newels[0],model));
    const coupon=JSON.parse(JSON.stringify(compileAaPostCoupon(post,model)));
    const [block,tread,riser]=coupon.parts;
    near(tread.lowerZ,block.lowerZ+30);near(tread.upperZ,tread.lowerZ+38);
    near(tread.lowerZ,riser.lowerZ);near(riser.upperZ,riser.lowerZ+192);
    near(block.finished.length,283);near(riser.stock.thickness,13);
    const original=compileAaPostJob(post,model),face=block.setups[0],ids=face.operations.map(o=>o.partId);
    const production=readPasses(writeAaPostNc(original,original.setups.find(s=>s.id===face.id))).filter(p=>ids.includes(p.house));
    const sample=readPasses(writeAaCouponNc(coupon,block.key,face.id));
    assert.equal(sample.length,production.length);
    for(const pass of sample){
      const nearest=production.find(p=>p.house===pass.house && p.depth===pass.depth);
      assert(nearest);assert.equal(nearest.path.length,pass.path.length);
      for(const [i,[x,y]] of pass.path.entries()){
        near(x+block.lowerZ-post.lowerZ,nearest.path[i][0],.00011);near(y,nearest.path[i][1],.00011);
      }
      postPasses++;
    }
    const originalTread=post.aaMortises.find(m=>m.partId===tread.sourceId);
    const limit=post.xMax+140;
    for(const q of tread.plan){
      assert(Math.abs(q.x-limit)<1e-6||originalTread.partnerPlan.some((a,i)=>onSegment(q,a,originalTread.partnerPlan[(i+1)%originalTread.partnerPlan.length])<1e-6));
    }
    const originalRiser=post.aaMortises.find(m=>m.partId===riser.sourceId);
    const minX=Math.min(...originalRiser.partnerPlan.map(p=>p.x));
    const rs=riser.setups[0],cam=rs.cam;
    assert.equal(cam.toolDiameter,model.riserCam.toolDiameter);
    let prev=0;
    const cy=riser.stock.width/2;
    for(const pass of readPasses(writeAaCouponNc(coupon,riser.key,rs.id))){
      assert(pass.depth>prev && pass.depth-prev<=cam.stepDown+.0001);
      const x=Math.min(...midCrossings(pass.path,cy))+cam.toolDiameter/2;
      for(const d of [prev,(prev+pass.depth)/2,pass.depth]){
        const w=globalPoint(rs.frame,x,cy,-Math.min(d,riser.stock.thickness));
        assert(w.x>=minX-.00015 && w.x<=minX+.0252,`${hand} ${w.x-minX} mm op sluitbordkop`);
        riserPlanes++;
      }
      prev=pass.depth;
    }
    near(prev,riser.stock.thickness+cam.breakthrough,.0001);
    for(const part of coupon.parts){
      for(const setup of part.setups){
        const nc=writeAaCouponNc(coupon,part.key,setup.id);
        assert(nc.split('\n')[0].includes(hand==='left'?'linksom':'rechtsom'));
        assert(writeAaCouponDxf(coupon,part.key,setup.id).includes('ENTITIES'));
      }
    }
    if(depth===12){
      assert.throws(()=>compileAaPostCoupon(post,{...model,cam:{...model.cam,fluteLength:3}}));
      assert.throws(()=>compileAaPostCoupon(post,{...model,treadCam:{...model.treadCam,stockMargin:0}}));
      assert.throws(()=>compileAaPostCoupon(post,{...model,riserCam:{...model.riserCam,fluteLength:5}}));
    }
    count++;
  }
}
console.log(count+' proefmontages. '+postPasses+' spilgangen vergeleken met de volledige productiespil, '+riserPlanes+' bewerkingsvlakken aan de CNC-kop van het sluitbord gemeten.');
