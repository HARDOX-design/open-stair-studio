import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import clip from 'polygon-clipping';
import {starterProject,generateStairGeometry} from '../src/stair.js';
import {buildStairDetails} from '../src/stair-details.js';
import {winderIssues} from '../src/winder.js';
import {devriesSingleQuarterSettings} from '../src/single-quarter-settings.js';

const source=JSON.parse(readFileSync(new URL('./testdata/devries-single-quarters.json',import.meta.url)));
const xy=p=>[p.x,p.y], distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
function segmentDistance(p,a,b){
  const u=b[0]-a[0],v=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*u+(p[1]-a[1])*v)/(u*u+v*v||1)));
  return distance(p,[a[0]+t*u,a[1]+t*v]);
}
function deviation(one,two){
  const half=(p,q)=>Math.max(...p.flatMap((a,i)=>{
    const b=p[(i+1)%p.length];
    return [a,[(a[0]+b[0])/2,(a[1]+b[1])/2]].map(v=>Math.min(...q.map((e,k)=>segmentDistance(v,e,q[(k+1)%q.length]))));
  }));
  return Math.max(half(one,two),half(two,one));
}
let worst=0;
for(const [name,base] of Object.entries(devriesSingleQuarterSettings))for(const hand of ['left','right']){
  const s={...starterProject.stair,...base,turnDirection:hand};
  const get=change=>generateStairGeometry({...s,...change},{projectIsometric:false});
  const g=get({}),details=buildStairDetails(s,g),boards=details.filter(d=>d.role==='riser');
  assert.equal(g.treads.length,15);
  assert.equal(boards.length,16);
  assert.equal(g.stringers.length,4);
  assert.equal(g.newels.length,1);
  assert.deepEqual(g.newels[0].connectedTreadIds,g.treads.slice(4,11).map(t=>t.id));
  const flip=hand==='left'?1:-1;
  function compare(points,ref){
    const value=deviation(points.map(p=>[p.x,flip*p.y]),ref);
    worst=Math.max(worst,value);assert(value<.002,name+'/'+hand+' '+value+' mm');
  }
  for(const [i,t] of g.treads.entries()){
    compare(t.points,source[name].treads[i]);
    assert(Math.abs(t.elevation-(i+1)*187.5)<1e-8);
  }
  for(const [i,p] of boards.entries()){
    const ref=source[name].boards[i], corrected=i===(name==='upper'?8:6);
    if(corrected) {
      // Reconstruct the sawn board independently from the scanned IFC
      // projections, including the 13 mm board and the entire upper tread.
      const [[expected]]=clip.intersection([ref],[source[name].treads[i]]);
      compare(p.planPoints,expected.slice(0,-1));
      const cut=p.riserCornerCut;
      assert.equal(cut.hostId,g.treads[i].id);
      assert(Math.abs(cut.areaMm2-(name==='upper'?1.15695:120.38619))<.001);
      for (const end of cut.edge) {
        const q=[end.x,flip*end.y];
        assert(source[name].treads[i].some((a,j,pts)=>segmentDistance(q,a,pts[(j+1)%pts.length])<.002));
      }
      const measured=source[name].lines[i];
      const front=Array.from({length:2},(_,j)=>[measured[2*j],flip*measured[2*j+1]]);
      const outline=p.planPoints.map(xy), lower=g.treads[i-1];
      for(const q of front){
        assert(outline.some(v=>distance(q,v)<.002),'volledige zichtlijn op bronmaat');
        assert(lower.points.some((a,j,pts)=>segmentDistance(q,xy(a),xy(pts[(j+1)%pts.length]))<.002),'achtercontact');
      }
      assert.equal(p.rearContact.hostId,lower.id);
      assert.equal(p.rearContact.overlapMm,38);
    }else{
      compare(p.planPoints,ref);
      assert.equal(p.riserCornerCut,undefined);
    }
    const z=p.faces.flat().map(v=>v.z);
    assert(Math.abs(Math.min(...z)-Math.max(0,i*187.5-38))<1e-7);
    assert(Math.abs(Math.max(...z)-((i+1)*187.5-38))<1e-7);
  }
  compare(g.floorNosingPlan,source[name].treads[15]);
  const cap=details.find(d=>d.role==='floorNosing');
  assert(Math.abs(cap.stockLengthMm-890)<1e-5 && Math.abs(cap.stockWidthMm-58)<1e-5);
  const nose=get({nosing:-8}), cutter=get({wel:39});
  for(const [i,t] of g.treads.entries()){
    // Radial treads change their width at the spindle when the nose moves.
    const signed=p=>p.x*t.direction.x+p.y*t.direction.y;
    assert(Math.abs(signed(nose.treads[i].frontEdge[0])-signed(t.frontEdge[0])-8)<.0001);
    assert(Math.abs(signed(cutter.treads[i].frontEdge[0])-signed(t.frontEdge[0]))<.0001);
  }
  for(const [key,delta] of [['singleQuarterOffsets',2],['singleQuarterRotations',.2]]){
    const edit=base[key].map((v,i)=>i===7?delta:v), changed=get({[key]:edit});
    assert.deepEqual(changed.treads.filter((t,i)=>deviation(t.points.map(xy),g.treads[i].points.map(xy))>.01).map(t=>t.level),[7,8]);
  }
  for(const size of [{outerLength:s.outerLength+100},{outerDepth:s.outerDepth+100},{[name+'NewelOffsetAcross']:4}]){
    const changed=get(size);assert.equal(changed.treads.length,15);
    assert.equal(changed.stringers.length,4);
    assert(Math.abs(changed.footprint.width-(size.outerLength??s.outerLength))<.001);
    assert(Math.abs(changed.footprint.depth-(size.outerDepth??s.outerDepth))<.001);
  }
  const housed=get({[name+'NewelHousing']:7});
  assert.equal(housed.newels[0].pockets.length,7);
  assert(housed.newels[0].volume<g.newels[0].volume);
  // Changing the width of the winding at the post can move, remove or
  // introduce a corner cut. Compare the full exposed plank in each design.
  for(const change of [{nosing:-8},{nosing:7},{wel:39},{riserThickness:18},
    {[name+'NewelHousing']:7},{singleQuarterRotations:base.singleQuarterRotations.map((v,i)=>i===8?.1:v)}]){
    const changed=get(change), blanks=get({...change,riserJoint:'butt'});
    for(const [i,t] of changed.treads.entries()){
      const bare=blanks.treads[i].riserSeat.points, upper=[t.points.map(xy)];
      const [[bearing]]=clip.intersection([bare.map(xy)],upper);
      assert(deviation(t.riserSeat.points.map(xy),bearing.slice(0,-1))<.002,`${name} ${hand} TD${i+1} bovencontact`);
    }
  }
  assert.equal(get({nosing:7}).treads.length,15);
  if(name==='upper') {
    // TD09 and TD10 cross on the walkable side of the post at +15 mm.
    assert.match(winderIssues({...s,nosing:15})[0],/trede 9/);
  }else assert.equal(get({nosing:15}).treads.length,15);
  for(const invalid of [{[name+'NewelOffsetAcross']:200},{risers:18},{singleQuarterOffsets:[1]},{winderCornerRebate:38},
    {singleQuarterOffsets:base.singleQuarterOffsets.map((v,i)=>i===7?330:v)}]){
    assert(winderIssues({...s,...invalid}).length,JSON.stringify(invalid));
    assert.equal(get(invalid).treads.length,0);
  }
}
console.log('Boven- en onderkwart links/rechts: 60 tredebladen, 64 stootborden en vier welstukken aan de bron gemeten, inclusief vier bijgewerkte spilkoppen onder de tredeachterrand. Grootste afwijking ten opzichte van de verwachte contour '+worst.toFixed(6)+' mm.');
