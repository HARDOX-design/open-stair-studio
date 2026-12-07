import { fixture } from './cnc-fixture.js';

// Mount each loose ply with its stair-facing surface up. In the unfolded
// plane, material follows its own neutral radius. Rotate the foot-to-head
// chord onto machine X so stock sizes also describe a practical plank.
export function planLayerFixture(plan,section) {
  const sign=plan.hand*(plan.sideRole==='inner'?1:-1);
  const frame=fixture({kind:'layerFrame',section,sign});
  if(frame) {
    const {c,s,left,bottom,lengthMm,widthMm}=frame;
    return {lengthMm,widthMm,toLocal:p=>({x:c*p.x+s*sign*p.y-left,y:-s*p.x+c*sign*p.y-bottom})};
  }
  const n=section.length/2;
  const foot=(section[0].y+section.at(-1).y)/2;
  const head=(section[n-1].y+section[n].y)/2;
  const angle=Math.atan2(sign*(head-foot),section[n-1].x-section[0].x);
  const c=Math.cos(angle),s=Math.sin(angle);
  const rotate=p=>({x:c*p.x+s*sign*p.y,y:-s*p.x+c*sign*p.y});
  const points=section.map(rotate);
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const left=Math.min(...xs),bottom=Math.min(...ys);
  return {lengthMm:Math.max(...xs)-left,widthMm:Math.max(...ys)-bottom,
    toLocal(p) {const q=rotate(p);return {x:q.x-left,y:q.y-bottom};}};
}
