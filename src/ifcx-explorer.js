import {zipSync,strToU8} from 'fflate';
import {schemaUri,schemaVersion} from './ifcx-project.js';

export async function explorerZip(layer,source) {
  if(layer.imports.some(i=>i.uri!==schemaUri))
    throw new Error('Externe imports ontbreken in het offline pakket. Gebruik Opslaan voor het volledige IFCX-bestand.');
  if(source===undefined) {
    const response=await fetch('/ifcx/openaec-'+schemaVersion+'.ifcx');
    if(!response.ok) throw new Error('Het offline IFCX-schema ontbreekt.');
    source=await response.text();
  }
  if(JSON.parse(source).header.id!==schemaUri) throw new Error('Afwijkend IFCX-schema voor Explorer.');
  const id=layer.header.id;
  const files={'project.ifcx':strToU8(JSON.stringify(layer)),'openaec.ifcx':strToU8(source)};
  const manifest={format:'openaec-ifcx-project',version:'0.1',projectId:id,entrypoint:id,
    requiredProfiles:['openaec-reference:0.1'],files:[]};
  for(const [path,bytes] of Object.entries(files)) {
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    manifest.files.push({path,id:path==='project.ifcx'?id:schemaUri,profile:'ifcx-alpha',
      sha256:Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')});
  }
  return zipSync({...files,'manifest.json':strToU8(JSON.stringify(manifest))});
}
