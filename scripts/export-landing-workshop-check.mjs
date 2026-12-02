import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildWorkshop} from '../src/workshop.js';
import {compileHousingJob, writeHousingDxf, writeLinuxCnc} from '../src/housing-cam.js';
import {compileRiserBoardJob, writeRiserBoardLinuxCnc} from '../src/riser-board-cam.js';
import {checkRiserBoardFit} from '../src/riser-board-fit.js';
import {timberSheetParts, timberViews, timberDetailDxf} from '../src/timber-sheet.js';

// Use the same whole-beam post, setup and fit checks as the workshop sheets.
for (const directory of process.argv.slice(2)) {
  const model = readProject(JSON.parse(readFileSync(join(directory, 'project.json'), 'utf8')));
  const workshop = buildWorkshop(generateStairGeometry(model.stair), model);
  const out = join(directory, 'workshop');
  mkdirSync(out, {recursive:true});
  const save = (name, data) => writeFileSync(join(out, name), data);
  const metadata = {number:model.project.number, revision:model.project.revision, stairMark:model.stair.mark};
  const frames = {};
  for (const stock of workshop.housings.beams) {
    const job = compileHousingJob(stock, model.cam, metadata);
    save(stock.id + '.ngc', writeLinuxCnc(job));
    save(stock.id + '.dxf', writeHousingDxf(stock, metadata));
    frames[stock.id] = stock.frame;
  }
  save('fixture-frames.json', JSON.stringify(frames, null, 2));
  for (const row of timberSheetParts(workshop, workshop.detailParts).filter(row => row.type === 'riser')) {
    save(row.id + '.dxf', timberDetailDxf(row, timberViews(row)));
    const fit = checkRiserBoardFit(row.part, workshop, model);
    assert.deepEqual(fit.problems, [], row.id + ': ' + fit.problems.join(' / '));
    const job = compileRiserBoardJob(row.part, model.riserCam, {...metadata,
      turnDirection:model.stair.turnDirection,nosing:model.stair.nosing}, workshop.riserJoinery.issues, model.riserDetailCam);
    for (const setup of job.setups) save(row.id + '__' + setup.id + '.ngc', writeRiserBoardLinuxCnc(job, setup));
  }
}
