import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../lib/store.mjs';
import { createToken, validToken } from '../lib/auth.mjs';
import { createApp } from '../server.mjs';
import { lessonInstructions, scenarios } from '../lib/scenarios.mjs';

const secret = 'test-cookie-secret-32-characters-long';
test('signed login sessions reject tampering and expiration', () => {
  const token = createToken(secret, 1000);
  assert.equal(validToken(token, secret, 2000), true);
  assert.equal(validToken(`${token}x`, secret, 2000), false);
  assert.equal(validToken(token, 'different secret', 2000), false);
  assert.equal(validToken(token, secret, 8 * 86400_000), false);
});
test('persistent reservations enforce concurrency and daily limits without charging failed starts', () => {
  const store = new Store(':memory:');
  const now = Date.parse('2026-12-10T12:00:00Z');
  const first = store.reserve('restaurant', 'learn', 15, 1, now);
  assert.throws(() => store.reserve('hotel', 'learn', 15, 1, now), /already open/);
  store.fail(first.id);
  const retry = store.reserve('restaurant', 'learn', 15, 1, now);
  store.finish(retry.id);
  assert.throws(() => store.reserve('hotel', 'learn', 15, 1, now), /daily session limit/);
  assert.equal(store.reserve('hotel', 'learn', 20, 1, now + 86400_000).expires, now + 86400_000 + 20 * 60_000);
  store.close();
});
test('all scenarios include the shared spoken method and situation-specific content', () => {
  for (const scenario of scenarios) {
    const prompt = lessonInstructions(scenario);
    assert.match(prompt, /No writing, spelling instruction/);
    assert.match(prompt, /Spanish FIRST/);
    assert.match(prompt, /at least 12/);
    assert.ok(prompt.includes(scenario.goal));
  }
});

async function fixture(t, options = {}) {
  const calls = [];
  const env = { APP_PASSWORD: 'test-password-only', COOKIE_SECRET: secret, APP_ORIGIN: 'http://localhost:3000', OPENAI_API_KEY: options.noKey ? '' : 'test-only-not-a-real-key' };
  const app = await createApp({ env, store: new Store(':memory:'), fetch: async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/hangup')) return new Response(null, { status: 200 });
    if (url.endsWith('/responses')) {
      if (options.reviewFails) return new Response('{}', { status: 500 });
      return Response.json({ output: [{ content: [{ type: 'output_text', text: JSON.stringify({ summary: 'You practiced ordering water.', strengths: ['Used a request for repetition.'], practice: ['Recall the bill phrase without a hint.'], next: 'Try the drink question again.', evidence: 'Transcript only; pronunciation was not assessed.' }) }] }] });
    }
    if (options.providerError) return Response.json({ error: options.providerError }, { status: 429 });
    if (options.voiceFails) return new Response('{}', { status: 403 });
    return new Response('v=0\r\nmock-answer', { status: 201, headers: { location: '/v1/realtime/calls/rtc_mock' } });
  } });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const request = (path, value, cookie = '', origin = env.APP_ORIGIN) => fetch(base + path, { method: value === undefined ? 'GET' : 'POST', headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' }, body: value === undefined ? undefined : JSON.stringify(value) });
  const login = await request('/api/login', { password: env.APP_PASSWORD });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  t.after(async () => { app.server.closeAllConnections(); await app.close(); });
  return { app, request, cookie, calls };
}
const offer = { scenario: 'restaurant', mode: 'learn', minutes: 15, sdp: 'v=0\r\nmock-offer' };

test('private APIs reject unsigned requests and cross-site writes; secrets never reach bootstrap', async t => {
  const { request, cookie } = await fixture(t);
  assert.equal((await request('/api/bootstrap')).status, 401);
  assert.equal((await request('/api/voice/start', offer, cookie, 'https://unrelated.example')).status, 403);
  const response = await request('/api/bootstrap', undefined, cookie);
  const body = await response.json();
  assert.equal(body.scenarios.length, 4);
  assert.equal(JSON.stringify(body).includes('test-only-not-a-real-key'), false);
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});
test('voice setup stays server-controlled; review is saved once and reloaded', async t => {
  const { request, cookie, calls } = await fixture(t);
  const started = await request('/api/voice/start', offer, cookie);
  assert.equal(started.status, 201);
  const connection = await started.json();
  const config = JSON.parse(calls[0].init.body.get('session'));
  assert.match(config.instructions, /patient waiter/);
  assert.equal(config.audio.input.noise_reduction.type, 'near_field');
  assert.equal(config.audio.input.turn_detection.type, 'semantic_vad');
  assert.equal((await request('/api/voice/start', offer, cookie)).status, 409);
  const ended = await request(`/api/sessions/${connection.id}/end`, { turns: [{ role: 'user', text: 'Agua con gas, por favor.' }] }, cookie);
  assert.equal(ended.status, 200);
  assert.equal((await ended.json()).review.source, 'ai-estimate');
  assert.ok(calls.some(c => c.url.endsWith('/rtc_mock/hangup')));
  await request(`/api/sessions/${connection.id}/end`, { turns: [] }, cookie);
  assert.equal(calls.filter(c => c.url.endsWith('/responses')).length, 1);
  const bootstrap = await (await request('/api/bootstrap', undefined, cookie)).json();
  assert.equal(bootstrap.sessions[0].review.summary, 'You practiced ordering water.');
  assert.equal(JSON.stringify(bootstrap).includes('Agua con gas, por favor.'), true); // Static lesson phrase, not persisted transcript.
  assert.equal('turns' in bootstrap.sessions[0], false);
});
test('review failures preserve a factual record without invented assessment', async t => {
  const { request, cookie } = await fixture(t, { reviewFails: true });
  const { id } = await (await request('/api/voice/start', offer, cookie)).json();
  const { review } = await (await request(`/api/sessions/${id}/end`, { turns: [{ role: 'user', text: 'Hola.' }] }, cookie)).json();
  assert.equal(review.source, 'session-record');
  assert.deepEqual(review.strengths, []);
});
test('missing configuration and provider rejection fail safely', async t => {
  const missing = await fixture(t, { noKey: true });
  assert.equal((await missing.request('/api/voice/start', offer, missing.cookie)).status, 503);
  const denied = await fixture(t, { voiceFails: true });
  assert.equal((await denied.request('/api/voice/start', offer, denied.cookie)).status, 503);
  assert.equal(denied.app.store.active().length, 0);
});
test('quota errors explain billing without exposing provider messages or consuming a session', async t => {
  const { request, cookie, app } = await fixture(t, { providerError: { code: 'credit_balance_exhausted', type: 'insufficient_quota', message: 'secret-fragment-must-never-appear' } });
  const response = await request('/api/voice/start', offer, cookie);
  assert.equal(response.status, 503);
  const result = await response.json();
  assert.match(result.error, /no credits remaining/);
  assert.equal(JSON.stringify(result).includes('secret-fragment'), false);
  assert.equal(app.store.active().length, 0);
});
test('temporary request limits are distinguished from exhausted credits', async t => {
  const { request, cookie } = await fixture(t, { providerError: { code: 'rate_limit_exceeded', type: 'rate_limit_error' } });
  const response = await request('/api/voice/start', offer, cookie);
  assert.equal(response.status, 429);
  assert.match((await response.json()).error, /Wait a minute/);
});
test('tap-to-speak disables automatic turns while invalid modes are rejected', async t => {
  const { request, cookie, calls } = await fixture(t);
  assert.equal((await request('/api/voice/start', { ...offer, inputMode: 'unknown' }, cookie)).status, 400);
  const response = await request('/api/voice/start', { ...offer, inputMode: 'tap' }, cookie);
  assert.equal(response.status, 201);
  const config = JSON.parse(calls[0].init.body.get('session'));
  assert.equal(config.audio.input.turn_detection, null);
  assert.equal(config.audio.input.noise_reduction.type, 'near_field');
});
test('restaurant focus and group size are validated, supplied to voice and saved for later context', async t => {
  const { request, cookie, calls, app } = await fixture(t);
  assert.equal((await request('/api/voice/start', { ...offer, stage: 'not-a-stage' }, cookie)).status, 400);
  assert.equal((await request('/api/voice/start', { ...offer, partySize: 0 }, cookie)).status, 400);
  assert.equal((await request('/api/voice/start', { ...offer, partySize: 7 }, cookie)).status, 400);
  assert.equal(calls.length, 0);
  const response = await request('/api/voice/start', { ...offer, stage: 'arrival', partySize: 4 }, cookie);
  assert.equal(response.status, 201);
  const { id } = await response.json();
  const config = JSON.parse(calls[0].init.body.get('session'));
  assert.match(config.instructions, /Practice focus: Arriving & asking for a table/);
  assert.match(config.instructions, /party of 4/);
  assert.equal(app.store.get(id).stage, 'arrival');
});
test('Argentina catch-up can start as a focused work conversation', async t => {
  const { request, cookie, calls } = await fixture(t);
  const response = await request('/api/voice/start', { ...offer, scenario: 'catching-up', stage: 'work' }, cookie);
  assert.equal(response.status, 201);
  const config = JSON.parse(calls[0].init.body.get('session'));
  assert.match(config.instructions, /Practice focus: How work has been going/);
  assert.match(config.instructions, /Argentina catch-up context/);
});
test('repeated failed login attempts are throttled', async t => {
  const { request } = await fixture(t);
  for (let n = 0; n < 8; n++) assert.equal((await request('/api/login', { password: 'wrong' })).status, 401);
  assert.equal((await request('/api/login', { password: 'wrong' })).status, 429);
});
