import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {IfcAPI} from 'web-ifc';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';

const root = process.argv[2];
if (!root) throw new Error('Geef de uitvoermap op.');
const wattjes = process.argv[3] === '--wattjes';
const example = wattjes ? 'kwartslag-bordes-1350-wattjes' : 'kwartslag-bordes-raamoplegging';
const reference = JSON.parse(await readFile(new URL('../examples/' + example + '.oss.json', import.meta.url), 'utf8'));
const api = new IfcAPI();
await api.Init();
const types = wattjes ? ['quarter_turn'] : ['landing', 'quarter_turn', 'half_turn'];
const variants = types.flatMap(type =>
  ['left', 'right'].map(hand => ({type, hand, variant:''})));
if (!wattjes) for (const variant of ['manual','legacy']) variants.push({type:'quarter_turn', hand:'left', variant});
for (const {type,hand,variant} of variants) {
  const project = structuredClone(reference);
  const name = [type, hand, variant].filter(Boolean).join('-');
  project.project.number = wattjes ? 'OSS-WATTJES-1350-' + (hand==='left'?'L':'R') : 'OSS-PEIL-' + name;
  const families = {landing:'Bordestrap', quarter_turn:'Kwartslag met bordes', half_turn:'Halfslag met bordes'};
  project.project.name = families[type] + (wattjes ? ' 1350 mm, Wattjes ' : ' ') + (hand === 'left' ? 'linksom' : 'rechtsom');
  Object.assign(project.stair, {type, name:project.project.name, turnDirection:hand,
    landingRiser:variant === 'manual' ? 9 : 0, riserJoint:wattjes ? 'rear-butt' : 'housed'});
  if (variant !== 'legacy') project.stair.landingElevationMm = 1350;
  project.joinery.type = 'housed';
  const model = readProject(project);
  const out = join(root, wattjes ? hand : name);
  await mkdir(out, {recursive:true});
  await writeFile(join(out, 'project.json'), JSON.stringify(project, null, 2) + '\n');
  const geometry = generateStairGeometry(model.stair, {projectIsometric:false});
  const {bytes} = createIfc4WithApi(api, model, geometry);
  await writeFile(join(out, 'stair.ifc'), bytes);
  await writeFile(join(out, 'stair.ifcx'), JSON.stringify(createIfcxWithApi(api, bytes)));
  console.log(name, geometry.landings[0].elevation, geometry.dimensions.flightRises);
}
