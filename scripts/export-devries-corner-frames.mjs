import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {buildStairDetails} from '../src/stair-details.js';
import {compileRiserBoardJob} from '../src/riser-board-cam.js';
import {timberSheetParts} from '../src/timber-sheet.js';

// Register the separate G54 fixtures with the assembled stair for the independent
// measurement of the downloads. Their toolpaths are posted by the application.
const root=process.argv[2];
if(!root) throw new Error('Geef de map met de proefprojecten op.');
async function saveFrames(project,variant,out) {
  const raw=generateStairGeometry(project.stair);
  const work=buildWorkshop(raw,project);
  const rows=timberSheetParts(work,work.detailParts??buildStairDetails(project.stair,raw));
  const treadId=project.stair.mark+(variant==='upper'?'-TD-09':'-TD-07');
  const part=rows.find(p=>p.id===treadId+'-SB').part;
  const tread=rows.find(p=>p.id===treadId).part;
  const job=compileRiserBoardJob(part,project.riserCam,project.project,work.riserJoinery?.issues,project.riserDetailCam);
  const frames={riser:part.id,tread:tread.id,riserFrame:part.riserFrame,treadFrame:tread.boardFrame,
    setups:Object.fromEntries(job.setups.map(s=>[s.id,{frame:s.frame,diameter:s.parameters.toolDiameter}]))};
  await mkdir(out,{recursive:true});
  await writeFile(join(out,'fixture-frames.json'),JSON.stringify(frames,null,2)+'\n');
}
for(const variant of ['upper','lower']) for(const hand of ['left','right']) {
  const dir=join(root,variant+'-'+hand);
  const input=JSON.parse(await readFile(join(dir,'project.json'),'utf8'));
  const out=join(dir,'workshop');
  await saveFrames(readProject(input),variant,out);
  if(process.argv.includes('--stock')) {
    input.joinery.type='none';
    await saveFrames(readProject(input),variant,join(out,'bronvoorbeeld'));
  }
}
