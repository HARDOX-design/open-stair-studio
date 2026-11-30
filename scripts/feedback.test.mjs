import test from 'node:test';
import assert from 'node:assert/strict';
import pkg from '../package.json' with { type: 'json' };
import { createFeedbackSender, feedbackEnabled, feedbackVersion, sendFeedback, validateFeedback } from '../src/feedback.js';

const feedback = { category: 'feature', message: 'Een tweede bordes toevoegen.' };
const send = createFeedbackSender(pkg.name);
const received = (status, body) => ({
  ok: status >= 200 && status < 300, status, json: async () => body,
});
const reply = (status, body) => ({ fetchImpl: async () => received(status, body) });

test('validates the trimmed message at both inclusive limits', () => {
  for (const [length, valid] of [[9, false], [10, true], [5000, true], [5001, false]]) {
    assert.deepEqual(validateFeedback({ ...feedback, message: '  ' + 'x'.repeat(length) + '  ' }),
      { valid, length, messageValid: valid, emailValid: true });
  }
  assert.equal(validateFeedback(null).valid, false);
  assert.equal(validateFeedback({ ...feedback, message: '     ' }).length, 0);
});

test('validates optional email and all three categories', () => {
  for (const category of ['bug', 'feature', 'general']) {
    assert.equal(validateFeedback({ ...feedback, category, email: ' bouw+trap@sub.example.nl ' }).valid, true);
  }
  assert.equal(validateFeedback({ ...feedback, category: 'other' }).valid, false);
  assert.equal(validateFeedback({ ...feedback, email: '  ' }).valid, true);
  for (const email of ['mail', 'fout@', '@example.nl', 'naam @example.nl', 'naam@bedrijf..nl']) {
    assert.equal(validateFeedback({ ...feedback, email }).emailValid, false);
  }
});

test('no request for missing or different registration, or an invalid form', async () => {
  let calls = 0;
  const options = { fetchImpl: async () => { calls++; return received(200, { success: true }); } };
  assert.equal(feedbackEnabled, false); // Node has no configured Vite build environment.
  assert.deepEqual(await sendFeedback(feedback, options), { ok: false, reason: 'unregistered' });
  for (const id of ['', 'open-frame-studio']) {
    assert.deepEqual(await createFeedbackSender(id)(feedback, options), { ok: false, reason: 'unregistered' });
  }
  assert.deepEqual(await send({ ...feedback, message: 'kort' }, options), { ok: false, reason: 'invalid' });
  assert.equal(calls, 0);
});

test('sends only permitted input and the package version to the public route', async () => {
  const calls = [];
  const options = { fetchImpl: async (url, request) => {
    calls.push({ url, request });
    return received(200, { success: true });
  } };
  const message = feedback.message;
  await send({ ...feedback, message: ' ' + message + ' ', email: ' hoi@example.nl ', fullname: ' Ada ',
    sentiment: 'Happy', project: { path: 'private.oss' }, appVersion: 'overridden', app: 'wrong' }, options);
  await send({ ...feedback, fullname: ' ', email: ' ', sentiment: 'Other' }, options);
  const [{ url, request }, basic] = calls;
  assert.equal(url, 'https://open-feedback-studio.pages.dev/api/feedback');
  assert.equal(request.method, 'POST');
  assert.equal(request.headers['Content-Type'], 'application/json');
  assert.equal(request.credentials, 'omit');
  assert.equal(request.referrerPolicy, 'no-referrer');
  assert.equal(feedbackVersion, pkg.version);
  const expected = { ...feedback, app: pkg.name, appVersion: pkg.version };
  assert.deepEqual(JSON.parse(request.body), { ...expected, email: 'hoi@example.nl', fullname: 'Ada', sentiment: 'Happy' });
  assert.deepEqual(JSON.parse(basic.request.body), expected);
});

test('accepts a service receipt with a GitHub link or with no usable link', async () => {
  const issueUrl = 'https://github.com/OpenAEC-Foundation/open-stair-studio/issues/42';
  assert.deepEqual(await send(feedback, reply(200, { success: true, githubIssueUrl: issueUrl })), { ok: true, issueUrl });
  for (const githubIssueUrl of [undefined, '', null, 42, 'https://github.com.evil.example/issue', 'https://example.com/x']) {
    const response = await send(feedback, reply(200, { success: true, githubIssueUrl }));
    assert.deepEqual(response, { ok: true, issueUrl: null });
  }
});

test('reports distinct rejection, duplicate, rate-limit, server and network outcomes', async () => {
  for (const [status, reason] of [[400, 'invalid'], [409, 'duplicate'], [429, 'rate-limit'], [500, 'server'], [503, 'server']]) {
    assert.deepEqual(await send(feedback, reply(status, { success: true })), { ok: false, reason });
  }
  for (const body of [{ success: false }, null, { success: 'true' }]) {
    assert.deepEqual(await send(feedback, reply(200, body)), { ok: false, reason: 'server' });
  }
  assert.deepEqual(await send(feedback, { fetchImpl: async () => new Response('<html>', { status: 200 }) }),
    { ok: false, reason: 'server' });
  assert.deepEqual(await send(feedback, { fetchImpl: async () => { throw new Error('Offline'); } }),
    { ok: false, reason: 'network' });
});
