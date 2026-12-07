import Drawing from './workshop-dxf.js';

// Shared callouts for the drawing and the 1:1 DXF. Their arrows lie on an
// actual cut edge; the text sits outside the sawn outline.
export function landingNotchMarks(landing,connections) {
  if(!landing) return [];
  const minX=Math.min(...landing.points.map(p=>p.x)), maxX=Math.max(...landing.points.map(p=>p.x));
  const marks=[];
  for(const c of connections) for(const points of c.notchContours) {
    if(points.length<3) continue;
    const a=points[0],b=points[1];
    const centre={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    const left=centre.x<(minX+maxX)/2;
    marks.push({id:'U'+(marks.length+1),beamId:c.beamId,points,centre,left,
      x:left?minX-64:maxX+64,y:centre.y});
  }
  for(const left of [true,false]){
    let last=-Infinity;
    for(const mark of marks.filter(m=>m.left===left).sort((a,b)=>a.centre.y-b.centre.y)){
      mark.y=Math.max(mark.centre.y,last+38);
      last=mark.y;
    }
  }
  return marks;
}

export function createLandingFrameDxf(landing, members, joints, fasteners=[], connections=[]) {
  const drawing=new Drawing();
  drawing.setUnits('Millimeters');
  const minX=Math.min(...landing.points.map(p=>p.x));
  const minY=Math.min(...landing.points.map(p=>p.y));
  const maxY=Math.max(...landing.points.map(p=>p.y));
  const local=p=>[p.x-minX,p.y-minY];
  drawing.addLayer('OSS-BORDESPLAAT',Drawing.ACI.WHITE,'CONTINUOUS');
  drawing.setActiveLayer('OSS-BORDESPLAAT');
  drawing.drawPolyline(landing.points.map(local),true);
  const marks=landingNotchMarks(landing,connections);
  if(marks.length) {
    drawing.addLayer('OSS-BORDES-UITSPARINGEN',1,'CONTINUOUS');
    drawing.setActiveLayer('OSS-BORDES-UITSPARINGEN');
    for(const mark of marks) drawing.drawPolyline(mark.points.map(local),true);
    drawing.addLayer('OSS-BORDES-UITSPARINGSMERKEN',2,'CONTINUOUS');
    drawing.setActiveLayer('OSS-BORDES-UITSPARINGSMERKEN');
    for(const mark of marks) {
      const [x,y]=local(mark),[cx,cy]=local(mark.centre);
      drawing.drawLine(cx,cy,x,y);
      drawing.drawText(x+(mark.left?-5:5),y,18,0,mark.id,mark.left?'right':'left','middle');
    }
  }
  drawing.addLayer('OSS-RANDLIGGERS',3,'CONTINUOUS');
  drawing.setActiveLayer('OSS-RANDLIGGERS');
  for(const member of members) drawing.drawPolyline(member.points.map(local),true);
  drawing.addLayer('OSS-STUIKNADEN',2,'CONTINUOUS');
  drawing.setActiveLayer('OSS-STUIKNADEN');
  for(const joint of joints){
    const [x,y]=local(joint.position);
    drawing.drawLine(x-15,y,x+15,y);
    drawing.drawLine(x,y-15,x,y+15);
    drawing.drawText(x+20,y+20,30,0,joint.id,'left','middle');
  }
  drawing.addLayer('OSS-MERKEN',7,'CONTINUOUS');
  drawing.setActiveLayer('OSS-MERKEN');
  for(const member of members){
    const [x,y]=local(member.center);
    drawing.drawText(x,y,35,0,member.id,'center','middle');
  }
  drawing.addLayer('OSS-BOORPUNTEN-BUITENZIJDE',1,'CONTINUOUS');
  drawing.setActiveLayer('OSS-BOORPUNTEN-BUITENZIJDE');
  const sectionY=maxY-minY+250;
  const bottom=landing.elevation-landing.thickness-(members[0]?.thickness??0);
  for(const screw of fasteners){
    const x=screw.head.x-minX,y=sectionY+screw.head.z-bottom;
    drawing.drawLine(x-8,y,x+8,y);
    drawing.drawLine(x,y-8,x,y+8);
    drawing.drawText(x+12,y+12,22,0,screw.id,'left','middle');
  }
  drawing.drawText(0,sectionY-45,30,0,'Boorpunten buitenzijde randliggers A/B; hoogte vanaf onderkant raam.','left','middle');
  drawing.setActiveLayer('OSS-MERKEN');
  drawing.drawText(0,maxY-minY+120,40,0,
    `Bordespeil +${landing.elevation} mm; plaat ${landing.thickness} mm; bevestiging gebouw projectmatig.`,'left','middle');
  if(connections.length) {
    drawing.addLayer('OSS-BORDES-CONTACTEN',7,'CONTINUOUS');
    drawing.setActiveLayer('OSS-BORDES-CONTACTEN');
    drawing.drawText(0,-75,21,0,'Zaagcontour = OSS-BORDESPLAAT; U = uitsparing door het dek. Maten in mm.','left','middle');
    let row=0;
    for(const c of connections) for(const {memberId,areaMm2,grossAreaMm2} of c.contacts) {
      const ids=marks.filter(m=>m.beamId===c.beamId).map(m=>m.id).join(', ');
      const note=`${c.beamId} / ${memberId}  ${c.kind==='frame-seat'?'Zool op raam':'Kop tegen raam'}  Bruto ${Number(grossAreaMm2.toFixed(2))} mm2  Na frezen ${Number(areaMm2.toFixed(2))} mm2  Z raam ${Number(c.elevationMm.toFixed(2))} mm`;
      drawing.drawText(0,-120-34*row++,20,0,note+(ids?'  '+ids:''),'left','middle');
    }
  }
  return drawing.toDxfString();
}
