<script>
  import {exportSheetPdf} from './sheet-pdf.js';
  import { buildLaminationPlan, compileLaminationJob, laminationFileStem, profileBounds,
    writeLaminationAssemblyDxf, writeLaminationDxf, writeLaminationNc } from './lamination-cam.js';
  import { defaultTreadCam, treadCamRanges } from './tread-cam.js';

  export let geometry;
  export let model;
  export let downloadFile;
  export let updateStair;
  export let updateCam;
  export let openHousingCam = null;
  let selectedBeam='', operation='former';
  const mm=(n,digits=2)=>n.toLocaleString('nl-NL',{maximumFractionDigits:digits});
  const polygon=points=>points.map(p=>p.x+','+(-p.y)).join(' ');
  const settings=[
    ['landingMouldPlate','Plaatdikte per malrib',6,50,18],
    ['landingMouldBack','Minimale rugbreedte malrib',15,250,55],
    ['landingLamellaTrim','Extra lengte per lamelkop',0,200,30]
  ];
  const machineFields=[
    ['toolDiameter','Freesdiameter','mm'],['fluteLength','Snijlengte','mm'],
    ['stepDown','Diepte per gang','mm'],['stockMargin','Vrije opspanrand','mm'],
    ['breakthrough','Doorsteek','mm'],['safeZ','Vrijloophoogte Z','mm'],
    ['cutFeed','Freesvoeding','mm/min'],['plungeFeed','Insteekvoeding','mm/min'],['spindleSpeed','Toerental','omw/min']
  ];
  const resultOf=build=>{try{return {value:build()};}catch(e){return {error:e.message};}};
  function bedBox(parts) {
    const b=profileBounds([...parts.former.assemblyOutline,...parts.counter.assemblyOutline,...parts.stringer.assemblyOutline]);
    const pad=(b.maxX-b.minX)*.025;
    return [b.minX-pad,-b.maxY-pad,b.maxX-b.minX+2*pad,b.maxY-b.minY+2*pad].join(' ');
  }
  function glueLines(plan) {
    const step=plan.layers.length<=8?1:10,lines=[];
    for(let i=step;i<plan.layers.length;i+=step) {
      const t=i/plan.layers.length;
      lines.push(plan.inner.map((p,j)=>({x:p.x+(plan.outer[j].x-p.x)*t,y:p.y+(plan.outer[j].y-p.y)*t})));
    }
    return lines;
  }
  function printBands(layers) {
    const rows=Math.ceil(layers.length/3);
    return Array.from({length:rows},(_,i)=>[layers[i],layers[i+rows],layers[i+2*rows]]);
  }
  $: beams=(geometry?.stringers??[]).filter(b=>b.lamination);
  $: beam=beams.find(b=>b.id===selectedBeam)??beams[0];
  $: housing=geometry.housings?.beams.find(b=>b.id===beam?.id);
  $: planResult=beam && resultOf(()=>buildLaminationPlan(beam,model.stair,housing));
  $: plan=planResult?.value;
  $: part=plan?.parts[operation];
  $: meta={number:model.project.number,revision:model.project.revision};
  $: cnc=part && resultOf(()=>compileLaminationJob(part,model.treadCam,meta));
  $: issues=(housing?.issues??[]).filter(i=>i.level==='error');
  $: blocked=part?.key==='stringer' && issues.length ? issues[0].message : '';
  $: bounds=part && profileBounds(part.contour);
  $: cuts=plan && [plan.parts.former,plan.parts.counter,plan.parts.stringer];
  $: inputMargin=model.treadCam?.stockMargin??defaultTreadCam.stockMargin;
  function save(kind) {
    const stem=laminationFileStem(part,meta);
    if(kind==='assembly') downloadFile(laminationFileStem(plan.parts.stringer,meta)+'_persopstelling.dxf',writeLaminationAssemblyDxf(plan),'application/dxf');
    if(kind==='dxf') downloadFile(stem+'.dxf',writeLaminationDxf(part,meta),'application/dxf');
    if(kind==='nc' && cnc.value && !blocked) downloadFile(stem+'.ngc',writeLaminationNc(cnc.value),'text/plain');
  }
</script>

<div class="production-view lamination-sheet">
  <div class="production-head">
    <div><span class="eyebrow">WERKPLAATS · GEBOGEN BOOM</span><h1>Lamineerblad</h1>
      {#if beam}<p>{model.project.number} · {beam.id} · revisie {model.project.revision}</p>{/if}</div>
    {#if plan}<button class="action-btn controls" onclick={()=>exportSheetPdf('Lamineerblad')}>Werkblad als PDF</button>{/if}
  </div>
  {#if !beam}
    <p>Kies bij een houten bordestrap een gelamineerde onderboom om de persopstelling en de freesbladen te openen.</p>
  {:else}
    <label class="part-choice controls">Gelamineerde bordesboom
      <select aria-label="Gelamineerde bordesboom" value={beam.id} onchange={e=>selectedBeam=e.currentTarget.value}>
        {#each beams as item}<option value={item.id}>{item.id} · {item.side>0?'links':'rechts'} bij oplopen</option>{/each}
      </select>
    </label>
    {#if planResult?.error}<p class="error" role="alert">{planResult.error}</p>
    {:else if plan}
      {@const lower=plan.inner.at(-1)}
      {@const upper=plan.outer.at(-1)}
      {@const tick=Math.max(5,plan.curve.endX*.006)}
      <h2>Persopstelling in zijaanzicht</h2>
      <div class="production-summary">
        <div><span>Binnenstraal / buitenstraal</span><b>{mm(plan.curve.innerRadiusMm)} / {mm(plan.curve.outerRadiusMm)} mm</b></div>
        <div><span>Buighoek</span><b>{mm(plan.curve.angleRad*180/Math.PI)}°</b></div>
        <div><span>Horizontale uitloop bovenaan</span><b>{mm(plan.curve.flatLengthMm)} mm</b></div>
        <div><span>Lamellenpakket</span><b>{plan.curve.layerCount} × {mm(plan.curve.layerThicknessMm,3)} mm</b></div>
      </div>
      <svg class="bed" role="img" aria-label={'Persopstelling met binnenmal, tegenmal en afgewerkte wang '+beam.id} viewBox={bedBox(plan.parts)}>
        <polygon points={polygon(plan.parts.former.assemblyOutline)} class="former"/>
        <polygon points={polygon(plan.parts.counter.assemblyOutline)} class="counter"/>
        <polygon points={polygon([...plan.inner,...plan.outer.toReversed()])} class="pack"/>
        {#each glueLines(plan) as path}<polyline points={polygon(path)} class="glue"/>{/each}
        <polygon points={polygon(plan.parts.stringer.assemblyOutline)} class="finished"/>
        <path class="dimension" d={'M '+(lower.x-tick)+' '+(-lower.y)+' h '+(2*tick)+' M '+lower.x+' '+(-lower.y)+' L '+upper.x+' '+(-upper.y)+' M '+(upper.x-tick)+' '+(-upper.y)+' h '+(2*tick)}/>
        <text class="dim-label" x={(lower.x+upper.x)/2-tick} y={-(lower.y+upper.y)/2} text-anchor="end" font-size={Math.max(16,plan.curve.endX*.014)}>{mm(plan.curve.depthMm)} mm</text>
      </svg>
      <div class="legend"><span><i class="former"></i>M1 binnenmal</span><span><i class="counter"></i>M2 tegenmal</span>
        <span><i class="pack"></i>Lamellenpakket vóór voettrim{plan.layers.length>=10?' · lijn om de tien lagen':''}</span><span><i class="finished"></i>Netto boom</span></div>
      <p>Voet links, bordeskop rechts. Leg M1 en M2 volgens de gezamenlijke opstelling op het persbed.
        Stapel per mal {plan.count} ribben van {mm(plan.plate)} mm. De persbreedte is dan {mm(plan.count*plan.plate)} mm bij een wangdikte van {mm(plan.curve.thicknessMm)} mm.
        De mallen volgen de nominale eindvorm. Meet de terugvering met een proeflaminaat voor de gekozen houtsoort, lijm en perscyclus.</p>
      <button class="action-btn controls" onclick={()=>save('assembly')}>Persopstelling DXF · 1:1</button>
      <div class="inputs controls">
        {#each settings as [key,label,min,max,fallback]}
          <label>{label} (mm)<input type="number" {min} {max} step="any" value={model.stair[key]??fallback} onchange={e=>updateStair?.(key,e.currentTarget)} /></label>
        {/each}
      </div>
      <h2>Onderdelen en opspanmaten</h2>
      <table class="parts-table sizes" aria-label="Onderdelen en opspanmaten"><thead><tr><th>Merk</th><th>Onderdeel</th><th>Aantal</th><th>Netto L × B × D mm</th><th>Opspanvenster L × B mm</th></tr></thead>
        <tbody>{#each cuts as cut}
          {@const size=profileBounds(cut.contour)}
          <tr><td>{cut.id}</td><td>{cut.label}</td><td>{cut.quantity}</td><td>{mm(size.maxX-size.minX)} × {mm(size.maxY-size.minY)} × {mm(cut.thickness)}</td><td>{mm(size.maxX-size.minX+2*inputMargin)} × {mm(size.maxY-size.minY+2*inputMargin)}</td></tr>
        {/each}</tbody></table>
      <h2>Freesblad</h2>
      <label class="part-choice controls">Onderdeel voor DXF en CNC
        <select aria-label="Onderdeel voor DXF en CNC" bind:value={operation}>{#each cuts as cut}<option value={cut.key}>{cut.id} · {cut.label}</option>{/each}</select>
      </label>
      <p><b>{part.id} · {part.label}</b> · {part.quantity} stuks · netto omhulling {mm(bounds.maxX-bounds.minX)} × {mm(bounds.maxY-bounds.minY)} × {mm(part.thickness)} mm.</p>
      <p>{part.key==='stringer'
        ? 'Leg de uitgeharde, op dikte gebrachte wang met het binnenvlak boven. Frees eerst de trede- en stootbordhuizen vanuit Wangen frezen. De buitencontour gebruikt hetzelfde G54 als het wangblad. Laat de opspanning staan of stel dit nulpunt opnieuw in.'
        : 'Leg één plaat vlak op een offerplaat. Elke uitvoering van het NC-programma freest één complete rib. De afzonderlijke rib-DXF bevat de buitencontour en het persvlak als referentielijn.'}</p>
      <p>G54 XY ligt linksonder in de netto contourbegrenzing. Z0 ligt op het bovenvlak. Zet werkstuk en afvallend materiaal afzonderlijk vast voor de doorlopende snede. Controleer de opspanmaat tegen het machinebed. De uitvoer is uit één stuk. Een gedeelde mal vraagt een eigen voeg- en uitlijndetail.</p>
      <div class="button-row controls">
        <button class="action-btn" onclick={()=>save('dxf')}>Onderdeel-DXF · 1:1</button>
        <button class="action-btn" disabled={!cnc?.value || !!blocked} onclick={()=>save('nc')}>LinuxCNC · {part.label}</button>
        {#if housing?.pockets.length && openHousingCam}<button class="action-btn" onclick={()=>openHousingCam(beam.id,'')}>Huizen frezen · {beam.id}</button>{/if}
      </div>
      {#if cnc?.error || blocked}<p class="error" role="alert">{cnc?.error || blocked}</p>
      {:else if cnc?.value}
        {@const job=cnc.value}
        <p>Opspangebied X {mm(job.stock.minX)} tot {mm(job.stock.maxX)} mm, Y {mm(job.stock.minY)} tot {mm(job.stock.maxY)} mm.
          {job.levels.length} gangen tot Z −{mm(job.totalDepth)} mm met frees Ø{mm(job.cam.toolDiameter)} mm.</p>
      {/if}
      <details class="controls"><summary>Freesinstellingen · gedeeld met trede-CNC</summary><div class="inputs">
        {#each machineFields as [key,label,unit]}<label>{label} ({unit})<input type="number" step="any" min={treadCamRanges[key][0]} max={treadCamRanges[key][1]}
          value={model.treadCam?.[key]??defaultTreadCam[key]} onchange={e=>updateCam?.(key,e.currentTarget)} /></label>{/each}
      </div></details>
      <section class="schedule"><h2>Lamellen zagen</h2>
      <p>Nummer vanaf de binnenradius. Schaafdikte {mm(plan.curve.layerThicknessMm,3)} mm en netto breedte {mm(plan.curve.thicknessMm)} mm. De zaaglengte is naar boven afgerond inclusief {mm(plan.trim)} mm toeslag per kop en {mm(plan.bevelAllowance)} mm voor de schuine snede op de eerste kop.</p>
      <table class="parts-table screen-schedule"><thead><tr><th>Laag</th><th>Hartstraal mm</th><th>Ontwikkelde hartlengte mm</th><th>Zaaglengte mm</th></tr></thead>
        <tbody>{#each plan.layers as layer,i}<tr><td>{i+1}</td><td>{mm(layer.radiusMm)}</td><td>{mm(layer.lengthMm)}</td><td>{mm(layer.stockLengthMm,0)}</td></tr>{/each}</tbody>
      </table>
      <table class="parts-table print-schedule"><thead>
        <tr><th colspan="12">{model.project.number} · {model.project.name} · {beam.id} · revisie {model.project.revision} · lamellenstaat in mm</th></tr>
        <tr>{#each [0,1,2] as band (band)}<th class="band">Laag</th><th>Hartstraal</th><th>Hartlengte</th><th>Zaaglengte</th>{/each}</tr></thead>
        <tbody>{#each printBands(plan.layers) as row}<tr>{#each row as item}<td class="band">{item?.index??''}</td><td>{item?mm(item.radiusMm):''}</td><td>{item?mm(item.lengthMm):''}</td><td>{item?mm(item.stockLengthMm,0):''}</td>{/each}</tr>{/each}</tbody>
      </table></section>
    {/if}
  {/if}
</div>
<style>
  .part-choice {display:flex;align-items:center;gap:10px;margin:10px 0}
  .bed {display:block;width:100%;height:auto;max-height:300px;background:var(--oa-panel);border:1px solid var(--oa-border)}
  .bed polygon {stroke-width:1;vector-effect:non-scaling-stroke}
  .former {fill:#9cbeb5;background:#9cbeb5;stroke:#43645a}
  .counter {fill:#a2bacb;background:#a2bacb;stroke:#486476}
  .pack {fill:#ebd5ae;background:#ebd5ae;stroke:#856141}
  .finished {fill:none;stroke:#633a24;stroke-dasharray:5 2}
  .glue {fill:none;stroke:#9d7e54;stroke-width:.65;vector-effect:non-scaling-stroke}
  .dimension {fill:none;stroke:#273d34;stroke-width:1.2;vector-effect:non-scaling-stroke}
  .dim-label {fill:#2c352c;stroke:#f8f6e9;stroke-width:4;paint-order:stroke}
  .legend {display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:6px 0}
  .legend i {display:inline-block;width:15px;height:8px;border:1px solid #637168;margin-right:5px}
  .legend .finished {border:1px dashed #633a24}
  .inputs {display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px;margin:12px 0}
  .inputs label {display:grid;gap:4px}
  .inputs input,.part-choice select {border:1px solid var(--oa-border);background:var(--oa-panel);color:var(--oa-text);padding:5px;min-width:0}
  .error {color:var(--oa-danger,#913f23)}
  .print-schedule {display:none}
  @media print {
    .controls,.screen-schedule {display:none}
    .lamination-sheet {font:9pt/1.25 sans-serif;padding:0}
    .lamination-sheet p {margin:1.7mm 0}
    .production-head {margin:0 0 2mm}
    .production-head h1 {margin:0;font-size:14pt}
    .production-summary {margin:0}
    .production-summary>div {min-height:9mm;padding:1mm 2mm}
    h2 {font-size:10pt;margin:2mm 0 1mm;break-after:avoid}
    .bed {height:46mm;max-height:46mm;break-inside:avoid;print-color-adjust:exact}
    .legend {margin:1mm 0;font-size:8pt}
    .sizes,.print-schedule {font-size:8.5pt}
    .sizes td,.sizes th,.print-schedule td,.print-schedule th {height:5mm;padding:0 1.4mm;font-size:8.5pt}
    .schedule {break-before:page}
    .print-schedule {display:table}
    .print-schedule .band {border-left:1px solid #969c94;font-weight:bold}
    .print-schedule thead {display:table-header-group}
    .print-schedule th[colspan] {height:6mm;font-size:10pt;background:#e8ece7}
    tr {break-inside:avoid}
  }
</style>
