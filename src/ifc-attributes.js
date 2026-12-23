export let facetedShell;
let attributes;
export function registerIfcAttributeCore(sets,shell) {
  attributes=sets;
  facetedShell=shell;
}

export function assignIfcAttributeSets(api,IFC,lines,read,nodes,units,unitName) {
  if (!attributes) return false;
  const sets=[];
  const measure=item=>({value:item.value,type:item.name});
  for (const rel of lines(IFC.IFCRELDEFINESBYPROPERTIES)) {
    const targets=rel.RelatedObjects.map(h=>h.value).filter(id=>nodes.has(id));
    if (!targets.length) continue;
    const set=read(rel.RelatingPropertyDefinition);
    const quantity=Boolean(set.Quantities);
    const members=set.Quantities??set.HasProperties;
    if (!members) continue;
    const rows=members.map(read).map(p=>{
      const row={name:p.Name.value,unit:p.Unit?unitName(read(p.Unit)):undefined};
      if(quantity) {
        row.type=api.GetNameFromTypeCode(p.type);
        for(const key of ['VolumeValue','AreaValue','LengthValue','CountValue','WeightValue','TimeValue'])
          if(p[key]!=null) row[key]=p[key].value;
      } else if(p.type===IFC.IFCPROPERTYLISTVALUE && p.ListValues?.length) {
        row.list=p.ListValues.map(measure);
      } else if(p.NominalValue) row.nominal=measure(p.NominalValue);
      return row;
    });
    sets.push({targets,name:set.Name.value,quantity,rows});
  }
  for(const set of attributes({sets,units})) {
    if(set.key==='propertySets') for(const field of Object.values(set.fields)) field.unit??=undefined;
    for(const id of set.targets) {
      const target=nodes.get(id).attributes;
      const source=target['openaec::ifc4::element'];
      (source[set.key]??={})[set.name]=structuredClone(set.fields);
      if(set.netVolume!==undefined) target['bsi::ifc::prop::NetVolume']=set.netVolume;
    }
  }
  return true;
}
