import {strToU8, zipSync} from 'fflate';
let core;

export function registerExchangeFiles(writers) { core = writers; }

// web-ifc exposes schema-aware STEP arguments. Keep derived attributes (*)
// distinct from optional values ($) as the arguments cross the JSON boundary.
export function saveIfcFile(api, IFC, model) {
  if (!core) return api.SaveModel(model);
  const encode = (rows, first, last) => core.step(JSON.stringify(rows, (_, value) =>
    value === undefined ? {type:0} : value), first, last);
  const headers = [IFC.FILE_DESCRIPTION, IFC.FILE_NAME, IFC.FILE_SCHEMA].map(type => {
    const header = api.GetHeaderLine(model, type);
    return [null, header.type, header.arguments];
  });
  const result = [encode(headers, true, false)];
  const ids = api.GetAllLines(model);
  try {
    const schema = IFC.ToRawLineData[api.modelSchemaList[model]];
    const count = ids.size();
    let rows = [];
    for (let i=0; i<count; i++) {
      const obj = api.GetLine(model, ids.get(i));
      rows.push([obj.expressID, api.GetNameFromTypeCode(obj.type).toUpperCase(), schema[obj.type](obj)]);
      if (rows.length === 256 || i === count-1) {
        result.push(encode(rows,false,i === count-1));
        rows = [];
      }
    }
    if (!count) result.push(encode([],false,true));
  } finally { ids.delete?.(); }
  return new TextEncoder().encode(result.join(''));
}

export function ifcxFile(id, timestamp, nodes) {
  return core?.ifcx(id, timestamp, JSON.stringify(nodes));
}

export function csvDocument(rows, decimals, quoteAll = true) {
  const values = rows.map(row => row.map(value => typeof value === 'number' && decimals !== undefined
    ? value.toLocaleString('nl-NL',{useGrouping:false,maximumFractionDigits:decimals}) : String(value ?? '')));
  if (core) return core.csv(JSON.stringify(values),quoteAll);
  return '\ufeff' + values.map(row => row.map(value => quoteAll || /[;"\r\n]/.test(value) ? '"' + value.replaceAll('"','""') + '"' : value).join(';')).join('\r\n');
}

export function jsonDocument(value) {
  return core ? core.json(JSON.stringify(value)) : JSON.stringify(value,null,2);
}

export function workshopZip(files) {
  const entries = Object.entries(files);
  if (core) return core.zip(JSON.stringify(entries));
  return zipSync(Object.fromEntries(entries.map(([name,value]) => [name,strToU8(value)])),{level:6});
}
