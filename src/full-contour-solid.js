import initManifold from 'manifold-3d';
import { prism } from './components/solids.js';
import { tessellate } from './ifc-tessellate.js';

// Vite serves a fingerprinted local asset in the desktop app. In Node the
// library resolves the same WASM next to its installed module.
const wasmURL=import.meta.env ? (await import('manifold-3d/manifold.wasm?url')).default : undefined;
const kernel=await initManifold(wasmURL ? {locateFile:()=>wasmURL} : {});
kernel.setup();
const xyz=p=>[p.x,p.y,p.z];
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

// A double-precision cut can round to three exactly collinear Float32
// vertices. Dropping that triangle alone leaves a T-junction in IFC. Split
// the triangle across its longest edge at the existing intermediate vertex.
function repairFlatTriangles(coordinates,triangles) {
  const delta=(a,b)=>coordinates[a-1].map((x,i)=>x-coordinates[b-1][i]);
  const area=(a,b,c)=>Math.hypot(...cross(delta(b,a),delta(c,a)));
  for(const [i,tri] of triangles.entries()) {
    const lengths=tri.map((a,n)=>Math.hypot(...delta(a,tri[(n+1)%3])));
    const longest=Math.max(...lengths),minimum=longest*.0001;
    if(area(...tri)>minimum) continue;
    const edge=lengths.indexOf(longest),a=tri[edge],b=tri[(edge+1)%3],c=tri[(edge+2)%3];
    const j=triangles.findIndex((other,k)=>k!==i && other.some((v,n)=>v===b && other[(n+1)%3]===a));
    if(j<0) continue;
    const other=triangles[j],d=other[(other.indexOf(b)+2)%3];
    if(area(b,c,d)<=minimum || area(c,a,d)<=minimum) continue;
    triangles[i]=[b,c,d];
    triangles[j]=[c,a,d];
  }
}

// The Boolean kernel stores doubles internally, but its public mesh is
// Float32. At intersections of V-cuts this can turn a pair of distinct
// vertices into the same point or leave two opposite slivers on one edge.
// Collapse only sub-micron edges already connected in the surface. A global
// surface simplification can bridge an entire sharp mortise lip.
function weldSightIntersections(coordinates,triangles) {
  const parent=coordinates.map((_,i)=>i);
  const root=i=>{
    let current=i;
    while(parent[current]!==current)current=parent[current];
    while(i!==current){const next=parent[i];parent[i]=current;i=next;}
    return current;
  };
  for(const face of triangles)for(let i=0;i<3;i++) {
    const a=face[i]-1,b=face[(i+1)%3]-1,p=coordinates[a],q=coordinates[b];
    if(Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])>=.001)continue;
    const u=root(a),v=root(b);
    parent[Math.max(u,v)]=Math.min(u,v);
  }
  const unique=new Map();
  for(const old of triangles) {
    const face=old.map(i=>root(i-1));
    const [a,b,c]=face;
    if(a===b || b===c || c===a)continue;
    const key=face.toSorted((u,v)=>u-v).join(',');
    // Two opposite oriented patches enclosing a collapsed filament cancel.
    if(unique.has(key))unique.delete(key);else unique.set(key,face);
  }
  const compact=[],indices=new Map();
  const remap=i=>{
    if(!indices.has(i))indices.set(i,compact.push(coordinates[i]));
    return indices.get(i);
  };
  return {coordinates:compact,triangles:Array.from(unique.values(),f=>f.map(remap))};
}

// Overlapping housings meet at the tread/riser corner. Subtract their union
// from the finished stock once, including openings through the end grain.
export function hasSawnNose(host) {
  return host.noseDetail && (host.fullContour || host.tongues?.some(t=>t.planCurved));
}

export function cutFullContourStock(host,cuts) {
  const profiledHead=hasSawnNose(host);
  const faces=host.meshFaces??prism(host.points,host.elevation-host.thickness,host.elevation);
  const origin=xyz(faces[0][0]);
  const relative=p=>xyz(p).map((v,i)=>v-origin[i]);
  const solids=[];
  const keep=solid=>{solids.push(solid);return solid;};
  function extrusion(points,inward,depth,lead=0) {
      const z=xyz(inward);
      const x=Math.abs(z[2])>.9 ? [1,0,0] : [-z[1],z[0],0];
      const axis=x.map(v=>v/Math.hypot(...x));
      const y=cross(z,axis),mouth=relative(points[0]);
      const polygon=points.map(p=>{
        const local=relative(p).map((v,i)=>v-mouth[i]);
        return [dot(local,axis),dot(local,y)];
      });
      const section=new kernel.CrossSection([polygon],'EvenOdd');
      try {
        const cutter=keep(section.extrude(depth+lead));
        return keep(cutter.transform([...axis,0,...y,0,...z,0,...mouth.map((v,i)=>v-lead*z[i]),1]));
      } finally {section.delete();}
  }
  function treadStock(){
    const base=host.elevation-host.thickness;
    const slab=extrusion(host.points.map(p=>({...p,z:base})),{x:0,y:0,z:1},host.thickness);
    const [a,b]=host.frontEdge,length=Math.hypot(b.x-a.x,b.y-a.y);
    const n={x:(b.x-a.x)/length,y:(b.y-a.y)/length,z:0};
    const sign=n.y*host.direction.x-n.x*host.direction.y>=0?1:-1;
    const d={x:sign*n.y,y:-sign*n.x};
    const stations=axis=>host.points.map(p=>(p.x-a.x)*axis.x+(p.y-a.y)*axis.y);
    const from=Math.min(...stations(n))-1,to=Math.max(...stations(n))+1;
    const front=Math.min(0,...stations(d))-1;
    const p=(u,v)=>({x:a.x+from*n.x+u*d.x,y:a.y+from*n.y+u*d.y,z:host.elevation+v});
    const section=host.noseDetail.section;
    const shape=[p(front,-section[0].depth),...section.map(q=>p(q.inset,-q.depth)),
      p(section.at(-1).inset,1),p(front,1)];
    const profiled=keep(slab.subtract(extrusion(shape,n,to-from)));
    // Conventional shoulder tongues keep their full height. Curved heads are
    // already part of the sawn outline and carry the continuous nose profile.
    const tongues=host.fullContour?[]:host.tongues.filter(t=>!t.planCurved);
    if(!tongues.length)return profiled;
    return keep(kernel.Manifold.union([profiled,...tongues.map(t=>extrusion(t.points.map(p=>({...p,z:base})),
      {x:0,y:0,z:1},host.thickness))]));
  }
  try {
    let stock;
    if(profiledHead) stock=treadStock();
    else {
      let input;
      try { input=tessellate({faces,label:host.id},relative); }
      catch { input=tessellate({faces,label:host.id},relative,{splitTJunctions:true}); }
      stock=keep(new kernel.Manifold(new kernel.Mesh({numProp:3,vertProperties:Float32Array.from(input.coordinates.flat()),
        triVerts:Uint32Array.from(input.triangles.flat(),v=>v-1)})));
    }
    const cutters=cuts.map(({pocket,inward,mesh})=>mesh?
      keep(new kernel.Manifold(new kernel.Mesh({numProp:3,vertProperties:Float32Array.from(mesh.vertices.flatMap(relative)),
        triVerts:Uint32Array.from(mesh.triangles.flat())}))) : extrusion(pocket.worldContour,inward,pocket.depth,0.1));
    const finished=cutters.length ? keep(stock.subtract(keep(kernel.Manifold.union(cutters)))) : stock;
    if(finished.status()!=='NoError' || finished.isEmpty()) throw new Error('Ongeldige freesgeometrie voor '+host.id+'.');
    // Clip intersections can leave edges shorter than the Float32 resolution
    // of the exported mesh. Collapse them while the kernel still has double
    // precision topology so independent IFC tessellators keep a closed shell.
    // At the V-cut mouth even a small tolerance can collapse a bevel edge
    // onto the gross cheek, bridging part of a formerly open mortise.
    const printable=keep(finished.simplify(host.planLamination?0:.001));
    const mesh=printable.getMesh();
    let coordinates=[],triangles=[];
    for(let offset=0;offset<mesh.vertProperties.length;offset+=mesh.numProp)
      coordinates.push(origin.map((v,i)=>v+mesh.vertProperties[offset+i]));
    for(let i=0;i<mesh.triVerts.length;i+=3)
      triangles.push([mesh.triVerts[i]+1,mesh.triVerts[i+1]+1,mesh.triVerts[i+2]+1]);
    if(host.planLamination)({coordinates,triangles}=weldSightIntersections(coordinates,triangles));
    repairFlatTriangles(coordinates,triangles);
    const points=coordinates.map(([x,y,z])=>({x,y,z}));
    return {coordinates,triangles,faces:triangles.map(t=>t.map(i=>points[i-1])),volume:printable.volume()/1e9};
  } finally {for(const solid of solids.reverse()) solid.delete();}
}
