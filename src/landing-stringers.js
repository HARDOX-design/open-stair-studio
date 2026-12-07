import clipping from './contour-boolean.js';

const eps=1e-6;
const ring=points=>[points.map(({x,y})=>[x,y])];
const rect=(x0,y0,x1,y1)=>[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];
const limit=(points,axis)=>[Math.min(...points.map(p=>p[axis])),Math.max(...points.map(p=>p[axis]))];
const overlap=([a,b],[c,d])=>Math.max(0,Math.min(b,d)-Math.max(a,c));
const signedArea=loop=>loop.reduce((sum,p,i)=>{
  const q=loop[(i+1)%loop.length]; return sum+p[0]*q[1]-q[0]*p[1];
},0)/2;
const area=polys=>polys.reduce((sum,rings)=>sum+Math.abs(rings.reduce((a,r)=>a+signedArea(r),0)),0);

export function usesLandingTrimmer(stair) {
  return stair.landingStringerJoint==='frame' && stair.landingFrame==='perimeter' &&
    (stair.stringerLeft!=='cut' || stair.stringerRight!=='cut') &&
    ['landing','quarter_turn','half_turn'].includes(stair.type);
}

// Project the material of a closed straight stringer lying in the depth of
// the decking. Its section is extruded across a constant width and the flight
// is axis-aligned. The projection through the slab is therefore a rectangle.
function deckNotch(beam,base,top) {
  if (!beam.vertices.some(p=>p.z>base+eps) || !beam.vertices.some(p=>p.z<top-eps)) return [];
  const points=beam.vertices.filter(p=>p.z>=base-eps && p.z<=top+eps);
  for(const face of beam.meshFaces) for(let i=0;i<face.length;i++) {
    const a=face[i],b=face[(i+1)%face.length];
    for(const z of [base,top]) if((a.z<z)!==(b.z<z)) {
      const t=(z-a.z)/(b.z-a.z);
      points.push({x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y)});
    }
  }
  if(!points.length) return [];
  const [x0,x1]=limit(points,'x'),[y0,y1]=limit(points,'y');
  return x1-x0>eps && y1-y0>eps ? rect(x0,y0,x1,y1) : [];
}

// For two perpendicular flights the heights each cheek covers over the
// common plan rectangle depend on independent stations (incoming X, outgoing
// Y). The two height intervals therefore give an exact intersection test.
function heightsInStrip(beam,axis,a,b) {
  const z=beam.vertices.filter(p=>p[axis]>=a-eps && p[axis]<=b+eps).map(p=>p.z);
  for(const face of beam.meshFaces) for(let i=0;i<face.length;i++) {
    const p=face[i],q=face[(i+1)%face.length];
    for(const station of [a,b]) if((p[axis]<station)!==(q[axis]<station))
      z.push(p.z+(q.z-p.z)*(station-p[axis])/(q[axis]-p[axis]));
  }
  return [Math.min(...z),Math.max(...z)];
}

export function quarterCheekClashes(beams) {
  const clashes=[];
  for(const lower of beams.filter(b=>b.flightIndex===0)) for(const upper of beams.filter(b=>b.flightIndex===1)) {
    const xy=['x','y'].map(axis=>{
      const l=limit(lower.points,axis),u=limit(upper.points,axis);
      return [Math.max(l[0],u[0]),Math.min(l[1],u[1])];
    });
    if(xy.every(([lo,hi])=>hi-lo>eps) &&
        overlap(heightsInStrip(lower,'x',...xy[0]),heightsInStrip(upper,'y',...xy[1]))>eps)
      clashes.push([lower.id,upper.id]);
  }
  return clashes;
}

export function trimLandingForStringers(landing,beams,rim) {
  const top=landing.elevation,base=top-landing.thickness;
  let plate=[ring(landing.points)];
  const connections=[];
  for(const beam of beams.filter(b=>b.profile!=='cut')) {
    const incoming=beam.flightIndex===0;
    const contacts=[];
    if(incoming) {
      const end=limit(beam.vertices,'x')[1];
      const face=beam.vertices.filter(p=>Math.abs(p.x-end)<eps);
      for(const member of rim) {
        if(Math.abs(limit(member.points,'x')[0]-end)>eps) continue;
        const area=overlap(limit(member.points,'y'),limit(face,'y'))*
          overlap([member.elevation-member.thickness,member.elevation],limit(face,'z'));
        if(area>eps) contacts.push({memberId:member.id,areaMm2:area,grossAreaMm2:area});
      }
    } else {
      const sole=beam.meshFaces.find(face=>face.length>=3 && face.every(p=>Math.abs(p.z-base)<eps));
      for(const member of rim) {
        if(!sole) break;
        const contact=area(clipping.intersection(ring(sole),ring(member.points)));
        if(contact>eps) contacts.push({memberId:member.id,areaMm2:contact,grossAreaMm2:contact});
      }
    }
    const envelope=deckNotch(beam,base,top);
    const notches=envelope.length ? clipping.intersection(plate,ring(envelope)) : [];
    if(notches.length) plate=clipping.difference(plate,ring(envelope));
    const notchContours=notches.map(p=>p[0].slice(0,-1).map(([x,y])=>({x,y})));
    const contactAreaMm2=contacts.reduce((sum,c)=>sum+c.areaMm2,0);
    connections.push({beamId:beam.id,landingId:landing.id,kind:incoming?'end-face':'frame-seat',
      elevationMm:base,contacts,memberIds:contacts.map(c=>c.memberId),
      contactAreaMm2,grossContactAreaMm2:contactAreaMm2,notchContours});
  }
  const usable=plate.length===1 && plate[0].length===1;
  if(usable) {
    const points=plate[0][0].slice(0,-1).map(([x,y])=>({x,y}));
    const [x0,x1]=limit(points,'x'),[y0,y1]=limit(points,'y');
    const deckArea=area(plate);
    Object.assign(landing,{points,length:x1-x0,width:y1-y0,area:deckArea,
      volume:deckArea*landing.thickness/1e9,blankVolume:(x1-x0)*(y1-y0)*landing.thickness/1e9,
      svgPoints:points.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ')});
  }
  return {connections,usable};
}

// The deck opening follows the outside of the cheek. The bearing surface,
// however, loses the portions removed by tread housings and riser grooves.
// Coplanar triangles of a closed machined solid partition the remaining face.
export function machinedLandingConnections(geometry,finishedTimber) {
  return (geometry.landingConnections??[]).map(connection=>{
    const mesh=finishedTimber.get(connection.beamId);
    if(!mesh) return connection;
    const end=connection.kind==='end-face';
    const axis=end?'x':'z', u=end?'y':'x', v=end?'z':'y';
    const contacts=[];
    for(const contact of connection.contacts) {
      const member=geometry.landingFrame.find(item=>item.id===contact.memberId);
      const plane=end?limit(member.points,'x')[0]:member.elevation;
      const [u0,u1]=limit(member.points,u);
      const [v0,v1]=end?[member.elevation-member.thickness,member.elevation]:limit(member.points,'y');
      const receiver=ring(rect(u0,v0,u1,v1));
      let remaining=0;
      for(const face of mesh.faces) {
        if(!face.every(p=>Math.abs(p[axis]-plane)<.001)) continue;
        const triangle=[face.map(p=>[p[u],p[v]])];
        remaining+=area(clipping.intersection(triangle,receiver));
      }
      if(remaining>eps) contacts.push({...contact,areaMm2:Math.min(remaining,contact.grossAreaMm2)});
    }
    return {...connection,contacts,memberIds:contacts.map(c=>c.memberId),
      contactAreaMm2:contacts.reduce((sum,c)=>sum+c.areaMm2,0)};
  });
}
