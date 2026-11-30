import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import initialize from 'manifold-3d';
import {readProject} from '../src/project.js';
import {generateStairGeometry,inspectStair} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {prism} from '../src/components/solids.js';
import {tessellate} from '../src/ifc-tessellate.js';
import {createLandingFrameDxf} from '../src/landing-frame-dxf.js';

const kernel=await initialize();
kernel.setup();
const source=readProject(JSON.parse(readFileSync(new URL('../examples/kwartslag-bordes-achterrand.oss.json',import.meta.url))));
const stairs={...source.stair,landingStringerJoint:'frame'};
const near=(actual,expected,id,tolerance=.001)=>assert(Math.abs(actual-expected)<tolerance,id+' '+actual+' / '+expected);
function solid(part) {
  const coordinates=part.coordinates ? part :
    tessellate({faces:part.meshFaces??part.faces,label:part.id},p=>[p.x,p.y,p.z],{splitTJunctions:true});
  const mesh=new kernel.Mesh({numProp:3,vertProperties:Float32Array.from(coordinates.coordinates.flat()),
    triVerts:Uint32Array.from(coordinates.triangles.flat(),v=>v-1)});
  mesh.merge();
  return new kernel.Manifold(mesh);
}
function noClash(first,second,label) {
  const common=first.intersect(second);
  try{assert(Math.abs(common.volume())<1,label+' raakt '+common.volume()+' mm³');}
  finally{common.delete();}
}

function checkDrawing(g) {
  const landing=g.landings[0],connections=g.landingConnections;
  const dxf=createLandingFrameDxf(landing,g.landingFrame,g.landingJoints,g.landingFasteners,connections);
  const result=[],lines=dxf.split(/\r?\n/);
  let entity;
  for(let i=0;i<lines.length-1;i+=2) {
    const code=lines[i],value=lines[i+1];
    if(code==='0') {
      entity=value==='LWPOLYLINE'?{xy:[],layer:null,closed:false}:null;
      if(entity) result.push(entity);
    } else if(entity) {
      if(code==='8') entity.layer=value;
      if(code==='70') entity.closed=(Number(value)&1)!==0;
      if(code==='10') entity.xy.push([Number(value)]);
      if(code==='20') entity.xy.at(-1).push(Number(value));
    }
  }
  const x=Math.min(...landing.points.map(p=>p.x)),y=Math.min(...landing.points.map(p=>p.y));
  const local=points=>points.map(p=>[p.x-x,p.y-y]);
  const contours=layer=>result.filter(e=>e.layer===layer).map(e=>{
    assert(e.closed,layer);return e.xy;
  });
  assert.deepEqual(contours('OSS-BORDESPLAAT'),[local(landing.points)]);
  assert.deepEqual(contours('OSS-BORDES-UITSPARINGEN'),connections.flatMap(c=>c.notchContours.map(local)));
  for(const c of connections) for(const contact of c.contacts) {
    const annotation=lines.find(value=>value.includes(c.beamId+' / '+contact.memberId));
    assert(annotation?.includes('Na frezen '+Number(contact.areaMm2.toFixed(2))+' mm2'));
    assert(annotation.includes('Bruto '+Number(contact.grossAreaMm2.toFixed(2))+' mm2'));
  }
}

let count=0;
for(const type of ['quarter_turn','landing','half_turn']) for(const turnDirection of ['left','right']) {
  for(const [landingThickness,nosing] of [[40,0],[65,25],[80,60]]) {
    const stair={...stairs,type,turnDirection,landingThickness,nosing};
    const model={...source,stair},g=generateStairGeometry(stair);
    const errors=inspectStair(model,g).filter(f=>f.level==='error'&&f.reference==='Geometrische invoer');
    assert.deepEqual(errors,[]);
    const [landing]=g.landings, deckZ=landing.elevation-landingThickness;
    const w=buildWorkshop(g,model);
    assert.deepEqual(w.housings.issues,[]);
    assert.deepEqual(w.riserJoinery.issues,[]);
    checkDrawing(w);
    const parts=[...g.stringers,...g.landingFrame,landing,...w.detailParts.filter(p=>p.role==='riser')];
    const bodies=new Map();
    try {
      for(const p of parts) bodies.set(p.id,solid(w.finishedTimber.get(p.id)??p));
      for(const c of g.landingConnections) {
        const beam=g.stringers.find(b=>b.id===c.beamId);
        const machined=w.landingConnections.find(item=>item.beamId===c.beamId);
        assert(c.contactAreaMm2>0 && c.contacts.every(v=>v.areaMm2>0),'no contact '+beam.id);
        assert(machined.contactAreaMm2>0 && machined.contactAreaMm2<=c.contactAreaMm2+.001);
        near(machined.grossContactAreaMm2,c.contactAreaMm2,'gross contact before machining');
        if(type==='quarter_turn' && nosing===25 && c.kind==='end-face')
          near(machined.contactAreaMm2,6377.6,'machined contact net of full profile grooves');
        near(c.contacts.reduce((s,v)=>s+v.areaMm2,0),c.contactAreaMm2,'total contact');
        near(c.elevationMm,deckZ,'rim top');
        const body=bodies.get(beam.id);
        for(const part of parts.filter(p=>p.id!==beam.id)) noClash(body,bodies.get(part.id),type+' '+beam.id+' / '+part.id);
        if(c.kind==='frame-seat') near(Math.min(...beam.vertices.map(p=>p.z)),deckZ,'sole seat '+beam.id);
        if(type==='quarter_turn' && nosing===25 && c.kind==='frame-seat') {
          assert(c.notchContours.length>0);
          const width=beam.side===(turnDirection==='left'?1:-1) ? 32 : 50;
          near(c.contactAreaMm2,75*width,'quarter bearing '+beam.id);
        }
      }
      for(const member of g.landingFrame) for(const part of w.detailParts.filter(p=>p.role==='riser'))
        noClash(bodies.get(member.id),bodies.get(part.id),type+' '+member.id+' / '+part.id);
      const deck=solid({id:landing.id,faces:prism(landing.points,deckZ,landing.elevation)});
      try{near(deck.volume()/1e9,landing.volume,'plate net volume',1e-8);}
      finally{deck.delete();}
      count++;
    } finally {for(const body of bodies.values()) body.delete();}
  }
}
// An offset moving the inner foot beyond the actual rail has no contact;
// a short corner can also bring the two *physical* cheeks into one another.
function issues(changes) {
  const stair={...stairs,...changes},model={...source,stair};
  return inspectStair(model,generateStairGeometry(stair)).filter(f=>f.level==='error').map(f=>f.title);
}
assert(issues({nosing:-45}).includes('Boom mist het bordesraam'));
assert(issues({landingLength:900}).includes('Boomkop en wangvoet overlappen'));
for(const turnDirection of ['left','right']) {
  const stair={...stairs,turnDirection,stringerLeft:'cut'};
  const g=generateStairGeometry(stair);
  assert(g.landingConnections.length===2 && g.landingConnections.every(c=>c.beamId.endsWith('-R') && c.contactAreaMm2>0));
  const legacy=generateStairGeometry({...stair,landingStringerJoint:'deck'});
  assert.deepEqual(legacy.landingConnections,[]);
  assert.deepEqual(g.treads,legacy.treads,'walking line and treads stay on their original stations');
}
console.log(count+' volledige houten bordesmodellen op raakvlak, plaatuitsparingen, netto volume, 3D-intersecties en teruggelezen DXF-contouren gecontroleerd.');
