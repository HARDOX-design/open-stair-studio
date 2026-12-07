// Open Stair Studio without a window: the stair kernel of the app (the same Rust/WASM core and JavaScript model) as a
// small set of operations for other programs, such as the SuperCloud API (app open_stair) or a script.
//
//   node stair-api.mjs --list                     operations with their input schema (JSON)
//   echo '{"operation":"derive","input":{"stair":{"floorHeight":2700}}}' | node stair-api.mjs
//   OSS_API_TOKEN=<32+ chars> node stair-api.mjs --serve
//                                                 the same as an HTTP service (OSS_LISTEN_ADDR, default 127.0.0.1:3457):
//                                                 GET /api/v1/health, GET /api/v1/operations, POST /api/v1/operations/{name}
//
// The answer is one JSON object on stdout: {"ok":true,"result":...} or {"ok":false,"error":{"code","message"}}. An
// input is a whole saved project (`project`, as in a .oss.json file) or changes on the starter project (`stair`,
// `regulatory`, `engineering`, `estimate`, `project`). Nothing is read from or written to disk.
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveStair, generateStairGeometry, inspectStair, calculateEstimate, stairFamilies, stairForSystem, starterProject } from '../src/stair.js';
import { ruleProfiles } from '../src/bbl-profiles.js';
import { readProject } from '../src/project.js';
import { assembleWell } from '../src/stairwell.js';
import { createStairwellIfc } from '../src/stairwell-ifc.js';
import { deriveEngineering } from '../src/engineering.js';
import { buildStairDetails } from '../src/stair-details.js';
import { buildWorkshop, individualTreads, treadStockAllowance } from '../src/workshop.js';
import { addTimberTakeoff } from '../src/timber-takeoff.js';
import { registerRustCore } from '../src/stair-core-register.js';

const SECTIONS = ['stair', 'regulatory', 'engineering', 'estimate', 'building'];
const MAX_INPUT = 2 * 1024 * 1024;

class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The project for an input: a whole saved project, or changes on the starter project; always through readProject. */
export function projectFrom(input = {}) {
  if (!isRecord(input)) throw new ApiError('invalid_input', 'The input must be an object.');
  let raw;
  if (isRecord(input.project) && ('stair' in input.project || 'stairEnabled' in input.project || 'stairwell' in input.project)) raw = input.project;
  else {
    raw = structuredClone(starterProject);
    if (isRecord(input.project)) Object.assign(raw.project, input.project);
    for (const section of SECTIONS) {
      if (input[section] === undefined) continue;
      if (!isRecord(input[section])) throw new ApiError('invalid_input', `"${section}" must be an object.`);
      Object.assign(raw[section], input[section]);
    }
  }
  try {
    return readProject(raw);
  } catch (error) {
    throw new ApiError('invalid_project', error.message);
  }
}

// An explicit component selection wins, as it does when reopening the saved file in the GUI.
function componentSelection(model) {
  const well = model.stairwell;
  const selected = model.designSelection && well.instances.find(i => i.id === model.designSelection);
  if (selected) return { ...well, instances: [selected] };
  if (model.stairEnabled) return null;
  if (!well.instances.length) throw new ApiError('empty_project', 'Het project bevat geen trap of component.');
  return well;
}

function componentDimensions(assemblies) {
  return assemblies.map(({ instance, metrics, bounds }) => ({
    id: instance.id, mark: instance.mark, family: instance.type, metrics, bounds,
  }));
}

/** Geometry, checks and workshop as the app derives them (App.svelte), without the drawing views. */
function analyse(model) {
  const structureType = model.engineering?.structureType ?? 'timber';
  const geometry = generateStairGeometry(stairForSystem(model.stair, structureType), { projectIsometric: false });
  const designChecks = inspectStair(model, geometry);
  const invalid = designChecks.some((item) => item.level === 'error' && item.reference === 'Geometrische invoer');
  const timber = structureType === 'timber';
  const designDetails = timber && !invalid ? buildStairDetails(model.stair, geometry) : [];
  const baseWorkshop = invalid ? geometry : buildWorkshop(geometry, model, designDetails);
  const details = baseWorkshop.detailParts ?? designDetails;
  const workshop = timber && !invalid ? addTimberTakeoff(baseWorkshop, model.stair, details) : baseWorkshop;
  return { geometry, designChecks, invalid, workshop };
}

const round = (value, digits = 3) => (typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)) : value);

function dimensionsOf(model) {
  const d = deriveStair(stairForSystem(model.stair, model.engineering?.structureType));
  return {
    family: { id: d.family.id, label: d.family.label },
    risers: d.risers,
    treads: d.treadCount,
    flights: d.flightCount,
    flightRisers: d.flightRisers,
    riseMm: round(d.rise, 2),
    goingMm: Number(model.stair.going),
    pitchDeg: round(d.pitch, 2),
    totalRunMm: round(d.totalRun, 1),
    clearWidthMm: round(d.clearWidth, 1),
    floorHeightMm: Number(model.stair.floorHeight),
    widthMm: Number(model.stair.width),
  };
}

const finding = (item) => ({ level: item.level, title: item.title, detail: item.detail, reference: item.reference ?? null });

const stairInput = {
  type: 'object',
  description: 'Changes on the starter project (all sizes in mm), or a whole saved project in "project".',
  properties: {
    project: { type: 'object', description: 'A saved Open Stair Studio project (.oss.json), or only its project data (name, number).' },
    stair: {
      type: 'object',
      description: 'The stair: type (see families), floorHeight, width, going, risers, nosing, treadThickness, stringerThickness, material, ...',
      properties: {
        type: { type: 'string', enum: stairFamilies.map((family) => family.id) },
        floorHeight: { type: 'number' },
        width: { type: 'number' },
        going: { type: 'number' },
        risers: { type: 'integer' },
      },
    },
    regulatory: { type: 'object', description: 'The rule profile: profile (see profiles), construction, occupancy.' },
    engineering: { type: 'object', description: 'structureType (timber, steel, concrete, glass, grating, clt), use and loads.' },
    estimate: { type: 'object', description: 'timberPricePerM3, laborHours, laborRate, wasteFactor, overheadPercent, marginPercent.' },
  },
};

export const operations = {
  families: {
    description: 'The stair families the kernel can design.',
    inputSchema: { type: 'object', properties: {} },
    run: () => stairFamilies.map(({ id, label, flights, winder }) => ({ id, label, flights, winder: !!winder })),
  },
  profiles: {
    description: 'The rule profiles to check against (Bbl, the Dutch building regulations).',
    inputSchema: { type: 'object', properties: {} },
    run: () => ruleProfiles.map(({ id, label, article, minGoing, maxRise, minHeadroom }) => ({ id, label, article: article ?? null, minGoing: minGoing ?? null, maxRise: maxRise ?? null, minHeadroom: minHeadroom ?? null })),
  },
  derive: {
    description: 'The dimensions of a stair: risers, treads, rise, going, pitch, total run and clear width.',
    inputSchema: stairInput,
    run: (input) => {
      const model = projectFrom(input);
      const well = componentSelection(model);
      return well ? { components: componentDimensions(assembleWell(well)) } : dimensionsOf(model);
    },
  },
  check: {
    description: 'Check a stair against its rule profile and the geometry, with the engineering findings: as in Controleren in the app.',
    inputSchema: stairInput,
    run: (input) => {
      const model = projectFrom(input);
      const well = componentSelection(model);
      if (well) {
        const assemblies = assembleWell(well);
        const components = assemblies.map(({ instance, issues, structural }) => ({
          id: instance.id, mark: instance.mark, family: instance.type, issues,
          structuralStatus: structural?.status ?? 'open', checks: structural?.checks ?? [],
        }));
        const passes = components.every(c => c.structuralStatus === 'pass' && !c.issues.some(f => f.level === 'error'));
        return { passes, components };
      }
      const { geometry, designChecks } = analyse(model);
      const dossier = deriveEngineering(model, geometry);
      const findings = designChecks.map(finding);
      for (const [title, result] of [['Constructie van de trede', dossier.resistance], ['Doorstroomcapaciteit', dossier.escape]]) {
        if (result?.status) findings.push({ level: result.status === 'fail' ? 'error' : result.status === 'pass' ? 'ok' : 'info', title, detail: (result.reasons ?? [])[0] ?? null, reference: 'Engineeringdossier' });
      }
      const count = (level) => findings.filter((item) => item.level === level).length;
      return { profile: model.regulatory.profile, passes: count('error') === 0, errors: count('error'), warnings: count('warning'), dimensions: dimensionsOf(model), findings };
    },
  },
  estimate: {
    description: 'An indicative estimate of a timber stair: volume, material, labour, overhead, margin and price (EUR, excl. VAT).',
    inputSchema: stairInput,
    run: (input) => {
      const model = projectFrom(input);
      if (componentSelection(model)) throw new ApiError('unsupported_estimate', 'De houtbegroting ondersteunt dit component niet.');
      const { workshop, invalid, designChecks } = analyse(model);
      if (invalid) throw new ApiError('invalid_geometry', designChecks.find((item) => item.level === 'error').detail);
      const allowance = treadStockAllowance(individualTreads(workshop), model.treadCam.stockMargin);
      const result = calculateEstimate(workshop, model.estimate, allowance);
      return Object.fromEntries(Object.entries(result).map(([key, value]) => [key, round(value, key.toLowerCase().includes('volume') ? 4 : 2)]));
    },
  },
  ifc: {
    description: 'The stair as an IFC4 model (base64), as BIM → IFC4 in the app.',
    inputSchema: stairInput,
    run: async (input) => {
      const model = projectFrom(input);
      const well = componentSelection(model);
      if (well) {
        const bytes = await createStairwellIfc(model.project, well, model.bim);
        const buffer = Buffer.from(bytes);
        const step = buffer.toString('utf8');
        const mark = well.instances.length === 1 ? well.instances[0].mark : model.project.number;
        return { name: (mark || 'componenten').replace(/[^\w.-]+/g, '_') + '.ifc', schema: 'IFC4',
          stairs: (step.match(/=IFCSTAIR\(/g) ?? []).length, ramps: (step.match(/=IFCRAMP\(/g) ?? []).length,
          flights: (step.match(/=IFCSTAIRFLIGHT\(/g) ?? []).length,
          landings: (step.match(/=IFCSLAB\([^;]*,\.LANDING\.\);/g) ?? []).length, base64: buffer.toString('base64') };
      }
      const { geometry, invalid, designChecks } = analyse(model);
      if (invalid) throw new ApiError('invalid_geometry', designChecks.find((item) => item.level === 'error').detail);
      const { createIfc4WithApi } = await import('../src/ifc-export-core.js');
      const result = createIfc4WithApi(await ifcApi(), model, geometry);
      const name = `${model.stair.mark || 'trap'}.ifc`.replace(/[^\w.-]+/g, '_');
      return { name, schema: result.schema, stairs: result.stairCount, flights: result.flightCount, landings: result.landingCount, base64: Buffer.from(result.bytes).toString('base64') };
    },
  },
};

/** The folder of this file if `name` lies next to it (the bundle of scripts/build-api.mjs), else null (the source). */
function besides(name) {
  const folder = fileURLToPath(new URL('.', import.meta.url));
  return existsSync(folder + name) ? folder : null;
}

let ifcPromise;
async function ifcApi() {
  if (!ifcPromise) {
    const IFC = await import('web-ifc');
    const api = new IFC.IfcAPI();
    const folder = process.env.OSS_WEB_IFC_DIR ?? besides('web-ifc-node.wasm') ?? dirname(createRequire(import.meta.url).resolve('web-ifc/web-ifc-node.wasm'));
    api.SetWasmPath(folder.endsWith('/') ? folder : folder + '/', true);
    ifcPromise = api.Init().then(() => api);
  }
  return ifcPromise;
}

let corePromise;
/** The Rust/WASM kernel, once; without it the JavaScript model calculates (as in the legacy checks). */
function core() {
  corePromise ??= (async () => {
    const path = process.env.OSS_CORE_WASM ?? (besides('stair_core_bg.wasm') ? fileURLToPath(new URL('stair_core_bg.wasm', import.meta.url)) : fileURLToPath(new URL('../src/stair-core-wasm/stair_core_bg.wasm', import.meta.url)));
    await registerRustCore(readFileSync(path));
  })();
  return corePromise;
}

export function list() {
  return Object.entries(operations).map(([name, op]) => ({ name, description: op.description, inputSchema: op.inputSchema }));
}

export async function run(name, input) {
  const op = Object.hasOwn(operations, name) ? operations[name] : null;
  if (!op) throw new ApiError('unknown_operation', `Unknown operation: ${name}`);
  await core();
  return op.run(input ?? {});
}

async function readStdin() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_INPUT) throw new ApiError('too_large', 'The input is larger than 2 MiB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  if (process.argv.includes('--list')) return { ok: true, result: list() };
  if (process.argv.includes('--version')) return { ok: true, result: { version: starterProject.version } };
  let request;
  try {
    request = JSON.parse(await readStdin());
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('invalid_json', 'The request is not valid JSON.');
  }
  if (!isRecord(request) || typeof request.operation !== 'string') throw new ApiError('invalid_input', 'Give {"operation": ..., "input": {...}}.');
  return { ok: true, version: starterProject.version, result: await run(request.operation, request.input) };
}

const STATUS = { empty_project: 422, unsupported_estimate: 422, unknown_operation: 404, too_large: 413, invalid_json: 400 };
const statusOf = (code) => STATUS[code] ?? (code?.startsWith('invalid_') ? 422 : 500);
const digest = (text) => createHash('sha256').update(text).digest();

/** The HTTP service: the same operations behind a Bearer token, one JSON answer per request. */
export function createService(token) {
  if (typeof token !== 'string' || token.length < 32 || /\s/.test(token)) throw new Error('OSS_API_TOKEN requires at least 32 characters without spaces');
  const expected = digest('Bearer ' + token);
  return createServer({ requestTimeout: 130000, headersTimeout: 10000 }, async (req, res) => {
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}) });
      res.end(JSON.stringify(body));
    };
    const fail = (code, message) => reply(statusOf(code), { ok: false, error: { code, message } });
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'GET' && path === '/api/v1/health') return reply(200, { status: 'ok', version: starterProject.version });
    if (!timingSafeEqual(expected, digest(req.headers.authorization ?? ''))) return reply(401, { ok: false, error: { code: 'unauthorized', message: 'A valid Bearer token is required.' } });
    if (req.method === 'GET' && path === '/api/v1/operations') return reply(200, list());
    const match = /^\/api\/v1\/operations\/([a-z_]{1,40})$/.exec(path);
    if (!match) return fail('unknown_operation', `Unknown route: ${req.method} ${path}`);
    if (req.method !== 'POST') return reply(405, { ok: false, error: { code: 'method_not_allowed', message: 'Use POST.' } });
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_INPUT) throw new ApiError('too_large', 'The input is larger than 2 MiB.');
        chunks.push(chunk);
      }
      const text = Buffer.concat(chunks).toString('utf8').trim();
      let input = {};
      try {
        input = text ? JSON.parse(text) : {};
      } catch {
        throw new ApiError('invalid_json', 'The request is not valid JSON.');
      }
      reply(200, { ok: true, version: starterProject.version, result: await run(match[1], input) });
    } catch (error) {
      fail(error.code ?? 'error', String(error.message ?? error).slice(0, 2000));
    }
  });
}

function serve() {
  const [host, port] = (process.env.OSS_LISTEN_ADDR ?? '127.0.0.1:3457').split(/:(?=\d+$)/);
  const server = createService(process.env.OSS_API_TOKEN ?? '');
  server.listen(Number(port), host, () => process.stderr.write(`Open Stair Studio API listening on ${host}:${port}\n`));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv.includes('--serve')) {
  serve();
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // The kernel logs its own warnings; keep stdout for the one JSON answer.
  console.log = console.info = console.warn = (...args) => process.stderr.write(args.join(' ') + '\n');
  main()
    .then((answer) => process.stdout.write(JSON.stringify(answer)))
    .catch((error) => process.stdout.write(JSON.stringify({ ok: false, error: { code: error.code ?? 'error', message: String(error.message ?? error).slice(0, 2000) } })));
}
