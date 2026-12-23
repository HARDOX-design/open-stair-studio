import {v5} from 'uuid';

const units={CUBIC_METRE:'m³',SQUARE_METRE:'m²',METRE:'m',MILLIMETRE:'mm',KILOGRAM:'kg',COUNT:'st'};

// Each IFC quantity becomes a node of its own below its element, so an estimate can refer to it.
export function quantityNodes(element, sets={}) {
  return Object.entries(sets).flatMap(([quantitySet,values])=>Object.entries(values).map(([name,q])=>{
    const path=v5(JSON.stringify(['quantity',quantitySet,name]),element.path);
    (element.children??={})[quantitySet+'_'+name]=path;
    return {path,attributes:{'openaec::quantity':{name,quantitySet,element:element.path,value:q.value,
      unit:units[q.unit]??q.unit,formula:q.type+' uit het IFC4-model van Open Stair Studio',status:'berekend'}}};
  }));
}
