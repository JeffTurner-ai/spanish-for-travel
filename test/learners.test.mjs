import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';
import { createToken } from '../lib/auth.mjs';
import { Store } from '../lib/store.mjs';
import { accents } from '../lib/pronunciation.mjs';
import { lessonInstructions, scenarios } from '../lib/scenarios.mjs';

async function setup(t) {
  const calls = [];
  const origin = 'http://localhost:3000';
  const secret = 'test-cookie-secret-32-characters-long';
  const owner = 'sft=' + createToken(secret);
  const store = new Store(':memory:');
  const app = await createApp({ store, env: { APP_PASSWORD: 'test-password-only', COOKIE_SECRET: secret, OPENAI_API_KEY: 'test' },
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith('/hangup')) return new Response(null);
      if (url.endsWith('/speech')) return new Response('test mp3');
      return new Response('v=0', { headers: { location: '/v1/realtime/calls/test' } });
    } });
  await new Promise(resolve => app.server.listen(0,'127.0.0.1',resolve));
  t.after(async () => { app.server.closeAllConnections(); await app.close(); });
  const request = (path, cookie = owner, input) => fetch('http://127.0.0.1:' + app.server.address().port + '/api/' + path, {
    headers: { Origin: origin, Cookie: cookie, 'Content-Type':'application/json' },
    method: input === undefined ? 'GET' : 'POST', body: JSON.stringify(input)
  });
  const invite = async input => {
    const result = await (await request('invites',owner,input)).json();
    return result.link.split('#join=')[1];
  };
  const join = async code => {
    const response = await request('join','',{code});
    assert.equal(response.status,200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  return { request, invite, join, store, calls, owner };
}

test('invite rotation, expiry, one-time use, device logout and revocation', async t => {
  const { request, invite, join, store } = await setup(t);
  const old = await invite({name:'Ana'});
  const [{id}] = (await (await request('bootstrap')).json()).people;
  const code = await invite({id});
  assert.equal((await request('join','',{code:old})).status,410);
  const cookie = await join(code);
  assert.equal((await request('join','',{code})).status,410);
  assert.equal((await request('invites',cookie,{name:'B'})).status,403);
  assert.equal((await request('bootstrap',cookie)).status,200);
  await request('logout',cookie,{});
  assert.equal((await request('bootstrap',cookie)).status,401);
  const another = await join(await invite({id}));
  const expired = await invite({id});
  store.db.prepare('UPDATE learners SET expires=1 WHERE id=?').run(id);
  assert.equal((await request('join','',{code:expired})).status,410);
  await request('invites',undefined,{id,action:'disable'});
  assert.equal((await request('bootstrap',another)).status,401);
  await request('invites',undefined,{id,action:'enable'});
  assert.equal((await request('bootstrap',another)).status,401);
  assert.equal((await request('bootstrap',await join(await invite({id})))).status,200);
});

test('history, export, adaptive tutor, active sessions and preferences are learner-scoped', async t => {
  const {request,invite,join,store,calls} = await setup(t);
  const mine = store.reserve('hotel','learn',10,12);
  store.finish(mine.id);
  store.saveReview(mine.id,{summary:'OWNER_PRIVATE'},'');
  const active = store.reserve('hotel','learn',10,12);
  const a = await join(await invite({name:'Ana'}));
  const b = await join(await invite({name:'Bob'}));
  const data = await (await request('bootstrap',a)).json();
  assert.deepEqual(data.sessions,[]);
  assert.equal(data.people,undefined);
  assert.equal((await request('preferences',a,{accent:'invalid'})).status,400);
  const prefs = {accent:'mx',listening:'ar',vocabulary:'co'};
  await request('preferences',a,prefs);
  const offer = {scenario:'hotel',mode:'conversation',minutes:10,sdp:'v=0'};
  const {id} = await (await request('voice/start',a,offer)).json();
  const prompt = JSON.parse(calls[0].options.body.get('session')).instructions;
  assert.match(prompt,/Mexico City/);
  assert.match(prompt,/Buenos Aires/);
  assert.match(prompt,/Bogotá/);
  assert.doesNotMatch(prompt,/OWNER_PRIVATE/);
  assert.equal((await request('sessions/'+id+'/end',b,{})).status,404);
  assert.equal((await request('sessions/'+mine.id+'/end',a,{})).status,404);
  await request('sessions/'+id+'/end',a,{});
  assert.deepEqual((await (await request('export',b)).json()).sessions,[]);
  const again = await join(await invite({id:data.profile.id}));
  const saved = await (await request('bootstrap',again)).json();
  assert.deepEqual(saved.profile.prefs,prefs);
  assert.equal(saved.sessions[0].id,id);
  assert.equal(saved.sessions[0].accent,'mx');
  assert.equal((await (await request('bootstrap')).json()).sessions.length,2);
  await request('logout',a,{});
  assert.equal(store.get(active.id).status,'connecting');
});

test('six sample voices share a script, cache each region and use the selected tutor target', async t => {
  const { request, calls } = await setup(t);
  assert.equal(accents.length,6);
  for (const a of accents) {
    for (let i=0;i<2;i++) assert.equal((await request('sample',undefined,{accent:a.id})).status,200);
    const payload = JSON.parse(calls.at(-1).options.body);
    assert.equal(payload.input,JSON.parse(calls[0].options.body).input);
    assert.ok(payload.instructions.includes(a.instruction));
    for (const s of scenarios) assert.ok(lessonInstructions(s,{accent:a.id}).includes(a.instruction));
  }
  assert.equal(calls.length,6);
});

test('90-day guest sign-in expires without losing saved lessons or preferences', async t => {
  const {request,invite,join,store} = await setup(t);
  const guest = await join(await invite({name:'Returning guest'}));
  const {profile} = await (await request('bootstrap',guest)).json();
  await request('preferences',guest,{accent:'pr'});
  const lesson = store.reserve('hotel','learn',10,12,Date.now(),'general',profile.id);
  store.finish(lesson.id);
  const {expires} = store.db.prepare('SELECT expires FROM devices WHERE learner=?').get(profile.id);
  assert.ok(Math.abs(expires - Date.now() - 90*86400000) < 10000);
  store.db.prepare('UPDATE devices SET expires=? WHERE learner=?').run(Date.now()-1,profile.id);
  assert.equal((await request('bootstrap',guest)).status,401);
  const newDevice = await join(await invite({id:profile.id}));
  const restored = await (await request('bootstrap',newDevice)).json();
  assert.equal(restored.profile.prefs.accent,'pr');
  assert.equal(restored.sessions[0].id,lesson.id);
});

test('guest activity renews only that browser for 90 days and never revives an expired device', async t => {
  const {request,invite,join} = await setup(t);
  const day = 86400000, start = Date.now();
  t.mock.timers.enable({apis: ['Date'], now: start});
  const first = await join(await invite({name:'Frequent learner'}));
  const [{id}] = (await (await request('bootstrap')).json()).people;
  const second = await join(await invite({id}));
  t.mock.timers.setTime(start + 89 * day);
  const visit = await request('auth', first);
  const cookie = visit.headers.get('set-cookie');
  assert.equal(cookie.split(';')[0], first);
  assert.match(cookie, /Max-Age=7776000/);
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  t.mock.timers.setTime(start + 91 * day);
  assert.equal((await request('bootstrap', second)).status, 401);
  const practice = await request('preferences', first, {accent:'cl'});
  assert.equal(practice.status, 200);
  assert.match(practice.headers.get('set-cookie'), /Max-Age=7776000/);
  t.mock.timers.setTime(start + 181 * day);
  const expired = await request('auth', first);
  assert.equal((await expired.json()).authenticated, false);
  assert.equal(expired.headers.get('set-cookie'), null);
  assert.equal((await request('bootstrap', first)).status, 401);
});
