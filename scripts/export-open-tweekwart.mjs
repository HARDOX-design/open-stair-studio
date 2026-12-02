import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import * as IFC from 'web-ifc';
import {buildStairDetails} from '../src/stair-details.js';
import {timberSheetParts,timberDetailDxf,timberViews} from '../src/timber-sheet.js';
import {compileRiserBoardJob,writeRiserBoardLinuxCnc} from '../src/riser-board-cam.js';
import {checkRiserBoardFit} from '../src/riser-board-fit.js';
import {aaQuarterExample,readProject} from '../src/project.js';
import {aaQuarterCodes} from '../src/aa-quarter-settings.js';
import {aaArrivalCam} from '../src/aa-arrival-cam.js';
import {compileAaPostJob,writeAaPostDxf,writeAaPostNc} from '../src/aa-post-cam.js';
import {writeHousingDxf,writeLinuxCnc} from '../src/housing-cam.js';
import {generateStairGeometry} from '../src/stair.js';
import {buildWorkshop, individualTreads} from '../src/workshop.js';
import {createTreadDxf} from '../src/tread-dxf.js';
import {compileTreadJob, writeTreadCamJson, writeTreadLinuxCnc} from '../src/tread-cam.js';
import {verifyTreadFit} from '../src/tread-fit.js';
import {createIfc4WithApi} from '../src/ifc-export-core.js';
import {createIfcxWithApi} from '../src/ifcx-export.js';
import {compileSawnStringerJob, writeSawnStringerDxf, writeSawnStringerNc} from '../src/sawn-stringer-cam.js';

const directory=process.argv[2];
if(!directory) throw new Error('Geef de uitvoermap op voor de linker- en rechtertrap.');
const quarters=process.argv.includes('--kwarten');
const aa=process.argv.includes('--aa');
const projectPath=process.argv.find(arg=>arg.startsWith('--project='))?.slice(10);
const custom=projectPath?readProject(JSON.parse(readFileSync(projectPath,'utf8'))):null;
const selected=process.argv.find(arg=>arg.startsWith('--model='))?.slice(8)??custom?.stair.singleQuarterModel;
if(custom && (!aa || custom.stair.singleQuarterModel!==selected)) throw new Error('Geef met --aa een project van de gekozen AA-kwarttrap op.');
if(selected && (!aa || !aaQuarterCodes.includes(selected))) throw new Error('Kies een bekende AA-code voor --model.');
const examples=aa?(selected?[selected]:aaQuarterCodes):quarters?['bovenkwart','onderkwart']:['open-tweekwart-praktijk'];
const api=new IFC.IfcAPI();
await api.Init();
for(const example of examples){
  const file=example+(quarters?'-de-vries':'')+'.oss.json';
  const input=custom??(aa?aaQuarterExample(example):JSON.parse(readFileSync(new URL('../examples/'+file,import.meta.url))));
  for(const hand of ['left','right']){
    const folder=quarters||aa?join(directory,example,hand):join(directory,hand);
    mkdirSync(folder,{recursive:true});
    const write=(name,content)=>writeFileSync(join(folder,name),content);
    const json=(name,value)=>write(name,JSON.stringify(value,null,2)+'\n');
    const model=readProject(input);
    model.stair.turnDirection=hand;
    const geometry=generateStairGeometry(model.stair);
    const shop=buildWorkshop(geometry,model);
    const {bytes}=createIfc4WithApi(api,model,shop);
    write('stair.ifc',bytes);
    write('stair.ifcx',JSON.stringify(createIfcxWithApi(api,bytes)));
    json('stair.oss.json',model);
    for(const part of individualTreads(shop)){
      const stem='TD'+String(part.level).padStart(2,'0');
      const job=compileTreadJob(part,model.treadCam,model.project);
      const fit=verifyTreadFit(part,shop,model.cam,job);
      if(fit.status==='blocked') throw new Error(part.id+' · '+fit.message);
      write(stem+'.ngc',writeTreadLinuxCnc(job));
      write(stem+'.dxf',createTreadDxf(part));
      write(stem+'.cam.json',writeTreadCamJson(job,fit));
    }
    for(const [i,beam] of shop.stringers.entries()){
      const stem='WG'+String(i+1).padStart(2,'0');
      const job=compileSawnStringerJob(beam,model.treadCam,model.project);
      json(stem+'.cam.json',job);
      write(stem+'.ngc',writeSawnStringerNc(job));
      write(stem+'.dxf',writeSawnStringerDxf(job.part));
    }
    if(quarters||aa){
      const details=buildStairDetails(model.stair,geometry);
      const sheets=timberSheetParts(shop,details);
      const metadata={...model.project,stairMark:model.stair.mark,turnDirection:hand,nosing:model.stair.nosing};
      const boards=details.filter(p=>p.role==='riser');
      if(boards.length!==(aa?1:16)) throw new Error('Onverwacht aantal stootborden in '+example+'.');
      for(const [i,board] of boards.entries()){
        const stem='SB'+String(aa?16:i+1).padStart(2,'0');
        const fit=checkRiserBoardFit(board,shop,model);
        if(fit.problems.length) throw new Error(board.id+' '+fit.problems.join(' '));
        const job=compileRiserBoardJob(board,model.riserCam,metadata,shop.riserJoinery?.issues??[],model.riserDetailCam);
        const row=sheets.find(s=>s.id===board.id);
        write(stem+'.dxf',timberDetailDxf(row,timberViews(row)));
        json(stem+'.cam.json',job);
        for(const setup of job.setups) write(stem+'-'+setup.id+'.ngc',writeRiserBoardLinuxCnc(job,setup));
      }
      if(aa){
        for(const [i,post] of shop.newels.entries()){
          const sheet=sheets.find(p=>p.id===post.id);
          const stem='SP'+String(i+1).padStart(2,'0');
          write(stem+'.dxf',timberDetailDxf(sheet,timberViews(sheet)));
          const job=compileAaPostJob(post,model);
          json(stem+'.cam.json',job);
          for(const setup of job.setups){
            write(stem+'-'+setup.id+'.ngc',writeAaPostNc(job,setup));
            write(stem+'-'+setup.id+'.dxf',writeAaPostDxf(job,setup));
          }
        }
        const cap=details.find(p=>p.role==='floorNosing');
        const sheet=sheets.find(p=>p.id===cap?.id);
        if(!sheet) throw new Error('Het welstuk ontbreekt in '+example+'.');
        write('Welstuk.dxf',timberDetailDxf(sheet,timberViews(sheet)));
        const {profile,grooves}=aaArrivalCam(cap,model);
        const [groove]=grooves;
        if(!groove?.job) throw new Error(groove?.problem??'De ondergroef van het welstuk ontbreekt.');
        write('Welstuk-boven.ngc',writeTreadLinuxCnc(profile));
        write('Welstuk-onder.ngc',writeLinuxCnc(groove.job));
        write('Welstuk-onder.dxf',writeHousingDxf(groove.setup,groove.job.metadata));
        json('Welstuk.cam.json',{profile,groove:groove.job,undersideFrame:groove.setup.frame});
      }
    }
  }
}
