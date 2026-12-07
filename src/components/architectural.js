import { validateComponent } from '../component-validation.js';
import { ironFields, buildIronPanels } from './nouveau-iron.js';
import { nouveauPoint, nouveauPlanFields } from './nouveau-plan.js';
import { prism } from './solids.js';

const number = (key,label,unit,value,min,max) => ({key,label,unit,type:'number',step:1,default:value,min,max});
const choice = (key,label,options) => ({key,label,type:'select',default:options[0][0],options});
function component(id,label,fields,generate) {
  return {id,label,fields,build(values={}) {
    const p={height:2880,...Object.fromEntries(fields.map(f=>[f.key,f.default])),...values};
    const parts=[], metrics=[], issues=[];
    const add=(id,label,kind,material,faces)=>parts.push({id,label,kind,material,faces});
    const metric=(label,value,unit)=>metrics.push({label,value,unit});
    issues.push(...(generate(p,add,metric) ?? []));
    issues.push({level:'info',text:'Ontwerpmodel. Dimensioneer draagconstructie, hekwerk en aansluitingen per project.'});
    return {parts,metrics,issues,guides:[]};
  }};
}
export const nouveau=component('nouveau','Art-nouveautrap',[
  number('radius','Binnenstraal','mm',750,250,3500),number('width','Tredebreedte','mm',1000,600,2500),
  number('sweep','Draaihoek','°',160,0,270),number('risers','Aantal optredes','',16,5,40),
  number('going','Aantrede bij rechte trap','mm',240,150,400),
  choice('turn','Draairichting',[['right','Rechtsom'],['left','Linksom']]),
  choice('tread','Tredemateriaal',[['timber','Hout'],['glass','Glas'],['steel','Staal']]),
  ...nouveauPlanFields,...ironFields,
  choice('motif','Hekwerkmotief',[['leaf','Bladranken'],['scroll','Voluten']])
],(p,add,metric)=>{
  const count=p.risers-1,rise=p.height/p.risers;
  if (validateComponent) {
    const issues = validateComponent({op:'build', kind:'nouveau', raw:p, measured:{rise}});
    if (issues.length) return issues;
  } else if (rise<=40) return [{level:'error',text:'De optrede moet groter zijn dan de tredeplaatdikte van 40 mm.'}];
  const point=nouveauPoint(p);
  for(let i=0;i<count;i++){
    const z=(i+1)*rise, edge=(r)=>Array.from({length:7},(_,k)=>point(i+k/6,r,z));
    const contour=[...edge(p.radius),...edge(p.radius+p.width).reverse()];
    add('tread-'+i,'Trede '+(i+1),'tread',p.tread,prism(contour,z-40,z));
  }
  for(const [side,r] of [['binnen',p.radius+20],['buiten',p.radius+p.width-20]]){
    for(let i=0;i<count;i++){
      // The stepped top bears against the complete underside of the tread.
      // The lower edge follows the plan curve and the pitch of the flight.
      const underside=(i+1)*rise-40, sections=[];
      for(let j=0;j<=6;j++){
        const station=i+j/6;
        const bottom=Math.max(0,station*rise-180);
        sections.push([point(station,r-20,bottom),point(station,r+20,bottom),
          point(station,r+20,underside),point(station,r-20,underside)]);
      }
      const faces=[sections[0].toReversed(),sections.at(-1)];
      for(let j=1;j<sections.length;j++){
        const a=sections[j-1],b=sections[j];
        for(let k=0;k<4;k++){
          const n=(k+1)%4;
          faces.push([a[k],a[n],b[n]],[a[k],b[n],b[k]]);
        }
      }
      add(side+'boom'+i,'Gebogen keepwang '+side,'member','steel',
        p.turn==='right'?faces.map(face=>face.toReversed()):faces);
    }
  }
  metric('Optrede',rise,'mm');
  return buildIronPanels(p,point,add,metric);
});
export { gangway } from './gangway.js';
