import {supplierLayout} from './supplier-model.js';
import earcut from './triangulate-plan.js';
import clip from './contour-boolean.js';
import {tessellate} from './ifc-tessellate.js';

// The tread, riser and stringer tenons end on horizontal planes. Form their
// union in each height interval, then close only the *difference* at each
// step. The resulting IFC has one boundary wherever two mortises meet.
export function aaPostSolid(post,housings){
  if(supplierLayout){
    const shell=supplierLayout({kind:'aaPost',post:{points:post.points,lowerZ:post.lowerZ,upperZ:post.upperZ},
      housings:housings.map(({points,lowerZ,upperZ})=>({points,lowerZ,upperZ}))});
    if(shell.issue)throw new Error(shell.issue);
    return finishPost(post,shell.faces,shell.volume);
  }
  const circular=p=>[p.map(({x,y})=>[x,y])];
  const stock=[circular(post.points)];
  const cuts=housings.map(h=>({plan:circular(h.points),low:Math.max(h.lowerZ,post.lowerZ),
    high:Math.min(h.upperZ,post.upperZ)})).filter(h=>h.high>h.low);
  const levels=[...new Set([post.lowerZ,...cuts.flatMap(h=>[h.low,h.high]),post.upperZ])].sort((a,b)=>a-b);
  let volume=0;
  const faces=[];
  function cap(shape,z,up){
    for(const poly of shape){
      const loops=poly.map(r=>r.slice(0,-1)),flat=loops.flat(),holes=[];
      let count=0;
      for(const [i,r] of loops.entries()){
        if(i)holes.push(count);
        count+=r.length;
      }
      const triangles=earcut(flat.flat(),holes);
      for(let i=0;i<triangles.length;i+=3){
        const triangle=triangles.slice(i,i+3).map(index=>({x:flat[index][0],y:flat[index][1],z}));
        faces.push(up?triangle:triangle.reverse());
      }
    }
  }
  for(let i=0;i<levels.length;i++){
    const z=levels[i],next=levels[i+1];
    const active=next==null?[]:cuts.filter(h=>h.low<next && h.high>z).map(h=>h.plan);
    const shape=next==null?[]:clip.difference(stock,...active);
    if(i===0)cap(shape,z,false);
    else{
      const below=cuts.filter(h=>h.low<z && h.high>=z).map(h=>h.plan);
      if(next==null)cap(clip.difference(stock,...below),z,true);
      else{
        // Work on the original mortises before intersecting the post. Two
        // independent cuts of the slightly skewed factory post edge can
        // otherwise produce a spurious zero-width shelf on that edge.
        const shelf=(changes,covered,up)=>{
          if(!changes.length)return;
          const added=clip.difference(clip.union(...changes.map(h=>h.plan)),...covered);
          if(added.length)cap(clip.intersection(stock,added),z,up);
        };
        shelf(cuts.filter(h=>h.low===z),below,true);
        shelf(cuts.filter(h=>h.high===z),active,false);
      }
    }
    for(const poly of shape)for(const r of poly)for(let j=1;j<r.length;j++){
      const [ax,ay]=r[j-1],[bx,by]=r[j];
      volume+=(ax*by-ay*bx)*(next-z)/2;
      faces.push([{x:ax,y:ay,z},{x:bx,y:by,z},{x:bx,y:by,z:next},{x:ax,y:ay,z:next}]);
    }
  }
  return finishPost(post,faces,volume);
}

function finishPost(post,faces,volume){
  const {coordinates,triangles}=tessellate({label:post.id,faces},p=>[p.x,p.y,p.z],
    {splitTJunctions:true,expectedVolumeMm3:volume});
  const points=coordinates.map(([x,y,z])=>({x,y,z}));
  return {coordinates,triangles,faces:triangles.map(tri=>tri.map(i=>points[i-1])),volume:volume/1e9};
}
