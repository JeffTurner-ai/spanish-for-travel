import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../lib/store.mjs';
import { createToken } from '../lib/auth.mjs';
import { createApp } from '../server.mjs';
import { followUp } from '../lib/coaching.mjs';
import { recordClip, sampleLesson } from '../public/voice-controls.js';

const clip = 'data:audio/mp4;base64,YXVkaW8=';
const tip = { clarity: 'practice', feedback: 'Stress the middle syllable.', phrase: 'Quisiera', focus: 'stress' };
const transcript = { summary: 'Ordered water.', strengths: [], practice: [], evidence: 'Transcript only.', next: 'Practice ordering.' };

async function setup(t, failAudio = false) {
  const calls = [];
  const env = { APP_PASSWORD: 'test-password-only', COOKIE_SECRET: 'test-cookie-secret-32-characters-long', OPENAI_API_KEY: 'fake' };
  const app = await createApp({ env, store: new Store(':memory:'), fetch: async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const audio = body.model === 'gpt-6.3-astra';
    if (audio && failAudio) return new Response(null, { status: 403 });
    return Response.json({ output: [{ content: [{ type: 'output_text', text: JSON.stringify(audio ? tip : transcript) }] }] });
  } });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { app.server.closeAllConnections(); await app.close(); });
  const post = (path, value, signed = true) => fetch('http://127.0.0.1:' + app.server.address().port + path, {
    method: 'POST', headers: { Origin: 'http://localhost:3000', Cookie: signed ? 'sft=' + createToken(env.COOKIE_SECRET) : '' },
    body: JSON.stringify(value)
  });
  return { post, calls, store: app.store };
}

test('phrase checks are private, bounded and ephemeral', async t => {
  const { post, calls, store } = await setup(t);
  const path = '/api/phrase-check', input = { target: 'Quisiera', clip };
  assert.equal((await post(path, input, false)).status, 401);
  assert.equal((await post(path, { ...input, clip: 'https://example.org' })).status, 400);
  assert.deepEqual(await (await post(path, input)).json(), tip);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].store, false);
  assert.match(calls[0].instructions, /Castilian Spanish from central Spain/);
  assert.deepEqual(calls[0].input[0].content[1], { type: 'input_audio', audio_url: clip });
  assert.deepEqual(store.list(), []);
  for (let i = 0; i < 7; i++) assert.equal((await post(path, input)).status, 200);
  assert.equal((await post(path, input)).status, 429);
});

for (const fail of [false, true]) test('sample review keeps transcript and excludes clips, audio failure = ' + fail, async t => {
  const { post, calls, store } = await setup(t, fail);
  const row = store.reserve('restaurant', 'learn', 10, 12);
  const path = '/api/sessions/' + row.id + '/end';
  const input = { turns: [{ role: 'user', text: 'Agua' }], clips: [clip, clip, clip, clip] };
  const { review } = await (await post(path, input)).json();
  assert.equal(review.summary, transcript.summary);
  assert.deepEqual(review.coaching, fail ? null : tip);
  assert.equal(review.samples, 3);
  assert.equal(JSON.stringify(store.list()).includes(clip), false);
  assert.deepEqual((await (await post(path, input)).json()).review, review);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].input[0].content.length, 4);
  assert.match(calls[0].instructions, /distinción/);
  assert.equal(JSON.stringify(calls[1]).includes(clip), false);
});

test('repeated focus adapts practice while a later clear sample stops the drill', () => {
  const entry = { review: { coaching: tip } };
  assert.match(followUp([entry, entry]), /recurred/);
  assert.equal(followUp([{ review: { coaching: { clarity: 'clear' } } }, entry]), '');
});

test('sampling shares the muted track, finalizes early and cancels future recordings', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stream = { enabled: false };
  let opened = 0;
  globalThis.MediaRecorder = class {
    static isTypeSupported(t) { return t === 'audio/mp4'; }
    constructor(input) { assert.equal(input, stream); }
    start() { this.state = 'recording'; opened++; }
    stop() { this.state = 'inactive'; this.ondataavailable({ data: 'audio' }); this.onstop(); }
  };
  globalThis.FileReader = class { readAsDataURL() { this.result = clip; this.onload(); } };
  t.after(() => { delete globalThis.MediaRecorder; delete globalThis.FileReader; });
  const end = sampleLesson(stream, 10);
  t.mock.timers.tick(1);
  assert.deepEqual(await end(), [clip]);
  t.mock.timers.tick(600000);
  assert.equal(opened, 1);
  assert.equal(stream.enabled, false);
  const short = recordClip(stream, 12, 1);
  t.mock.timers.tick(12000);
  assert.equal(await short.done, null);
});
