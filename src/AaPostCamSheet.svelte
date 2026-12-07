<script>
  import { jsonDocument } from './exchange-files.js';
  import { compileAaPostJob, writeAaPostDxf, writeAaPostNc } from './aa-post-cam.js';
  import { camRanges, defaultCam, validateCamField } from './housing-cam.js';
  import { mm } from './timber-sheet.js';
  import { canAaPostCoupon } from './aa-post-coupon.js';
  import AaPostCouponSheet from './AaPostCouponSheet.svelte';

  export let post, model, downloadFile, updateCam;

  const fields = [
    ['toolDiameter','Freesdiameter','mm',0.1], ['fluteLength','Snijlengte','mm',1],
    ['stepDown','Diepte per gang','mm',0.1], ['stepoverPercent','Baanstap','% van Ø',1],
    ['cutFeed','Snijvoeding','mm/min',10], ['plungeFeed','Insteekvoeding','mm/min',10],
    ['spindleSpeed','Toerental','omw/min',100], ['safeZ','Vrijloophoogte','mm',1]
  ];
  const kinds = {tread:'Trede',stringer:'Boom',floorNosing:'Welstuk',riser:'Sluitbord'};
  let selectedId = '', selectedOperation = 0, showPath = false, drafts = {}, inputErrors = {};
  $: parameters = {...defaultCam, ...model.cam};
  $: result = prepare(post,model);
  $: job = result.job;
  $: setup = job?.setups.find(s=>s.id===selectedId) ?? job?.setups[0];
  $: seats = setup ? groupedSeats(setup.operations) : [];
  $: index = setup ? job.setups.indexOf(setup) + 1 : 0;
  $: blocked = !setup || Object.keys(drafts).length>0;
  $: hand = model.stair.turnDirection==='right'?'rechtsom':'linksom';
  $: drawing = setup && sectionDrawing(post,setup);
  $: operation = setup?.operations[selectedOperation] ?? setup?.operations[0];
  $: detail = operation && cuttingDetail(operation,job.cam.toolDiameter);

  function prepare(post,model) {
    try { return {job:compileAaPostJob(post,model)}; }
    catch(error) { return {error:error.message}; }
  }

  function groupedSeats(operations) {
    const seats = new Map();
    for (const op of operations) {
      const existing = seats.get(op.partId);
      if (existing) {
        existing.lower = Math.min(existing.lower,op.lower);
        existing.upper = Math.max(existing.upper,op.upper);
        existing.depth = Math.max(existing.depth,op.depth);
      } else seats.set(op.partId, {partId:op.partId,kind:op.kind,lower:op.lower,upper:op.upper,depth:op.depth});
    }
    return Array.from(seats.values()).sort((a,b)=>a.lower-b.lower || a.partId.localeCompare(b.partId));
  }

  function commit(key,input) {
    try {
      const value = validateCamField(key,key==='cornerMode'?input.value:input.valueAsNumber);
      updateCam(key,value);
      delete drafts[key];
      delete inputErrors[key];
      drafts = {...drafts};
      inputErrors = {...inputErrors};
    } catch(error) {
      inputErrors = {...inputErrors,[key]:error.message};
    }
  }

  function sectionDrawing(p,s) {
    const xy = v => ({x:v.x-p.xMin,y:p.yMax-v.y});
    const zero = xy(s.frame.origin);
    const far = xy({x:s.frame.origin.x+s.width*s.frame.yAxis.x, y:s.frame.origin.y+s.width*s.frame.yAxis.y});
    return {zero,far, outline:p.points.map(xy).map(v=>v.x+','+v.y).join(' '),
      box:[-9,-9,p.xMax-p.xMin+18,p.yMax-p.yMin+18].join(' ')};
  }

  function cuttingDetail(op,diameter) {
    const path = op.levels.at(-1).path;
    const points = [...op.contour,...op.floorContour,...path];
    const xs = points.map(p=>p.x), ys = points.map(p=>p.y);
    const left = Math.min(...xs), right = Math.max(...xs), bottom = Math.min(...ys), top = Math.max(...ys);
    const pad = Math.max(diameter,(top-bottom)*.07,(right-left)*.03);
    const svg = list=>list.map(p=>p.x+','+(-p.y)).join(' ');
    return {box:[left-pad,-top-pad,right-left+2*pad,top-bottom+2*pad].join(' '),
      opening:svg(op.contour),floor:svg(op.floorContour),path:svg(path)};
  }

  function save(type) {
    if (blocked) return;
    const stem = job.fileStem+'_'+setup.id;
    if(type==='ngc') downloadFile(stem+'.ngc',writeAaPostNc(job,setup),'text/plain');
    else if(type==='dxf') downloadFile(stem+'.dxf',writeAaPostDxf(job,setup),'application/dxf');
    else downloadFile(job.fileStem+'.cam.json',jsonDocument(job),'application/json');
  }
</script>

{#if canAaPostCoupon(post,model)}
  <AaPostCouponSheet {post} {model} {downloadFile} pending={Object.keys(drafts).length>0}/>
{/if}

<section class="aa-spil-cam" aria-label="Spil frezen">
  <h3>Spil frezen</h3>
  {#if setup}
    <div class="tools">
      <label for="aa-spil-vlak">Spilvlak boven op de machine</label>
      <select id="aa-spil-vlak" value={setup.id} onchange={e=>{selectedId=e.currentTarget.value;selectedOperation=0;}}>
        {#each job.setups as s,i}<option value={s.id}>{i+1}. Vlak {s.label}</option>{/each}
      </select>
    </div>
    <div class="setup">
      <figure>
        <svg role="img" aria-label={'Kopdoorsnede met opspanvlak '+setup.label+' en werkstuknulpunt'} viewBox={drawing.box}>
          <polygon points={drawing.outline} fill="#ecdcc3" stroke="#5d503c" stroke-width="0.9"/>
          <line x1={drawing.zero.x} y1={drawing.zero.y} x2={drawing.far.x} y2={drawing.far.y} stroke="#1b6b65" stroke-width="4"/>
          <circle cx={drawing.zero.x} cy={drawing.zero.y} r="3" fill="white" stroke="#1b6b65" stroke-width="1.6"/>
        </svg>
        <figcaption>Plattegrond vanaf de kop. Groen is het bovenvlak, de cirkel markeert Y0.</figcaption>
      </figure>
      <div>
        <h4>Opspanning {index} van {job.setups.length} · vlak {setup.label} · {hand}</h4>
        <p>Leg vlak {setup.label} boven. Gebruik de op lengte gezaagde stijl met de kantbrekingen uit de kopdoorsnede.</p>
        <p><b>G54</b> X0 op de voet, X+ naar de kop. Y0 op de theoretische scherpe kant vóór de kantbreking.
          Z0 ligt op het nominale bovenvlak.</p>
        <p>In de plattegrond ligt het nulpunt op X {mm(setup.frame.origin.x)}, Y {mm(setup.frame.origin.y)} mm.
          Machine-Y+ loopt in modelrichting ({setup.frame.yAxis.x}, {setup.frame.yAxis.y}).</p>
        <p>Frees Ø {mm(job.cam.toolDiameter)} mm. Houd langs open randen {mm(job.cam.toolDiameter)} mm vrij voor de freesuitloop.
          De DXF toont de nominale huisopening en bij een schuine wand ook de huisbodem. Bij een blinde hoek loopt de hoekontlasting plaatselijk tot
          {mm(job.cornerReliefMm)} mm voorbij elke wand. Voor schuine huiswanden geldt een baantolerantie van
          {job.wallToleranceMm.toLocaleString('nl-NL',{maximumFractionDigits:4})} mm.</p>
      </div>
    </div>
    <table aria-label="Aansluitingen per opspanning">
      <thead><tr><th>Onderdeelmerk</th><th>Aansluiting</th><th>Vanaf de voet (mm)</th><th>Max. diepte (mm)</th></tr></thead>
      <tbody>{#each seats as seat}<tr>
        <td>{seat.partId}</td><td>{kinds[seat.kind]}</td><td>{mm(seat.lower)} – {mm(seat.upper)}</td><td>{mm(seat.depth)}</td>
      </tr>{/each}</tbody>
    </table>
    <details class="house-detail">
      <summary>Freesdetail per huis</summary>
      <label>Huis op dit vlak<select value={setup.operations.indexOf(operation)} onchange={e=>selectedOperation=Number(e.currentTarget.value)}>
        {#each setup.operations as op,i}<option value={i}>{op.partId} · {mm(op.lower)}–{mm(op.upper)} mm vanaf de voet</option>{/each}
      </select></label>
      <label><input type="checkbox" bind:checked={showPath}/> Freesmiddellijn op einddiepte</label>
      <svg viewBox={detail.box} role="img" aria-label={'Huisopening en bodem voor '+operation.partId}>
        <polygon points={detail.opening} fill="#ece5d6" stroke="#655a40"/>
        <polygon points={detail.floor} fill="none" stroke="#196d66" stroke-dasharray="5 3"/>
        {#if showPath}<polyline points={detail.path} fill="none" stroke="#5d77a0"/>{/if}
      </svg>
      <p>Bruin is de huisopening. De groene stippellijn markeert de bodem op {mm(operation.depth)} mm diepte.
        X loopt van de voet naar de kop, Y+ naar boven in de tekening.</p>
    </details>
  {:else if result.error}
    <p role="alert">{result.error}</p>
  {:else}
    <p>Deze spil heeft geen te frezen huizen.</p>
  {/if}
  <details class="tools machine">
    <summary>Freesinstellingen voor dit project</summary>
    <div class="fields">
      {#each fields as [key,name,unit,step]}
        <label>{name} ({unit})<input type="number" {step} min={camRanges[key][0]} max={camRanges[key][1]}
          value={drafts[key] ?? parameters[key]} aria-invalid={!!inputErrors[key]}
          oninput={e=>drafts={...drafts,[key]:e.currentTarget.value}} onchange={e=>commit(key,e.currentTarget)}/></label>
      {/each}
      <label>Hoekafwerking<select value={parameters.cornerMode} onchange={e=>commit('cornerMode',e.currentTarget)}>
        <option value="dogbone">Hoekontlasting (dogbone)</option><option value="rounded">Ronde hoeken</option>
      </select></label>
    </div>
    {#each Object.values(inputErrors) as error}<p role="alert">{error}</p>{/each}
    {#if Object.keys(inputErrors).length}<button class="action-btn" onclick={()=>{drafts={};inputErrors={};}}>Herstel invoer</button>{/if}
  </details>
  <div class="downloads tools">
    <button class="action-btn" disabled={blocked} onclick={()=>save('ngc')}>Spilvlak frezen · LinuxCNC</button>
    <button class="action-btn" disabled={blocked} onclick={()=>save('dxf')}>Spilvlak · DXF</button>
    <button class="action-btn" disabled={blocked} onclick={()=>save('json')}>Alle spilvlakken · CAM JSON</button>
  </div>
</section>

<style>
  .aa-spil-cam{border-block:1px solid var(--oa-border);padding:8px 0;margin:8px 0}
  h3{margin:0 0 5px;font-size:15px}h4{margin:0 0 4px;font-size:13px}
  p{margin:4px 0}label{font-size:11px}
  select,input{font:inherit;color:var(--oa-text);background:var(--oa-field);border:1px solid var(--oa-border);border-radius:var(--oa-radius-small);padding:3px 5px}
  select{margin:0 0 0 5px}.setup{display:flex;align-items:center;gap:16px;margin:8px 0}
  figure{margin:0;width:145px;flex-shrink:0}figure svg{display:block;width:95px;height:95px;margin:auto}
  figcaption{font-size:10px;color:var(--oa-text-secondary)}
  .fields,.downloads{display:flex;align-items:flex-end;gap:8px;flex-wrap:wrap}.fields label{display:grid;gap:2px}
  .fields input{width:82px}
  .machine{margin:8px 0}.machine summary{cursor:pointer}.fields{margin-top:6px}
  .house-detail{margin:8px 0}.house-detail summary{cursor:pointer}.house-detail label{display:inline-block;margin:5px 10px 3px 0}
  .house-detail svg{display:block;width:100%;height:150px;border:1px solid #cdd4d5;background:#fafaf8}
  .house-detail polygon,.house-detail polyline{vector-effect:non-scaling-stroke;stroke-width:1px}
  .house-detail p{color:var(--oa-text-secondary);font-size:11px}
  [role=alert]{color:var(--oa-error)}
  table{width:100%;border-collapse:collapse;text-align:left;font-size:11px;font-variant-numeric:tabular-nums}
  td,th{padding:3px 5px;border-bottom:1px solid var(--oa-border)}th{background:var(--oa-frame)}
  @media(max-width:650px){.setup{gap:8px;align-items:flex-start}.setup figure{width:100px}}
  @media print{.tools{display:none}.setup,table{break-inside:avoid}.setup figure{width:32mm}figure svg{width:22mm;height:22mm}}
</style>
