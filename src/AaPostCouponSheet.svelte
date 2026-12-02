<script>
  import { compileAaPostCoupon } from './aa-post-coupon.js';
  import { writeAaPostCouponSheetHtml, writeAaPostCouponZip } from './aa-post-coupon-package.js';
  import { mm, stockText } from './timber-sheet.js';

  export let post, model, downloadFile, pending = false;

  let downloadIssue = '', selectedKey = 'spil-B';
  $: result = prepare(post,model);
  $: coupon = result.coupon;
  $: hand = model.stair.turnDirection === 'right' ? 'rechtsom' : 'linksom';
  $: drawing = coupon && planDrawing(coupon.parts);
  $: chosen = coupon?.parts.find(p=>p.key===selectedKey) ?? coupon?.parts[0];
  $: machineView = chosen && setupDrawing(chosen);

  function prepare(selectedPost,project) {
    try { return {coupon:compileAaPostCoupon(selectedPost,project)}; }
    catch(error) { return {issue:error.message}; }
  }

  function setupDrawing(part) {
    const setup=part.setups[0], {length,width}=part.stock;
    const path=points=>points.map(p=>p.x+','+(-p.y)).join(' ');
    const pad=Math.max(length,width)*.06;
    const showBack=setup.floorContour?.some((p,i)=>
      Math.hypot(p.x-setup.contour[i].x,p.y-setup.contour[i].y)>.0001);
    return {
      box:[-pad,-width-pad,length+2*pad,width+2*pad].join(' '),
      paths:part.key==='spil-B' ? setup.operations.map(op=>({label:op.partId,kind:op.kind,
        points:path(op.contour),floor:path(op.floorContour)})) : [{label:part.name,kind:part.key,
          points:path(setup.contour),floor:showBack?path(setup.floorContour):null}]
    };
  }

  function planDrawing(parts) {
    const points = parts.flatMap(part=>part.plan);
    const xs=points.map(p=>p.x), ys=points.map(p=>p.y);
    const minX=Math.min(...xs), maxX=Math.max(...xs), minY=Math.min(...ys), maxY=Math.max(...ys);
    const pad=Math.max(maxX-minX,maxY-minY)*0.065;
    return {
      box:[minX-pad,-maxY-pad,maxX-minX+2*pad,maxY-minY+2*pad].join(' '),
      contours:parts.map(part=>({key:part.key,name:part.name,
        points:part.plan.map(p=>p.x+','+(-p.y)).join(' ')}))
    };
  }

  function save(extension) {
    if (pending || !coupon) return;
    downloadIssue = '';
    try {
      if (extension==='zip') downloadFile(coupon.fileStem+'.zip',writeAaPostCouponZip(coupon),'application/zip');
      else downloadFile(coupon.fileStem+'-opstelblad.html',writeAaPostCouponSheetHtml(coupon),'text/html;charset=utf-8');
    } catch (error) {
      downloadIssue = error.message;
    }
  }
</script>

<section class="coupon" aria-label="CNC-proefstuk van spil B">
  <h3>CNC-proefstuk · spil B, trede 15 en sluitbord</h3>
  {#if coupon}
    <p>{coupon.modelCode} · {hand}. De proefset bevat het ingekorte spilblok en de twee aansluitende koppen uit dit ontwerp.</p>
    <details>
      <summary>Proefmontage en ruwe maten</summary>
      <div class="layout">
        <figure>
          <svg viewBox={drawing.box} role="img" aria-label={'Bovenaanzicht proefmontage '+hand}>
            {#each drawing.contours as contour}
              <polygon class={contour.key} points={contour.points}><title>{contour.name}</title></polygon>
            {/each}
          </svg>
          <figcaption>Bovenaanzicht · {hand}</figcaption>
        </figure>
        <table aria-label="Ruwmaten proefstuk">
          <thead><tr><th>Proefdeel</th><th>Ruw L × B × D (mm)</th><th>Opspanvlak</th></tr></thead>
          <tbody>{#each coupon.parts as part}
            <tr>
              <td><i class={part.key}></i>{part.name}<small>{part.sourceId}</small></td>
              <td>{stockText([part.stock.length,part.stock.width,part.stock.thickness])}</td>
              <td>{part.setups.map(setup=>setup.label).join(' / ')}</td>
            </tr>
          {/each}</tbody>
        </table>
      </div>
      <label>Opspanning proefdeel<select bind:value={selectedKey}>
        {#each coupon.parts as part}<option value={part.key}>{part.name}</option>{/each}
      </select></label>
      <figure class="machine-view">
        <svg viewBox={machineView.box} role="img" aria-label={'G54-opstelling '+chosen.name}>
          <rect x="0" y={-chosen.stock.width} width={chosen.stock.length} height={chosen.stock.width}/>
          {#each machineView.paths as p}
            <polygon class={p.kind} points={p.points}><title>{p.label}</title></polygon>
            {#if p.floor}<polygon class="floor" points={p.floor}/>{/if}
          {/each}
          <circle cx="0" cy="0" r={Math.max(chosen.stock.length,chosen.stock.width)*.009}/>
        </svg>
        <figcaption>{chosen.setups[0].label} · stip is G54, X+ naar rechts en Y+ naar boven</figcaption>
      </figure>
      {#if chosen.key==='spil-B'}
        <p>De voet van dit proefblok ligt op +{mm(chosen.lowerZ)} mm in het trapmodel en is X0 op de machine.
          Het aansluitende huis voor het welstuk blijft zichtbaar boven het sluitbord.</p>
      {:else if machineView.paths[0].floor}
        <p>De stippellijn markeert de afwijkende kopcontour aan de onderzijde van het plaatmateriaal.</p>
      {/if}
      <p><b>G54</b> {chosen.setups[0].zero}</p>
      <p>{chosen.setups[0].holding}</p>
    </details>
  {:else}
    <p role="alert">{result.issue}</p>
  {/if}
  <div class="actions">
    <button class="action-btn" disabled={!coupon || pending} onclick={()=>save('zip')}>Download CNC-proefstuk (.zip)</button>
    <button class="action-btn" disabled={!coupon || pending} onclick={()=>save('html')}>Opstelblad proefstuk (.html)</button>
  </div>
  {#if downloadIssue}<p role="alert">{downloadIssue}</p>{/if}
</section>

<style>
  .coupon { margin:12px 0; padding:10px 12px; border:1px solid var(--oa-border); border-inline-start:3px solid var(--oa-accent); background:var(--oa-panel); }
  h3 { margin:0; font-size:15px; }
  p,details { margin:6px 0; }
  summary { cursor:pointer; font-weight:600; }
  .actions,.layout { display:flex; flex-wrap:wrap; gap:7px; align-items:center; }
  .actions { margin-top:8px; }
  .layout { gap:16px; margin:9px 0; }
  figure { flex:0 1 155px; margin:0; }
  svg { width:100%; height:110px; display:block; background:#fafaf8; }
  polygon { stroke:#334b47; stroke-width:1.2; vector-effect:non-scaling-stroke; }
  .spil-B { fill:#dbbe98; background:#dbbe98; }
  .trede-15,.tread { fill:#82b8ab; background:#82b8ab; }
  .sluitbord,.riser { fill:#d38f5b; background:#d38f5b; }
  .floorNosing { fill:#eeede7; }
  .machine-view { width:min(440px,100%); margin:7px 0; }
  .machine-view svg { height:96px; }
  .machine-view rect { fill:#f6f5f0; stroke:#889594; stroke-width:1px; vector-effect:non-scaling-stroke; }
  .machine-view circle {fill:#354850}
  .machine-view .floor { fill:none; stroke:#394e52; stroke-dasharray:3 2; }
  select { font:inherit; margin-inline-start:6px; }
  figcaption,small { font-size:10px; color:var(--oa-text-secondary); }
  figcaption { text-align:center; }
  small { display:block; margin-inline-start:13px; overflow-wrap:anywhere; }
  table { flex:1 1 260px; border-collapse:collapse; text-align:left; font-size:11px; font-variant-numeric:tabular-nums; }
  td,th { padding:4px; border-bottom:1px solid var(--oa-border); }
  th { background:var(--oa-frame); }
  i { display:inline-block; width:8px; height:8px; margin-right:5px; border:1px solid #586b61; }
  [role=alert] { color:var(--oa-error); }
  @media print { .actions {display:none} .coupon {break-inside:avoid} }
</style>
