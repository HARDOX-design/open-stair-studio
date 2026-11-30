<script>
  import { pointOnHousingFrame } from './housings.js';

  export let job;
  export let connection = null;
  export let rim = [];
  export let inViewer = false;
  const mm = value => value.toLocaleString('nl-NL', { maximumFractionDigits: 1 });

  function elevation(part, joint, members) {
    const { origin, xAxis, zAxis } = part.frame;
    const run = Math.hypot(xAxis.x, xAxis.y);
    const station = p => ((p.x-origin.x)*xAxis.x + (p.y-origin.y)*xAxis.y)/run;
    const project = point => {
      const world = pointOnHousingFrame(part.frame, point);
      return { x: station(world), z: world.z };
    };
    const outline = part.outline.map(project);
    const foot = part.endTreatment?.foot, head = part.endTreatment?.head;
    const levels = [];
    if (foot) levels.push({ z: 0, name: 'Vloer' });
    if (joint) levels.push({ z: joint.elevationMm, name: 'Bovenkant raam' });
    if (head) levels.push({ z: head.levelMm, name: head.finish === 'floor-flush' ? 'Verdiepingsvloer' : 'Boomkop' });
    const cheekX = outline.map(p => p.x);
    const supports = [];
    // Section the rectangular trimmers at the middle of the cheek thickness.
    // Restrict the drawing to the timber immediately around the joint.
    for (const member of members.filter(m => joint?.memberIds.includes(m.id))) {
      const offsets = member.points.map(p => (p.x-origin.x)*zAxis.x + (p.y-origin.y)*zAxis.y + part.thickness/2);
      const cuts = [];
      member.points.forEach((p,i) => {
        const j = (i+1)%member.points.length;
        if (Math.abs(offsets[i])<1e-6) cuts.push(station(p));
        if (offsets[i]*offsets[j]<0) {
          const fraction = offsets[i]/(offsets[i]-offsets[j]);
          cuts.push(station(p) + fraction*(station(member.points[j])-station(p)));
        }
      });
      const a = Math.max(Math.min(...cheekX)-200, Math.min(...cuts));
      const b = Math.min(Math.max(...cheekX)+200, Math.max(...cuts));
      if (b-a<1e-6) continue;
      supports.push({ id: member.id, path: [{x:a,z:member.elevation},{x:b,z:member.elevation},
        {x:b,z:member.elevation-member.thickness},{x:a,z:member.elevation-member.thickness}] });
    }
    const points = [...outline,...supports.flatMap(s => s.path)];
    const xs = points.map(p => p.x), zs = [...points.map(p => p.z), ...levels.map(l => l.z)];
    const left = Math.min(...xs), right = Math.max(...xs), low = Math.min(...zs), high = Math.max(...zs);
    const scale = Math.min(594 / Math.max(1, right-left), 267 / Math.max(1, high-low));
    const x = value => 100 + (594 - (right-left)*scale)/2 + (value-left)*scale;
    const y = value => 55 + (267 - (high-low)*scale)/2 + (high-value)*scale;
    const polygon = points => points.map(p => [x(p.x), y(p.z)].join(',')).join(' ');
    return { outline: polygon(outline), levels: levels.map(l => ({ ...l, y: y(l.z) })),
      supports: supports.map(s => ({id:s.id, path:polygon(s.path)})),
      pockets: part.pockets.map(p => ({ id: p.id, riser: !!p.riserId, path: polygon(p.contour.map(project)) })) };
  }
  $: view = elevation(job, connection, rim ?? []);
  $: foot = job.endTreatment?.foot;
  $: head = job.endTreatment?.head;
</script>

<svg class:drawing-view={inViewer} class:sheet={!inViewer} viewBox="0 0 800 398" role="img" aria-label={'Montageaanzicht ' + job.id}>
  <text class="title" x="18" y="24">{inViewer ? job.id + ' · ' + (job.side === 'left' ? 'Linkerboom' : 'Rechterboom') : 'Montageaanzicht'}</text>
  {#if view.supports.length}
    <rect class="trimmer" x="550" y="13" width="13" height="10"/>
    <text class="unit" x="570" y="23">Randligger op halve wangdikte</text>
  {/if}
  {#each view.supports as support}
    <polygon class="trimmer" points={support.path}><title>{support.id}</title></polygon>
  {/each}
  {#each view.levels as level}
    <line class="level" x1="94" x2="760" y1={level.y} y2={level.y}/>
    <text class="unit" x="9" y={level.y-3}>{level.name}</text>
    <text class="unit" x="9" y={level.y+12}>{level.z > 0 ? '+' : ''}{mm(level.z)}</text>
  {/each}
  <polygon class="wood" points={view.outline}/>
  {#each view.pockets as p}
    <polygon class="groove" class:riser={p.riser} points={p.path}><title>{p.id}</title></polygon>
  {/each}
  {#if foot}
    <text x="18" y="348">Voetuitloop {mm(foot.extensionMm)} mm · vlakke zool {mm(foot.bearingLengthMm)} mm</text>
  {/if}
  {#if head}
    <text x="782" y="369" text-anchor="end">{head.finish === 'floor-flush' ? 'Vlak op vloerpeil · afplatting ' + mm(head.flatLengthMm) + ' mm' : 'Loodrechte kop'}</text>
  {/if}
  {#if connection}
    <text x="18" y="389">{connection.kind === 'frame-seat' ? 'Voet op randligger' : 'Kop tegen randligger'} · {connection.memberIds.join(' / ')} · {mm(connection.contactAreaMm2)} mm² netto contact</text>
  {/if}
</svg>

<style>
  .sheet { display:block; width:100%; height:auto; }
  text { font:14px var(--oa-font-body, sans-serif); fill:var(--oa-text, #27332e); }
  .title { font-weight:600; font-size:16px; }
  .unit { font-size:11px; fill:var(--oa-text-secondary, #44534a); }
  .level { fill:none; stroke:#758779; stroke-dasharray:6 4; }
  .wood { fill:#e6c79e; stroke:#604930; stroke-width:1.5; }
  .trimmer { fill:#c2d1db; stroke:#536a7b; stroke-width:1; }
  .groove { fill:#a3c9c0; stroke:#216257; stroke-width:.9; }
  .riser { fill:#efbb85; stroke:#995723; }
  @media print { svg { print-color-adjust:exact; } }
</style>
