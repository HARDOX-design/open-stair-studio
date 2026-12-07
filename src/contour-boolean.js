import reference from 'polygon-clipping';

let kernel;
export function registerContourBooleanCore(calculate) { kernel = calculate; }
export function integerBoolean(input, fallback) { return kernel ? kernel(input) : fallback(); }

function multiPolygon(value) {
  return typeof value[0]?.[0]?.[0] === 'number' ? [value] : value;
}

function applyOperation(op, groups) {
  if (!kernel) return reference[op](...groups);
  return kernel({op, groups:groups.map(multiPolygon)});
}

export default Object.fromEntries(['union','difference','intersection','xor'].map(op =>
  [op,(...groups) => applyOperation(op,groups)]));
