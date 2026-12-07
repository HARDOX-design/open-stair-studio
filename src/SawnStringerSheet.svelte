<script>
  import {exportSheetPdf} from './sheet-pdf.js';
  import { jsonDocument } from './exchange-files.js';
  import {sawnStringerPart, compileSawnStringerJob, writeSawnStringerDxf, writeSawnStringerNc} from './sawn-stringer-cam.js';
  import {laminationFileStem,profileBounds} from './lamination-cam.js';
  import {defaultTreadCam,treadCamRanges} from './tread-cam.js';
  import {mm} from './timber-sheet.js';

  export let beams, model, downloadFile, updateCam;
  export let machining=false, selectedBeamId='';
  const fields=[
    ['toolDiameter','Freesdiameter','mm'],['fluteLength','Snijlengte','mm'],
    ['stepDown','Diepte per gang','mm'],['stockMargin','Opspanrand per zijde','mm'],
    ['breakthrough','Doorsteek','mm'],['safeZ','Vrijloophoogte','mm'],
    ['cutFeed','Freesvoeding','mm/min'],['plungeFeed','Insteekvoeding','mm/min'],['spindleSpeed','Toerental','omw/min']
  ];
  function prepare(beam,tool,project){
    if(!beam)return {};
    try {
      const job=compileSawnStringerJob(beam,tool,project);
      return {part:job.part,job};
    }catch(error){
      try{return {part:sawnStringerPart(beam),error:error.message};}
      catch(detail){return {error:detail.message};}
    }
  }
  const points=loop=>loop.map(p=>p.x+','+(-p.y)).join(' ');
  function viewBox(b){
    const w=b.maxX-b.minX,h=b.maxY-b.minY,pad=Math.max(w,h)*.035+1;
    return [b.minX-pad,-b.maxY-pad,w+2*pad,h+2*pad].join(' ');
  }
  function shoulderWidth(r){
    return Math.max(...r.contour.map(p=>(p.x-r.shoulder.x)*r.towardEnd.x+(p.y-r.shoulder.y)*r.towardEnd.y));
  }
  $: beam=beams.find(b=>b.id===selectedBeamId)??beams[0];
  $: result=prepare(beam,model.treadCam,model.project);
  $: part=result.part;
  $: job=result.job;
  $: box=part && profileBounds(part.contour);
  $: hand=model.stair.turnDirection==='right'?'rechtsom':'linksom';
  $: filename=part && laminationFileStem(part,model.project)+'_'+hand;
</script>

<div class="production-view sawn-stringer-sheet">
  <div class="production-head"><div><h1>{machining?'Wang frezen':'Wangblad'} · contour en sponningen</h1>
    {#if beam}<p>{model.project.number} · revisie {model.project.revision} · {hand} bij oplopen · {beam.name}</p>{/if}
  </div><button class="action-btn controls" onclick={()=>exportSheetPdf('Zaagstaat')}>Werkblad als PDF</button></div>
  <label class="beam-choice controls" for="sawn-wang">Wangdeel
    <select id="sawn-wang" value={beam?.id} onchange={e=>selectedBeamId=e.currentTarget.value}>
      {#each beams as b}<option value={b.id}>{b.id} · {b.name}</option>{/each}
    </select>
  </label>
  {#if part}
    <div class="production-summary">
      <div><span>Merk</span><b>{part.id}</b></div>
      <div><span>Omhulling in nerfrichting × breedte × dikte</span><b>{mm(box.maxX-box.minX)} × {mm(box.maxY-box.minY)} × {mm(part.thickness)} mm</b></div>
      <div><span>Kopsponningen</span><b>{part.rebates.length}</b></div>
      {#if part.housings}<div><span>Wanghuizen</span><b>{part.housings.length}</b></div>{/if}
    </div>
    <svg class="drawing" role="img" aria-label={'Wangcontour en sponningen van '+part.id} viewBox={viewBox(machining && job?job.stock:box)}>
      {#if machining && job}
        <rect class="stock" x={job.stock.minX} y={-job.stock.maxY} width={job.stock.maxX-job.stock.minX} height={job.stock.maxY-job.stock.minY}/>
      {/if}
      <polygon class="wood" points={points(part.contour)}/>
      {#each part.rebates as r}<polygon class="rebate" points={points(r.contour)}/>{/each}
      {#each part.housings??[] as p}<polygon class="housing" points={points(p.contour)}><title>{p.partId} · {mm(p.depth)} mm diep</title></polygon>{/each}
      {#if machining && job}
        <polyline class="toolpath" points={points(job.path)}/>
        {#each job.rebates as r}<polyline class="rebate-path" points={points(r.path)}/>{/each}
        {#each job.housings??[] as p}<polyline class="rebate-path" points={points(p.path)}/>{/each}
      {/if}
    </svg>
    <p><b>Opspanning</b> Leg de trapzijde boven. X volgt de nerf. G54 X0/Y0 ligt linksonder om de netto contour, Z0 op het bovenvlak.</p>
    {#if part.housings}
      <p>De inkrozingen voor treden, sluitbord en welstuk worden in dezelfde opspanning als de wangcontour gefreesd. De frees ruimt de vier binnenhoeken van ieder huis vrij.</p>
      <table class="parts-table"><thead><tr><th>Ingekroosd onderdeel</th><th>Breedte × hoogte in het wangvlak</th><th>Insteekdiepte</th></tr></thead>
        <tbody>{#each part.housings as p}<tr><td>{p.partId}</td><td>{mm(Math.hypot(p.contour[1].x-p.contour[0].x,p.contour[1].y-p.contour[0].y))} × {mm(Math.hypot(p.contour[3].x-p.contour[0].x,p.contour[3].y-p.contour[0].y))} mm</td><td>{mm(p.depth)} mm</td></tr>{/each}</tbody>
      </table>
    {:else if model.joinery.type!=='none'}<p>Bewerk de tredehuizen eerst met het programma onder <b>Tredehuizen in de wang</b>. Stel bij het wisselen van programma het aangegeven werkstuknulpunt in.</p>{/if}
    <p>Bij een binnenhoek mag de gekozen frees maximaal 0,05 mm hout laten staan ten opzichte van de zaagcontour.</p>
    {#if part.rebates.length}
      <table class="parts-table"><thead><tr><th>Kopsponning</th><th>Breedte in wangvlak</th><th>Freesdiepte</th></tr></thead>
        <tbody>{#each part.rebates as r,i}<tr><td>{i+1}</td><td>{mm(shoulderWidth(r))} mm</td><td>{mm(r.depth)} mm</td></tr>{/each}</tbody>
      </table>
    {/if}
  {/if}
  <details class="controls" open={machining}><summary>Freesinstellingen</summary><div class="cam-fields">
    {#each fields as [key,label,unit]}
      <label for={'sawn-'+key}>{label} ({unit})<input type="number" id={'sawn-'+key} step="any"
        min={treadCamRanges[key][0]} max={treadCamRanges[key][1]} value={model.treadCam?.[key]??defaultTreadCam[key]}
        onchange={e=>updateCam(key,e.currentTarget)}/></label>
    {/each}
  </div></details>
  {#if result.error}<p role="alert" class="issue">{result.error}</p>{/if}
  {#if machining && job}
    <p>Frees de sponningen vóór het doorfrezen. De groene hartlijn volgt de eindcontour in {job.levels.length} gangen tot Z {mm(-job.totalDepth)} mm. Zet het wangdeel en het reststuk afzonderlijk vast op de offerplaat.</p>
  {/if}
  <div class="actions controls">
    <button class="action-btn" disabled={!part} onclick={()=>downloadFile(filename+'.dxf',writeSawnStringerDxf(part),'application/dxf')}>DXF · wangcontour en sponningen</button>
    <button class="action-btn" disabled={!job} onclick={()=>downloadFile(filename+'.ngc',writeSawnStringerNc(job),'text/plain')}>LinuxCNC · wangcontour en sponningen</button>
    {#if part?.housings}<button class="action-btn" disabled={!job} onclick={()=>downloadFile(filename+'.cam.json',jsonDocument(job)+'\n','application/json')}>CAM JSON</button>{/if}
  </div>
</div>

<style>
  .beam-choice,.actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:9px 0}
  .cam-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:9px;margin:9px 0}
  .cam-fields label{display:grid;gap:4px}.beam-choice select,.cam-fields input{min-width:0;background:var(--oa-panel);color:var(--oa-text);border:1px solid var(--oa-border);padding:5px}
  details{margin:12px 0}summary{cursor:pointer}.issue{color:var(--oa-danger,#923e24)}
  .drawing{display:block;width:100%;height:clamp(150px,24vh,300px);background:var(--oa-panel);border:1px solid var(--oa-border)}
  .drawing polygon,.drawing rect,.drawing polyline{vector-effect:non-scaling-stroke;stroke-width:1.3}
  .wood{fill:#ebd0a6;stroke:#795a36}.rebate{fill:#b3cad5;stroke:#385f75}.stock{fill:none;stroke:#999;stroke-dasharray:5 3}
  .housing{fill:#aed0b0;stroke:#286a43}
  .toolpath{fill:none;stroke:#257357}.rebate-path{fill:none;stroke:#336b94}
  @media print{.controls{display:none}.sawn-stringer-sheet{padding:0}.drawing{print-color-adjust:exact}}
</style>
