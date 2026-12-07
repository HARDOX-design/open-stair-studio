<script>
  import { csvDocument, workshopZip } from './exchange-files.js';
  import { makeIronPanels,ironDxf } from './components/nouveau-iron.js';
  export let instance,height,downloadFile;
  let selection='BI-01';
  $: panels=makeIronPanels({...instance.params,height});
  $: panel=panels.find(x=>x.id===selection)??panels[0];
  const coord=points=>points.map(([x,y])=>x+','+(-y)).join(' ');
  const length=pts=>pts.slice(1).reduce((sum,q,i)=>sum+Math.hypot(q[0]-pts[i][0],q[1]-pts[i][1]),0);
  function pack(){
    const files={},rows=['Vak;Onderdeel;Dikte of diameter mm;Hartlijnlengte mm;Breedte tussen stijlen mm;Stijging hart op hart mm;Kleinste dam mm;Graveerlijnen'.split(';')];
    for(const item of panels){
      files[item.id+'.dxf']=ironDxf(item);
      const data=[item.width.toFixed(2),item.dy.toFixed(2)];
      if(item.p.fabrication!=='forged')rows.push([item.id,'Laserplaat',item.p.panelThickness,'',...data,item.web.toFixed(2),item.marks.length]);
      if(item.p.fabrication!=='laser')for(const path of item.routes)rows.push([item.id,path.name,item.p.rodDiameter,length(path.points).toFixed(2),...data,'','']);
    }
    files['Werkstaat.csv']=csvDocument(rows,undefined,false);
    downloadFile(instance.mark+'-hekwerk.zip',workshopZip(files),'application/zip');
  }
</script>
<div class="property-section"><h3>Werkplaats · hekwerk</h3>
  <label for="iron-panel">Hekwerkvak</label><select id="iron-panel" bind:value={selection}>{#each panels as item}<option value={item.id}>{item.id}</option>{/each}</select>
  {#if panel.error}<small>{panel.error}</small>{:else}
    <svg viewBox={'-24 '+(-panel.dy-panel.p.guardHeight-24)+' '+(panel.width+48)+' '+(panel.dy+panel.p.guardHeight+48)} aria-label={'Paneelaanzicht '+panel.id} role="img">
      {#if panel.p.fabrication!=='forged'}
        <polygon points={coord(panel.rim)} fill="#83919b"/>
        {#each panel.marks as mark}<polyline points={coord(mark)} fill="none" stroke="#374754" stroke-width="1"/>{/each}
        {#each panel.holes as loop}<polygon points={coord(loop)} fill="white"/>{/each}
      {/if}
      {#if panel.p.fabrication!=='laser'}
        {#each panel.routes as path}<polyline points={coord(path.points)} fill="none" stroke="#573b25" stroke-width={panel.p.rodDiameter}/>{/each}
      {/if}
    </svg>
    <small>Vlak vak tussen twee stijlen · {panel.width.toFixed(1)} mm breed. BI = binnenzijde, BU = buitenzijde.</small>
    {#if panel.p.fabrication!=='forged'}<small>Laserlagen LASER_INNER en LASER_OUTER · {panel.p.panelThickness} mm plaat · kleinste dam {panel.web.toFixed(2)} mm. {panel.marks.length ? 'MARK_ENGRAVE is een oppervlaktelijn.' : ''} Stel de snijvoeg in de CAM-software in.</small>{/if}
    {#if panel.p.fabrication!=='laser'}<small>FORGE_CENTRELINE · buigmal voor rondstaaf Ø {panel.p.rodDiameter} mm. De werkstaat geeft de hartlijnlengte vóór werkplaatstoelagen.</small>{/if}
    <button class="action-btn" onclick={()=>downloadFile(instance.mark+'-'+panel.id+'.dxf',ironDxf(panel),'application/dxf')}>Werkplaats-DXF 1:1</button>
    <button class="action-btn" disabled={panels.some(item=>item.error)} onclick={pack}>Alle vakken en werkstaat · ZIP</button>
  {/if}
</div>
<style>
  svg{grid-column:1/-1;width:100%;height:160px;background:white}
  small,button{grid-column:1/-1}
</style>
