import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarios, lessonInstructions } from '../lib/scenarios.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../lib/store.mjs';

const restaurant = scenarios.find(s => s.id === 'restaurant');
const catchup = scenarios.find(s => s.id === 'catching-up');

test('restaurant covers arrival through payment, including menu explanation and extra bread', () => {
  assert.deepEqual(restaurant.stages.map(s => s.id), ['arrival', 'seating', 'drinks', 'menu', 'food', 'during-meal', 'bill', 'payment']);
  assert.ok(restaurant.phrases.some(([phrase]) => phrase.includes('Más pan')));
  assert.ok(restaurant.phrases.some(([phrase]) => phrase.includes('¿Qué es esto?')));
  assert.ok(restaurant.phrases.some(([phrase]) => phrase.includes('pagar con tarjeta')));
  const prompt = lessonInstructions(restaurant, { partySize: 4 });
  assert.match(prompt, /hostess greeting the learner at the entrance/);
  assert.match(prompt, /party of 4/);
  assert.match(prompt, /using cuatro/);
  assert.match(prompt, /a few phrases at each stage/);
});
test('a focused restaurant lesson excludes the full curriculum from its content', () => {
  const prompt = lessonInstructions(restaurant, { stage: 'menu', partySize: 1 });
  assert.match(prompt, /Practice focus: Understanding the menu/);
  assert.match(prompt, /Stay in the selected stage/);
  assert.doesNotMatch(prompt, /Full scenario: follow these stages/);
  assert.doesNotMatch(prompt, /Being seated & saying thank you/);
  assert.match(prompt, /do not pretend to see a real menu or a gesture/);
  assert.match(prompt, /party of 1/);
});
test('catch-up teaches asking and answering without inventing real colleague details', () => {
  assert.deepEqual(catchup.stages.map(s => s.id), ['greetings', 'family', 'work', 'your-news', 'weekend-goodbye']);
  const prompt = lessonInstructions(catchup, { stage: 'family' });
  assert.match(prompt, /Teach both asking AND answering/);
  assert.match(prompt, /Do not assume actual family composition/);
  assert.match(prompt, /English support stays available/);
  assert.match(prompt, /Practice focus: Asking about family/);
  assert.doesNotMatch(prompt, /Practice focus: How work has been going/);
});
test('existing stored reviews survive the stage migration and are not labeled as full visits', () => {
  const directory = mkdtempSync(join(tmpdir(), 'spanish-stage-test-'));
  const path = join(directory, 'old.sqlite');
  try {
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, scenario TEXT NOT NULL, mode TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER, expires INTEGER NOT NULL, status TEXT NOT NULL, provider TEXT, review TEXT, reflection TEXT);
      INSERT INTO sessions VALUES ('old','restaurant','learn',1000,2000,3000,'ended',NULL,'{"summary":"Earlier drink practice"}',NULL);`);
    old.close();
    const store = new Store(path);
    assert.equal(store.get('old').stage, 'general');
    assert.equal(store.list()[0].review.summary, 'Earlier drink practice');
    store.close();
    const reopened = new Store(path);
    assert.equal(reopened.list().length, 1);
    reopened.close();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('all tutor modes and stages use central Spanish pronunciation regardless of setting', () => {
  for (const scenario of scenarios) {
    for (const mode of ['learn', 'conversation']) {
      for (const stage of ['full', ...(scenario.stages || []).map(s => s.id)]) {
        const prompt = lessonInstructions(scenario, { mode, stage });
        assert.match(prompt, /Castilian Spanish from central Spain/);
        assert.match(prompt, /distinción/);
        assert.doesNotMatch(prompt, /Argentine (Spanish|speech|accent)/i);
      }
    }
  }
});
