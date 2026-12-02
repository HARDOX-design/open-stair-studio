<script>
  import { scribingRuleComparison, scribingTemplateDxf, timberProjectDimensions } from './stringer-scribing-template.js';
  import { mm } from './timber-sheet.js';
  export let template, treadId, downloadFile, profileId;
  $: drawing = template?.outline?.map(([x, y]) => x + ',' + (template.rise - y)).join(' ');
  $: comparison = template?.outline && scribingRuleComparison(template, profileId);
</script>

{#if template}
  <details class="scribing">
    <summary>Afschrijfmal voor de rechte trapboom</summary>
    {#if template.issue}
      <p>{template.issue}</p>
    {:else}
      <div class="layout">
        <svg role="img" aria-label="Afschrijfmal met geleikant e–g, horizontale afschrijfkant e–f en verticale afschrijfkant f–h"
          viewBox={[-18, -20, template.base + 36, template.rise + 40].join(' ')}>
          <polygon points={drawing}/>
          <line x1="0" y1={template.rise} x2={template.going} y2="0"/>
          <text x="-3" y={template.rise+13} text-anchor="end">e</text>
          <text x={template.base+3} y={template.rise+13}>f</text>
          <text x={template.going-3} y="-5" text-anchor="end">{template.top > 0 ? 'g' : 'g/h'}</text>
          {#if template.top > 0}<text x={template.base+3} y="-5">h</text>{/if}
        </svg>
        <div>
          <dl>
            <dt>Onderkant e–f</dt><dd>{mm(template.base)} mm</dd>
            <dt>Optrede f–h</dt><dd>{mm(template.rise)} mm</dd>
            <dt>Bovenkant g–h</dt><dd>{mm(template.top)} mm</dd>
          </dl>
          <p>Aantrede {mm(template.going)} mm · wel {mm(template.wel)} mm · horizontaal voorhout {mm(template.forewood)} mm.</p>
          <p>Leg de geleilat langs e–g tegen de schuine bovenkant van {template.beamIds.join(' / ')}. Schrijf langs e–f de bovenkant van de trede af en langs f–h de voorkant van het volgende stootbord.</p>
          <p>De mal volgt fig. 709 van L. Zwiers, <i>Houtconstructies</i>, scan 185, p. 354–355. De maten komen uit dit project.</p>
          <div class="rule-check" aria-label="Bbl-maatvergelijking">
            <b>{comparison.profile.label}</b>
            {#each comparison.lines as result}<p class:outside={!result.fits}>{result.text}</p>{/each}
            {#if comparison.pending}<p>{comparison.pending}</p>{/if}
            <p>{timberProjectDimensions}</p>
            {#if comparison.profile.source}<a href={comparison.profile.source} target="_blank" rel="noreferrer">{comparison.profile.article}</a>{/if}
          </div>
          <button class="action-btn" onclick={() => downloadFile(treadId+'-afschrijfmal.dxf', scribingTemplateDxf(template, comparison), 'application/dxf')}>Mal-DXF 1:1</button>
        </div>
      </div>
    {/if}
  </details>
{/if}

<style>
  .scribing{margin:.8em 0;border-block:1px solid #b7c2c3;padding:.5em 0}
  summary{cursor:pointer;font-weight:650}
  .layout{display:grid;grid-template-columns:minmax(150px,1fr) 2fr;gap:12px;align-items:center;margin-top:8px}
  svg{width:100%;max-height:210px}
  polygon{fill:#eddfc5;stroke:#51432f;stroke-width:1.6}
  line{stroke:#196c70;stroke-width:3}
  text{font:12px sans-serif;fill:#25373d}
  dl{display:grid;grid-template-columns:auto 1fr;gap:2px 9px;margin:0}
  dd{margin:0;font-weight:650;font-variant-numeric:tabular-nums}
  p{margin:5px 0}
  .rule-check{border-left:2px solid #97adae;margin:8px 0;padding-left:9px}
  .rule-check p{margin:2px 0}
  .outside{color:#8e3826;font-weight:650}
  a{color:#195a68}
  @media(max-width:650px){.layout{grid-template-columns:1fr}}
  @media print{.scribing{break-inside:avoid}.scribing:not([open]),button{display:none}}
</style>
