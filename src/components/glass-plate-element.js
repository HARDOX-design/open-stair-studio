// Constitutive constants for the individually bending, equal glass plies.
export const E = 70000, nu = .23, shearFactor = 5/6;
export let glassCore;
export function registerGlassCore(core) { glassCore = core; }
const signs = [[-1,-1],[1,-1],[1,1],[-1,1]];
const gauss = [-1/Math.sqrt(3),1/Math.sqrt(3)];

// Curvatures and transverse shear at one point. The MITC4 shear component
// parallel to each edge is tied at opposite edge midpoints and interpolated
// between them (Bathe & Dvorkin, IJNME 21, 1985, doi:10.1002/nme.1620210213).
function derivatives(dx,dy,xi,eta) {
  const b = Array.from({length:5},()=>new Float64Array(12));
  signs.forEach(([sx,sy],i)=>{
    const j=3*i;
    const nx=sx*(1+sy*eta)/(2*dx), ny=sy*(1+sx*xi)/(2*dy);
    b[0][j+1]=nx; b[1][j+2]=ny; b[2][j+1]=ny; b[2][j+2]=nx;
    b[3][j]=nx; b[3][j+1]=-(1+sy*eta)/4;
    b[4][j]=ny; b[4][j+2]=-(1+sx*xi)/4;
  });
  return b;
}

export function plateElementStiffness(dx,dy,p) {
  if (glassCore) return glassCore.glass_element(dx,dy,p.plies,p.ply);
  const flex=p.plies*E*p.ply**3/(12*(1-nu**2));
  const transverse=p.plies*shearFactor*E*p.ply/(2*(1+nu));
  const k=new Float64Array(144);
  for(const x of gauss) for(const y of gauss) {
    const [xx,yy,xy,sx,sy]=derivatives(dx,dy,x,y);
    for(let i=0;i<12;i++) for(let j=0;j<12;j++) {
      const bend=xx[i]*xx[j]+yy[i]*yy[j]+nu*(xx[i]*yy[j]+yy[i]*xx[j])+(1-nu)*xy[i]*xy[j]/2;
      k[i*12+j]+=(flex*bend+transverse*(sx[i]*sx[j]+sy[i]*sy[j]))*dx*dy/4;
    }
  }
  return k;
}
