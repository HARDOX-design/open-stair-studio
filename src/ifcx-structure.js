let structure;
export function registerIfcStructureCore(build) { structure = build; }

// web-ifc owns the STEP model and mesh buffers. Send only entity metadata
// and EXPRESS handles over the Rust boundary, once per exported model.
export function ifcxStructure(api, IFC, project, lines, read) {
  if (!structure) return null;
  const records = new Map(), products = [], groups = [];
  function include(line) {
    if (records.has(line.expressID)) return;
    records.set(line.expressID,line);
    const code=api.GetNameFromTypeCode(line.type), fields={};
    for (const key of ['Name','Tag','Description','ObjectType','PredefinedType','NumberOfRisers','NumberOfTreads','RiserHeight','TreadLength']) {
      if (line[key]?.value != null) fields[key]=line[key].value;
    }
    const childKey=String(fields.Name || code).normalize('NFKD').replace(/[^A-Za-z0-9_]+/g,'_').replace(/^_+|_+$/g,'') || 'Object';
    products.push({id:line.expressID,globalId:line.GlobalId.value,code,fields,childKey});
  }
  function attach(parent,children) {
    include(parent);
    for (const child of children) include(child);
    groups.push({parent:parent.expressID,children:children.map(child=>child.expressID)});
  }
  include(project);
  for (const rel of lines(IFC.IFCRELAGGREGATES)) attach(read(rel.RelatingObject),rel.RelatedObjects.map(read));
  for (const rel of lines(IFC.IFCRELCONTAINEDINSPATIALSTRUCTURE)) attach(read(rel.RelatingStructure),rel.RelatedElements.map(read));
  const projectGroups=lines(IFC.IFCGROUP);
  if (projectGroups.length) attach(project,projectGroups);
  const assignments=[];
  for (const [type,parent] of [[IFC.IFCRELASSIGNSTOGROUP,'RelatingGroup'],[IFC.IFCRELASSIGNSTOPRODUCT,'RelatingProduct']]) {
    for (const rel of lines(type)) assignments.push({owner:rel[parent].value,targets:rel.RelatedObjects.map(ref=>ref.value),
      type:api.GetNameFromTypeCode(type),name:rel.Name?.value});
  }
  const connections=lines(IFC.IFCRELCONNECTSELEMENTS).map(rel=>({owner:rel.RelatingElement.value,target:rel.RelatedElement.value,name:rel.Name?.value}));
  const built=structure({products,groups,assignments,connections});
  return {nodes:new Map(products.map((p,i)=>[p.id,built[i]])),records};
}
