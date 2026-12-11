import test from 'node:test';
import assert from 'node:assert/strict';
import { createLearningTurns, createTapControls, selectOpeningPair } from '../public/voice-controls.js';
import { scenarios, lessonInstructions } from '../lib/scenarios.mjs';
import { Store } from '../lib/store.mjs';
import { createApp } from '../server.mjs';

const restaurant = scenarios.find(s => s.id === 'restaurant');
test('the opening teaches the question and positive reply, then waits before teaching the negative', () => {
  const sent = [];
  const pair = selectOpeningPair(restaurant, 'full', 1);
  const turns = createLearningTurns({ pair, send: event => sent.push(event) });
  turns.setInstructions('CONTEXT: restaurant arrival for one person.');
  turns.begin();
  assert.equal(sent.length, 1);
  const first = sent[0].response.instructions;
  assert.match(first, /CONTEXT: restaurant arrival/);
  assert.ok(first.includes('Do you have a reservation?'));
  assert.ok(first.includes('Sí, tengo una reserva.'));
  assert.ok(first.includes('Yes, I have a reservation.'));
  assert.equal(first.includes('No, no tengo reserva.'), false);
  turns.playbackFinished();
  turns.playbackFinished(); // Playback or silence must not advance the lesson.
  assert.equal(sent.length, 1);
  assert.equal(turns.phase, 0);
  turns.learnerSpoke('Sí, tengo una reserva.');
  assert.equal(sent.length, 2);
  assert.equal(turns.phase, 1);
  assert.ok(sent[1].response.instructions.includes('No, no tengo reserva.'));
  assert.ok(sent[1].response.instructions.includes('No, I don’t have a reservation.'));
});
test('duplicate events, blank audio and echo during tutor playback cannot advance teaching', () => {
  const sent = [];
  const turns = createLearningTurns({ pair: selectOpeningPair(restaurant, 'arrival', 2), send: e => sent.push(e) });
  turns.begin();
  assert.equal(turns.learnerSpoke('Echo from the tutor'), false);
  turns.playbackFinished();
  assert.equal(turns.learnerSpoke('[inaudible]'), false);
  assert.equal(turns.learnerSpoke('...'), false);
  assert.equal(sent.length, 1);
  turns.learnerSpoke('Sí, tenemos una reserva.');
  assert.equal(turns.learnerSpoke('duplicate transcription'), false);
  assert.equal(sent.length, 2);
  turns.playbackFinished();
  turns.learnerSpoke('another answer', 'one-real-utterance');
  const count = sent.length;
  turns.playbackFinished();
  assert.equal(turns.learnerSpoke('another answer', 'one-real-utterance'), false);
  assert.equal(sent.length, count);
});
test('help stays on the same expression; each recall request follows a separate learner turn', () => {
  const sent = [];
  const pair = selectOpeningPair(restaurant, 'drinks', 2);
  const turns = createLearningTurns({ pair, send: e => sent.push(e) });
  turns.begin(); turns.playbackFinished(); turns.learnerSpoke('Please explain that again.');
  assert.equal(turns.phase, 0);
  assert.match(sent.at(-1).response.instructions, /SAME exercise/);
  turns.playbackFinished(); turns.learnerSpoke('Sí, con hielo, por favor.');
  turns.playbackFinished(); turns.learnerSpoke('No, sin hielo, por favor.');
  assert.equal(turns.phase, 2);
  assert.match(sent.at(-1).response.instructions, /Do not give the Spanish answer/);
  turns.playbackFinished(); turns.learnerSpoke('Sí, con hielo, por favor.');
  assert.equal(turns.phase, 3);
  assert.ok(sent.at(-1).response.instructions.includes('No, without ice, please.'));
  turns.close(); turns.playbackFinished();
  assert.equal(turns.learnerSpoke('No, sin hielo.'), false);
});
test('manual Learn turns commit audio without requesting an automatic response', () => {
  const sent = []; let now = 1000;
  const tap = createTapControls({ send: e => sent.push(e.type), setMicrophone() {}, interrupt() {}, changed() {}, now: () => now, respond() {} });
  tap.toggle(); now += 1000; tap.toggle();
  assert.ok(sent.includes('input_audio_buffer.commit'));
  assert.equal(sent.includes('response.create'), false);
});
test('every scenario focus has translated question and contrasting replies', () => {
  for (const scenario of scenarios) {
    const focuses = scenario.stages?.map(s => s.id) || ['general'];
    for (const focus of focuses) {
      const pair = selectOpeningPair(scenario, focus);
      assert.ok(pair, `${scenario.id}/${focus}`);
      for (const field of ['question', 'positive', 'negative']) assert.equal(pair[field].length, 2);
      assert.notEqual(pair.positive[0], pair.negative[0]);
      const instructions = lessonInstructions(scenario, { mode: 'learn', stage: focus });
      assert.match(instructions, /instructor first/);
      assert.match(instructions, /BOTH context-appropriate replies/);
    }
  }
});
test('Learn mode disables automatic responses; conversation mode keeps natural turn-taking', async t => {
  const configs = [];
  const env = { APP_PASSWORD: 'learning-test-password', COOKIE_SECRET: 'learning-test-cookie-secret-long-enough', APP_ORIGIN: 'http://localhost:3000', OPENAI_API_KEY: 'not-a-real-key' };
  const app = await createApp({ env, store: new Store(':memory:'), fetch: async (url, init) => {
    if (url.endsWith('/hangup')) return new Response(null);
    configs.push(JSON.parse(init.body.get('session')));
    return new Response('v=0\r\nmock', { status: 201, headers: { location: '/v1/realtime/calls/rtc_learning' } });
  } });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { app.server.closeAllConnections(); await app.close(); });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  let cookie = '';
  const post = async (path, body) => fetch(base + path, { method: 'POST', headers: { Origin: env.APP_ORIGIN, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const login = await post('/api/login', { password: env.APP_PASSWORD }); cookie = login.headers.get('set-cookie').split(';')[0];
  for (const mode of ['learn', 'conversation']) {
    const response = await post('/api/voice/start', { scenario: 'restaurant', mode, minutes: 15, sdp: 'v=0\r\nmock-offer' });
    assert.equal(response.status, 201);
    const connection = await response.json();
    assert.equal(configs.at(-1).audio.input.turn_detection.create_response, mode !== 'learn');
    assert.equal(configs.at(-1).audio.input.turn_detection.interrupt_response, mode !== 'learn');
    assert.equal(typeof connection.instructions === 'string', mode === 'learn');
    app.store.finish(connection.id);
  }
});
