<script>
  import {exportSheetPdf} from './sheet-pdf.js';
  import { buildPlanLaminationShop, compilePlanLaminationJob, planPartFileStem, writePlanLaminationDxf,
    writePlanLaminationNc, writePlanLaminationFinishNc, writePlanPressDxf } from './plan-lamination-cam.js';
  import SightMouthDetail from './SightMouthDetail.svelte';
  import { profileBounds } from './lamination-cam.js';
  import { defaultTreadCam, treadCamRanges } from './tread-cam.js';

  export let geometry;
  export let model;
  export let downloadFile;
  export let updateStair;
  export let updateCam;
  let selectedBeam='',selectedPart='';
  const mm=(n,digits=2)=>n.toLocaleString('nl-NL',{maximumFractionDigits:digits});
  const poly=points=>points.map(p=>p.x+','+(-p.y)).join(' ');
  const label=b=>b.planLamination.sideRole==='inner'?'Binnenwang':'Buitenwang';
  const guard=fn=>{try{return {value:fn()};}catch(e){return {error:e.message};}};
  const fixtureFields=[
    ['landingMouldPlate','Plaatdikte malrib',6,50,18],
    ['landingMouldBack','Rugbreedte malrib',15,250,55],
    ['landingLamellaTrim','Zaagtoeslag per kop',0,200,30]
  ];
  const camFields=[['toolDiameter','Diameter rechte frees (mm)'],['fluteLength','Snijlengte rechte frees (mm)'],['stepDown','Diepte per gang (mm)'],
    ['stockMargin','Opspanrand (mm)'],['breakthrough','Doorsteek (mm)'],['safeZ','Veilige Z (mm)'],
    ['cutFeed','Freesvoeding (mm/min)'],['plungeFeed','Insteekvoeding (mm/min)'],['spindleSpeed','Toerental (omw/min)']];
  function box(points) {
    const b=profileBounds(points),w=b.maxX-b.minX,h=b.maxY-b.minY,pad=Math.max(w,h)*.04+1;
    return [b.minX-pad,-b.maxY-pad,w+2*pad,h+2*pad].join(' ');
  }
  function size(part) {
    const b=profileBounds(part.contour);
    return mm(b.maxX-b.minX)+' × '+mm(b.maxY-b.minY);
  }
  $: beams=(geometry?.stringers??[]).filter(b=>b.planLamination);
  $: beam=beams.find(b=>b.id===selectedBeam)??beams[0];
  $: housing=geometry?.housings?.planBeams?.find(b=>b.id===beam?.id);
  $: built=beam && guard(()=>buildPlanLaminationShop(beam,model.stair,housing));
  $: plan=built?.value;
  $: part=plan?.parts.find(p=>p.id===selectedPart)??plan?.lamellas[0];
  $: meta={number:model.project.number,revision:model.project.revision};
  $: cam=part && guard(()=>compilePlanLaminationJob(part,model.treadCam,meta));
  $: footprint=plan && [...plan.curve.stations.map(r=>r.face),...plan.curve.stations.toReversed().map(r=>r.back)];
  function save(kind) {
    if(kind==='press') downloadFile(planPartFileStem(beam,meta)+'_persopstelling.dxf',writePlanPressDxf(plan),'application/dxf');
    if(kind==='dxf') downloadFile(planPartFileStem(part,meta)+'.dxf',writePlanLaminationDxf(part,meta),'application/dxf');
    if(kind==='finish' && cam?.value?.visibleFinish) downloadFile(planPartFileStem(part,meta)+'_01-zichtvensters-V.ngc',writePlanLaminationFinishNc(cam.value),'text/plain');
    if(kind==='nc' && cam?.value) downloadFile(planPartFileStem(part,meta)+(part.visibleFinish?'_02-buitencontour':'')+'.ngc',writePlanLaminationNc(cam.value),'text/plain');
  }
</script>

<div class="production-view plan-lamination-sheet">
  <div class="production-head"><div><span class="eyebrow">WERKPLAATS · GELAMINEERDE WANG</span><h1>Lamineerblad verdreven trap</h1>
    {#if beam}<p>{model.project.number} · revisie {model.project.revision} · {beam.id} · {label(beam)} · {beam.planLamination.hand>0?'linksom':'rechtsom'} bij oplopen</p>{/if}
    </div>{#if plan}<button class="action-btn controls" onclick={()=>exportSheetPdf('Lamineerblad')}>Werkblad als PDF</button>{/if}</div>
  {#if !beam}<p>Kies bij een verdreven kwartslag of halfslag een in plattegrond gelamineerde binnen- of buitenwang.</p>
  {:else}
    <label class="choice controls">Gebogen wang <select value={beam.id} onchange={e=>selectedBeam=e.currentTarget.value}>
      {#each beams as b}<option value={b.id}>{b.id} · {label(b)}</option>{/each}</select></label>
    <details class="controls"><summary>Persmal en zaagtoeslag</summary><div class="inputs">
      {#each fixtureFields as [key,name,min,max,def]}<label>{name} (mm)<input type="number" {min} {max} step="any"
        value={model.stair[key]??def} onchange={e=>updateStair(key,e.currentTarget)}/></label>{/each}
    </div></details>
    {#if built?.error}<p role="alert" class="error">{built.error}</p>
    {:else if plan}
      <section><h2>Persopstelling in plattegrond</h2>
        <div class="production-summary">
          <div><span>Binnen- en buitenstraal</span><b>{mm(plan.curve.innerRadiusMm)} / {mm(plan.curve.outerRadiusMm)} mm</b></div>
          <div><span>Buighoek</span><b>{mm(plan.curve.angleRad*180/Math.PI)}°</b></div>
          <div><span>Lamellen vanaf trapzijde</span><b>{#if Math.abs(plan.lamellas[0].thickness-plan.curve.layerThicknessMm)>.000001}1 × {mm(plan.lamellas[0].thickness,3)} + {plan.lamellas.length-1}{:else}{plan.lamellas.length}{/if} × {mm(plan.curve.layerThicknessMm,3)} mm</b></div>
          <div><span>Boogmiddelpunt X, Y</span><b>{mm(plan.curve.center.x)} / {mm(plan.curve.center.y)} mm</b></div>
        </div>
        <svg class="drawing" role="img" aria-label="Persopstelling van voet tot kop met binnenmal en tegenmal"
          viewBox={box(plan.ribs.flatMap(r=>r.assemblyOutline))}>
          {#each plan.ribs as rib}<polygon class:outer={rib.label==='Tegenmal'} class="rib" points={poly(rib.assemblyOutline)}/>{/each}
          <polygon class="wood" points={poly(footprint)}/>
          <circle class="foot" cx={footprint[0].x} cy={-footprint[0].y} r={14}/>
        </svg>
        <p><i class="dot"></i> Voet · groen binnenmal · blauw tegenmal. Zet project-X en -Y uit op het persbed. Ondersteun iedere ribstapel vanaf de opgegeven Z. Plaats de ribben van een segment recht boven elkaar en zet ze vast. Elke rib heeft een eigen lokaal freesnulpunt.</p>
        <p>De persvlakken volgen de nominale boog met maximaal 0,012 mm koordeafwijking. Controleer terugvering op een proeflaminaat met dezelfde houtsoort, lijm en lameldikte.</p>
        <button class="action-btn controls" onclick={()=>save('press')}>Persopstelling DXF · 1:1</button>
      </section>
      {#if housing?.pockets.length}<SightMouthDetail pockets={housing.pockets}/>{/if}
      <section class="freesblad"><h2>Freesblad</h2>
        <label class="choice controls">Onderdeel voor DXF en CNC <select value={part.id} onchange={e=>selectedPart=e.currentTarget.value}>
          <optgroup label="Lamellen">{#each plan.lamellas as p}<option value={p.id}>{p.id} · {p.label}</option>{/each}</optgroup>
          <optgroup label="Persribben">{#each plan.ribs as p}<option value={p.id}>{p.id} · {p.label}</option>{/each}</optgroup>
        </select></label>
        <p><b>{part.id} · {part.label}</b> · netto {size(part)} × {mm(part.thickness,3)} mm · {part.quantity} stuks.</p>
        <svg class="drawing workpiece" role="img" aria-label={'Freescontour '+part.id} viewBox={box(part.contour)}>
          <polygon class="wood" points={poly(part.contour)}/>
          {#each part.pockets as p}<polygon class="house" class:riser={p.riserId} points={poly(p.contour)}/>{/each}
          {#if part.pressureFace}<polyline class="pressure" points={poly(part.pressureFace)}/>{/if}
        </svg>
        {#if part.visibleFinish}
          <h3>Zichtlamel · rugzijde boven</h3>
          <p>Leg de afgewerkte zichtzijde op de offerplaat en zet de plank én de losse binnenstukken vast. De tekening en DXF tonen het aanzicht vanaf de rug. G54 XY ligt linksonder in de netto omhulling. Tast Z0 aan op de rug van de lamel.</p>
          <ol>
            <li>Frees de zichtvensters met een scherpe punt-V-frees van <b>{mm(part.visibleFinish.includedAngleDeg)}°</b> en een puntdiameter van 0 mm.
              {#if cam?.value?.visibleFinish}
                De benodigde snijdiameter is minstens {mm(Math.ceil(cam.value.visibleFinish.minimumCutterDiameterMm*100)/100)} mm bij {mm(cam.value.visibleFinish.cuttingDepthMm,3)} mm snijdiepte.
              {/if}
              De punt volgt de hoeken op het zichtvlak. De vrijloop opent naar de rug.</li>
            <li>Wissel naar de rechte frees, tast Z0 opnieuw aan en frees de buitencontour in dezelfde opspanning. Behoud het XY-nulpunt.</li>
          </ol>
          <p>Zet de lamel na het frezen met de zichtzijde naar de trap. Volg de voet- en raaklijnmarkeringen in de onderdeel-DXF.</p>
        {:else if part.key==='lamella'}
          <p>{part.pockets.filter(p=>!p.riserId).length} tredehuizen (blauw) en {part.pockets.filter(p=>p.riserId).length} stootbordgroeven (rood).
            Leg de losse lamel plat met de trapzijde boven. Frees eerst de kamers met hoekontlasting en daarna de netto buitencontour.
            Nummer vanaf de trapzijde en zet de voet en raaklijnen uit volgens de referentielijnen in de DXF. Vul open huizen tijdens het persen met uitneembare vulstukken.</p>
        {:else}
          <p>Groen markeert het persvlak. Plaats het lokale nulpunt op project-X {mm(part.assemblyOrigin.x)} en project-Y {mm(part.assemblyOrigin.y)} mm. De onderkant van de eerste rib ligt op Z {mm(part.z0)} mm. De stapel van {part.quantity} × {mm(part.thickness)} mm eindigt op Z {mm(part.z1)} mm.</p>
        {/if}
        {#if !part.visibleFinish}<p>G54 XY ligt linksonder in de netto omhulling. Z0 ligt op het bovenvlak. Zet op de offerplaat ook de losse delen en het afval vast. Het programma freest één onderdeel per opspanning.</p>{/if}
        <div class="buttons controls"><button class="action-btn" disabled={!!part.issues?.length} onclick={()=>save('dxf')}>Onderdeel-DXF · 1:1</button>
          {#if part.visibleFinish}<button class="action-btn" disabled={!cam?.value?.visibleFinish} onclick={()=>save('finish')}>LinuxCNC 1 · zichtvensters</button>{/if}
          <button class="action-btn" disabled={!cam?.value} onclick={()=>save('nc')}>{part.visibleFinish?'LinuxCNC 2 · buitencontour':'LinuxCNC · '+part.label}</button></div>
        {#if cam?.error}<p class="error" role="alert">{cam.error}</p>{:else if cam?.value}
          <p>Vrij opspanvenster X {mm(cam.value.stock.minX)} tot {mm(cam.value.stock.maxX)} mm en Y {mm(cam.value.stock.minY)} tot {mm(cam.value.stock.maxY)} mm.
            Rechte frees Ø{mm(cam.value.cam.toolDiameter)} mm, einddiepte buitencontour {mm(cam.value.totalDepth)} mm.</p>{/if}
        <details class="controls"><summary>Freesinstellingen</summary><div class="inputs">
          {#each camFields as [key,title]}<label>{title}<input type="number" step="any" min={treadCamRanges[key][0]} max={treadCamRanges[key][1]}
            value={model.treadCam?.[key]??defaultTreadCam[key]} onchange={e=>updateCam(key,e.currentTarget)}/></label>{/each}
        </div></details>
        {#if part.pockets.length}
          <p>{part.visibleFinish?'De vrijloopmaat geldt op het rugvlak van de zichtlamel.':'De laagruimte vangt het verloop van de schuine kop door de dikte van deze lamel op.'}</p>
          <table class="parts-table"><thead><tr><th>Huis · {part.id}</th><th>Huisdiepte totaal mm</th><th>Diepte in lamel mm</th><th>{part.visibleFinish?'Vrijloop rug mm':'Extra laagruimte mm'}</th><th>Zichtspeling per flank mm</th><th>Bewerking</th></tr></thead><tbody>
            {#each part.pockets as p}<tr><td>{p.id}</td><td>{mm(p.totalHousingDepth,3)}</td><td>{mm(p.depth,3)}</td><td>{mm(p.maxPlay,3)}</td><td>{mm(model.joinery.clearance/2,3)}</td><td>{part.visibleFinish?'Punt-V vanaf rug':p.through?'Doorlopend':'Blinde kamer'}</td></tr>{/each}
          </tbody></table>
        {/if}
      </section>
      <section class="schedule"><h2>Lamellenstaat · {beam.id}</h2><p>De ontwikkelde maat betreft de horizontale ketting op de eigen neutrale straal. De zaaglengte omvat {mm(plan.trim)} mm per kop langs de plankas. Reserveer bij CNC bovendien ruimte voor de gekozen opspanrand.</p>
        <table class="parts-table"><thead><tr><th>Merk</th><th>Dikte mm</th><th>Straal mm</th><th>Ontwikkeld mm</th><th>Zaaglengte × breedte mm</th><th>Huizen</th></tr></thead><tbody>
          {#each plan.lamellas as p,i}<tr><td>{p.id}</td><td>{mm(p.thickness,3)}</td><td>{mm(p.radius)}</td><td>{mm(p.developedLength)}</td>
            <td>{mm(plan.curve.layers[i].stockLengthMm)} × {mm(plan.curve.layers[i].stockWidthMm)}</td><td>{p.pockets.length}</td></tr>{/each}
        </tbody></table>
      </section>
      <section class="schedule"><h2>Uitzetstaat malribben · {beam.id}</h2>
        <p>Alle maten in mm ten opzichte van het modelnulpunt. X en Y lokaliseren het freesnulpunt van de rib op het persbed. S loopt vanaf de netto voet langs het aansluitvlak van de wang.</p>
        <table class="parts-table"><thead><tr><th>Malrib</th><th>S van / tot</th><th>X / Y</th><th>Z onder / boven</th><th>Stapel</th><th>Netto L × B</th></tr></thead><tbody>
          {#each plan.ribs as r}<tr><td>{r.id}</td><td>{mm(r.start)} / {mm(r.end)}</td><td>{mm(r.assemblyOrigin.x)} / {mm(r.assemblyOrigin.y)}</td>
            <td>{mm(r.z0)} / {mm(r.z1)}</td><td>{r.quantity} × {mm(r.thickness)}</td><td>{size(r)}</td></tr>{/each}
        </tbody></table>
      </section>
    {/if}
  {/if}
</div>
<style>
  .choice,.buttons {display:flex;align-items:center;gap:.7rem;margin:.7rem 0;flex-wrap:wrap}
  .drawing {display:block;width:100%;height:16rem;background:var(--oa-panel);border:1px solid var(--oa-border)}
  .workpiece {height:11rem}
  .drawing polygon,.drawing polyline {vector-effect:non-scaling-stroke;stroke-width:1}
  .rib {fill:#b7d5c7;stroke:#46725f}.outer {fill:#a7c6da;stroke:#53758a}
  .wood {fill:#edd2a3;stroke:#825c35}.house {fill:#86b9d7;stroke:#2c6084}.riser {fill:#d9987b;stroke:#923d26}
  .pressure {stroke:#287454;stroke-width:2;fill:none}.foot,.dot {fill:#a44525;background:#a44525}
  .dot {display:inline-block;width:.65em;height:.65em;border-radius:50%}
  .inputs {display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px;margin:10px 0}
  .inputs label {display:grid;gap:4px}
  .inputs input,select {background:var(--oa-panel);color:var(--oa-text);border:1px solid var(--oa-border);padding:5px;min-width:0}
  .error {color:var(--oa-danger,#913f23)}
  @media print {
    .controls {display:none}
    .plan-lamination-sheet {font:9pt/1.27 sans-serif;padding:0}
    .plan-lamination-sheet p {margin:2mm 0}
    .production-head h1 {font-size:15pt}
    h2 {font-size:11pt;break-after:avoid;margin:2.5mm 0}
    .drawing {height:50mm;break-inside:avoid;print-color-adjust:exact}
    .workpiece {height:30mm}
    .parts-table {width:100%;font-size:8pt}
    .parts-table th,.parts-table td {height:auto;padding:1.1mm;font-size:8pt}
    thead {display:table-header-group}tr {break-inside:avoid}
    .schedule,.freesblad {break-before:page}
  }
</style>
