<script>
  export let pockets;
  let selected='';
  $: if(pockets.length && !pockets.some(p=>p.id===selected)) selected=preferredPocket(pockets).id;
  $: pocket=pockets.find(p=>p.id===selected);
  $: cut=pocket?.layerCuts[0];
  $: mouth=cut?.contour??[];
  $: head=pocket?.sightHead??[];
  $: zoom=head.length?edgeDetail(head,pocket.visibleSideClearanceMm):null;
  const mm=n=>n.toLocaleString('nl-NL',{maximumFractionDigits:3});
  const polygon=points=>points.map(p=>p.x+','+(-p.y)).join(' ');
  function preferredPocket(pockets) {
    return pockets.reduce((best,p)=>p.layerCuts[0].visibleFinish.flankSlopeRequired>
      best.layerCuts[0].visibleFinish.flankSlopeRequired?p:best);
  }
  function edgeDetail(head,clearance) {
    // The last segment goes down the leading flank to its bottom corner.
    const a=head.at(-1),b=head[0],side=Math.max(2,clearance*12);
    return [(a.x+b.x-side)/2,(-a.y-b.y-side)/2,side,side].join(' ');
  }
  function viewBox(points) {
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
    const x=Math.min(...xs),y=Math.max(...ys),w=Math.max(...xs)-x,h=y-Math.min(...ys),pad=Math.max(w,h)*.07+1;
    return [x-pad,-y-pad,w+2*pad,h+2*pad].join(' ');
  }
</script>
{#if cut && head.length}
  <section class="mouth-detail">
    <h2>Aansluiting op de zichtzijde</h2>
    <label>Huis in het zichtvlak
      <select bind:value={selected}>
        {#each pockets as p}<option value={p.id}>{p.riserId?'Stootbord':'Trede'} · {p.riserId??p.treadId}</option>{/each}
      </select>
    </label>
    <p><b>{pocket.id}</b> · {pocket.riserId?'Stootbordkop':'Tredekop'} · {mm(pocket.depth)} mm huisdiepte</p>
    <div class="views"><figure><figcaption>Kop in het afgewikkelde zichtvlak</figcaption>
    <svg viewBox={viewBox(mouth)} role="img" aria-label="Ontwikkeld zichtvlak met de werkelijke omtrek van het huis en de kop">
      <polygon class="mouth" points={polygon(mouth)}/><polygon class="head" points={polygon(head)}/>
    </svg></figure><figure><figcaption>Detail voorflank · {mm(pocket.visibleSideClearanceMm)} mm speling</figcaption>
    <svg viewBox={zoom} preserveAspectRatio="xMidYMid slice" role="img" aria-label="Vergrote passing van de kop bij de voorflank">
      <polygon class="mouth" points={polygon(mouth)}/><polygon class="head" points={polygon(head)}/>
    </svg></figure></div>
    <p><span class="key aperture"></span> Opening in de wang <span class="key board"></span> Kop van het onderdeel</p>
    <p>De totale passpeling is {mm(2*pocket.visibleSideClearanceMm)} mm. Per flank is dat <b>{mm(pocket.visibleSideClearanceMm)} mm</b>, gemeten in het afgewikkelde zichtvlak loodrecht op de betreffende rand. De conische vrijloop begint aan de achterzijde van deze rand.</p>
  </section>
{/if}
<style>
  .mouth-detail{margin:1rem 0}
  label{display:flex;align-items:center;gap:.75rem}
  select{color:var(--oa-text);background:var(--oa-panel);border:1px solid var(--oa-border);padding:4px;max-width:100%}
  svg{width:100%;height:8rem;border:1px solid var(--oa-border)}
  .views{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:.75rem}
  figure{margin:0}figcaption{font-size:.85em;margin-bottom:2px}
  polygon{vector-effect:non-scaling-stroke;stroke-width:1}
  .mouth,.aperture{fill:#9acbda;stroke:#23718c;background:#9acbda}
  .head,.board{fill:#dfbe8e;stroke:#715536;background:#dfbe8e}
  .key{display:inline-block;width:.85em;height:.85em;margin-right:.25em}
  .board{margin-left:1em}
  @media print{label{display:none} .mouth-detail{break-inside:avoid;margin:4mm 0}svg{height:25mm}h2{font-size:11pt}p{margin:1.5mm 0}}
</style>
