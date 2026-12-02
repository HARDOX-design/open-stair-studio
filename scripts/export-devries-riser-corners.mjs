import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {IfcAPI} from 'web-ifc';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';

const root = process.argv[2];
if (!root) throw new Error('Geef de uitvoermap op.');
const api = new IfcAPI();
await api.Init();
for (const [kind, example] of [['upper','bovenkwart'], ['lower','onderkwart']]) {
  const reference = JSON.parse(await readFile(new URL('../examples/'+example+'-de-vries.oss.json', import.meta.url), 'utf8'));
  for (const hand of ['left','right']) {
    const project = structuredClone(reference);
    const direction = hand === 'left' ? 'linksom' : 'rechtsom';
    project.project.number += hand === 'left' ? '-L' : '-R';
    project.project.name += ' · wanghuizen ' + direction;
    project.stair.turnDirection = hand;
    project.joinery = {type:'housed', depth:12, clearance:0.4};
    const folder = join(root, kind+'-'+hand);
    await mkdir(folder,{recursive:true});
    await writeFile(join(folder,'project.json'),JSON.stringify(project,null,2)+'\n');
    const model = readProject(project);
    const raw = generateStairGeometry(model.stair,{projectIsometric:false});
    const {bytes} = createIfc4WithApi(api,model,raw);
    await writeFile(join(folder,'stair.ifc'),bytes);
    await writeFile(join(folder,'stair.ifcx'),JSON.stringify(createIfcxWithApi(api,bytes)));
  }
}
