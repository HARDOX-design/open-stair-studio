<script>
  import {typeOf} from './stairwell.js';
  import {formatValue,statusNames} from './connection-drawing.js';

  export let assembly, project, change, compute, printSheet;
  let paneKey='treden', phase='intact', location='front-middle', submitted=null, runId=0, error='';
  $: params=assembly.instance.params;
  $: internal=params.glassPlateMethod==='internal';
  $: panels=assembly.structural?.platePlans??[];
  $: pane=panels.find(p=>p.key===paneKey)??panels[0];
  $: state=pane?.states.find(s=>s.id===phase);
  $: flaggedLocations=state?.cases.filter(c=>c.reason && c.reason===state.reason).map(c=>c.label)??[];
  $: current=state?.cases.find(c=>c.id===location)??state?.cases[0];
  $: busy=submitted===assembly.instance;
  $: hasWork=panels.some(p=>p.jobs.length);
  $: fields=typeOf('glass').fields.filter(f=>f.key!=='glassPlateMethod' && (
    f.group==='Constructie · plaatberekening' || ['designBasis','designQ','designP','designGammaG','designGammaQ','designLimit','glassFd','glassEdgeFd','glassResidualFd','glassResidualLimit','glassResidualBasis','glassEdgeBaseMovement'].includes(f.key)
  ) && (!f.visibleWhen || f.visibleWhen(params)));
  async function calculate() {
    const id=++runId, source=assembly;
    submitted=source.instance;error='';
    try { await compute(source); }
    catch(e) { if(id===runId && assembly.instance===source.instance) error=e.message; }
    finally { if(id===runId) submitted=null; }
  }
  function edit(f,event) {
    const target=event.currentTarget;
    const value=f.type==='number'?target.valueAsNumber:target.value;
    if(!change('params',f.key,value)) target.value=params[f.key];
  }
  // Plan seen from the lower flight. Left/right are the user's left/right on ascent.
  function locationBox(id,p) {
    const side=p.patch;
    if(!(side>0 && side<=p.width && side<=p.depth) || id==='uniform') return null;
    const x=id.includes('left')?0:id.includes('right')?p.width-side:(p.width-side)/2;
    const y=id.startsWith('front')?p.depth-side:id.startsWith('back')?0:(p.depth-side)/2;
    return {x,y,side};
  }
  const qualityNames={pending:'Nog te berekenen',missing:'Invoer aanvullen',unstable:'Geen kantelevenwicht',unconverged:'Numeriek onbeslist','out-of-range':'Buiten het lineaire rekenbereik',solved:'Berekend'};
</script>

<section class="plate-sheet" aria-label="Plaatberekening glas">
  <header><div><small>{project.number} · {assembly.instance.mark} · rev. {project.revision}</small><h2>Plaatberekening glas</h2></div>
    {#if internal}<button class="action-btn screen" disabled={!hasWork || busy} onclick={calculate}>{busy?'Plaatberekening loopt…':'Platen doorrekenen'}</button>{/if}
  </header>
  {#if !internal}
    <p>Dit ontwerp gebruikt een extern plaatrapport voor de vrije rand en hoeken.</p>
    <button class="action-btn" onclick={()=>change('params','glassPlateMethod','internal')}>Interne plaatberekening gebruiken</button>
  {:else}
    <details class="sheet-inputs screen"><summary>Rekeninvoer wijzigen</summary>
      <div class="inputs">
        {#each fields as f}
          <label for={'plate-input-'+f.key}>{f.label}</label>
          {#if f.type==='select'}
            <select id={'plate-input-'+f.key} value={params[f.key]} onchange={e=>edit(f,e)}>{#each f.options as [v,label]}<option value={v}>{label}</option>{/each}</select>
          {:else}
            <div><input id={'plate-input-'+f.key} type={f.type==='text'?'text':'number'} min={f.min} max={f.max} step={f.step??'any'} value={params[f.key]} onchange={e=>edit(f,e)}/><span>{f.unit??''}</span></div>
          {/if}
        {/each}
      </div>
    </details>
    {#if error}<p role="alert">{error}</p>{/if}
    {#if pane && state}
      <div class="choices">
        <label>Onderdeel <select aria-label="Plaat voor berekening" value={pane.key} onchange={e=>paneKey=e.currentTarget.value}>{#each panels as p}<option value={p.key}>{p.label}</option>{/each}</select></label>
        <label>Toestand <select aria-label="Glastoestand" bind:value={phase}>{#each pane.states as s}<option value={s.id}>{s.label}</option>{/each}</select></label>
        <strong class:fail={state.status==='fail'}>{statusNames[state.status]??'Open'}</strong>
      </div>
      <div class="overview">
        <figure>
          <svg viewBox={'-6 -6 '+(pane.width+12)+' '+(pane.depth+12)} role="img" aria-label="Plaat met de twee oplegbanden en het gekozen lastvlak">
            <rect x="0" y="0" width={pane.width} height={pane.depth} fill="#e7f0f2" stroke="#40565a" vector-effect="non-scaling-stroke"/>
            {#each [pane.padInset,pane.width-pane.padInset-pane.padWidth] as side}
              <rect x={side} y={pane.depth-pane.padEnd} width={pane.padWidth} height={pane.padEnd-pane.padStart} fill="#496e77"/>
            {/each}
            {#if current}
              {@const box=locationBox(current.id,pane)}
              {#if box}<rect x={box.x} y={box.y} width={box.side} height={box.side} fill="#e8a23a" stroke="#8d5414" vector-effect="non-scaling-stroke"/>
              {:else if current.id==='uniform'}<rect x="0" y="0" width={pane.width} height={pane.depth} fill="#e8a23a" opacity=".40"/>{/if}
            {/if}
          </svg>
          <figcaption>Voorrand onder · {formatValue(pane.width)} × {formatValue(pane.depth)} mm</figcaption>
        </figure>
        <div class="values"><div><span class="swatch support"></span>Oplegbanden <b>{formatValue(pane.padWidth)} × {formatValue(pane.padEnd-pane.padStart)} mm</b></div>
          <div><span class="swatch load"></span>Lastafdruk <b>{formatValue(pane.patch)} × {formatValue(pane.patch)} mm</b></div>
          <div>Dragend glas <b>{state.plies} × {formatValue(params.ply)} mm</b></div>
        </div>
      </div>
      <p class="reason">Grenswaarden · {formatValue(state.limits.stressMPa)} MPa hoofdtrekspanning · {formatValue(state.limits.deflectionMm)} mm verplaatsing · {formatValue(state.limits.contactPressureMPa)} MPa banddruk</p>
      {#if state.reason}<p class="reason">{flaggedLocations.length && flaggedLocations.length<state.cases.length ? flaggedLocations.join(' / ')+' · ' : ''}{state.reason}</p>{/if}
      <div class="scroll"><table><thead><tr><th>Lastpositie</th><th>Hoofdtrekspanning<br/>MPa</th><th>Verplaatsing<br/>mm</th><th>Banddruk<br/>MPa</th><th>Deeltoets</th></tr></thead>
      <tbody>{#each state.cases as c}
        <tr class:chosen={c.id===current?.id}><td><button aria-pressed={c.id===current?.id} onclick={()=>location=c.id}>{c.label}</button></td>
          <td>{formatValue(c.stressMPa)}</td><td>{formatValue(c.deflectionMm)}</td><td>{formatValue(c.contactPressureMPa)}</td>
          <td class:fail={c.status==='fail'}>{statusNames[c.status]??'Open'}</td></tr>
      {/each}</tbody></table></div>
      {#if current}
        <div class="detail" aria-live="polite"><h3>{current.label}</h3><p>{qualityNames[current.quality]??'Open'}{current.reason?' · '+current.reason:''}</p>
          {#if current.stressCase}<p>Spanning · {current.stressCase}</p>{/if}{#if current.movementCase}<p>Verplaatsing · {current.movementCase}</p>{/if}
          {#if current.pressureCase}<p>Banddruk · {current.pressureCase}</p>{/if}
          {#if Number.isFinite(current.convergence)}
            <p>Grootste verschil tussen de laatste twee netten · {formatValue(current.convergence*100)}%</p>
            <p>Inclusief marge voor het netverschil · {formatValue(current.stressUpper)} MPa hoofdtrekspanning · {formatValue(current.movementUpper)} mm verplaatsing · {formatValue(current.pressureUpper)} MPa banddruk</p>
          {/if}
          {#if Number.isFinite(current.contactFraction)}<p>Dragend bandoppervlak · {formatValue(current.contactFraction*100)}%</p>{/if}
          <p>Verplaatsing is gemeten ten opzichte van de ondergrond van de oplegbanden.{pane.key==='eindplaat'?' De toets op vloervrijloop telt ook de beweging van de oplegstoel mee.':''}</p>
        </div>
      {/if}
      <button class="action-btn screen" onclick={printSheet}>Plaatblad afdrukken</button>
    {:else}<p>Controleer de geometrie en de opleggingen om een plaat door te rekenen.</p>{/if}
  {/if}
</section>

<style>
  .plate-sheet{background:var(--oa-panel);color:var(--oa-text);padding:14px 18px;font:12px var(--oa-font-body);min-height:100%}header,.choices{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header{justify-content:space-between;padding-bottom:8px;border-bottom:1px solid var(--oa-border)}h2{font:600 19px var(--oa-font-heading);margin:2px 0}h3{margin:1px 0 5px;font-size:13px}header small,figcaption{color:var(--oa-text-secondary)}
  .sheet-inputs{margin:10px 0}.sheet-inputs summary{cursor:pointer;font-weight:600}.inputs{display:grid;grid-template-columns:minmax(150px,2fr) minmax(125px,1fr);align-items:center;gap:5px 12px;padding:9px 0}.inputs div{display:flex;align-items:center;gap:4px}.inputs input{min-width:30px;width:100%}input,select{padding:3px 4px;color:var(--oa-text);background:var(--oa-panel);border:1px solid var(--oa-border);max-width:100%}.choices{margin:10px 0}.choices label{display:flex;align-items:center;gap:5px}.choices strong{margin-left:auto}
  .overview{display:grid;grid-template-columns:minmax(170px,2fr) minmax(120px,1fr);align-items:center;gap:15px;border-block:1px solid var(--oa-border-subtle);padding:8px 0}.overview figure{margin:0;text-align:center}svg{display:block;width:100%;height:116px}figcaption{font-size:11px;margin:3px}.values>div{margin:5px 0}.values b{display:block}.swatch{display:inline-block;width:9px;height:9px;margin-right:5px}.support{background:#496e77}.load{background:#e8a23a}
  .scroll{overflow:auto}table{width:100%;border-collapse:collapse;margin-top:8px;font-variant-numeric:tabular-nums}th,td{padding:4px 6px;border-bottom:1px solid var(--oa-border-subtle);text-align:right}th:first-child,td:first-child{text-align:left}th{font-weight:600;font-size:11px}td button{background:none;border:none;cursor:pointer;color:var(--oa-accent-text);font:inherit;text-align:left;padding:2px}.chosen{background:var(--oa-bg-subtle,#eff4f5)}.fail{color:#a32c20}.reason,.detail p{margin:4px 0}.detail{padding:8px 0}
  @media print{.screen{display:none}.plate-sheet{padding:0;color:black;min-height:0}.plate-sheet,.plate-sheet :global(*){font-family:Arial,sans-serif!important}.overview{break-inside:avoid}tr{break-inside:avoid}.choices select{appearance:none;border:0}.detail{break-inside:avoid}.scroll{overflow:visible}}
</style>
