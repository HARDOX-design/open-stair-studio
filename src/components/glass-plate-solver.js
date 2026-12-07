// MITC4 Reissner–Mindlin plate on two finite compression-only Winkler bands.
// On ascent x runs from nose to rear, y from the right glass edge to the left. Length mm, force N.
// Rotations are the two components of grad(w); w is positive downwards.
import {E,nu,shearFactor,glassCore,plateElementStiffness} from './glass-plate-element.js';
const gauss = [-1/Math.sqrt(3),1/Math.sqrt(3)];


function axis(length, required, optional, target, splitWidth) {
  const cuts = [...new Set([0,...required,length])].sort((a,b)=>a-b);
  for(const v of optional) if(v>0 && v<length && cuts.every(x=>Math.abs(x-v)>Math.min(2,target/8))) cuts.push(v);
  cuts.sort((a,b)=>a-b);
  const positions=[0];
  for(let i=1;i<cuts.length;i++) {
    const start=cuts[i-1], span=cuts[i]-start;
    const count=Math.ceil(span/(target*(span>length*.23 && length>5*splitWidth ? 1.35:1))-1e-10);
    for(let j=1;j<=count;j++) positions.push(j===count?cuts[i]:start+span*j/count);
  }
  return positions;
}

function makeMesh(p,target) {
  const {depth:d,width:w,padStart:x0,padEnd:x1,padInset:y0,padWidth:b,patch:a}=p;
  const extra=n=>[a,n-a,(n-a)/2,(n+a)/2];
  const xs=axis(d,[x0,x1],extra(d),target,a);
  const ys=axis(w,[y0,y0+b,w-y0-b,w-y0],extra(w),target,a);
  // Number along the shorter axis first to keep the direct solver band narrow.
  const xFast=xs.length<=ys.length;
  const index=(i,j)=>xFast?j*xs.length+i:i*ys.length+j;
  const nodes=xs.length*ys.length, n=nodes*3;
  const stride=3*Math.min(xs.length,ys.length)+6;
  if(nodes>5500 || n*stride>2500000) return null;
  const stiffness=new Float64Array(n*stride), supports=[], supportNodes=new Set();
  const pressure=new Float64Array(n), cells=[], computed=new Map();
  for(let i=0;i<xs.length-1;i++) for(let j=0;j<ys.length-1;j++) {
    const x=xs[i],y=ys[j],dx=xs[i+1]-x,dy=ys[j+1]-y, xm=x+dx/2,ym=y+dy/2;
    const nodes4=[index(i,j),index(i+1,j),index(i+1,j+1),index(i,j+1)];
    const dofs=nodes4.flatMap(node=>[node*3,node*3+1,node*3+2]);
    const key=dx.toFixed(8)+'/'+dy.toFixed(8);
    if(!computed.has(key)) computed.set(key,plateElementStiffness(dx,dy,p));
    const k=computed.get(key);
    for(let u=0;u<12;u++) for(let v=0;v<12;v++) {
      const a=dofs[u],b=dofs[v]; if(b<=a) stiffness[a*stride+a-b]+=k[u*12+v];
    }
    const contact=xm>=x0 && xm<=x1 && ((ym>=y0 && ym<=y0+b) || (ym>=w-y0-b && ym<=w-y0));
    for(const node of nodes4) pressure[3*node]+=dx*dy/4;
    if(contact) {
      // Resolve partial compression inside an element: a single compressed
      // corner does NOT make a quarter-element spring act at that corner.
      // Composite two-point Gauss integration of p=k max(w,0) and its tangent.
      const spacing=Math.min(8,target*.7,p.padWidth/5,(p.padEnd-p.padStart)/5);
      const mx=Math.ceil(dx/spacing), my=Math.ceil(dy/spacing);
      const dw=dx*dy/(4*mx*my), vertical=nodes4.map(node=>node*3);
      vertical.forEach(dof=>supportNodes.add(dof));
      for(let a=0;a<mx;a++) for(let b=0;b<my;b++) for(const gx of gauss) for(const gy of gauss) {
        const u=(a+(1+gx)/2)/mx,v=(b+(1+gy)/2)/my;
        supports.push({dofs:vertical,shape:[(1-u)*(1-v),u*(1-v),u*v,(1-u)*v],area:dw,x:x+u*dx,y:y+v*dy});
      }
    }
    cells.push({x,y,dx,dy,nodes4});
  }
  return {n,stride,stiffness,pressure,cells,supports,supportNodes,cache:new Map(),nx:xs.length-1,ny:ys.length-1};
}

// Symmetric positive definite band matrix, index [i,i-j] in the lower band.
// No artificial clamps, weak springs or rotations are added for rigid modes.
function factor(mesh,p,active) {
  if(mesh.cache.has(active)) return mesh.cache.get(active);
  const {n,stride,supports}=mesh;
  const a=mesh.stiffness.slice();
  for(let i=0;i<supports.length;i++) if(active.charCodeAt(i)===49) {
    const s=supports[i], k=p.bedding*s.area;
    for(let j=0;j<4;j++) for(let l=0;l<4;l++) {
      const row=s.dofs[j],col=s.dofs[l];
      if(row>=col) a[row*stride+row-col]+=k*s.shape[j]*s.shape[l];
    }
  }
  for(let i=0;i<n;i++) {
    const diag=i*stride, start=Math.max(0,i-stride+1);
    let pivot=a[diag];
    for(let j=start;j<i;j++) {
      const r=diag+i-j, s=j*stride;
      let val=a[r];
      for(let off=1;off<=j-start;off++) val-=a[r+off]*a[s+off];
      const l=val/a[s];
      a[r]=l; pivot-=l*l;
    }
    if(!Number.isFinite(pivot) || pivot<=a[diag]*1e-11) return null;
    a[diag]=Math.sqrt(pivot);
  }
  // The full-contact factor is shared by all load placements on this mesh.
  if(mesh.cache.size>=3) mesh.cache.delete([...mesh.cache.keys()][1]);
  mesh.cache.set(active,a);
  return a;
}

function solveFactored(a,rhs,n,stride) {
  const u=rhs.slice();
  for(let i=0;i<n;i++) {
    const row=i*stride, span=Math.min(i,stride-1);
    let v=u[i];
    for(let d=1;d<=span;d++) v-=a[row+d]*u[i-d];
    u[i]=v/a[row];
  }
  for(let i=n-1;i>=0;i--) {
    const row=i*stride, v=u[i]/a[row], span=Math.min(i,stride-1);
    u[i]=v;
    for(let d=1;d<=span;d++) u[i-d]-=a[row+d]*v;
  }
  return u;
}

function patchLoad(mesh,rhs,site,p) {
  if(!site) return;
  const a=p.patch;
  for(const {x,y,dx,dy,nodes4} of mesh.cells) {
    const x0=Math.max(x,site.x), x1=Math.min(x+dx,site.x+a);
    const y0=Math.max(y,site.y), y1=Math.min(y+dy,site.y+a);
    if(x0>=x1 || y0>=y1) continue;
    // The integral of a bilinear shape over a rectangle equals area times
    // its value at the rectangle centroid; clipping retains the full load.
    const u=(.5*(x0+x1)-x)/dx, v=(.5*(y0+y1)-y)/dy;
    const f=p.pointLoad*(x1-x0)*(y1-y0)/(a*a);
    const fractions=[(1-u)*(1-v),u*(1-v),u*v,(1-u)*v];
    for(let i=0;i<4;i++) rhs[3*nodes4[i]]+=f*fractions[i];
  }
}

function response(mesh,p,u) {
  let stress=0, movement=0, shear=0, bound=0, stressAt=null, movementAt=null, shearAt=null, boundAt=null;
  for(const {x,y,dx,dy,nodes4} of mesh.cells) {
    const ids=nodes4.map(i=>i*3);
    const a=ids.map(i=>u[i+1]), b=ids.map(i=>u[i+2]), w=ids.map(i=>u[i]);
    // The bilinear rotations give affine curvature. Each stress tensor
    // component is affine; the largest absolute principal stress is convex,
    // so its supremum on this element is attained at a corner.
    for(let i=0;i<4;i++) {
      const j=i<2?0:3, j2=i<2?1:2, k=(i===0||i===3)?0:1, k2=k===0?3:2;
      const xx=(a[j2]-a[j])/dx, yy=(b[k2]-b[k])/dy;
      const xy=(a[k2]-a[k])/dy+(b[j2]-b[j])/dx;
      const f=E*p.ply/(2*(1-nu**2)), sx=f*(xx+nu*yy),sy=f*(yy+nu*xx), t=f*(1-nu)*xy/2;
      const principal=Math.abs((sx+sy)/2)+Math.hypot((sx-sy)/2,t);
      const coord={x:i===0||i===3?x:x+dx,y:i<2?y:y+dy};
      if(principal>stress) {stress=principal;stressAt=coord;}
      if(Math.abs(w[i])>movement) {movement=Math.abs(w[i]);movementAt=coord;}
      const gx=(w[j2]-w[j])/dx-(a[j]+a[j2])/2,gy=(w[k2]-w[k])/dy-(b[k]+b[k2])/2;
      const tau=1.5*shearFactor*E/(2*(1+nu))*Math.hypot(gx,gy);
      if(tau>shear) {shear=tau;shearAt=coord;}
      const principalBound=principal/2+Math.hypot(principal/2,tau);
      if(principalBound>bound) {bound=principalBound;boundAt=coord;}
    }
  }
  return {stressMPa:stress,deflectionMm:movement,shearMPa:shear,principalBoundMPa:bound,stressAt,movementAt,shearAt,boundAt};
}

function loadCase(mesh,p,site) {
  const {depth,width,patch,areaLoad,uniformLiveLoad,pointLoad}=p;
  const q=areaLoad+(site?0:uniformLiveLoad), P=site?pointLoad:0;
  const G=q*depth*width, total=G+P;
  const cx=(G*depth/2+P*(site?site.x+patch/2:0))/total;
  const cy=(G*width/2+P*(site?site.y+patch/2:0))/total;
  if(cx<=p.padStart || cx>=p.padEnd || cy<=p.padInset || cy>=width-p.padInset)
    return {stable:false,failureCode:'tipping',reason:'De lastresultante valt buiten het vlak tussen de uiterste druklijnen.'};
  const rhs=mesh.pressure.map(v=>v*q);
  patchLoad(mesh,rhs,site,p);
  const supports=mesh.supports;
  let active='1'.repeat(supports.length);
  for(let it=0;it<35;it++) {
    const a=factor(mesh,p,active);
    if(!a) return {stable:false,failureCode:'contact',reason:'Geen stabiel drukcontact op dit net.'};
    const u=solveFactored(a,rhs,mesh.n,mesh.stride);
    let next='', reaction=0, mx=0,my=0, pressure=0, contactArea=0, allArea=0;
    for(let i=0;i<supports.length;i++) {
      const s=supports[i],w=s.shape[0]*u[s.dofs[0]]+s.shape[1]*u[s.dofs[1]]+s.shape[2]*u[s.dofs[2]]+s.shape[3]*u[s.dofs[3]];
      const pressureHere=Math.max(0,w)*p.bedding;
      const force=pressureHere*s.area;
      // Within one nanometre of zero retain the current active set. The
      // independent force AND moment residuals still use compressive forces.
      next+=Math.abs(w)<=1e-9 ? active[i]:w>0?'1':'0';
      reaction+=force; mx+=force*s.x; my+=force*s.y;
      pressure=Math.max(pressure,pressureHere); allArea+=s.area;
      if(w>0) contactArea+=s.area;
    }
    if(next===active) {
      // Bilinear w has its extrema at element vertices, including every
      // outside corner of the true rectangular pad. Use these for peak p.
      for(const dof of mesh.supportNodes) pressure=Math.max(pressure,u[dof]*p.bedding);
      const equilibriumError=Math.max(Math.abs(reaction/total-1),Math.abs(mx-total*cx)/(total*depth),Math.abs(my-total*cy)/(total*width));
      if(!(equilibriumError<1e-5)) return {stable:false,failureCode:'equilibrium',reason:'Kracht- of momentevenwicht haalt de numerieke tolerantie.'};
      return {...response(mesh,p,u),stable:true,equilibriumError,contactPressureMPa:pressure,contactFraction:contactArea/allArea,
        reactionN:reaction,iterations:it+1};
    }
    active=next;
  }
  return {stable:false,failureCode:'contact',reason:'Drukcontact convergeert niet op dit net.'};
}

const labels={
  'front-left':'Neus · linkerhoek','front-middle':'Neus · midden','front-right':'Neus · rechterhoek',
  'back-left':'Achterrand · linkerhoek','back-middle':'Achterrand · midden','back-right':'Achterrand · rechterhoek',
  'side-left-middle':'Linker zijrand · midden','side-right-middle':'Rechter zijrand · midden','field-middle':'Plaatveld · midden','uniform':'Vlaklast'
};
function sites(p) {
  const {depth:d,width:w,patch:a}=p;
  return [['front-right',0,0],['front-middle',0,(w-a)/2],['back-right',d-a,0],['back-middle',d-a,(w-a)/2],
    ['side-right-middle',(d-a)/2,0],['field-middle',(d-a)/2,(w-a)/2],['uniform',null,null]];
}
const mirrors={'front-right':'front-left','back-right':'back-left','side-right-middle':'side-left-middle'};

function valid(p) {
  return ['width','depth','ply','plies','bedding','patch','padWidth'].every(k=>Number.isFinite(p[k])&&p[k]>0) &&
    Number.isInteger(p.plies) && p.plies<=8 && p.patch<=Math.min(p.width,p.depth) &&
    Number.isFinite(p.padInset) && p.padInset>=0 && p.padInset+p.padWidth<=p.width/2 &&
    Number.isFinite(p.padStart) && Number.isFinite(p.padEnd) && p.padStart>=0 && p.padEnd<=p.depth && p.padStart<p.padEnd &&
    ['areaLoad','pointLoad','uniformLiveLoad'].every(k=>Number.isFinite(p[k])&&p[k]>=0) &&
    p.areaLoad+p.uniformLiveLoad>0 && p.areaLoad+p.pointLoad>0;
}

export function solveGlassPlate(input) {
  const p={uniformLiveLoad:0,...input};
  const fail=reason=>({ok:false,reason,cases:[]});
  if(!valid(p)) return fail('Controleer plaatmaten, lastafdruk, positieve bedding, dragende bladen en belastingen.');
  if (glassCore) {
    // Successful JSON results omit the optional reason. Keep the public JS shape.
    const keys=['width','depth','ply','plies','bedding','patch','padWidth','padInset','padStart','padEnd',
      'areaLoad','pointLoad','uniformLiveLoad'];
    const result=JSON.parse(glassCore.glass_plate_json(JSON.stringify(p,keys)));
    if (result.ok) result.reason=undefined;
    return result;
  }
  const distinct=sites(p), cases=[];
  const length=Math.max(p.width,p.depth);
  const fine=Math.min(p.patch/2.5,p.padWidth/2.5,length/32,(p.padEnd-p.padStart)/2.5);
  if(length/fine>140) return fail('De lokale maat ten opzichte van het paneel vraagt een fijner net dan deze rekenkern ondersteunt.');
  const meshes=[], factors=[1.7,1,.62,.39];
  const meshAt=level=>{
    if(meshes.length<=level) meshes.push(makeMesh(p,fine*factors[level]));
    return meshes[level];
  };
  for(const [id,x,y] of distinct) {
    const site=x===null?null:{x,y};
    let prior=null, c={id,label:labels[id],converged:false};
    for(let level=0;level<factors.length;level++){
      const mesh=meshAt(level);
      if(!mesh) { c.reason='De gevraagde verfijning overschrijdt de beschikbare netgrootte.';c.failureCode='mesh';break; }
      const refined=loadCase(mesh,p,site);
      c={id,label:labels[id],...refined,mesh:{nx:mesh.nx,ny:mesh.ny},converged:false};
      if(!refined.stable) {
        if(refined.failureCode==='tipping') break;
        prior=refined;continue;
      }
      if(prior?.stable) {
        const difference=(a,b)=>Math.abs(a-b)/Math.max(a,b,1e-6);
        const stressChange=difference(prior.stressMPa,refined.stressMPa);
        const boundChange=difference(prior.principalBoundMPa,refined.principalBoundMPa);
        const pressureChange=difference(prior.contactPressureMPa,refined.contactPressureMPa);
        const displacementChange=difference(prior.deflectionMm,refined.deflectionMm);
        Object.assign(c,{stressChange,pressureChange,displacementChange,boundChange,
          convergence:Math.max(stressChange,boundChange,pressureChange,displacementChange),
          converged:Math.max(stressChange,boundChange,pressureChange)<=.15 && displacementChange<=.05});
        if(c.converged) break;
      }
      c.failureCode='mesh';c.reason='De laatste twee netten liggen niet binnen 15% voor spanning en druk en 5% voor verplaatsing.';
      prior=refined;
    }
    cases.push(c);
    if(mirrors[id]) {
      const mirrored={...c,id:mirrors[id],label:labels[mirrors[id]]};
      for(const key of ['stressAt','movementAt','shearAt','boundAt']) if(c[key]) mirrored[key]={x:c[key].x,y:p.width-c[key].y};
      cases.push(mirrored);
    }
  }
  const firstFailure=cases.find(c=>!c.converged);
  return {ok:!firstFailure,reason:firstFailure?.reason,cases,meshes:meshes.filter(Boolean).map(m=>({nx:m.nx,ny:m.ny})),
    model:'MITC4',E,nu,shearFactor};
}
