<script>
  import {exportSheetPdf} from './sheet-pdf.js';
  import { createLandingFrameDxf, landingNotchMarks } from './landing-frame-dxf.js';
  import { checkLandingJoints } from './landing-joint-check.js';
  import RiserGrooveSheet from './RiserGrooveSheet.svelte';
  import FlightSchedule from './FlightSchedule.svelte';
  import { riserFaceResults } from './riser-face-cam.js';
  import { rearFixedRisers } from './timber-riser.js';
  export let geometry;
  export let workshop;
  export let model;
  export let downloadFile;
  const format=n=>Number(n).toLocaleString('nl-NL',{maximumFractionDigits:1});
  $: landing=geometry.landings[0];
  $: boards=landing && rearFixedRisers(model.stair) ? workshop.detailParts?.filter(p=>p.role==='riser') ?? [] : [];
  $: entry=boards.find(p=>p.upperButtHostId===landing.id || p.joineryFeatures?.some(f=>f.hostId===landing.id && f.face==='underside'));
  $: exit=boards.find(p=>p.rearContact?.hostId===landing.id);
  $: buttHousings=[entry,exit].filter(p=>p?.upperButtHostId)
    .flatMap(p=>p.joineryFeatures?.filter(f=>f.hostKind==='stringer')??[]);
  $: grooveResults=riserFaceResults(workshop.parts.find(p=>p.kind==='landing' && p.id===landing?.id),model,workshop.riserJoinery?.issues);
  $: members=geometry.landingFrame??[];
  $: connections=workshop.landingConnections??[];
  $: notchMarks=landingNotchMarks(landing,connections);
  $: joints=geometry.landingJoints??[];
  $: fasteners=geometry.landingFasteners??[];
  $: jointCheck=checkLandingJoints(model,geometry);
  $: minX=landing?Math.min(...landing.points.map(p=>p.x)):0;
  $: minY=landing?Math.min(...landing.points.map(p=>p.y)):0;
  $: maxX=landing?Math.max(...landing.points.map(p=>p.x)):1;
  $: maxY=landing?Math.max(...landing.points.map(p=>p.y)):1;
  $: labelTop=Math.max(maxY,...notchMarks.map(m=>m.y));
  const polygon=points=>points.map(p=>`${p.x},${p.y}`).join(' ');
  function exportDxf(){
    if(!landing||!members.length)return;
    downloadFile(`${model.stair.mark}-bordesraam.dxf`,createLandingFrameDxf(landing,members,joints,fasteners,connections),'application/dxf');
  }
</script>

<div class="production-view landing-sheet">
  <div class="production-head"><div><span class="eyebrow">WERKPLAATS · BORDES</span><h1>Bordesraam en aansluitingen</h1><p>{model.stair.mark} · revisie {model.project.revision} · maten in mm</p></div>
    {#if landing}<div class="button-row">{#if members.length}<button class="action-btn" onclick={exportDxf}>DXF · 1:1</button>{/if}<button class="action-btn" onclick={()=>exportSheetPdf('Bordesblad')}>Werkblad als PDF</button></div>{/if}
  </div>
  {#if landing}<FlightSchedule dimensions={geometry.dimensions}/>{/if}
  {#if entry||exit}
    <h2>Stootbordaansluitingen aan het bordes</h2>
    <table class="parts-table"><thead><tr><th>Vlucht</th><th>Stootbord</th><th>Aansluiting op {landing.id}</th></tr></thead><tbody>
      {#if entry}
        {@const lip=entry.joineryFeatures?.find(f=>f.hostId===landing.id && f.face==='underside')}
        <tr><td>Aankomend</td><td>{entry.id}</td><td>{#if lip}{entry.fullContour?'Volle bovenrand van '+format(entry.thicknessMm)+' mm dik':'Bovenlip'} · {format(lip.tongueDepth)} mm in de ondergroef van {format(lip.depth)} mm{:else}Bovenrand stuikend tegen de onderzijde van het bordes op +{format(landing.elevation-landing.thickness)} mm{/if}</td></tr>
      {/if}
      {#if exit}<tr><td>Uitgaand</td><td>{exit.id}</td><td>Voet tegen de achterrand over {format(exit.rearContact.overlapMm)} mm</td></tr>{/if}
    </tbody></table>
    {#if buttHousings.length}
      <table class="parts-table" aria-label="Stootbordhuizen bij het bordes"><thead><tr><th>Stootbord</th><th>Ontvangende wang</th><th>Huisdiepte (mm)</th><th>Insteek kop (mm)</th></tr></thead><tbody>
        {#each buttHousings as end}
          <tr><td>{end.riserId}</td><td>{end.hostId}</td><td>{format(end.depth)}</td><td>{format(end.tongueDepth)}</td></tr>
        {/each}
      </tbody></table>
    {/if}
  {/if}
  <RiserGrooveSheet results={grooveResults} {model} {downloadFile}/>
  {#if !landing}<p>Deze trap heeft geen tussenbordes.</p>
  {:else if !members.length}<p>Schakel het houten bordesraam in bij de trapgeometrie.</p>
  {:else}
    <div class="production-summary"><div><span>Bordespeil</span><b>+{format(landing.elevation)} mm</b></div><div><span>Bordesplaat</span><b>{format(landing.thickness)} mm</b></div><div><span>Randliggers</span><b>{members.length} stuks</b></div><div><span>Schroeven</span><b>{fasteners.length} stuks</b></div></div>
    <div class="landing-plans">
    <figure class="frame-plan"><figcaption>Bordesraam · {landing.id}</figcaption>
    <svg role="img" aria-label="Bordesraam met vier randliggers en stuiknaden" viewBox={`${minX-100} ${-maxY-100} ${maxX-minX+200} ${maxY-minY+200}`}>
      <g transform="scale(1,-1)">
      <polygon points={polygon(landing.points)} fill="#e9d4b3" stroke="#654a2e" stroke-width="4" />
      {#each members as member}<polygon points={polygon(member.points)} fill="#ad8055" stroke="#593b26" stroke-width="3" />{/each}
      {#each joints as joint}<circle cx={joint.position.x} cy={joint.position.y} r="12" fill="#345d79" />{/each}
      </g>
      {#each members as member}<text x={member.center.x} y={-member.center.y} text-anchor="middle" dominant-baseline="middle" font-size="30" fill="white">{member.id.split('-').at(-1)}</text>{/each}
      {#each joints as joint,i}<text x={joint.position.x+18} y={-joint.position.y-16} font-size="24" fill="#263b4e">J{i+1}</text>{/each}
    </svg></figure>
    {#if connections.length}
      <figure class="deck-detail">
        <h2>Zaagcontour bordesplaat · {landing.id}</h2>
        <svg role="img" aria-label="Zaagcontour bordesplaat met gemerkte wanguitsparingen"
          viewBox={`${minX-140} ${-labelTop-40} ${maxX-minX+280} ${labelTop-minY+80}`}>
          <g transform="scale(1,-1)">
            <polygon points={polygon(landing.points)} fill="#e9d4b3" stroke="#483628" stroke-width="3"/>
            {#each notchMarks as mark}
              <polygon points={polygon(mark.points)} fill="#fef1e2" stroke="#944516" stroke-width="2" stroke-dasharray="7 4"/>
              <line x1={mark.centre.x} y1={mark.centre.y} x2={mark.x} y2={mark.y} stroke="#944516" stroke-width="2"/>
            {/each}
          </g>
          {#each notchMarks as mark}
            <text x={mark.x+(mark.left?-5:5)} y={-mark.y} text-anchor={mark.left?'end':'start'}
              dominant-baseline="middle" font-size="24" fill="#713511">{mark.id}</text>
          {/each}
        </svg>
        <figcaption>De doorgetrokken contour is de zaagmaat. De stippellijnen markeren het weg te nemen hout bij de boomkoppen en wangvoeten.</figcaption>
      </figure>
    {/if}
    </div>
    {#if connections.length}
      <h2>Contactvlakken van de bomen op het bordesraam</h2>
      <table class="parts-table" aria-label="Raakvlakken boom en randligger"><thead><tr><th>Boom</th><th>Aansluiting</th><th>Randligger</th><th>Bruto mm²</th><th>Na frezen mm²</th><th>Peil bovenkant raam mm</th><th>Uitsparing</th></tr></thead><tbody>
        {#each connections as connection}
          {@const ids=notchMarks.filter(m=>m.beamId===connection.beamId).map(m=>m.id).join(', ')}
          {#each connection.contacts as contact}
            <tr><td>{connection.beamId}</td><td>{connection.kind==='frame-seat'?'Zool op raam':'Kop tegen raam'}</td><td>{contact.memberId}</td><td>{format(contact.grossAreaMm2)}</td><td>{format(contact.areaMm2)}</td><td>{format(connection.elevationMm)}</td><td>{ids||'—'}</td></tr>
          {:else}
            <tr><td>{connection.beamId}</td><td colspan="6">Het bordesraam wordt niet geraakt.</td></tr>
          {/each}
        {/each}
      </tbody></table>
    {/if}
    <table class="parts-table"><thead><tr><th>Merk</th><th>Onderdeel</th><th>Lengte</th><th>Breedte</th><th>Hoogte</th><th>Netto m³</th></tr></thead><tbody>
      {#each members as member}<tr><td>{member.id}</td><td>{member.name}</td><td>{format(member.length)}</td><td>{format(member.width)}</td><td>{format(member.thickness)}</td><td>{member.volume.toFixed(4)}</td></tr>{/each}
    </tbody></table>
    {#if fasteners.length}<h2>Boorpunten voor de stuiknaden</h2><table class="parts-table"><thead><tr><th>Merk</th><th>Naad</th><th>X hoofd mm</th><th>Y hoofd mm</th><th>Z hoofd mm</th><th>Ø × lengte</th></tr></thead><tbody>
      {#each fasteners as screw}<tr><td>{screw.id}</td><td>{screw.jointId}</td><td>{format(screw.head.x)}</td><td>{format(screw.head.y)}</td><td>{format(screw.head.z)}</td><td>{screw.diameter} × {screw.length} mm</td></tr>{/each}
    </tbody></table>{/if}
    <h2>Voorlopige schroefbelasting</h2>
    <div class="production-summary"><div><span>Status</span><b>{jointCheck.status==='within-input'?'Binnen opgegeven weerstand':jointCheck.status==='over'?'Weerstand overschreden':'Invoer ontbreekt'}</b></div><div><span>Maatgevend geval</span><b>{jointCheck.governingCase??'—'}</b></div><div><span>Karakteristieke last</span><b>{jointCheck.totalLoad==null?'—':`${format(jointCheck.totalLoad)} kN`}</b></div><div><span>UGT-last</span><b>{jointCheck.designLoad==null?'—':`${format(jointCheck.designLoad)} kN`}</b></div><div><span>Per schroef · UGT</span><b>{jointCheck.screwDemand==null?'—':`${format(jointCheck.screwDemand)} kN`}</b></div><div><span>Benutting</span><b>{jointCheck.utilization==null?'—':`${format(jointCheck.utilization*100)} %`}</b></div></div>
    <table class="parts-table"><thead><tr><th>Randligger</th><th>Overspanning</th><th>Moment Nmm</th><th>Buigspanning</th><th>Doorbuiging</th><th>Grenzen</th></tr></thead><tbody>
      {#each jointCheck.memberChecks as member}<tr><td>{member.id}</td><td>{format(member.span)} mm</td><td>{member.moment==null?'—':format(member.moment)}</td><td>{member.bendingStress==null?'—':`${format(member.bendingStress)} N/mm²`}</td><td>{member.deflection==null?'—':`${format(member.deflection)} mm`}</td><td>{member.bendingUtilization==null||member.deflectionUtilization==null?'invoer open':`${format(member.bendingUtilization*100)} % buiging · ${format(member.deflectionUtilization*100)} % vervorming`}</td></tr>{/each}
    </tbody></table>
    {#if jointCheck.reasons.length}<p class="reference-note">{jointCheck.reasons.join(' ')}</p>{/if}
    <p class="reference-note">{jointCheck.scope}</p>
    <p class="reference-note">De randliggers sluiten met stuiknaden aan. De schroefposities zijn geometrisch bepaald. Schroefsterkte, randvoorwaarden en de ankers naar de draagconstructie moeten voor productie worden getoetst. De DXF bevat plancontouren en boorpunten in buitenaanzicht.</p>
  {/if}
</div>

<style>
  .frame-plan {margin:18px auto;}
  .frame-plan svg {display:block;width:min(100%,780px);max-height:560px;margin:auto;background:#faf9f5;border:1px solid #d8d5ca;}
  .frame-plan figcaption {margin:6px auto;max-width:780px;font-weight:600;}
  .deck-detail {margin:8px 0 16px;break-inside:avoid}
  .deck-detail svg {display:block;width:min(100%,780px);max-height:340px;margin:auto;background:#faf9f5;border:1px solid #d8d5ca}
  .deck-detail figcaption {margin:6px auto;max-width:780px;color:var(--oa-text-secondary);font-size:12px}
  @media print {
    .landing-sheet {background:white;}
    .landing-sheet .parts-table :is(td,th) {height:auto;padding:1.2mm 2mm;font-size:8pt;}
    .landing-sheet .production-summary>div {min-height:8mm;}
    .landing-plans {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4mm;break-inside:avoid;margin:3mm 0;}
    .landing-plans figure {margin:0;}
    .landing-plans svg {display:block;width:100%;height:62mm;}
    .landing-plans h2,.frame-plan figcaption {margin:0 0 1mm;font-size:10pt;}
    .landing-plans .deck-detail figcaption {font-size:8pt;margin:1mm 0;}
    .landing-sheet h2 {break-after:avoid;}
  }
</style>
