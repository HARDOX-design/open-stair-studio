import {strToU8,zipSync} from 'fflate';
import {writeAaCouponDxf,writeAaCouponNc} from './aa-post-coupon.js';

const mm=new Intl.NumberFormat('nl-NL',{maximumFractionDigits:3});
const dim=n=>mm.format(Math.abs(n)<.0005?0:n);
const measure=p=>[p.length,p.width,p.thickness].map(dim).join(' × ');
const vector=p=>[p.x,p.y,p.z].map(dim).join(' / ');
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hand=c=>c.hand==='left'?'linksom':'rechtsom';
const stem=(coupon,part,setup)=>[hand(coupon),part.key,setup.id].join('-');
const colours={'spil-B':'#dbbe98','trede-15':'#82b8ab',sluitbord:'#d38f5b'};

function drawing(projections,caption){
  const points=projections.flatMap(p=>p.points);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const x=Math.min(...xs),y=Math.min(...ys),width=Math.max(...xs)-x,height=Math.max(...ys)-y;
  const pad=Math.max(width,height)*.06;
  const polygons=projections.map(({points,fill,name})=>'<polygon fill="'+fill+'" points="'+
    points.map(([u,v])=>(u-x).toFixed(3)+','+(v-y).toFixed(3)).join(' ')+'"><title>'+escape(name)+'</title></polygon>').join('');
  return '<figure><figcaption>'+caption+'</figcaption><svg role="img" aria-label="'+caption+'" viewBox="'+
    [-pad,-pad,width+2*pad,height+2*pad].join(' ')+'">'+polygons+'</svg></figure>';
}

function setupCard(coupon,part,setup){
  const c=setup.cam;
  const file=stem(coupon,part,setup);
  return '<article><h3>'+escape(part.name)+' · '+escape(setup.label)+'</h3>'+
    '<div class="file">'+escape(file)+'.ngc</div>'+
    '<p><b>G54.</b> '+escape(setup.zero)+'</p><p>'+escape(setup.holding)+'</p>'+
    '<p>Frees Ø '+dim(c.toolDiameter)+' mm · snijlengte '+dim(c.fluteLength)+' mm · gang '+dim(c.stepDown)+
    ' mm · vrijloop '+dim(c.safeZ)+' mm · doorsteek '+dim(c.breakthrough)+' mm.</p>'+
    '<div class="datum">G54 in het trapmodel (X / Y / Z), mm: '+vector(setup.frame.origin)+
    '. Machine-X+: ('+vector(setup.frame.xAxis)+'). Machine-Y+: ('+vector(setup.frame.yAxis)+').</div></article>';
}

const css='*{box-sizing:border-box}html{background:#e8ebe8;color:#182a2a;font:15px/1.43 "Segoe UI",Arial,sans-serif}body{margin:0}'+
  'main,section{max-width:820px;margin:20px auto;background:#fff;padding:36px 42px}header{border-top:5px solid #25665e;padding-top:12px}'+
  'header p,.meta{color:#425d59;margin:0}h1{font-size:30px;line-height:1.13;margin:6px 0 8px}h2{font-size:19px;margin:19px 0 7px}'+
  'h3{font-size:16px;margin:0}.subtitle{font-size:17px}.views{display:grid;grid-template-columns:1fr 1fr;gap:12px}'+
  'figure{border:1px solid #c4cfcc;margin:0}figcaption{font-size:13px;font-weight:600;background:#eff4f1;padding:5px 8px}'+
  'svg{width:100%;height:164px;display:block}polygon{stroke:#264440;stroke-width:1.2;vector-effect:non-scaling-stroke}'+
  '.key{margin:7px 0 0;display:flex;gap:16px;flex-wrap:wrap;font-size:13px}.key i{display:inline-block;width:11px;height:11px;border:1px solid #576965;margin-right:5px}'+
  'table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:6px 5px;border-bottom:1px solid #c4cfcc}'+
  'th{background:#eff4f1}ol{padding-left:23px;margin:7px 0}li{margin:5px 0}article{border-top:1px solid #b5c5bf;padding:12px 0 9px;break-inside:avoid}'+
  'article p{margin:5px 0}.file{font:13px/1.4 Consolas,monospace;color:#29554f}.datum{font-size:12px;color:#425650}'+
  '@page{size:A4 portrait;margin:13mm}@media print{html{background:white;font-size:10pt}main,section{margin:0;padding:0;max-width:none}section{break-before:page}'+
  'header{padding-top:2mm}h1{font-size:22pt}.views svg{height:42mm}table{font-size:10pt}article{padding:3mm 0}h2{font-size:14pt}'+
  '*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}';

export function writeAaPostCouponSheetHtml(coupon){
  const [post,tread,riser]=['spil-B','trede-15','sluitbord'].map(key=>coupon.parts.find(p=>p.key===key));
  const title='Proefstuk spil B · '+hand(coupon);
  const reference=[coupon.modelCode,coupon.project?.number===coupon.modelCode?'':coupon.project?.number,
    coupon.project?.revision?'Revisie '+coupon.project.revision:''].filter(Boolean).map(escape).join(' · ');
  const rows=coupon.parts.map(p=>'<tr><td>'+escape(p.name)+'<br><small>'+escape(p.sourceId)+'</small></td><td>'+measure(p.stock)+'</td><td>'+measure(p.finished)+'</td></tr>').join('');
  const legend=coupon.parts.map(p=>'<span><i style="background:'+colours[p.key]+'"></i>'+escape(p.name)+'</span>').join('');
  const depth=post.setups.flatMap(s=>s.operations).find(o=>o.kind==='tread').depth;
  const setups=coupon.parts.flatMap(p=>p.setups.map(s=>setupCard(coupon,p,s))).join('');
  const plan=coupon.parts.map(p=>({points:p.plan.map(q=>[q.x,-q.y]),fill:colours[p.key],name:p.name}));
  const face=post.setups[0],stock=post.stock;
  const openings=[{points:[[0,0],[stock.length,0],[stock.length,-stock.width],[0,-stock.width]],fill:colours[post.key],name:post.name}];
  for(const op of face.operations){
    const fill={tread:colours[tread.key],riser:colours[riser.key],floorNosing:'#eeede7'}[op.kind];
    openings.push({points:op.contour.map(p=>[p.x,-p.y]),fill,name:op.partId});
  }
  return '<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+title+' · '+escape(coupon.modelCode)+'</title><style>'+css+'</style><main><header><p>'+reference+
    '</p><h1>'+title+'</h1><p class="subtitle">Kop van trede 15 en sluitbord op hun gezamenlijke onderrand</p></header>'+
    '<h2>Proefmontage</h2><div class="views">'+drawing(plan,'Bovenaanzicht · model-Y omhoog')+
    drawing(openings,'Huizen in de spil · G54, voet links')+'</div><div class="key">'+legend+'<span><i style="background:#eeede7"></i>Welstukhuis</span></div>'+
    '<h2>Materiaal op maat · mm</h2><table><thead><tr><th>Onderdeel</th><th>Ruwmaat L × B × D</th><th>Eindmaat L × B × D</th></tr></thead><tbody>'+rows+'</tbody></table>'+
    '<h2>Passing meten</h2><ol><li>Merk de drie delen <b>'+hand(coupon)+'</b>. Neem de onderkant van de korte spil als meetbasis. Die ligt in het volledige trapmodel op '+dim(post.lowerZ)+' mm hoogte.</li>'+
    '<li>Meet vanaf de proefstukvoet tot de onderrand van het tredehuis: <b>'+dim(tread.lowerZ-post.lowerZ)+' mm</b>. De bovenrand van de trede ligt op '+dim(tread.upperZ-post.lowerZ)+' mm en de nominale insteek is '+dim(depth)+' mm.</li>'+
    '<li>Pas eerst de tredekop en het sluitbord elk afzonderlijk droog in de spil. Monteer ze daarna samen, met het sluitbord tegen de achterrand van de trede. Controleer of beide onderranden op hun opleglijn rusten en meet een eventuele kier.</li>'+
    '<li>De bovenkant van het sluitbord ligt op '+dim(riser.upperZ-post.lowerZ)+' mm vanaf de proefstukvoet. Het aangrenzende huis voor het welstuk blijft zichtbaar aan de bovenkant.</li></ol></main>'+
    '<section><header><p>'+reference+'</p><h1>Opspanningen · '+hand(coupon)+'</h1></header>'+
    '<p>Stel het werkstuknulpunt opnieuw in bij elk programma. De bijbehorende DXF gebruikt hetzelfde lokale assenstelsel.</p>'+setups+'</section></html>';
}

export function aaPostCouponFiles(coupon){
  const files={'OPSTELBLAD.html':writeAaPostCouponSheetHtml(coupon),'proefstuk.cam.json':JSON.stringify(coupon,null,2)+'\n'};
  for(const part of coupon.parts)for(const setup of part.setups){
    const file=stem(coupon,part,setup);
    files[file+'.ngc']=writeAaCouponNc(coupon,part.key,setup.id);
    files[file+'.dxf']=writeAaCouponDxf(coupon,part.key,setup.id);
  }
  return files;
}

export function writeAaPostCouponZip(coupon,files=aaPostCouponFiles(coupon)){
  return zipSync(Object.fromEntries(Object.entries(files).map(([name,value])=>[name,strToU8(value)])),{level:6});
}
