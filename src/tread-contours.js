let core;

export function registerTreadContoursCore(generate) {
  core = generate;
}

export function treadContour(input, fallback) {
  return core ? core(input) : fallback();
}

export function handedTread(profile, right) {
  return treadContour({kind:'handed', profile, right}, () => {
    const points = profile.map(({x,y}) => ({x, y:right ? -y : y}));
    let area = points.reduce((sum,p,i) => {
      const q = points[(i+1) % points.length];
      return sum + (p.x*q.y - p.y*q.x);
    },0)/2;
    if(area < 0) { points.reverse(); area = -area; }
    const span = axis => points.length ? Math.max(...points.map(p=>p[axis])) - Math.min(...points.map(p=>p[axis])) : 0;
    return {points, area, length:span('x'), width:span('y')};
  });
}

/** First positive intersection with the physical tread outline, including side walls. */
export function rayDepth(origin,normal,path,tolerance,strict=false) {
  const depth=treadContour({kind:'rayDepth',origin,normal,path,tolerance,strict},()=>{
    let nearest=Infinity;
    for (const [i,a] of path.entries()) {
      const b=path[(i+1)%path.length],dx=b.x-a.x,dy=b.y-a.y;
      const det=normal.x*dy-normal.y*dx;
      if(Math.abs(det)<tolerance) continue;
      const u=((a.x-origin.x)*dy-(a.y-origin.y)*dx)/det;
      const v=((a.x-origin.x)*normal.y-(a.y-origin.y)*normal.x)/det;
      const inside=strict ? v>-tolerance && v<1+tolerance : v>=-tolerance && v<=1+tolerance;
      if(u>tolerance && inside) nearest=Math.min(nearest,u);
    }
    return nearest;
  });
  return depth ?? Infinity;
}
