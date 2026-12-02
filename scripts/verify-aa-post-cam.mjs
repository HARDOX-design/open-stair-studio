import assert from 'node:assert/strict';
import {aaQuarterSettings} from '../src/aa-quarter-settings.js';
import {starterProject,generateStairGeometry} from '../src/stair.js';
import {compileAaPostJob,writeAaPostNc,writeAaPostDxf} from '../src/aa-post-cam.js';

// Read linear moves from the posted file. A point in a house must fit inside
// the swept *cutter*, after the real G54 transform; a CAM label or a correct
// final depth alone does not demonstrate that the middle or corners fit.
function readCuts(text){
  const paths=new Map(),position={x:0,y:0,z:0};
  let part;
  for(const line of text.split('\n')){
    if(line.startsWith('(Housing ')){
      part=line.split(' ')[1];
      if(!paths.has(part))paths.set(part,[]);
      continue;
    }
    if(!/^G[01] /.test(line))continue;
    const next={...position};
    for(const [,axis,n] of line.matchAll(/([XYZ])(-?[\d.]+)/g))next[axis.toLowerCase()]=Number(n);
    if(line.startsWith('G0 ') && (next.x!==position.x||next.y!==position.y))assert(position.z>0);
    if(line.startsWith('G1 ') && position.z===next.z && next.z<0)
      paths.get(part).push([position.x,position.y,next.x,next.y,-next.z]);
    Object.assign(position,next);
  }
  assert(position.z>0 && text.endsWith('M5\nM2\n'));
  return paths;
}

function swept(program,point,diameter){
  const {origin,yAxis,zAxis}=program.frame;
  const x=point.z-origin.z,dx=point.x-origin.x,dy=point.y-origin.y;
  const y=dx*yAxis.x+dy*yAxis.y,d=-dx*zAxis.x-dy*zAxis.y;
  if(d<-.0001)return false;
  return program.moves.some(([x0,y0,x1,y1,cut])=>{
    if(cut+.00011<d)return false;
    const vx=x1-x0,vy=y1-y0;
    const s=Math.max(0,Math.min(1,((x-x0)*vx+(y-y0)*vy)/(vx*vx+vy*vy||1)));
    return (x-x0-s*vx)**2+(y-y0-s*vy)**2<=(diameter/2+.00015)**2;
  });
}

let nominalJobs=0,nominalFiles=0,samples=0,editJobs=0,missing=0;
for(const [code,preset] of Object.entries(aaQuarterSettings))for(const hand of ['left','right']){
  for(const [i,depth] of [12,0,8,14.35,16,24].entries()){
    const model={...starterProject,cam:{...starterProject.cam,fluteLength:26},stair:{
      ...starterProject.stair,...preset,turnDirection:hand,aaHousingDepth:depth}};
    if(i===2 || i===4){
      model.stair.outerLength+=32;model.stair.outerDepth+=28;
      model.stair.singleQuarterOffsets=preset.singleQuarterOffsets.with(8,2);
      model.stair.singleQuarterRotations=preset.singleQuarterRotations.with(8,.1);
    }
    const stairs=generateStairGeometry(model.stair);
    assert(stairs.newels.length>=2);
    for(const post of stairs.newels){
      const job=compileAaPostJob(post,model),programs=new Map();
      assert(job.setups.length>0 && job.setups.length<=4);
      if(i===0){nominalJobs++;nominalFiles+=job.setups.length;}else editJobs++;
      // Exercise all boundary depths. Check the paired programs in detail
      // for all catalogue posts and for both edited three/four-wang corners.
      if(i && (!(code==='AA-BK-3110' || code==='AA-OK-3010') || i===1 || i===3))continue;
      for(const setup of job.setups){
        const code=writeAaPostNc(job,setup),decoded=readCuts(code);
        const drawing=writeAaPostDxf(job,setup);
        assert(drawing.includes('OSS-SPIL-'+setup.id) && drawing.includes('OSS-HUIS-'));
        assert.equal(decoded.size,setup.operations.length);
        for(const [partId,moves] of decoded){
          if(!programs.has(partId))programs.set(partId,[]);
          programs.get(partId).push({frame:setup.frame,moves});
        }
      }
      for(const m of post.aaMortises){
        const programsForPart=programs.get(m.partId);
        assert(programsForPart?.length,code+' '+m.partId);
        for(const [j,a] of m.points.entries()){
          const b=m.points[(j+1)%m.points.length];
          for(const t of [0,.13,.51,.83])for(const dz of [.0001,(m.upperZ-m.lowerZ)*.43,m.upperZ-m.lowerZ-.0001]){
            const point={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:m.lowerZ+dz};samples++;
            if(!programsForPart.some(p=>swept(p,point,job.cam.toolDiameter))){
              if(++missing<=5)console.error('Aansluiting buiten freesbaan',code,hand,depth,m.partId,m.kind,point);
            }
          }
        }
      }
      if(i===0 && code==='AA-BK-3110' && post.corner==='B'){
        const face=job.setups.find(s=>s.id==='xMax'),{origin,yAxis,zAxis}=face.frame;
        const at=(s,d,z)=>({x:origin.x+s*yAxis.x-d*zAxis.x,y:origin.y+s*yAxis.y-d*zAxis.y,z});
        const closure=post.aaMortises.find(m=>m.kind==='riser');
        const width=model.stair.riserThickness;
        const seam=hand==='left'?width:face.width-width;
        // The last tread and the closing riser rest on one continuous plane.
        // A dogbone 0.879 mm below the two individual ends would break it.
        for(const depth of [.05,5.99,11.999])for(const offset of [-2,-1,0,1,2]){
          const point=at(seam+offset,depth,closure.lowerZ-.001);
          assert(![...programs.values()].flat().some(p=>swept(p,point,job.cam.toolDiameter)),
            'De gezamenlijke draaglijn is ondersneden bij '+hand);
        }
      }
      if(!i && post===stairs.newels[0]){
        for(const cam of [{fluteLength:6},{toolDiameter:40},{cornerMode:'rounded'}]){
          assert.throws(()=>compileAaPostJob(post,{...model,cam:{...model.cam,...cam}}));
        }
      }
    }
  }
}
assert.equal(missing,0,'Onbereikte aansluitpunten in de geposte programma’s.');
assert.equal(nominalJobs,32);
assert.equal(nominalFiles,88);
console.log(nominalJobs+' AA-spillen en '+nominalFiles+' vlakopspanningen, '+editJobs+
  ' gewijzigde spillen en '+samples+' passingpunten op de geposte NC-banen gecontroleerd.');
