let core;
export function registerFixtureCore(calculate) { core=calculate; }
export function fixture(request) { return core?.(request); }
export function rectangularStock(length,width,thickness,margin) {
  return fixture({kind:'rectStock',length,width,thickness,margin}) ??
    {length:length+2*margin,width:width+2*margin,thickness,margin};
}
