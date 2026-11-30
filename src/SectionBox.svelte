<script>
  import Icon from './Icon.svelte';
  import { boxEdges, sectionAround, sectionCentre, sectionToWorld, sectionCorners,
    sectionSetFace, sectionSetTurn, sectionLimits, projectSectionPoint, projectSectionGrips,
    sectionDragDistance, sectionPointerOnPlane } from './section-box.js';

  export let bounds = null;
  export let box = null;
  export let enabled = false;
  export let viewProjection = null;
  export let onchange;
  export let onenabled;

  const axes = ['X', 'Y', 'Z'];
  const sides = ['min', 'max'];
  const decimal = new Intl.NumberFormat('nl-NL', {useGrouping:false, maximumFractionDigits:2});
  const mm = m => decimal.format(m * 1000);
  let expanded = false, width = 0, height = 0, drag = null;
  $: model = sectionAround(bounds);
  $: active = enabled && box && model;
  $: limits = active ? sectionLimits(box,model) : [];
  $: corners = active ? sectionCorners(box).map(p => projectSectionPoint(viewProjection,p,width,height)) : [];
  $: grips = active ? projectSectionGrips(box,viewProjection,width,height) : [];

  function toggle() {
    if (!enabled && !box && model) onchange(model);
    onenabled(!enabled);
    drag = null;
  }

  function commit(event, value, update, format) {
    const field = event.currentTarget;
    const input = field.value.trim().replace(',', '.');
    const parsed = Number(input);
    const result = input && Number.isFinite(parsed) ? update(parsed) : value;
    field.value = format(result);
  }
  function editFace(axis, side, value) {
    const next = sectionSetFace(box,axis,side,value/1000);
    onchange(next);
    return next[side][axis];
  }
  function editDegrees(degrees) {
    const value = ((degrees + 180) % 360 + 360) % 360 - 180;
    onchange(sectionSetTurn(box,value*Math.PI/180));
    return value;
  }
  function editKey(event, original) {
    if (event.key === 'Enter') event.currentTarget.blur();
    if (event.key === 'Escape') {
      event.currentTarget.value = original;
      event.currentTarget.blur();
    }
  }

  function start(event, grip) {
    if (event.button !== 0 || !viewProjection || drag) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.focus({preventScroll:true});
    target.setPointerCapture(event.pointerId);
    const rect = target.parentElement.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    drag = {grip, original:box, matrix:viewProjection, pointer:event.pointerId, x, y,
      left:rect.left, top:rect.top, width, height,
      onPlane:grip.side ? null : sectionPointerOnPlane(viewProjection,grip.world[2],width,height,x,y)};
  }
  function move(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const {grip, original, matrix, width:w, height:h} = drag;
    const x = event.clientX - drag.left, y = event.clientY - drag.top;
    if (grip.side) {
      const delta = sectionDragDistance(matrix,grip,w,h,x-drag.x,y-drag.y);
      onchange(sectionSetFace(original,grip.axis,grip.side,original[grip.side][grip.axis]+delta));
    } else {
      const world = sectionPointerOnPlane(matrix,grip.world[2],w,h,x,y);
      const centre = sectionToWorld(original,sectionCentre(original));
      const angle = p => Math.atan2(p[1]-centre[1],p[0]-centre[0]);
      const delta = world && drag.onPlane ? angle(world)-angle(drag.onPlane) : (x-drag.x)*Math.PI/180;
      const turn = Math.atan2(Math.sin(original.turn+delta),Math.cos(original.turn+delta));
      onchange(sectionSetTurn(original,turn));
    }
  }
  function finish(event) {
    if (event.pointerId === drag?.pointer) drag = null;
  }
  function gripKey(event, grip) {
    const step = {ArrowRight:1, ArrowUp:1, ArrowLeft:-1, ArrowDown:-1}[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const delta = step * (event.shiftKey ? 10 : 1);
    if (grip.side) onchange(sectionSetFace(box, grip.axis, grip.side, box[grip.side][grip.axis] + delta/1000));
    else editDegrees(box.turn*180/Math.PI+delta);
  }
</script>

<div class="section-layer" bind:clientWidth={width} bind:clientHeight={height}>
  {#if active}
    <svg class="wire" width="100%" height="100%" aria-hidden="true">
      {#each boxEdges as [a,b]}
        {#if corners[a] && corners[b]}
          <line x1={corners[a].x} y1={corners[a].y} x2={corners[b].x} y2={corners[b].y} />
        {/if}
      {/each}
      {#each grips as grip}
        {#if grip.screen && grip.screen !== grip.anchor}
          <path d={'M'+grip.anchor.x+' '+grip.anchor.y+' L'+grip.screen.x+' '+grip.screen.y} stroke-dasharray="2 2"/>
        {/if}
      {/each}
    </svg>
    {#each grips as grip (grip.name)}
      {#if grip.screen}
        <button type="button" class="grip" class:turn={!grip.side}
          class:moving={drag?.grip.name===grip.name}
          style:left={grip.screen.x+'px'} style:top={grip.screen.y+'px'}
          aria-label={grip.side ? 'Snijvlak '+grip.name+' verplaatsen' : 'Snijbox draaien'}
          title={grip.side ? 'Sleep '+grip.name+' of gebruik de pijltoetsen' : 'Draai rond de verticale as'}
          on:pointerdown={e=>start(e,grip)} on:pointermove={move} on:pointerup={finish}
          on:pointercancel={finish} on:lostpointercapture={finish} on:keydown={e=>gripKey(e,grip)}>
          {#if grip.side}<span class="dot"></span><span class="axis-name">{grip.name}</span>{:else}↻{/if}
        </button>
      {/if}
    {/each}
  {/if}
  <div class="toolbar">
    <button type="button" class="toggle" aria-pressed={enabled} disabled={!model} on:click={toggle}
      title={enabled ? 'Snijbox uitschakelen' : 'Snijbox inschakelen'}>
      <svg viewBox="0 0 18 18" height="16" width="16" fill="none" stroke="currentColor"
        stroke-linejoin="round" aria-hidden="true"><path d="m2 4.9 7-3.5 7 3.5v8.2l-7 3.5-7-3.5z M2 4.9l7 3.5 7-3.5 M9 8.4v8.2"/><path d="m2 9 7 3.5L16 9" stroke-width="1.6" stroke-dasharray="2 1.3"/></svg>
      Snijbox
    </button>
    {#if active}
      <button type="button" class="settings" aria-label="Snijvlakken instellen" title="Snijvlakken instellen"
        aria-expanded={expanded} on:click={()=>expanded=!expanded}><Icon name="ui.settings" size={16}/></button>
    {/if}
  </div>
  {#if active && expanded}
    <section class="panel" aria-label="Snijvlakken">
      <header><strong>Snijvlakken</strong><span>mm</span></header>
      <div class="limits">
        <span></span><span class="heading">Minimum</span><span class="heading">Maximum</span>
        {#each axes as name,axis}
          <span class="axis">{name}</span>
          {#each sides as side}
            <div class="plane">
              <input class="measure" type="text" inputmode="decimal" autocomplete="off" spellcheck="false"
                aria-label={'Snijvlak '+name+' '+side+' (mm)'} value={mm(box[side][axis])}
                on:change={e=>commit(e,box[side][axis],v=>editFace(axis,side,v),mm)}
                on:keydown={e=>editKey(e,mm(box[side][axis]))}/>
              <input class="range" type="range" aria-label={'Snijvlak '+name+' '+side+' schuiven'}
                min={Math.floor(limits[axis][0]*10000)/10}
                max={Math.ceil(limits[axis][1]*10000)/10} step="0.1" value={box[side][axis]*1000}
                on:input={e=>e.currentTarget.value=editFace(axis,side,Number(e.currentTarget.value))*1000}
                aria-valuetext={mm(box[side][axis])+' mm'}/>
            </div>
          {/each}
        {/each}
      </div>
      <label class="rotation"><span>Draaiing om Z</span>
        <input class="measure" type="text" inputmode="decimal" aria-label="Draaiing om Z (graden)"
          value={decimal.format(box.turn*180/Math.PI)} on:change={e=>commit(e,box.turn*180/Math.PI,editDegrees,v=>decimal.format(v))}
          on:keydown={e=>editKey(e,decimal.format(box.turn*180/Math.PI))}/><span>°</span>
      </label>
      <button class="reset" type="button" on:click={()=>onchange(sectionAround(bounds))}>
        <Icon name="view.fit" size={14}/>Herstel modelgrenzen
      </button>
    </section>
  {/if}
</div>

<style>
  .section-layer{position:absolute;inset:0;overflow:hidden;pointer-events:none;container-type:size;--cut:#b9680c;
    color:var(--oa-text);font:12px/1.3 var(--oa-font-body,system-ui,sans-serif);}
  .wire{position:absolute;inset:0;stroke:var(--cut);stroke-width:1.2;fill:none;opacity:.8;}
  button,input{font:inherit;color:inherit;box-sizing:border-box;}
  .toolbar,.panel{position:absolute;left:10px;pointer-events:auto;background:var(--oa-panel,#fff);
    border:1px solid var(--oa-border,#babfc3);border-radius:3px;}
  .toolbar{top:10px;display:flex;align-items:stretch;}
  .toolbar button,.reset{cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;
    color:var(--oa-text);background:transparent;border:0;}
  .toolbar button{padding:4px 7px;min-height:26px;line-height:1;}
  .toolbar .settings{border-left:1px solid var(--oa-border);}
  .toolbar button:hover,.reset:hover{background:var(--oa-hover);}
  .toolbar button[aria-pressed="true"],.toolbar button[aria-expanded="true"]{background:var(--oa-selected,#fff1d5);color:var(--oa-accent-text,#724407);}
  .toolbar button:disabled{opacity:.5;cursor:default;}
  .panel{top:44px;width:min(212px,calc(100% - 20px));max-height:calc(100% - 80px);overflow:auto;overscroll-behavior:contain;
    padding:9px 11px;box-sizing:border-box;box-shadow:0 2px 8px #0002;}
  .panel header{display:flex;align-items:baseline;justify-content:space-between;margin-bottom:6px;}
  header span,.heading{color:var(--oa-text-secondary);font-size:10px;}
  .limits{display:grid;grid-template-columns:13px 1fr 1fr;column-gap:7px;row-gap:3px;align-items:start;}
  .axis{align-self:start;padding-top:4px;font-weight:600;}
  .plane{display:flex;min-width:0;flex-direction:column;align-items:stretch;}
  .measure{width:100%;min-width:0;padding:3px 5px;text-align:right;font-variant-numeric:tabular-nums;
    border:1px solid var(--oa-border);background:var(--oa-field,#fff);border-radius:2px;}
  .range{display:block;appearance:none;width:100%;height:14px;margin:1px 0;padding:0;
    background:transparent;border:0;cursor:ew-resize;accent-color:var(--oa-accent,#ac6508);}
  .range::-webkit-slider-runnable-track{background:var(--oa-border,#b7bec3);height:2px;border-radius:2px;}
  .range::-webkit-slider-thumb{appearance:none;background:var(--oa-accent,#ac6508);width:10px;height:10px;
    border-radius:50%;margin-top:-4px;border:1px solid var(--oa-accent-text,#985000);}
  .rotation{display:grid;grid-template-columns:1fr 52px 8px;align-items:center;gap:3px;
    margin-top:6px;padding-top:8px;border-top:1px solid var(--oa-border-subtle,var(--oa-border));}
  .reset{margin-top:8px;padding:4px 0;color:var(--oa-accent-text,#754207);}
  .grip{pointer-events:auto;touch-action:none;position:absolute;transform:translate(-50%,-50%);display:grid;
    place-items:center;width:22px;height:22px;padding:0;background:transparent;border:0;color:var(--cut);cursor:grab;}
  .grip:active,.grip.moving{cursor:grabbing;}
  .dot{background:#674321;border:1.5px solid #ffbd57;border-radius:50%;width:9px;height:9px;box-sizing:border-box;}
  .grip:hover .dot,.grip:focus-visible .dot,.grip.moving .dot{background:#ffac33;transform:scale(1.3);}
  .axis-name{position:absolute;left:18px;bottom:13px;color:#864500;white-space:nowrap;pointer-events:none;
    font:600 10px/1 system-ui,sans-serif;text-shadow:0 0 2px white,0 0 4px white;}
  .turn{font:bold 20px/1 system-ui,sans-serif;color:#8e5000;text-shadow:0 0 2px white;}
  button:focus-visible,input:focus-visible{outline:2px solid var(--oa-accent,#a15b0a);outline-offset:1px;}
  @container (max-width:360px){.panel{top:108px;max-height:calc(100% - 115px);}}
</style>
