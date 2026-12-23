import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as IFC from 'web-ifc';
import initManifold from 'manifold-3d';
import { readProject } from '../src/project.js';
import { generateStairGeometry } from '../src/stair.js';
import { buildWorkshop } from '../src/workshop.js';
import { createIfc4WithApi } from '../src/ifc-export-core.js';
import { createIfcxWithApi } from '../src/ifcx-export.js';

const kernel=await initManifold();
kernel.setup();
const api=new IFC.IfcAPI();
await api.Init();
const model=readProject(JSON.parse(readFileSync(new URL('../examples/kwartslag-bordes-achterrand.oss.json',import.meta.url))));

// Reconstruct independent solids from the IFCX triangles in metres after
// reopening IFC4. Weld presentation vertices shared by adjacent facets.
function solidOf(node) {
  const {points,faceVertexIndices}=node.attributes['usd::usdgeom::mesh'];
  const mesh=new kernel.Mesh({numProp:3,vertProperties:Float32Array.from(points.flat()),
    triVerts:Uint32Array.from(faceVertexIndices)});
  mesh.merge();
  const solid=new kernel.Manifold(mesh);
  assert.equal(solid.status(),'NoError',node.path);
  return solid;
}

let joints=0;
for(const type of ['quarter_turn','half_winder']) for(const turnDirection of ['left','right']) {
  const m={...model,stair:{...model.stair,type,turnDirection,nosing:turnDirection==='left'?25:-15}};
  const workshop=buildWorkshop(generateStairGeometry(m.stair),m);
  assert.deepEqual(workshop.housings.issues,[]);
  assert.deepEqual(workshop.riserJoinery.issues,[]);
  const layer=createIfcxWithApi(api,createIfc4WithApi(api,m,workshop).bytes);
  const nodes=new Map(layer.data.map(n=>[n.attributes['openaec::ifc4::element']?.Tag,n]));
  const hosts=new Map();
  try {
    for(const [id,cut] of workshop.finishedTimber){
      const solid=solidOf(nodes.get(id));
      hosts.set(id,solid);
      assert(Math.abs(solid.volume()-cut.volume)<2e-7,id+' net volume');
    }
    for(const board of workshop.detailParts.filter(p=>p.role==='riser')) {
      const node=nodes.get(board.id),solid=solidOf(node);
      try {
        assert(Math.abs(solid.volume()-board.volumeM3)<1e-7,board.id);
        assert.equal(node.attributes['openaec::ifc4::element'].propertySets.OSS_Stootbordcontour.Plaatdikte_mm.value,18);
        for(const f of board.joineryFeatures){
          const clash=solid.intersect(hosts.get(f.hostId));
          try { assert(clash.volume()<1e-9,board.id+' intersects '+f.hostId+' by '+clash.volume()*1e9+' mm³'); }
          finally {clash.delete();}
          joints++;
        }
      } finally {solid.delete();}
    }
  } finally {for(const host of hosts.values())host.delete();}
}
console.log(joints+' volle stootbordaansluitingen uit IFC4 en IFCX op intersectie met het gefreesde hout gecontroleerd.');
