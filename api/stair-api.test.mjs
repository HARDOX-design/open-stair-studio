import assert from 'node:assert/strict';
import { test } from 'node:test';
import { list, run } from './stair-api.mjs';

test('lists every operation with a schema', () => {
  assert.deepEqual(list().map((op) => op.name), ['families', 'profiles', 'derive', 'check', 'estimate', 'ifc']);
  for (const op of list()) assert.equal(op.inputSchema.type, 'object');
});

test('derive follows the input on the starter project', async () => {
  const result = await run('derive', { stair: { floorHeight: 2700, risers: 15 } });
  assert.equal(result.risers, 15);
  assert.equal(result.riseMm, 180);
});

test('check fails a going below the profile minimum', async () => {
  const ok = await run('check', {});
  assert.equal(ok.passes, true);
  const short = await run('check', { stair: { going: 180 } });
  assert.equal(short.passes, false);
  assert.ok(short.findings.some((item) => item.level === 'error'));
});

test('estimate and IFC4 for a quarter turn', async () => {
  const estimate = await run('estimate', { stair: { type: 'quarter_turn' } });
  assert.ok(estimate.indicativePrice > estimate.costPrice);
  const ifc = await run('ifc', { stair: { type: 'quarter_turn' } });
  assert.equal(ifc.schema, 'IFC4');
  assert.match(Buffer.from(ifc.base64, 'base64').toString('utf8', 0, 20), /^ISO-10303-21/);
});

test('rejects an unknown operation and an invalid project', async () => {
  await assert.rejects(run('nope', {}), { code: 'unknown_operation' });
  await assert.rejects(run('derive', { stair: 'x' }), { code: 'invalid_input' });
});

test('the HTTP service: token, operations and status codes', async () => {
  const { createService } = await import('./stair-api.mjs');
  const token = 'x'.repeat(40);
  assert.throws(() => createService('kort'));
  const server = createService(token).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const auth = { Authorization: `Bearer ${token}` };
  try {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/operations`)).status, 401);
    const ops = await (await fetch(`${base}/operations`, { headers: auth })).json();
    assert.ok(ops.some((op) => op.name === 'check'));
    const post = (name, body) => fetch(`${base}/operations/${name}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body });
    const derive = await post('derive', JSON.stringify({ stair: { floorHeight: 2700, risers: 15 } }));
    assert.equal(derive.status, 200);
    assert.equal((await derive.json()).result.riseMm, 180);
    assert.equal((await post('derive', JSON.stringify({ stair: 'x' }))).status, 422);
    assert.equal((await post('nope', '{}')).status, 404);
    assert.equal((await post('derive', '{kapot')).status, 400);
  } finally {
    server.close();
  }
});

test('saved catalog designs use the selected real component in all operations', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const [file, family, entity] of [
    ['atelier-irisfries', 'nouveau', 'IFCSTAIR'],
    ['woonark-geborgde-rolbaan', 'gangway', 'IFCRAMP'],
  ]) {
    const project = JSON.parse(await readFile(new URL('../examples/' + file + '.oss.json', import.meta.url), 'utf8'));
    const selected = project.stairwell.instances[0];
    const mixed = { ...project, stairEnabled: true, designSelection: selected.id };
    const selectedDimensions = await run('derive', { project: mixed });
    assert.deepEqual(selectedDimensions.components.map(c => c.id), [selected.id]);
    project.stair = null;
    const input = { project };
    const dimensions = await run('derive', input);
    assert.deepEqual(dimensions.components.map(c => c.family), [family]);
    assert.ok(dimensions.components[0].metrics.length > 0);
    const check = await run('check', input);
    assert.equal(check.components[0].family, family);
    assert.equal(check.passes, false);
    if (family === 'gangway') assert.ok(check.components[0].checks.some(c => c.id === 'track-anchor-L' && c.status === 'open'));
    await assert.rejects(run('estimate', input), { code: 'unsupported_estimate' });
    const output = await run('ifc', input);
    const step = Buffer.from(output.base64, 'base64').toString('utf8');
    assert.ok(step.includes('=' + entity + '('));
    assert.equal(family === 'gangway' ? output.ramps : output.stairs, 1);
    project.stairwell.instances = [];
    await assert.rejects(run('derive', input), { code: 'empty_project' });
  }
});
