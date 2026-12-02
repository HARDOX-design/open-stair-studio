import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {aaQuarterExample,readProject} from '../src/project.js';
import {generateStairGeometry} from '../src/stair.js';
import {compileAaPostCoupon} from '../src/aa-post-coupon.js';
import {aaPostCouponFiles,writeAaPostCouponZip} from '../src/aa-post-coupon-package.js';

const directory=process.argv[2];
const projectPath=process.argv.slice(3).find(value=>value.startsWith('--project='))?.slice(10);
if(!directory)throw new Error('Geef de uitvoermap voor de linker- en rechterproef op.');
const input=projectPath?JSON.parse(readFileSync(projectPath,'utf8')):aaQuarterExample('AA-BK-3110');
for(const hand of ['left','right']){
  const model=readProject(input);
  model.stair.turnDirection=hand;
  const geometry=generateStairGeometry(model.stair,{projectIsometric:false});
  const post=geometry.newels?.find(p=>p.corner==='B');
  const coupon=compileAaPostCoupon(post,model);
  const files=aaPostCouponFiles(coupon);
  const folder=join(directory,hand);
  mkdirSync(folder,{recursive:true});
  for(const [name,content] of Object.entries(files))writeFileSync(join(folder,name),content);
  writeFileSync(join(folder,coupon.fileStem+'.zip'),writeAaPostCouponZip(coupon,files));
  console.log(coupon.fileStem+' · '+Object.keys(files).filter(name=>name.endsWith('.ngc')).length+' CNC-opspanningen');
}
