import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as IFC from 'web-ifc';
import {applySingleQuarterReference, editSession, parseInput, readProject, startSession, undoSession} from '../src/project.js';
import {generateStairGeometry, stairForSystem} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';

const api=new IFC.IfcAPI();
await api.Init();
for(const [variant,file] of [['upper','bovenkwart'],['lower','onderkwart']]){
  const example=new URL('../examples/'+file+'-de-vries.oss.json',import.meta.url);
  for(const hand of ['left','right']){
    const initial=readProject(JSON.parse(readFileSync(example,'utf8')));
    initial.stair.turnDirection=hand;
    const other=applySingleQuarterReference(startSession(initial),variant==='lower'?'upper':'lower');
    const restored=applySingleQuarterReference(other,variant);
    assert.equal(undoSession(restored).model,other.model);
    assert.equal(restored.model.bim.modelId,initial.bim.modelId);
    assert.deepEqual(restored.model.project,initial.project);
    assert.equal(restored.model.stair.turnDirection,hand);
    const offsets=Array(16).fill(0),rotations=Array(16).fill(0);
    offsets[7]=2;
    rotations[7]=0.1;
    const moved=editSession(restored,'stair','singleQuarterOffsets',parseInput('stair','singleQuarterOffsets',offsets));
    const adjusted=editSession(moved,'stair','singleQuarterRotations',parseInput('stair','singleQuarterRotations',rotations));
    const loaded=readProject(JSON.parse(JSON.stringify(adjusted.model)));
    const geometry=generateStairGeometry(loaded.stair);
    const reference=generateStairGeometry(initial.stair);
    assert.deepEqual(geometry.treads.flatMap((t,i)=>JSON.stringify(t.points)===JSON.stringify(reference.treads[i].points)?[]:[i+1]),[7,8]);
    const {bytes}=createIfc4WithApi(api,loaded,geometry);
    const {data}=createIfcxWithApi(api,bytes);
    const pset=data.map(n=>n.attributes['openaec::ifc4::element']?.propertySets?.Pset_OpenStairStudio_Design).find(Boolean);
    assert.equal(pset.SingleQuarterLayout.value,variant);
    assert.equal(pset.DesignOuterLength_mm.value,loaded.stair.outerLength);
    assert.equal(pset.DesignOuterDepth_mm.value,loaded.stair.outerDepth);
    assert.equal(pset.TurnDirection.value,hand);
    assert(!('MiddleStraightOffset_mm' in pset));
    for(let i=0;i<16;i++){
      const prefix='RiserLine'+String(i+1).padStart(2,'0');
      assert.equal(pset[prefix+'Offset_mm'].value,offsets[i]);
      assert(Math.abs(pset[prefix+'Rotation'].value-rotations[i]*Math.PI/180)<1e-12);
    }
    assert.equal(stairForSystem(loaded.stair,'glass').singleQuarterModel,'automatic');
    assert.equal(undoSession(moved).model.stair.singleQuarterOffsets[7],0);
    for (const type of ['none','housed']) {
      const model={...initial, joinery:{...initial.joinery,type}};
      const {bytes}=createIfc4WithApi(api,model,type==='none'?reference:buildWorkshop(reference,model));
      const nodes=createIfcxWithApi(api,bytes).data;
      const cut=nodes.filter(n=>n.attributes['openaec::ifc4::element']?.propertySets?.OSS_Stootbordkop);
      assert.equal(cut.length,1);
      const src=cut[0].attributes['openaec::ifc4::element'];
      const hostId=initial.stair.mark+(variant==='upper'?'-TD-09':'-TD-07');
      assert.equal(src.Tag,hostId+'-SB');
      const props=src.propertySets.OSS_Stootbordkop;
      assert.equal(props.Boventrede.value,hostId);
      assert.equal(props.Zaagkantlengte_mm.unit,'MILLIMETRE');
      assert(Math.abs(props.Zaagkantlengte_mm.value-(variant==='upper'?2.429:20.169))<0.001);
      assert.equal(props.AfgenomenDoorsnede_m2.unit,'SQUARE_METRE');
      assert(Math.abs(props.AfgenomenDoorsnede_m2.value*1e6-(variant==='upper'?1.157:120.386))<0.001);
      const host=nodes.find(n=>n.attributes['openaec::ifc4::element']?.Tag===hostId);
      assert(host.attributes['openaec::ifc4::element'].connections.some(c=>c.target===cut[0].path && c.name.endsWith('__butt-contact')));
      const {points,faceVertexIndices}=cut[0].attributes['usd::usdgeom::mesh'];
      const top=Math.max(...points.map(p=>p[2])), bottom=Math.min(...points.map(p=>p[2]));
      let area=0;
      for (let j=0;j<faceVertexIndices.length;j+=3) {
        const [a,b,c]=faceVertexIndices.slice(j,j+3).map(k=>points[k]);
        if ([a,b,c].every(p=>Math.abs(p[2]-top)<1e-8))
          area+=Math.abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]))/2;
      }
      const net=src.quantitySets.Qto_PlateBaseQuantities.NetVolume;
      assert.equal(net.unit,'CUBIC_METRE');
      assert(Math.abs(net.value-area*(top-bottom))<1e-8);
    }
  }
}
for(const field of ['singleQuarterOffsets','singleQuarterRotations']){
  assert.throws(()=>parseInput('stair',field,[1]));
  assert.throws(()=>parseInput('stair',field,[...Array(15).fill(0),Infinity]));
}
console.log('Boven- en onderkwart behouden project, hand, buitenmaten en 16 bewerkbare stootbordlijnen bij opslaan en overdracht door IFC4 en IFCX.');
