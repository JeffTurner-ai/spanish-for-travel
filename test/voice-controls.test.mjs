import test from 'node:test';
import assert from 'node:assert/strict';
import { createTapControls } from '../public/voice-controls.js';

function fixture() {
  let time = 1000;
  const events = [], mic = [], changes = [];
  const controls = createTapControls({ send: e => events.push(e.type), setMicrophone: enabled => mic.push(enabled), interrupt: () => events.push('interrupt'), changed: (...args) => changes.push(args), now: () => time });
  return { controls, events, mic, changes, advance: ms => time += ms };
}
test('tap mode starts muted and submits audio only after an explicit finished turn', () => {
  const { controls, events, mic, advance } = fixture();
  assert.deepEqual(mic, [false]);
  assert.deepEqual(events, []);
  controls.toggle();
  assert.equal(controls.listening, true);
  assert.deepEqual(events, ['interrupt', 'input_audio_buffer.clear']);
  assert.equal(mic.at(-1), true);
  advance(1200); controls.toggle();
  assert.equal(controls.listening, false);
  assert.equal(mic.at(-1), false);
  assert.deepEqual(events.slice(-2), ['input_audio_buffer.commit', 'response.create']);
});
test('accidental double taps do not submit an empty answer or request an AI reply', () => {
  const { controls, events, mic, changes, advance } = fixture();
  controls.toggle(); advance(100); controls.toggle();
  assert.equal(mic.at(-1), false);
  assert.equal(events.includes('input_audio_buffer.commit'), false);
  assert.equal(events.includes('response.create'), false);
  assert.match(changes.at(-1)[1], /say your answer/);
});
test('help and cleanup discard an unfinished answer and close the microphone', () => {
  const { controls, events, mic, advance } = fixture();
  controls.toggle(); advance(1000); controls.discard();
  assert.equal(controls.listening, false);
  assert.equal(mic.at(-1), false);
  assert.equal(events.includes('response.create'), false);
  assert.equal(events.at(-1), 'input_audio_buffer.clear');
  controls.close(); const count = events.length; controls.toggle();
  assert.equal(events.length, count);
  assert.equal(mic.at(-1), false);
});
test('a fresh answer clears the buffer rather than reusing earlier room noise', () => {
  const { controls, events, advance } = fixture();
  controls.toggle(); advance(1000); controls.toggle();
  controls.toggle();
  assert.deepEqual(events.slice(-2), ['interrupt', 'input_audio_buffer.clear']);
});
