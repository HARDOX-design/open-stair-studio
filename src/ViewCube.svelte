<script>
  import { cubeFacets, orientationFromCube, projectCube } from './view-cube.js';

  let { yaw = -Math.PI / 4, pitch = .61548, orthographic = false,
    onorient, onorbit, onhome, ontoggleprojection } = $props();
  let cube = $derived(projectCube(yaw, pitch));
  let dragging = $state(false);
  let press = null;

  function orient(direction) {
    onorient(...orientationFromCube(direction));
  }

  function start(event) {
    if (event.button !== 0 || press) return;
    const facetId = event.target.closest('[data-direction]')?.dataset.direction;
    press = {pointer: event.pointerId, x: event.clientX, y: event.clientY,
      lastX: event.clientX, lastY: event.clientY, facetId};
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event) {
    if (!press || event.pointerId !== press.pointer) return;
    if (!dragging && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 3) return;
    dragging = true;
    onorbit(event.clientX - press.lastX, event.clientY - press.lastY);
    press.lastX = event.clientX;
    press.lastY = event.clientY;
  }

  function finish(event) {
    if (!press || event.pointerId !== press.pointer) return;
    const snap = !dragging && event.type === 'pointerup' && press.facetId;
    press = null;
    dragging = false;
    if (snap) orient(cubeFacets.find(facet => facet.id === snap).direction);
  }

  function key(event, direction) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      orient(direction);
    }
  }
</script>

{#snippet compass()}
  <g class="compass" aria-hidden="true">
    <polygon points={cube.ring} class:below={!cube.above} />
    {#each cube.marks as mark (mark.label)}
      <g class:north={mark.label === 'N'}>
        <line x1={mark.inner[0]} y1={mark.inner[1]} x2={mark.outer[0]} y2={mark.outer[1]} />
        <text x={mark.text[0]} y={mark.text[1]}>{mark.label}</text>
      </g>
    {/each}
  </g>
{/snippet}

<div class="view-cube" role="group" aria-label="ViewCube">
  <button type="button" class="home" aria-label="Isometrisch overzicht" title="Isometrisch overzicht" onclick={onhome}>
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 9.5 10 3l8 6.5M4.5 8v9h11V8"/></svg>
  </button>
  <svg class="cube-shape" class:dragging viewBox="0 0 146 126" role="group" aria-label="Aanzichten"
    onpointerdown={start} onpointermove={move} onpointerup={finish} onpointercancel={finish} onlostpointercapture={finish}>
    <circle class="orbit-zone" cx="73" cy="69" r="58"><title>Sleep om te draaien</title></circle>
    {#if cube.above}{@render compass()}{/if}
    {#each cube.visible as facet (facet.id)}
      <g class="facet" role="button" tabindex="0" aria-label={'Aanzicht ' + facet.label} data-direction={facet.id}
        onkeydown={e => key(e, facet.direction)} onclick={e => { if (e.detail === 0) orient(facet.direction); }}>
        <title>{facet.label}</title>
        <polygon points={facet.points} fill={facet.color} />
        {#if facet.textMatrix}
          <text transform={'matrix(' + facet.textMatrix.join(' ') + ')'}>{facet.label.toUpperCase()}</text>
        {/if}
      </g>
    {/each}
    {#if !cube.above}{@render compass()}{/if}
  </svg>
  {#if ontoggleprojection}
    <button type="button" class="lens" aria-label="Orthografische projectie" aria-pressed={orthographic}
      title={orthographic ? 'Naar perspectief' : 'Naar orthografische projectie'}
      onclick={ontoggleprojection}>{orthographic ? 'ORTHO' : 'PERSP'}</button>
  {/if}
</div>

<style>
  .view-cube {
    position: absolute; top: 0; right: 0; width: 146px; height: 146px;
    pointer-events: none; user-select: none; font-family: var(--oa-font-body, system-ui);
  }
  .cube-shape { display: block; width: 100%; height: auto; overflow: visible; touch-action: none; }
  .orbit-zone { fill: transparent; pointer-events: all; cursor: grab; }
  .facet { outline: none; pointer-events: fill; cursor: pointer; }
  .dragging .orbit-zone, .dragging .facet { cursor: grabbing; }
  .facet polygon { stroke: #c5c6cd; stroke-width: .75; stroke-linejoin: round; }
  .facet:hover polygon, .facet:focus-visible polygon { fill: #bd720c; }
  .facet:focus-visible polygon { stroke: #251c0e; stroke-width: 2; }
  .facet text, .compass text {
    text-anchor: middle; dominant-baseline: central; font-size: 9px; font-weight: 600; pointer-events: none;
  }
  .facet text { fill: #fff; }
  .compass { pointer-events: none; color: var(--oa-text-secondary, #555963); }
  .compass polygon { fill: #63667029; stroke: #999ca6; stroke-width: 1.1; }
  .compass polygon.below { fill: none; }
  .compass line { stroke: currentColor; stroke-width: 1.2; }
  .compass text { fill: currentColor; }
  .compass .north { color: var(--oa-accent-text, #a65d04); }
  .view-cube button {
    position: absolute; display: grid; place-items: center; padding: 0; margin: 0; pointer-events: auto; cursor: pointer;
  }
  .home {
    top: 8px; left: 7px; width: 23px; height: 23px; z-index: 1; border: 0; border-radius: 3px;
    background: var(--oa-workspace, white); color: var(--oa-text-secondary, #555963);
  }
  .home svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
  .home:hover, .home:focus-visible { color: var(--oa-accent-text, #a65d04); }
  .lens {
    left: 50%; transform: translateX(-50%); bottom: 3px; width: 46px; height: 20px; border: 1px solid #a8aab1;
    border-radius: 12px; background: #494c55; color: #fff; font: 600 9.5px/1 var(--oa-font-body, system-ui); letter-spacing: .3px;
  }
  .lens:hover, .lens:focus-visible { background: #8d550f; }
  .view-cube button:focus-visible { outline: 2px solid var(--oa-accent-text, #a65d04); outline-offset: 1px; }
</style>
