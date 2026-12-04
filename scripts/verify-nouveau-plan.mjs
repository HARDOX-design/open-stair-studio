import assert from 'node:assert/strict';
import {nouveauPoint} from '../src/components/nouveau-plan.js';

const base = {risers:18,radius:420,width:1250,sweep:180,going:240,elongation:180,flare:240};
for(const plan of ['arc','reverse','ellipse']) {
  const count=base.risers-1;
  const left=nouveauPoint({...base,plan,turn:'left'});
  const right=nouveauPoint({...base,plan,turn:'right'});
  for(let k=0;k<=200;k++) {
    const t=count*k/200;
    const inside=left(t,base.radius,0),outside=left(t,base.radius+base.width,0);
    const mirror=right(t,base.radius+base.width,0);
    assert.deepEqual(mirror,{x:outside.x,y:-outside.y,z:0});
    const expected=base.width+base.flare*Math.max(0,1-3*t/count)**2;
    assert.ok(Math.abs(Math.hypot(outside.x-inside.x,outside.y-inside.y)-expected)<1e-8);
  }
  const mid=count/2,r=base.radius+base.width/2,h=1e-5;
  const a=left(mid-h,r,0),b=left(mid,r,0),c=left(mid+h,r,0);
  assert.ok(Math.hypot(a.x+c.x-2*b.x,a.y+c.y-2*b.y)<1e-6);
}
console.log('Drie plattegronden gecontroleerd op spiegeling, breedte en raaklijn bij halve vlucht.');
