let stations, planes, anchors;
export function registerSupplierStationCore(map, transform, knots) {stations=map; planes=transform; anchors=knots;}

export function supplierKnots(aa, inputs, reference) {
  if (!anchors) return reference();
  const data=anchors(aa,inputs);
  if (!data.length) return null;
  const unpack=(start,end)=>Array.from({length:(end-start)/2},(_,i)=>[data[start+2*i],data[start+2*i+1]]);
  const y=1+2*data[0];
  return {x:unpack(1,y), y:unpack(y,data.length)};
}

export function stationLookup(knots, aa, reference) {
  if (!stations) {reference.knots=knots;return reference;}
  const flat={x:knots.x.flat(),y:knots.y.flat()}, cache={x:new Map(),y:new Map()};
  const preload=(axis,values)=>{
    const missing=[...new Set(values)].filter(v=>!cache[axis].has(v));
    if (!missing.length) return;
    const mapped=stations(aa, flat[axis], missing);
    missing.forEach((v,i)=>cache[axis].set(v,mapped[i]));
  };
  const lookup=(axis,v)=>{
    if (!cache[axis].has(v)) preload(axis,[v]);
    return cache[axis].get(v);
  };
  lookup.preload=preload;
  lookup.knots=knots;
  return lookup;
}

export function supplierPlanes(rows, reference) {
  if (!planes) return rows.map(reference);
  const values=planes(rows.flat());
  return rows.map((_,i)=>({n:{x:values[3*i],y:values[3*i+1]},c:values[3*i+2]}));
}
