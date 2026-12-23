import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as IFC from 'web-ifc';
import earcut from 'earcut';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildStairDetails} from '../src/stair-details.js';
import {heightOnLamination} from '../src/laminated-stringer.js';
import {tessellate} from '../src/ifc-tessellate.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {winderIssues} from '../src/winder.js';
import {buildWorkshop,individualTreads} from '../src/workshop.js';
import {compileHousingJob} from '../src/housing-cam.js';
import {compileTreadJob} from '../src/tread-cam.js';
import {verifyTreadFit} from '../src/tread-fit.js';

const model=readProject(JSON.parse(readFileSync(new URL('../examples/open-tweekwart-praktijk.oss.json',import.meta.url))));
const api=new IFC.IfcAPI();
await api.Init();
// Independently measured from De Vries' open left-hand IFC with +Z up.
// The metre-cubed volumes include the rebates in the two transverse cheeks.
const reference={
  entry:{volume:.0106716667604,points:[[0,38,201.886],[128.425,38,0],[946.372,38,348.806],[984.372,26,651.201]]},
  outer:{volume:.0366508368353,points:[[946.372,26,651.201],[984.372,26,348.806],[946.372,3114,2512.292],[984.372,3114,2210.108]]},
  exit:{volume:.0111415260965,points:[[4.372,3102,2649.471],[118.748,3102,2900],[946.372,3102,2210.108],[984.372,3114,2512.292]]},
  inner:{volume:.0121596312480,points:[[18.372,1028,835.717],[56.372,1028,1130.911],[56.372,2112,2023.979],[18.372,2112,1728.785]]}
};
const close=(a,b,t,message)=>assert(Math.abs(a-b)<t,message+' ('+a+' / '+b+')');
const xyz=p=>[p.x,p.y,p.z];
function includesVertex(points,expected,message) {
  assert(points.some(p=>Math.hypot(...p.map((n,i)=>n-expected[i]))<.002),message+' '+expected.join(', '));
}
function meshVolume({points,faceVertexIndices}) {
  let result=0;
  for(let i=0;i<faceVertexIndices.length;i+=3){
    const [a,b,c]=faceVertexIndices.slice(i,i+3).map(j=>points[j]);
    result+=a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
  }
  return result/6;
}
const cross=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
function interiorProbe(polygon) {
  const indices=earcut(polygon.flatMap(p=>[p.x,p.y]));
  let best=0,point;
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=indices.slice(i,i+3).map(k=>polygon[k]),area=Math.abs(cross(a,b,c));
    if(area>best){best=area;point={x:(a.x+b.x+c.x)/3,y:(a.y+b.y+c.y)/3};}
  }
  assert(point);
  return point;
}
function onTop(mesh,probe,height) {
  const {points,faceVertexIndices}=mesh;
  for(let i=0;i<faceVertexIndices.length;i+=3){
    const vs=faceVertexIndices.slice(i,i+3).map(k=>points[k]);
    if(vs.some(p=>Math.abs(p[2]*1000-height)>.001))continue;
    const tri=vs.map(p=>({x:p[0]*1000,y:p[1]*1000}));
    const sides=tri.map((p,j)=>cross(p,tri[(j+1)%3],probe));
    if(sides.every(v=>v>-.00001)||sides.every(v=>v<.00001)) return true;
  }
  return false;
}
const get=(stair,overrides)=>generateStairGeometry({...stair,...overrides});
let optionalFeet=0;
for(const turnDirection of ['left','right']){
  const sign=turnDirection==='left'?1:-1;
  const stair={...model.stair,turnDirection};
  const geometry=generateStairGeometry(stair);
  assert.equal(geometry.stringers.length,4);
  const {bytes}=createIfc4WithApi(api,{...model,stair},geometry);
  const {data}=createIfcxWithApi(api,bytes);
  const byId=new Map(data.map(n=>[n.attributes['openaec::ifc4::element']?.Tag,n]));
  const outer=geometry.stringers.find(b=>b.sawnProfile.role==='outer');
  for(const beam of geometry.stringers){
    const {role}=beam.sawnProfile,expected=reference[role];
    const node=byId.get(beam.id);
    const src=node.attributes['openaec::ifc4::element'],mesh=node.attributes['usd::usdgeom::mesh'];
    assert.equal(src.PredefinedType,'STRINGER');
    assert.equal(src.propertySets.OSS_GezaagdeWang.Onderdeel.value,beam.name);
    close(src.quantitySets.Qto_MemberBaseQuantities.NetVolume.value,expected.volume,1e-8,role+' timber volume');
    close(meshVolume(mesh),expected.volume,1e-8,role+' IFC4 / IFCX volume');
    const inside=beam.vertices.map(xyz),exchanged=mesh.points.map(p=>p.map(v=>1000*v));
    for(const [x,y,z] of expected.points) for(const points of [inside,exchanged])
      includesVertex(points,[x,y*sign,z],turnDirection+' '+role);
    if(role==='entry'||role==='exit'){
      assert.equal(src.propertySets.OSS_GezaagdeWang.Sponningdiepte_mm.value,12);
      assert(src.connections.some(c=>c.name==='Sponning buitenhoek'&&c.target===byId.get(outer.id).path));
    }
    if(role==='inner') for(const post of geometry.newels)
      assert(src.connections.some(c=>c.name==='Binnenwang tegen spilvlak'&&c.target===byId.get(post.id).path));
  }
  const changed=get(stair,{winderCornerRebate:7});
  const sum=g=>g.stringers.reduce((n,b)=>n+b.volume,0);
  close(sum(changed),sum(geometry),1e-10,'beide gesloten hoekverbindingen');
  assert(changed.stringers[0].volume>geometry.stringers[0].volume);
  assert(changed.stringers[1].volume<geometry.stringers[1].volume);
  assert(winderIssues({...stair,winderCornerRebate:stair.stringerThickness}).length);
  assert(winderIssues({...stair,winderCornerRebate:0}).length);
  assert(winderIssues({...stair,stringerDepth:100,stringerUpstand:150}).length);
  const uncut=get(stair,{stringerTopFinish:'plumb'}).stringers.find(b=>b.sawnProfile.role==='exit');
  assert(uncut.vertices.some(p=>p.z>stair.floorHeight+60),'Schuine bovenzijde bij loodrechte kop');
  for(const change of [{nosing:-12},{nosing:12},{outerDepth:1020},{outerLength:3300},
    {stringerUpstand:36},{stringerDepth:390}]){
    const g=get(stair,change);
    assert.equal(g.stringers.length,4);
    assert(g.stringers.some((b,i)=>Math.abs(b.volume-geometry.stringers[i].volume)>1e-7));
    for(const beam of g.stringers)
      tessellate({label:beam.id,faces:beam.meshFaces},xyz,{expectedVolumeMm3:beam.volume*1e9});
  }
  for(const timberDetail of ['basic','classic']){
    const parts=buildStairDetails({...stair,timberDetail,railSide:'both'},geometry);
    const supports=parts.filter(p=>p.supportBeamId);
    assert(supports.length>40);
    for(const foot of supports){
      const {axis,path}=geometry.stringers.find(b=>b.id===foot.supportBeamId).railSurface;
      const clearance=p=>p.z-heightOnLamination(path,p[axis]);
      assert(foot.faces.some(f=>f.every(p=>Math.abs(clearance(p))<1e-5)),foot.id+' raakt bovenzijde');
      assert(foot.faces.flat().every(p=>clearance(p)>-1e-5),foot.id+' doorsnijdt wang');
      optionalFeet++;
    }
  }
  for(const change of [{winderStringerProfile:'automatic'},{riserBoards:'closed'},{lowerNewelEnabled:false}]){
    assert(!get(stair,change).stringers.some(b=>b.sawnProfile));
  }
  for(const type of ['housed','full-contour']){
    const configured={...model,stair,joinery:{...model.joinery,type}};
    const shop=buildWorkshop(geometry,configured);
    assert.deepEqual(shop.housings.issues,[]);
    assert.deepEqual(shop.housings.beams.map(b=>b.pockets.length),type==='housed'?[3,11,3,5]:[3,11,3,7]);
    for(const beam of shop.housings.beams){
      const plan=compileHousingJob(beam,model.cam,model.project);
      assert.equal(plan.operations.length,beam.pockets.length);
    }
    for(const tread of individualTreads(shop)){
      const fit=verifyTreadFit(tread,shop,model.cam,compileTreadJob(tread,model.treadCam,model.project));
      assert.equal(fit.status,'pass',tread.id+' '+fit.message);
    }
    const {bytes}=createIfc4WithApi(api,configured,geometry);
    const {data}=createIfcxWithApi(api,bytes);
    for(const tread of shop.treads){
      const withTongues=data.find(n=>n.attributes['openaec::ifc4::element']?.Tag===tread.id).attributes['usd::usdgeom::mesh'];
      const plain=byId.get(tread.id).attributes['usd::usdgeom::mesh'];
      for(const tongue of tread.tongues){
        const probe=interiorProbe(tongue.points);
        assert(!onTop(plain,probe,tread.elevation),tread.id+' proefpunt in oorspronkelijke trede');
        assert(onTop(withTongues,probe,tread.elevation),tread.id+' insteek ontbreekt na heropenen');
      }
    }
    for(const beam of geometry.stringers){
      const node=data.find(n=>n.attributes['openaec::ifc4::element']?.Tag===beam.id);
      const net=shop.finishedTimber.get(beam.id).volume;
      assert(net<beam.volume);
      close(node.attributes['openaec::ifc4::element'].quantitySets.Qto_MemberBaseQuantities.NetVolume.value,net,1e-9,'Net volume na inkrozen');
      close(meshVolume(node.attributes['usd::usdgeom::mesh']),net,1e-7,'Fysiek volume na inkrozen');
    }
  }
  const deep={...model,stair,joinery:{...model.joinery,type:'full-contour',depth:14}};
  const unsafe=buildWorkshop(geometry,deep);
  assert.equal(unsafe.housings.issues.filter(i=>i.code==='rebate-contact').length,2);
  assert.throws(()=>compileHousingJob(unsafe.housings.beams[0],model.cam,model.project),/kopsponning/);
  assert.throws(()=>createIfc4WithApi(api,deep,geometry),/kopsponning/);
}
console.log('Vier gezaagde wangen links/rechts: gecontroleerde bronpunten, gesloten hoekverbindingen, IFC4/IFCX-volumes, spilcontacten en '+optionalFeet+' leuningvoeten. Ook 92 optionele huizen en 60 passende treden met lip of volledige kop gecontroleerd.');
