<script>
  import QuarterAngles from './QuarterAngles.svelte';
  import NewelControls from './NewelControls.svelte';
  import {devriesIfcDepth} from './two-quarter-settings.js';
  import QuarterSupplierComparison from './QuarterSupplierComparison.svelte';
  import {isSurveyedQuarter} from './single-quarter-settings.js';
  import {aaQuarterCodes,isAaQuarter} from './aa-quarter-settings.js';
  export let stair;
  export let geometry;
  export let details;
  export let update;
  export let showPlan;
  export let applyReference;
  export let applySingleReference;
  export let openLamination;
  export let timber = true;
  let referenceSize;
  $: modelReference = stair.winderStringerProfile==='surveyed-open' ? 'open-ifc' :
    stair.outerDepth===devriesIfcDepth ? 'ifc' : 'nominal';
  $: referenceSize = modelReference;
  $: twoQuarter = stair.type === 'two_quarter_winder';
  $: dimensioned = twoQuarter && stair.twoQuarterLayout === 'dimensioned';
  $: aa = timber && isAaQuarter(stair);
  $: measured = timber && (aa || isSurveyedQuarter(stair));
  let line=0;
  function editLine(field,input){
    if(!input.value.trim()||!Number.isFinite(input.valueAsNumber)) {
      input.value=stair[field]?.[line]??0;
      return;
    }
    const values=Array.from({length:16},(_,i)=>stair[field]?.[i]??0);
    values[line]=input.valueAsNumber;
    update(field,values);
  }
  $: quarters = twoQuarter || stair.type === 'half_winder' ? 2 : 1;
  $: turnSteps = dimensioned ? stair.firstQuarterAngles.length + stair.secondQuarterAngles.length : quarters * stair.windersPerQuarter;
  $: straightSteps = stair.risers - 1 - turnSteps;
  $: available = Math.max(0, straightSteps - (twoQuarter ? stair.middleSteps : 0));
  $: options = Array.from({ length: available + 1 }, (_, i) => i);
  function overallSize(footprint, parts) {
    let xMin = footprint.x, xMax = xMin + footprint.width;
    let yMin = footprint.y, yMax = yMin + footprint.depth;
    for (const part of parts) for (const face of part.faces ?? []) for (const p of face) {
      xMin = Math.min(xMin,p.x); xMax = Math.max(xMax,p.x);
      yMin = Math.min(yMin,p.y); yMax = Math.max(yMax,p.y);
    }
    return [yMax-yMin,xMax-xMin].map(mm=>mm.toLocaleString('nl-NL',{maximumFractionDigits:1})).join(' × ');
  }
  $: includingRail = dimensioned && geometry.treads.length && stair.railSide !== 'none'
    ? overallSize(geometry.footprint,details) : '';
</script>

<section class="property-section winder-controls">
  <h3>Verdrijving <button onclick={showPlan}>Plattegrond ↗</button></h3>
  <label for="turn-direction">Draairichting bij oplopen</label>
  <select id="turn-direction" value={stair.turnDirection} onchange={e => update('turnDirection', e.currentTarget.value)}>
    <option value="left">Linksom</option><option value="right">Rechtsom</option>
  </select>
  {#if timber && stair.type==='quarter_winder'}
    <label for="quarter-model">Uitvoering kwartslag</label>
    <select id="quarter-model" value={stair.singleQuarterModel} onchange={e=>applySingleReference(e.currentTarget.value)}>
      <option value="automatic">Automatisch verdreven kwart</option>
      <option value="upper">Bovenkwart · De Vries</option>
      <option value="lower">Onderkwart · De Vries</option>
      <optgroup label="AA Trappen">{#each aaQuarterCodes as code}<option value={code}>{code} · {code.includes('-BK-')?'bovenkwart':'onderkwart'}</option>{/each}</optgroup>
    </select>
    {#if measured}
      <label for="quarter-length">Buitenmaat langs instap (mm)</label>
      <input id="quarter-length" type="number" step="any" min="1" value={stair.outerLength} onchange={e=>update('outerLength',e.currentTarget)}/>
      <label for="quarter-depth">Buitenmaat langs uitloop (mm)</label>
      <input id="quarter-depth" type="number" step="any" min="1" value={stair.outerDepth} onchange={e=>update('outerDepth',e.currentTarget)}/>
      <label for="quarter-line">{aa?'Tredelijn bij oplopen':'Stootbordlijn bij oplopen'}</label>
      <select id="quarter-line" bind:value={line}>{#each Array(16) as _,i}<option value={i}>{i+1}{i===15?' · verdiepingsvloer':''}</option>{/each}</select>
      <label for="quarter-line-offset">Verschuiving loodrecht op lijn (mm)</label>
      <input id="quarter-line-offset" type="number" step="any" value={stair.singleQuarterOffsets?.[line]??0} onchange={e=>editLine('singleQuarterOffsets',e.currentTarget)}/>
      <label for="quarter-line-angle">Draaiing om lijnmidden (°)</label>
      <input id="quarter-line-angle" type="number" step="any" value={stair.singleQuarterRotations?.[line]??0} onchange={e=>editLine('singleQuarterRotations',e.currentTarget)}/>
      {#if aa}
        <small>Deze open catalogustrap heeft zestien optredes, wangen van 38 mm en een welstuk met sluitbord.</small>
        <label for="aa-housing-depth">Insteekdiepte trede in wang (mm)</label>
        <input id="aa-housing-depth" type="number" min="0" max={Math.min(24,stair.stringerThickness-0.1)} step="any" value={stair.aaHousingDepth} onchange={e=>update('aaHousingDepth',e.currentTarget)}/>
      {/if}
    {/if}
    <QuarterSupplierComparison {stair} {geometry} applyModel={applySingleReference}/>
  {/if}
  {#if twoQuarter}
    <label for="two-quarter-layout">Maatvoering tweekwart</label>
    <select id="two-quarter-layout" value={stair.twoQuarterLayout} onchange={e=>update('twoQuarterLayout', e.currentTarget.value)}>
      <option value="automatic">Afgeleid van de klimlijn</option><option value="dimensioned">Vaste buitenmaten</option>
    </select>
    {#if timber}
      <label for="reference-size">De Vries-referentiemodel</label>
      <select id="reference-size" bind:value={referenceSize}>
        <option value="nominal">Dicht · 3140 × 992 mm · ontwerpmaat</option>
        <option value="ifc">Dicht · 3140 × 992,105 mm · IFC</option>
        <option value="open-ifc">Open · 3140 × 984,372 mm · IFC</option>
      </select>
      <button class="action-btn" title={referenceSize==='open-ifc'?'Past de open trap met vier gezaagde wangen, 12 mm kopsponningen en Ø4 mm contourfrees toe.':'Past 16 optredes, 45 mm wel en twee spillen met stuikende tredeaansluitingen toe.'} onclick={()=>applyReference(referenceSize)}>De Vries-voorbeeld toepassen</button>
    {/if}
  {/if}
  {#if dimensioned}
    <small>De buitenmaten lopen over de treden, stootborden en wangen.</small>
    <label for="outer-length">Buitenlengte langs het tussenstuk (mm)</label>
    <input id="outer-length" class="text-field" type="number" min="1" max="30000" step="any" value={stair.outerLength}
      onchange={e=>update('outerLength',e.currentTarget)} />
    <label for="outer-depth">Buitendiepte dwars op het tussenstuk (mm)</label>
    <input id="outer-depth" class="text-field" type="number" min="1" max="30000" step="any" value={stair.outerDepth}
      onchange={e=>update('outerDepth',e.currentTarget)} />
    {#if includingRail}<div class="computed-row"><span>Met balustrade</span><b>{includingRail} mm</b></div>{/if}
    <label for="middle-offset">Tussenstuk uit het midden (+ naar bovenkwart, mm)</label>
    <input id="middle-offset" class="text-field" type="number" step="any" value={stair.middleOffset}
      onchange={e=>update('middleOffset',e.currentTarget)} />
    <small>Hoeken in graden, van beneden naar boven. De laatste trede vult ieder kwart aan tot 90°.</small>
    <small>Verschuif een grens loodrecht op de stootbordlijn. Positief is in stijgrichting. Beide aangrenzende bladen volgen de lijn. De grenzen aan het rechte tussenstuk liggen vast.</small>
    <QuarterAngles {stair} {update} field="firstQuarterAngles" title="Onderkwart" firstLevel={geometry.dimensions.entrySteps+1} />
    <QuarterAngles {stair} {update} field="secondQuarterAngles" title="Bovenkwart" firstLevel={geometry.dimensions.entrySteps+stair.firstQuarterAngles.length+stair.middleSteps+1} />
  {/if}
  {#if !twoQuarter && timber && !measured}
    <label for="winder-curve-side">Gelamineerde boom in plattegrond</label>
    <select id="winder-curve-side" value={stair.winderCurveSide} onchange={e=>update('winderCurveSide',e.currentTarget.value)}>
      <option value="none">Segmentbomen</option><option value="inner">Binnenboom</option>
      <option value="outer">Buitenboom</option><option value="both">Binnen- en buitenboom</option>
    </select>
    {#if stair.winderCurveSide && stair.winderCurveSide!=='none'}
      <label for="winder-lamella-thickness">Maximale lameldikte (mm)</label>
      <input id="winder-lamella-thickness" class="text-field" type="number" min="1" max="40" step="any" value={stair.landingLamellaThickness} onchange={e=>update('landingLamellaThickness',e.currentTarget)} />
      <small>De boog volgt de straal van de klimlijn. De trapbreedte en wangdikte bepalen de stralen van de binnen- en buitenboom.</small>
      {#if geometry.stringers.some(b=>b.planLamination)}<button class="action-btn" onclick={openLamination}>Open lamineerwerkblad</button>{/if}
    {/if}
  {/if}
  {#if !measured && (!timber || !['outer','both'].includes(stair.winderCurveSide))}
  <label for="outer-shape">Vorm buitenwang</label>
  <select id="outer-shape" value={stair.outerShape} onchange={e => update('outerShape', e.currentTarget.value)}>
    <option value="square">Haaks langs de wanden</option>
    <option value="faceted">Gefacetteerde boog</option>
  </select>
  {/if}
  {#if !dimensioned && !measured}
  <label for="winder-count">Treden per 90° op de klimlijn</label>
  <input class="text-field" id="winder-count" type="number" min="2" max="8" step="1" value={stair.windersPerQuarter}
    onchange={e => update('windersPerQuarter', e.currentTarget)} />
  {/if}
  {#if twoQuarter}
    <label for="middle-steps">Rechte treden tussen de kwartslagen</label>
    <input class="text-field" id="middle-steps" type="number" min="1" max={Math.max(1,straightSteps - Math.max(0,stair.entrySteps))} step="1" value={stair.middleSteps}
      onchange={e => update('middleSteps', e.currentTarget)} />
  {/if}
  {#if !measured}<label for="entry-steps">{twoQuarter ? 'Rechte treden vóór de eerste kwartslag' : 'Treden vóór de boog'}</label>
  <select id="entry-steps" value={stair.entrySteps} onchange={e => update('entrySteps', e.currentTarget.value)}>
    <option value={-1}>Automatisch centreren</option>
    {#each options as count}<option value={count}>{count}</option>{/each}
    {#if stair.entrySteps > available}<option value={stair.entrySteps}>{stair.entrySteps} · te veel</option>{/if}
  </select>{/if}
  {#if geometry.treads.length}
    <div class="computed-row"><span>Verdreven treden</span><b>{geometry.treads.filter(t => t.isWinder).length} van {geometry.treads.length}</b></div>
    {#if !dimensioned && !measured}<div class="computed-row"><span>Straal klimlijn</span><b>{Math.round(geometry.dimensions.radius)} mm</b></div>{/if}
    <div class="computed-row"><span>Kleinste aantrede op klimlijn</span><b>{Math.min(...geometry.treads.map(t => t.goingAtWalkline)).toLocaleString('nl-NL', {maximumFractionDigits:1})} mm</b></div>
  {/if}
</section>
{#if dimensioned && timber}<NewelControls {stair} {update}/>{/if}
{#if measured && !aa}<NewelControls {stair} {update} singleCorner={stair.singleQuarterModel}/>{/if}
<style>
  .winder-controls h3 button { font-weight: 500; color: var(--oa-accent-text); }
  .winder-controls h3 { display: flex; align-items: center; justify-content: space-between; }
</style>
