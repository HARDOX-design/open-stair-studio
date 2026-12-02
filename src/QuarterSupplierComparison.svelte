<script>
  import plans from './aa-quarter-plans.json';
  export let stair;
  export let geometry;
  export let applyModel;
  let selected;
  $: suggested=plans.some(p=>p.code===stair.singleQuarterModel)?stair.singleQuarterModel:
    stair.singleQuarterModel==='upper'?'AA-BK-2418':'AA-OK-3010';
  $: selected=suggested;
  $: source=plans.find(p=>p.code===selected)??plans[0];
  const number=n=>n.toLocaleString('nl-NL',{maximumFractionDigits:1});
  function fit(loops){
    const points=loops.flat(),xs=points.map(([x])=>x),ys=points.map(([,y])=>y);
    return {loops,minX:Math.min(...xs),maxX:Math.max(...xs),minY:Math.min(...ys),maxY:Math.max(...ys)};
  }
  function draw(pair) {
    const scale=Math.min(...pair.flatMap(p=>[132/Math.max(1,p.maxX-p.minX),136/Math.max(1,p.maxY-p.minY)]));
    return pair.map(p=>p.loops.map(loop=>loop.map(([x,y])=>
      [72+(x-(p.maxX+p.minX)/2)*scale,72+(y-(p.maxY+p.minY)/2)*scale].join(',')).join(' ')));
  }
  $: charts=geometry.treads.length?draw([
    fit(geometry.treads.map(t=>t.points.map(p=>[-p.y,-p.x]))),
    fit(source.outlines.map(t=>t.map(([x,y])=>[stair.turnDirection==='right'?y:-y,-x])))
  ]):[];
</script>

<details class="supplier">
  <summary>Vergelijk met andere leveranciers</summary>
  <label for="quarter-aa-model">AA Trappen · IFC-model</label>
  <select id="quarter-aa-model" bind:value={selected}>
    {#each plans as p}<option value={p.code}>{p.code} · {p.turn==='upper'?'bovenkwart':'onderkwart'}</option>{/each}
  </select>
  {#if charts.length}
    <div class="plans">
      {#each charts as chart,i}
        <figure><figcaption>{i?source.code:'Huidig ontwerp'}</figcaption>
          <svg viewBox="0 0 144 144" role="img" aria-label={i?'Tredecontouren AA Trappen':'Tredecontouren huidig ontwerp'}>
            {#each chart as outline}<polygon points={outline}/>{/each}
          </svg>
        </figure>
      {/each}
    </div>
    <small>Zaagcontouren op gelijke schaal{stair.turnDirection==='right'?', AA gespiegeld naar rechtsom':''}.</small>
  {/if}
  <p>{number(source.size[0])} × {number(source.size[1])} mm over bomen, treden en welstuk. {source.stringers} bomen, 15 treden en één sluitbord. Trede {source.diagonal[0]} t/m {source.diagonal.at(-1)} heeft een schuine zaagrand.</p>
  <p>De rechte trede is {number(source.width)} mm breed en steekt {number(source.overlap)} mm in de buitenwang.</p>
  <button class="action-btn" onclick={()=>applyModel(source.code)}>{stair.singleQuarterModel===source.code?'Herstel de bronmaten van '+source.code:'Pas '+source.code+' toe als bewerkbaar ontwerp'}</button>
  <a href={source.url} target="_blank" rel="noreferrer">Bronbestanden van AA Trappen</a>
  <p><b>Stairplan S3W36N</b> heeft een draai met drie verdreven treden, 860 mm over de bomen en een hoekspil van 90 × 90 mm. De fabrikant levert beide draairichtingen.</p>
  <a href="https://www.tradestairs.com/acatalog/S3W36N_kite_winder_staircase.html" target="_blank" rel="noreferrer">Maatvoering van Stairplan</a>
</details>
<style>
  .supplier {margin:.6rem 0}.supplier summary{cursor:pointer;font-weight:600}
  .supplier p,.supplier small{margin:.45rem 0;line-height:1.45}.supplier small{display:block}
  .plans{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:.6rem}
  figure{margin:0}figcaption{text-align:center;font-size:.9em}svg{width:100%;display:block}
  polygon{fill:#e0bf96;stroke:#3f3428;stroke-width:.8}figure+figure polygon{fill:#c2d4df;stroke:#284057}
  a{color:var(--oa-accent-text)}
</style>
