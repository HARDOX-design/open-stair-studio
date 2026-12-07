// A flower cell in the vertical panel plane. The enclosed openings leave a
// connected positive silhouette of the stalk, falls and upright petals.
export function irisOpenings(local,index,count) {
  function leaf(a,c,b,d) {
    const arc=(a,c,b)=>Array.from({length:16},(_,i)=>{
      const t=i/16,s=1-t;
      return [0,1].map(k=>s*s*a[k]+2*s*t*c[k]+t*t*b[k]);
    });
    let loop=[...arc(a,c,b),...arc(b,d,a)].map(([x,y])=>local((index+(index%2?1-x:x))/count,y));
    const area=loop.reduce((sum,q,i)=>{const n=loop[(i+1)%loop.length];return sum+q[0]*n[1]-q[1]*n[0];},0);
    return area>0?loop.reverse():loop;
  }
  return [
    leaf([.48,.08],[.26,.12],[.08,.41],[.38,.34]),
    leaf([.52,.17],[.57,.40],[.89,.51],[.83,.29]),
    leaf([.47,.36],[.21,.34],[.10,.66],[.38,.61]),
    leaf([.50,.49],[.36,.63],[.48,.93],[.60,.72]),
    leaf([.37,.64],[.18,.67],[.09,.86],[.32,.82]),
    leaf([.62,.65],[.63,.85],[.88,.89],[.82,.70]),
    leaf([.55,.47],[.69,.55],[.91,.54],[.74,.65])
  ];
}

// Shortest material bridge between distinct polygonal cut contours, in the
// same flat coordinates as the DXF. Motifs are disjoint by construction.
export function cutSpacing(contours) {
  const edges=contours.map(loop=>loop.map((a,i)=>[a,loop[(i+1)%loop.length]]));
  const box=contours.map(loop=>[Math.min(...loop.map(q=>q[0])),Math.max(...loop.map(q=>q[0])),Math.min(...loop.map(q=>q[1])),Math.max(...loop.map(q=>q[1]))]);
  let best=Infinity;
  function distance(p,a,b) {
    const x=b[0]-a[0],y=b[1]-a[1];
    const t=Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y||1)));
    return (p[0]-a[0]-t*x)**2+(p[1]-a[1]-t*y)**2;
  }
  for(let i=0;i<edges.length;i++)for(let j=0;j<i;j++){
    const a=box[i],b=box[j];
    if(Math.max(0,a[0]-b[1],b[0]-a[1])**2+Math.max(0,a[2]-b[3],b[2]-a[3])**2>=best)continue;
    for(const [p,q] of edges[i])for(const [r,s] of edges[j]){
      best=Math.min(best,distance(p,r,s),distance(q,r,s),distance(r,p,q),distance(s,p,q));
    }
  }
  return Math.sqrt(best);
}
