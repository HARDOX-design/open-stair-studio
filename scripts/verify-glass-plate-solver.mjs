import assert from 'node:assert/strict';
import {solveGlassPlate} from '../src/components/glass-plate-solver.js';
import {plateElementStiffness} from '../src/components/glass-plate-element.js';

function near(a,b,tol,message) {
  assert.ok(Number.isFinite(a) && Math.abs(a-b)<=tol, (message??'')+' '+a+' vs '+b);
}

// Independent simply supported square with q=q0*sin(pi*x/L)*sin(pi*y/L).
// All edges have w=0 and tangential rotation zero, free normal rotation.
// Its one Fourier mode gives a closed Reissner–Mindlin solution including
// both bending and shear. Assemble the real production element in an
// independent dense grid, constrain the edge DOFs by elimination, and
// solve via a local dense Cholesky implementation.
function navierSquare(n,ply) {
  const L=600,h=L/n,q0=.01, k=plateElementStiffness(h,h,{ply,plies:2});
  const map=new Map(),node=(i,j)=>3*((n+1)*j+i);
  for(let j=0;j<=n;j++) for(let i=0;i<=n;i++){
    const x=i===0||i===n,y=j===0||j===n;
    if(!x&&!y) map.set(node(i,j),map.size);
    if(!y) map.set(node(i,j)+1,map.size);
    if(!x) map.set(node(i,j)+2,map.size);
  }
  const dofs=map.size,K=Array.from({length:dofs},()=>new Float64Array(dofs)),f=new Float64Array(dofs);
  const quad=[[-Math.sqrt(3/5),5/9],[0,8/9],[Math.sqrt(3/5),5/9]];
  for(let i=0;i<n;i++) for(let j=0;j<n;j++){
    const keys=[node(i,j),node(i+1,j),node(i+1,j+1),node(i,j+1)].flatMap(v=>[v,v+1,v+2].map(k=>map.get(k)));
    for(let a=0;a<12;a++) for(let b=0;b<12;b++) if(keys[a]!=null && keys[b]!=null) K[keys[a]][keys[b]]+=k[12*a+b];
    for(const [gx,wx] of quad) for(const [gy,wy] of quad){
      const x=(gx+1)/2,y=(gy+1)/2, q=q0*Math.sin(Math.PI*(i+x)/n)*Math.sin(Math.PI*(j+y)/n);
      const shapes=[(1-x)*(1-y),x*(1-y),x*y,(1-x)*y];
      for(let m=0;m<4;m++) if(keys[3*m]!=null) f[keys[3*m]]+=q*shapes[m]*wx*wy*h*h/4;
    }
  }
  for(let i=0;i<dofs;i++) for(let j=0;j<=i;j++) {
    let v=K[i][j];
    for(let k=0;k<j;k++) v-=K[i][k]*K[j][k];
    K[i][j]=i===j?Math.sqrt(v):v/K[j][j];
  }
  for(let i=0;i<dofs;i++){
    for(let j=0;j<i;j++) f[i]-=K[i][j]*f[j];
    f[i]/=K[i][i];
  }
  for(let i=dofs-1;i>=0;i--){
    for(let j=i+1;j<dofs;j++) f[i]-=K[j][i]*f[j];
    f[i]/=K[i][i];
  }
  const wave=2*(Math.PI/L)**2;
  const D=2*70000*ply**3/(12*(1-.23**2)), S=(5/6)*2*ply*70000/(2*(1+.23));
  const exact=q0/(D*wave**2)+q0/(S*wave);
  return Math.abs(f[map.get(node(n/2,n/2))]/exact-1);
}
for(const ply of [2,20]) {
  const coarse=navierSquare(4,ply),fine=navierSquare(12,ply);
  assert(fine<.01 && fine<coarse*.2,'Navier convergence '+[ply,coarse,fine]);
  console.log('Simply supported sinusoidal square, ply',ply,'mm: relative errors',coarse,fine);
}

const base={width:1022.64,depth:266.99,padStart:19.99,padEnd:264.99,padInset:22,padWidth:52.56,
  ply:20,plies:2,bedding:1,patch:50,areaLoad:.001,pointLoad:1000,uniformLiveLoad:.002};
const model=solveGlassPlate(base);
assert.equal(model.ok,true,model.reason);
assert.equal(model.cases.length,10);
for(const c of model.cases) {
  assert(c.converged && c.stable && c.equilibriumError<1e-5,c.id);
  assert(c.principalBoundMPa>=c.stressMPa && c.contactFraction>0 && c.contactFraction<=1);
  near(c.reactionN,base.width*base.depth*(c.id==='uniform'?.003:.001)+(c.id==='uniform'?0:1000),.001,c.id);
}
const by=(model,id)=>model.cases.find(c=>c.id===id);
const right=by(model,'front-right'),left=by(model,'front-left');
near(left.stressMPa,right.stressMPa,1e-12);
near(left.movementAt.y+right.movementAt.y,base.width,1e-12);
assert(left.contactFraction<.9,'Corner load must lift parts of these compression-only pads.');
const full={...base,depth:200,width:280,padStart:0,padEnd:200,padInset:0,padWidth:140,bedding:2,pointLoad:0};
const floating=solveGlassPlate(full);
const uniform=by(floating,'uniform');
near(uniform.deflectionMm,.003/full.bedding,1e-9,'uniform full bedding');
near(uniform.contactPressureMPa,.003,1e-8);
assert(uniform.stressMPa<.00001 && uniform.converged);
const tilted=solveGlassPlate({...base,depth:180,padStart:55,padEnd:150,areaLoad:.00001,patch:30});
assert.equal(by(tilted,'front-right').failureCode,'tipping');
const crest=solveGlassPlate({...base,depth:79.52,padEnd:69.42,padInset:21.86,width:1022.36});
// Independent Kirchhoff/Morley + unilateral contact comparison by Astra.
// At 2 mm mesh: 6.69023 mm / 2.22792 MPa on the near-tipping front corner.
const corner=by(crest,'front-right');
near(corner.deflectionMm,6.69023,.22);
near(corner.contactPressureMPa,2.22792,.08);
for(const bad of [{padStart:null},{padEnd:'150'},{plies:0},{bedding:0},{patch:500},{areaLoad:-1},{padInset:Infinity}])
  assert.deepEqual(solveGlassPlate({...base,...bad}).cases,[]);
console.log('MITC4 plate: Fourier reference, hydrostatic solution, unilateral lift-off, force/moment balance, tipping and mirrored load cases verified.');
