<script>
  import { tick } from 'svelte';
  import { fileVersion, schemaVersion, versionWarning, readEditable } from './ifcx-project.js';
  let dialog, fileName, version, warning, next, reason, canvas, count;
  let resolve;
  export async function inspect(name, layer) {
    fileName=name;
    version=fileVersion(layer) || 'niet vermeld';
    warning=versionWarning(layer);
    next=null;
    reason='';
    try { next=readEditable(layer); }
    catch(error) { reason=error.message; }
    const meshes=(Array.isArray(layer.data)?layer.data:[]).map(n=>n?.attributes?.['usd::usdgeom::mesh'])
      .filter(m=>Array.isArray(m?.points) && Array.isArray(m.faceVertexIndices));
    count=meshes.length;
    await tick();
    if(count) preview(meshes);
    dialog.showModal();
    return new Promise(done=>resolve=done);
  }
  function finish(result) {
    // The native close event runs in a later task. Resolve now so the next
    // edit cannot reach the previous project while the dialog is already gone.
    resolve?.(result);
    resolve=null;
    next=null;
    dialog.close();
  }
  function preview(meshes) {
    const ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,canvas.width,canvas.height);
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const mesh of meshes) for(const [x,y] of mesh.points) {
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
    }
    const scale=Math.min(490/(x1-x0||1),196/(y1-y0||1));
    ctx.strokeStyle='#668291';ctx.lineWidth=.6;
    for(const {points,faceVertexIndices:ids} of meshes) {
      ctx.beginPath();
      for(let i=0;i<ids.length;i+=3) {
        for(let j=0;j<3;j++) {
          const pt=points[ids[i+j]];
          if(!pt) break;
          const x=255+(pt[0]-(x0+x1)/2)*scale,y=108-(pt[1]-(y0+y1)/2)*scale;
          if(j) ctx.lineTo(x,y); else ctx.moveTo(x,y);
        }
        ctx.closePath();
      }
      ctx.stroke();
    }
  }
</script>

<dialog bind:this={dialog} class="oa-dialog" aria-label="IFCX-bestandsdetails" oncancel={()=>finish(null)}>
  <h2 class="oa-heading oa-heading--dialog">{fileName}</h2>
  <p>Bestand · IFCX {version} &nbsp; | &nbsp; Stair Studio · IFCX {schemaVersion}</p>
  {#if warning}<p>{warning}</p>{/if}
  {#if count}<canvas bind:this={canvas} width="510" height="216" aria-label="Bovenaanzicht van de IFCX-meshes"></canvas>{/if}
  {#if next}<p>{next.project.name} · {Number(next.stairEnabled)+next.stairwell.instances.length} ontwerpen · {count} meshes</p>
  {:else}<p>Alleen ter inzage · {reason}</p>{/if}
  <div class="oa-dialog-actions">
    <button class="oa-button" onclick={()=>finish(null)}>Sluiten</button>
    {#if next}<button class="oa-button oa-button--primary" onclick={()=>finish(next)}>Project openen</button>{/if}
  </div>
</dialog>
<style>
  dialog {width:min(560px,90vw);overflow-wrap:anywhere}
  canvas {width:100%;background:#fafafa}
</style>
