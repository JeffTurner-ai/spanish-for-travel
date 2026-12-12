import { recordingType, recordClip, sampleLesson, createTapControls, createLearningTurns, selectOpeningPair } from './voice-controls.js';
const $ = id => document.getElementById(id);
let data, selected, pc, channel, microphone, sessionId, startedAt, tick, stopTimer, wakeLock, pendingStart;
let turns = [], transcriptItems = new Map(), muted = false, stopping = false, starting = false;
let noticeTimer;
let tapControls, inputMode = 'handsfree', responseInProgress = false, audioPlaying = false;
let learningTurns, fillRegions;
function lessonPrefs() {
  return { accent: $('lesson-accent').value, listening: $('lesson-listening').value, vocabulary: $('lesson-vocabulary').value };
}
function updateAccent() {
  const accent = data.accents.find(a => a.id === lessonPrefs().accent);
  $('lesson-language').textContent = 'Pronunciation · ' + accent.name + ' · ' + accent.region;
  if (selected && !$('lesson-view').hidden) updateFocus();
}
function resetLesson() {
  fillRegions($, data, 'lesson');
  updateAccent();
  $('overrides').open = false;
}
$('lesson-accent').onchange = updateAccent;

function updateMicrophone() {
  // Keep hands-free capture live. Automatic tutor replies/interruptions remain disabled in Learn.
  // Tying track.enabled to a playback event can strand the microphone closed.
  const enabled = tapControls ? tapControls.listening : !muted;
  microphone?.getAudioTracks().forEach(track => track.enabled = enabled);
}

function sendEvent(event) {
  if (channel?.readyState !== 'open') return;
  if (event.type === 'response.create') responseInProgress = true;
  channel.send(JSON.stringify(event));
}
function interruptTutor() {
  if (responseInProgress) sendEvent({ type: 'response.cancel' });
  if (audioPlaying) sendEvent({ type: 'output_audio_buffer.clear' });
}
function readyStatus() {
  if (tapControls?.listening) return 'Listening · tap when you’re finished';
  if (audioPlaying || responseInProgress) return 'Your tutor is speaking…';
  if (inputMode === 'tap') return 'Your turn · tap to speak';
  return muted ? 'Microphone muted' : 'Your turn · take your time';
}

function notice(message) { $('notice').textContent = message; $('notice').hidden = false; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => $('notice').hidden = true, 8000); }
async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { 'Content-Type': 'application/json', ...(data?.profile ? { 'X-Learner': data.profile.id } : {}), ...options.headers } });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/login') location.reload();
    throw new Error(result.error || 'Something went wrong. Please try again.');
  }
  return result;
}
const post = (path, value = {}, options = {}) => api(path, { method: 'POST', body: JSON.stringify(value), ...options });
function text(tag, value, className) { const el = document.createElement(tag); el.textContent = value; if (className) el.className = className; return el; }
function view(name) {
  for (const key of ['home', 'lesson', 'review']) $(`${key}-view`).hidden = key !== name;
  window.scrollTo({ top: 0, behavior: 'instant' });
}
let finishSamples, attempt;
function checkButton(phrase, label, savedAccent) {
  const button = text('button', label, 'check-link');
  button.setAttribute('aria-label', label + ' ' + phrase);
  button.onclick = () => {
    if (sessionId || starting) return;
    const accent = savedAccent || lessonPrefs().accent;
    $('target').dataset.accent = accent;
    $('target').lang = data.accents.find(a => a.id === accent).lang;
    $('target').textContent = phrase;
    $('cue').textContent = '';
    $('record').disabled = false;
    $('record').textContent = 'Record phrase';
    $('coach').showModal();
  };
  return button;
}
function releaseMic(run) {
  run.stream?.getTracks().forEach(track => track.stop());
}
function cancelCheck() {
  const run = attempt;
  attempt = null;
  if (!run) return;
  run.controller.abort();
  run.clip?.stop();
  releaseMic(run);
}
$('close-coach').onclick = () => $('coach').close();
$('coach').onclose = cancelCheck;
$('record').onclick = async () => {
  const button = $('record'), cue = $('cue');
  button.disabled = true;
  if (attempt) { attempt.clip?.stop(); return; }
  const run = attempt = { controller: new AbortController() };
  try {
    cue.textContent = 'Opening microphone…';
    run.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (attempt !== run) return;
    run.clip = recordClip(run.stream, 12, 430000);
    cue.textContent = 'Listening…';
    button.textContent = 'Finish';
    button.disabled = false;
    const clip = await run.clip.done;
    releaseMic(run);
    if (attempt !== run) return;
    if (!clip) throw Error('No recording came through. Please try again.');
    button.disabled = true;
    button.textContent = 'Checking…';
    cue.textContent = 'Listening for clarity…';
    const result = await post('/api/phrase-check', { target: $('target').textContent, clip, accent: $('target').dataset.accent }, { signal: run.controller.signal });
    if (attempt === run) cue.textContent = result.feedback;
  } catch (error) {
    if (attempt === run) cue.textContent = error.name === 'NotAllowedError' ? 'Allow microphone access to try this phrase.' : error.message;
  } finally {
    releaseMic(run);
    if (attempt === run) {
      attempt = null;
      button.disabled = false;
      button.textContent = 'Try again';
    }
  }
};
function takeSamples() {
  const finish = finishSamples;
  finishSamples = null;
  $('sampling').hidden = true;
  return finish?.();
}
$('discard').onclick = () => { takeSamples(); notice('Samples discarded. Your review will use the transcript.'); };
function phrases(container, entries) {
  container.replaceChildren(...entries.map(([spanish, english]) => { const row = text('div', '', 'phrase-row'); row.append(text('strong', spanish), text('span', english));
    row.firstElementChild.lang = data.accents.find(a => a.id === (container === $('recovery-list') ? data.profile.prefs.accent : lessonPrefs().accent)).lang;
    if (container !== $('recovery-list') && data.voiceReady && recordingType()) row.append(checkButton(spanish, 'Check pronunciation'));
    return row; }));
}
async function refresh() { data = await api('/api/bootstrap'); renderHome(); }
function renderHome() {
  const reviewed = data.sessions.filter(s => s.review);
  $('practice-count').textContent = reviewed.length ? `${reviewed.length} session${reviewed.length === 1 ? '' : 's'} practiced` : 'A good place to begin';
  const next = data.scenarios.find(s => s.id === reviewed[0]?.scenario) || data.scenarios[0];
  $('next-heading').textContent = next.title;
  $('next-description').textContent = reviewed[0]?.review.next || 'From a table at the door to paying the bill. Take it one exchange at a time.';
  $('continue').onclick = () => openLesson(next.id);
  $('scenario-list').replaceChildren(...data.scenarios.map(s => {
    const button = text('button', '', 'scenario-card');
    const symbol = text('span', '', `scenario-symbol ${s.color}`);
    symbol.dataset.scenario = s.id;
    symbol.setAttribute('aria-hidden', 'true');
    button.append(symbol, text('span', s.category, 'eyebrow'), text('h3', s.title), text('p', s.description));
    const count = reviewed.filter(r => r.scenario === s.id).length;
    button.append(text('span', count ? `${count} session${count === 1 ? '' : 's'} · Keep practicing` : 'Beginner friendly · English support', 'small-label'));
    button.onclick = () => openLesson(s.id); return button;
  }));
  phrases($('recovery-list'), data.recovery);
  $('recent-section').hidden = !data.sessions.length;
  $('recent-list').replaceChildren(...data.sessions.slice(0, 5).map(s => {
    const row = text('div', '', 'recent-item');
    const scenario = data.scenarios.find(x => x.id === s.scenario);
    const stageName = scenario?.stages?.find(x => x.id === s.stage)?.title;
    const name = `${scenario?.title || s.scenario}${stageName ? ` · ${stageName}` : ''}`;
    const button = text('button', name, 'text-button');
    button.onclick = () => { selected = s.scenario; showReview(s.review ? { ...s.review, accent: s.accent } : { summary: 'This session ended without a review.', strengths: [], practice: [], next: 'Try another supported session.', evidence: 'No assessment was saved.' }); };
    row.append(button, text('span', ` · ${new Date(s.started).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`, 'muted'), text('p', s.review?.summary || 'Session started; no review yet.'));
    return row;
  }));
}
function openLesson(id) {
  resetLesson();
  selected = id; const s = data.scenarios.find(s => s.id === id);
  $('lesson-category').textContent = s.category; $('lesson-title').textContent = s.title; $('lesson-goal').textContent = s.goal;
  $('audio-option').hidden = !data.voiceReady || !recordingType();
  $('audio-review').checked = false;
  $('setup').hidden = false; $('live').hidden = true; $('lesson-phrases').open = false;
  $('lesson-error').hidden = true; $('lesson-error').textContent = '';
  $('start').disabled = !data.voiceReady; $('voice-unavailable').hidden = data.voiceReady;
  $('focus-options').hidden = !s.stages;
  $('party-options').hidden = id !== 'restaurant';
  $('journey-panel').open = false;
  $('practice-menu').hidden = !s.menu; $('practice-menu').open = false;
  if (s.stages) {
    $('lesson-stage').replaceChildren(...[{ id: 'full', title: s.fullLabel }, ...s.stages].map(stage => { const option = text('option', stage.title); option.value = stage.id; return option; }));
    $('journey-list').replaceChildren(...s.stages.map(stage => { const li = text('li', ''); li.append(text('strong', stage.title), text('span', stage.goal)); return li; }));
    $('minutes').value = id === 'restaurant' ? '20' : '15';
  }
  $('menu-list').replaceChildren(...(s.menu || []).map(dish => { const row = text('div', '', 'phrase-row'); row.append(text('strong', dish.name), text('span', dish.meaning)); return row; }));
  updateFocus(); view('lesson');
}
function regionalPhrase(value, region) {
  if (region === 'scenario' || region === 'ar') return value;
  return value.replaceAll('¿Y vos', '¿Y tú').replaceAll('¿Tenés', '¿Tienes').replaceAll('¿Cómo andás?', '¿Cómo estás?');
}
$('lesson-vocabulary').onchange = updateFocus;
function updateFocus() {
  const s = data.scenarios.find(s => s.id === selected);
  const stage = s.stages?.find(stage => stage.id === $('lesson-stage').value);
  $('lesson-goal').textContent = stage?.goal || s.goal;
  $('stage-help').textContent = stage?.goal || (selected === 'restaurant' ? 'Start at the entrance and move through the visit. Choose one part above for a shorter, focused lesson.' : 'Start with a greeting and build a friendly conversation. Choose one topic above to focus your practice.');
  const partyWord = s.partyNumbers?.[Number($('party-size').value) - 1];
  const displayEntries = entries => entries.map(([spanish, english]) => {
    spanish = regionalPhrase(spanish, lessonPrefs().vocabulary);
    if (partyWord) spanish = spanish.replace('para dos', `para ${partyWord}`);
    if (partyWord && english === 'A table for two, please.') english = `A table for ${$('party-size').value}, please.`;
    if (partyWord === 'uno' && spanish === 'No tenemos reserva.') { spanish = 'No tengo reserva.'; english = 'I don’t have a reservation.'; }
    if (partyWord === 'uno' && spanish === 'Sí, tenemos una reserva.') { spanish = 'Sí, tengo una reserva.'; english = 'Yes, I have a reservation.'; }
    return [spanish, english];
  });
  $('phrase-list').replaceChildren();
  if (s.stages && !stage) {
    for (const part of s.stages) { const section = document.createElement('section'); section.append(text('h3', part.title)); const list = document.createElement('div'); phrases(list, displayEntries(part.phrases)); section.append(list); $('phrase-list').append(section); }
  } else phrases($('phrase-list'), displayEntries(stage?.phrases || s.phrases));
}
function updateTranscript(id, role, content, append = false) {
  let item = transcriptItems.get(id);
  if (!item) { item = { role, text: '' }; transcriptItems.set(id, item); turns.push(item); }
  item.text = append ? item.text + content : content;
  $('transcript').replaceChildren(...turns.map(t => { const p = text('p', ''); p.append(text('strong', t.role === 'user' ? 'You' : 'Your tutor'), document.createTextNode(t.text)); return p; }));
  $('transcript').scrollTop = $('transcript').scrollHeight;
}
function sendHelp(message) {
  if (channel?.readyState !== 'open') return;
  tapControls?.discard();
  interruptTutor();
  channel.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: message }] } }));
  turns.push({ role: 'user', text: `[Help button used: ${message}]` });
  if (learningTurns) { learningTurns.help(message); updateMicrophone(); }
  else sendEvent({ type: 'response.create' });
}
function onEvent(event) {
  let e; try { e = JSON.parse(event.data); } catch { return; }
  if (e.type === 'session.created') {
    $('voice-status').textContent = 'Connected · your tutor is here'; $('mute').disabled = false; $('orb').classList.add('active');
    if (learningTurns) learningTurns.begin();
    else sendEvent({ type: 'response.create' });
  }
  if (e.type === 'input_audio_buffer.speech_started') {
    if (!audioPlaying && !responseInProgress) learningTurns?.speechStarted(e.item_id);
    if (inputMode === 'handsfree' && !audioPlaying) $('voice-status').textContent = 'Listening to you…';
  }
  if (e.type === 'input_audio_buffer.committed' && learningTurns?.audioCommitted(e.item_id, inputMode === 'tap')) $('voice-status').textContent = 'Heard you · preparing your tutor’s reply…';
  if (e.type === 'response.created') { responseInProgress = true; learningTurns?.responseStarted(); updateMicrophone(); $('voice-status').textContent = readyStatus(); }
  if (e.type === 'response.done') { responseInProgress = false; if (!audioPlaying) learningTurns?.playbackFinished(); $('voice-status').textContent = readyStatus(); }
  if (e.type === 'output_audio_buffer.started') { audioPlaying = true; updateMicrophone(); $('voice-status').textContent = readyStatus(); }
  if (['output_audio_buffer.stopped', 'output_audio_buffer.cleared'].includes(e.type)) {
    audioPlaying = false;
    if (learningTurns) { learningTurns.playbackFinished(); updateMicrophone(); }
    $('voice-status').textContent = readyStatus();
  }
  if (e.type === 'conversation.item.input_audio_transcription.completed') {
    updateTranscript(e.item_id, 'user', e.transcript || '');
    learningTurns?.learnerSpoke(e.transcript || '', e.item_id); updateMicrophone();
  }
  if (e.type === 'conversation.item.input_audio_transcription.failed') notice('The text transcript is unavailable. Your tutor can still hear your submitted audio.');
  if (e.type === 'response.output_audio_transcript.delta') updateTranscript(e.item_id, 'assistant', e.delta || '', true);
  if (e.type === 'response.output_audio_transcript.done') updateTranscript(e.item_id, 'assistant', e.transcript || '');
  if (e.type === 'error' && e.error?.code !== 'response_cancel_not_active') notice('The voice service reported a problem. If the conversation has stopped, end this session and try again.');
}
function cleanup() {
  $('settings').disabled = false;
  takeSamples();
  clearInterval(tick); clearTimeout(stopTimer); tick = stopTimer = null;
  learningTurns?.close(); learningTurns = null;
  tapControls?.close(); tapControls = null; responseInProgress = audioPlaying = false;
  if (channel) { channel.onclose = null; channel.close(); channel = null; }
  if (pc) { pc.onconnectionstatechange = null; pc.close(); pc = null; }
  microphone?.getTracks().forEach(track => track.stop()); microphone = null;
  $('remote-audio').srcObject = null; $('orb').classList.remove('active');
  wakeLock?.release().catch(() => {}); wakeLock = null;
}
async function start() {
  if (starting || sessionId || stopping) return;
  $('settings').disabled = true;
  starting = true; $('start').disabled = true; $('setup').hidden = true; $('live').hidden = false; $('mute').disabled = true;
  $('lesson-error').hidden = true; $('lesson-error').textContent = '';
  $('end').disabled = false; $('voice-status').textContent = 'Connecting your microphone…'; $('timer').textContent = '00:00';
  $('transcript').replaceChildren(); turns = []; transcriptItems = new Map(); muted = false; $('mute').textContent = 'Mute microphone';
  inputMode = $('input-mode').value;
  const practiceMode = document.querySelector('input[name=mode]:checked').value;
  const selectedScenario = data.scenarios.find(s => s.id === selected);
  if (practiceMode === 'learn') {
    const pair = structuredClone(selectOpeningPair(selectedScenario, selectedScenario.stages ? $('lesson-stage').value : 'general', Number($('party-size').value)));
    if (pair) for (const key of ['question','positive','negative']) pair[key][0] = regionalPhrase(pair[key][0], lessonPrefs().vocabulary);
    learningTurns = createLearningTurns({ pair, send: sendEvent });
  }
  const manual = inputMode === 'tap';
  $('live').classList.toggle('tap-mode', manual);
  $('mute').classList.toggle('primary', manual); $('mute').classList.toggle('secondary', !manual);
  $('end').classList.toggle('primary', !manual); $('end').classList.toggle('secondary', manual);
  $('mute').textContent = manual ? 'Tap to speak' : 'Mute microphone';
  $('mute').setAttribute('aria-pressed', 'false');
  $('live-caption').textContent = manual ? 'Tap once to speak. Tap again when you’re finished. You control each turn.' : learningTurns ? 'English explanation, Spanish example, then your turn. Take the time you need.' : 'Take your time. This is your space to practice.';
  pendingStart = new AbortController();
  try {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new Error('Voice needs a supported browser over a secure connection. Try current Safari or Chrome.');
    microphone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    updateMicrophone();
    if (pendingStart.signal.aborted) { cleanup(); return; }
    pc = new RTCPeerConnection();
    pc.ontrack = e => { $('remote-audio').srcObject = e.streams[0] || new MediaStream([e.track]); $('remote-audio').play().catch(() => notice('Tap play on the audio control to hear your tutor.')); };
    for (const track of microphone.getTracks()) pc.addTrack(track, microphone);
    channel = pc.createDataChannel('oai-events'); channel.onmessage = onEvent;
    if (manual) tapControls = createTapControls({
      send: sendEvent,
      setMicrophone: enabled => microphone?.getAudioTracks().forEach(track => track.enabled = enabled),
      interrupt: interruptTutor,
      respond: () => { if (!learningTurns) sendEvent({ type: 'response.create' }); },
      changed: (listening, message) => {
        $('mute').textContent = listening ? 'Finished speaking' : 'Tap to speak';
        $('mute').setAttribute('aria-pressed', String(listening));
        $('voice-status').textContent = message || readyStatus();
      },
    });
    channel.onclose = () => { if (sessionId && !stopping) endSession('The voice connection closed. Your session has been saved.'); };
    pc.onconnectionstatechange = () => { if (pc?.connectionState === 'failed' && !stopping) endSession('The connection dropped. You can start a fresh session.'); };
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((resolve, reject) => {
      if (pc.iceGatheringState === 'complete') return resolve();
      const timeout = setTimeout(() => reject(new Error('Your network took too long to connect. Please try again.')), 10_000);
      pc.addEventListener('icegatheringstatechange', () => { if (pc?.iceGatheringState === 'complete') { clearTimeout(timeout); resolve(); } });
    });
    const scenario = data.scenarios.find(s => s.id === selected);
    const connection = await post('/api/voice/start', { preferences: lessonPrefs(), scenario: selected, stage: scenario.stages ? $('lesson-stage').value : 'general', partySize: Number($('party-size').value), mode: document.querySelector('input[name=mode]:checked').value, minutes: Number($('minutes').value), inputMode, sdp: pc.localDescription.sdp }, { signal: pendingStart.signal });
    sessionId = connection.id;
    learningTurns?.setInstructions(connection.instructions);
    await pc.setRemoteDescription({ type: 'answer', sdp: connection.sdp });
    if (sessionId && $('audio-review').checked) {
      finishSamples = sampleLesson(microphone, Number($('minutes').value));
      $('sampling').hidden = false;
      $('audio-review').checked = false;
    }
    startedAt = Date.now();
    tick = setInterval(() => { const seconds = Math.floor((Date.now() - startedAt) / 1000); $('timer').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; }, 1000);
    stopTimer = setTimeout(() => endSession('Your session time is up. You can start another round whenever you like.'), Math.max(1000, connection.expires - Date.now() - 2000));
    if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen').catch(() => null);
  } catch (error) {
    if (sessionId) { await endSession(error.message); }
    else {
      cleanup(); $('setup').hidden = false; $('live').hidden = true;
      if (error.name !== 'AbortError') {
        $('lesson-error').textContent = error.name === 'NotAllowedError' ? 'Microphone access was declined. Allow it in your browser’s settings and try again.' : error.message;
        $('lesson-error').hidden = false;
      }
    }
  } finally { starting = false; pendingStart = null; $('start').disabled = !data.voiceReady; }
}
async function endSession(message) {
  if (stopping) return;
  if (!sessionId) { pendingStart?.abort(); cleanup(); $('setup').hidden = false; $('live').hidden = true; return; }
  stopping = true; const id = sessionId; sessionId = null;
  const samples = takeSamples();
  const sessionTurns = turns;
  $('end').disabled = true; cleanup();
  view('review'); $('review-content').replaceChildren(text('p', 'Saving your practice and preparing a short review…')); $('practice-again').disabled = true;
  if (message) notice(message);
  try {
    const result = await post(`/api/sessions/${id}/end`, { turns: sessionTurns, audioRequested: !!samples, clips: await samples });
    showReview(result.review);
    await refresh().catch(() => notice('Review saved. Reload to refresh your history.'));
  }
  catch (error) {
    $('review-content').replaceChildren(text('p', 'The review could not be saved. Your microphone is off.'), text('p', error.message, 'muted'));
    const retry = text('button', 'Retry with transcript only', 'secondary');
    retry.onclick = async () => { retry.disabled = true; try { const result = await post(`/api/sessions/${id}/end`, { turns: sessionTurns }); showReview(result.review); await refresh(); } catch (e) { notice(e.message); retry.disabled = false; } };
    $('review-content').append(retry);
  } finally { stopping = false; $('practice-again').disabled = false; }
}
function showReview(review) {
  view('review'); const container = $('review-content'); container.replaceChildren(text('p', review.summary));
  if ('coaching' in review) {
    const tip = review.coaching;
    const panel = text('section', '', 'speech-tip');
    panel.append(text('h2', 'How you sounded'), text('p', tip?.feedback || 'Audio feedback was unavailable for this lesson.'));
    if (tip) panel.append(text('small', 'AI estimate from ' + review.samples + (review.samples === 1 ? ' microphone sample.' : ' microphone samples.')));
    if (tip?.phrase && data.voiceReady && recordingType()) panel.append(checkButton(tip.phrase, 'Practice “' + tip.phrase + '”', review.accent || lessonPrefs().accent));
    container.append(panel);
  }
  for (const [title, entries] of [['What went well', review.strengths], ['Worth another try', review.practice]]) {
    if (!entries?.length) continue;
    const ul = document.createElement('ul'); ul.append(...entries.map(entry => text('li', entry))); container.append(text('h2', title), ul);
  }
  container.append(text('h2', 'Your next small step'), text('p', review.next), text('p', `${review.source === 'ai-estimate' ? 'The conversation summary uses the transcript only. ' : ''}${review.evidence}`, 'evidence'));
}
$('login-form').onsubmit = async e => {
  e.preventDefault(); const button = e.target.querySelector('button'); button.disabled = true; $('login-error').textContent = '';
  try { await post('/api/login', { password: $('password').value }); $('password').value = ''; await refresh(); $('login').hidden = true; $('app').hidden = false; view('home'); }
  catch (error) { $('login-error').textContent = error.message; } finally { button.disabled = false; }
};
$('logout').onclick = async () => { if (sessionId) await endSession(); try { await post('/api/logout'); cleanup(); location.replace('/'); } catch (e) { notice(e.message); } };
$('start').onclick = start;
$('lesson-stage').onchange = updateFocus;
$('party-size').onchange = updateFocus;
$('end').onclick = () => endSession();
$('mute').onclick = () => {
  if (tapControls) { tapControls.toggle(); return; }
  muted = !muted; microphone?.getAudioTracks().forEach(t => t.enabled = !muted);
  updateMicrophone();
  $('mute').textContent = muted ? 'Unmute microphone' : 'Mute microphone'; $('mute').setAttribute('aria-pressed', String(muted)); $('voice-status').textContent = readyStatus();
};
try { $('input-mode').value = localStorage.getItem('speaking-controls') === 'tap' ? 'tap' : 'handsfree'; } catch { /* Private browsing can restrict local storage. */ }
$('input-mode').onchange = () => { try { localStorage.setItem('speaking-controls', $('input-mode').value); } catch { /* Preference is optional. */ } };
$('back').onclick = () => { if (!sessionId && !starting) view('home'); };
$('practice-again').onclick = () => openLesson(selected);
$('review-home').onclick = () => view('home');
document.querySelectorAll('[data-help]').forEach(button => button.onclick = () => sendHelp(button.dataset.help));
$('recovery-open').onclick = () => $('recovery-dialog').showModal();
$('recovery-close').onclick = () => $('recovery-dialog').close();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if ($('coach').open) { cancelCheck(); $('coach').close(); }
    if (sessionId) endSession('Practice stopped because the app went into the background. Start another session when you’re ready.');
    else if (starting) { pendingStart?.abort(); cleanup(); }
  }
});
window.addEventListener('pagehide', () => {
  cancelCheck();
  if (sessionId) navigator.sendBeacon(`/api/sessions/${sessionId}/end`, new Blob([JSON.stringify({ turns })], { type: 'application/json' }));
  cleanup();
});
async function initialize() {
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !data?.profile) return;
    try { if ((await api('/api/auth')).id !== data.profile.id) location.reload(); } catch {}
  });
  const settings = await import('./settings.js');
  fillRegions = settings.fillRegions;
  settings.settingsPanel({ $, text, post, current: () => data, resetLesson });
  $('paste-link').onsubmit = async e => {
    e.preventDefault();
    const button = e.target.querySelector('button');
    button.disabled = true;
    try {
      let link;
      try { link = new URL($('personal-link').value.trim()); } catch {}
      const code = link && new URLSearchParams(link.hash.slice(1)).get('join');
      if (!code || link.origin !== location.origin) throw Error('Paste the full personal invitation link.');
      await post('/api/join', { code });
      location.replace('/');
    } catch (error) { $('paste-error').textContent = error.message; button.disabled = false; }
  };
  const code = new URLSearchParams(location.hash.slice(1)).get('join');
  if (code) history.replaceState(null, '', '/');
  const auth = await api('/api/auth');
  if (code) {
    $('join').hidden = false;
    if (auth.authenticated) {
      $('join-note').textContent = 'This browser is already signed in. Continue only if you want to sign out and open the invited practice. You will need another link to return to a guest account.';
      $('accept').textContent = 'Sign out and open invitation';
    }
    $('accept').onclick = async () => {
      $('accept').disabled = true;
      try {
        await post('/api/join', { code, switchFrom: auth.id });
        location.replace('/');
      } catch (e) { $('join-error').textContent = e.message; $('accept').disabled = false; }
    };
  } else if (auth.authenticated) { await refresh(); $('app').hidden = false; view('home'); }
  else $('login').hidden = false;
}
try {
  await initialize();
} catch (error) { $('login').hidden = false; $('login-error').textContent = 'Could not reach your practice app. Refresh to try again.'; }
