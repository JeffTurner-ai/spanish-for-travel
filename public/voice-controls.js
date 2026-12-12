// Explicit turns keep room noise out of the conversation between answers.
export function createTapControls({ send, setMicrophone, interrupt, changed, now = Date.now, respond = () => send({ type: 'response.create' }) }) {
  let listening = false, began = 0, closed = false;
  setMicrophone(false);
  function discard() {
    if (closed) return;
    const hadAudio = listening;
    listening = false;
    setMicrophone(false);
    if (hadAudio) send({ type: 'input_audio_buffer.clear' });
    changed(false);
  }
  return {
    get listening() { return listening; },
    toggle() {
      if (closed) return;
      if (!listening) {
        interrupt();
        send({ type: 'input_audio_buffer.clear' });
        began = now(); listening = true;
        setMicrophone(true); changed(true);
        return;
      }
      listening = false;
      setMicrophone(false);
      if (now() - began < 350) {
        send({ type: 'input_audio_buffer.clear' });
        changed(false, 'Tap once, say your answer, then tap again when you’re finished.');
        return;
      }
      send({ type: 'input_audio_buffer.commit' });
      respond();
      changed(false);
    },
    discard,
    close() { discard(); closed = true; },
  };
}

export function selectOpeningPair(scenario, stage, partySize = 2) {
  const key = stage === 'full' ? scenario.stages?.[0]?.id : stage;
  const original = scenario.responsePairs?.[key || 'general'];
  if (!original) return null;
  return scenario.id === 'restaurant' && partySize === 1 && original.solo ? { ...original, ...original.solo } : original;
}

const helpRequest = /\b(repeat|again|slower|slow down|help|wait|hold on|not ready|don.t understand|do not understand|didn.t understand|what does|what is|what do you mean|explain)\b|no entiendo|no entendí|más despacio|puede repetir|qué significa/i;
const emptyAudio = /^(?:[\s\p{P}]*|\[[^\]]*\]|\([^)]*\)|um+|uh+|hmm+|blank_audio|inaudible)$/iu;
const oneTurn = `This is Learn mode. Explain any NEW Spanish in English. Teach both positive and negative replies to yes/no questions ONE AT A TIME. Do not assume the learner knows either reply. Make exactly ONE request for learner speech, then END the response immediately and wait. Never answer that request yourself, invent a learner attempt, praise a silent learner, or continue to the next exercise in the same response. Silence is thinking time. Do not assess spelling or infer pronunciation quality from a transcript.`;

// A response can start only on connection, an actual learner utterance or explicit help.
// Finishing tutor playback and waiting through silence never advance this sequence.
export function createLearningTurns({ pair, send, defer = setTimeout, cancel = clearTimeout }) {
  let phase = pair ? 0 : 4, awaiting = false, closed = false;
  let lessonContext = '';
  const heardItems = new Set();
  const spokenItems = new Set();
  let pendingAudio;
  function clearPending() { if (pendingAudio !== undefined) cancel(pendingAudio); pendingAudio = undefined; }
  function exercise() {
    if (!pair) return 'Introduce the situation in English and teach ONE useful expression, giving its English meaning, then ask for repetition and stop.';
    const [question, meaning] = pair.question;
    if (phase === 0) return `Begin with a short English orientation: we will learn what the question means and practice BOTH possible replies, one at a time, before role-play. Explain that "${question}" means "${meaning}". Explain that one possible reply means "${pair.positive[1]}". Demonstrate ONLY "${pair.positive[0]}" slowly, then ask the learner to repeat that expression and STOP. Do not teach the other reply yet. Do not start the role-play yet.`;
    if (phase === 1) return `Now teach the other possible response to "${question}" ("${meaning}"). Explain in English that it means "${pair.negative[1]}". Demonstrate ONLY "${pair.negative[0]}" slowly, ask for repetition, and STOP. Do not claim the preceding attempt was correct just because it was transcribed. Do not begin another question yet.`;
    if (phase === 2) return `Practice recalling the first reply. In English ask the learner to imagine this meaning: "${pair.positive[1]}". Ask "${question}" in Spanish, and ask them to give that reply in Spanish. STOP and wait. Do not give the Spanish answer in this turn.`;
    if (phase === 3) return `Practice recalling the other reply. In English ask the learner to imagine this meaning: "${pair.negative[1]}". Ask "${question}" in Spanish, and ask them to give that reply in Spanish. STOP and wait. Do not give the Spanish answer in this turn.`;
    return 'Continue the selected scenario as guided practice. If this is the first role-play after the opening practice, give a brief English setup and begin at the selected focus (at the restaurant entrance for a full visit). Do not assume either reply was mastered. Explain each new question and its meaning in English before testing it; teach its positive and negative responses on separate turns with an actual learner attempt between them. If the previous attempt was unclear, explain and retry that SAME expression instead of rushing ahead. Ask only one question or repetition request and stop.';
  }
  function request(instructions) {
    if (closed) return;
    clearPending();
    awaiting = false;
    send({ type: 'response.create', response: { instructions: `${lessonContext}\nCURRENT TURN (follow this rather than restarting the lesson):\n${oneTurn}\n${instructions}` } });
  }
  return {
    get phase() { return phase; },
    get awaiting() { return awaiting; },
    setInstructions(instructions) { lessonContext = typeof instructions === 'string' ? instructions : ''; },
    begin() { request(exercise()); },
    responseStarted() { awaiting = false; },
    playbackFinished() { if (!closed) awaiting = true; },
    speechStarted(itemId) {
      if (!closed && awaiting && typeof itemId === 'string') spokenItems.add(itemId);
    },
    audioCommitted(itemId, explicit = false) {
      if (closed || !awaiting || typeof itemId !== 'string' || heardItems.has(itemId) || (!explicit && !spokenItems.has(itemId))) return false;
      clearPending();
      // Transcription is optional metadata. The Realtime model already has the audio.
      // Give text a brief chance to identify help; a delayed/failed transcript must not stall a real reply.
      pendingAudio = defer(() => {
        pendingAudio = undefined;
        if (closed || !awaiting || heardItems.has(itemId)) return;
        heardItems.add(itemId);
        const current = exercise();
        phase = Math.min(4, phase + 1);
        request(`The learner submitted an actual audio reply. Listen to that audio directly; its separate text transcription is unavailable. If they asked for help, repetition, or clarification, repeat the SAME exercise instead of moving on. Do not invent a transcript, praise, or a successful attempt. Previous exercise: ${current}\nIf their audio was a practice attempt, the next exercise is: ${exercise()}`);
      }, 1500);
      return true;
    },
    learnerSpoke(transcript, itemId) {
      if (typeof itemId === 'string') {
        if (heardItems.has(itemId)) return false;
        heardItems.add(itemId);
      }
      if (closed || !awaiting || typeof transcript !== 'string') return false;
      clearPending();
      if (emptyAudio.test(transcript.trim())) return false;
      if (helpRequest.test(transcript)) {
        request(`The learner requested help. Stay on the SAME exercise; do not advance or assume a successful attempt. Explain the meaning again in English, demonstrate the current target if appropriate, ask for ONE attempt, and STOP. Current exercise: ${exercise()}`);
      } else {
        // This records a practice opportunity, not correctness or mastery.
        phase = Math.min(4, phase + 1);
        request(exercise());
      }
      return true;
    },
    help(message) { request(`Explicit learner help request: ${message}. Do not advance. Explain in English, repeat the current expression or question, make ONE request and stop. Current exercise: ${exercise()}`); },
    close() { clearPending(); awaiting = false; closed = true; },
  };
}

// Share the original track so tap-to-speak and mute apply to the samples too.
export function recordingType() {
  return ['audio/mp4', 'audio/webm', 'audio/ogg'].find(type => globalThis.MediaRecorder?.isTypeSupported?.(type));
}

export function recordClip(stream, seconds, maxBytes) {
  const mimeType = recordingType();
  if (!mimeType) throw Error('This browser cannot record a phrase.');
  const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
  const chunks = [];
  let resolve, watchdog;
  const done = new Promise(r => { resolve = r; });
  function finish(value) {
    clearTimeout(timer);
    clearTimeout(watchdog);
    chunks.length = 0;
    resolve(value);
  }
  function stop() {
    clearTimeout(timer);
    if (recorder.state !== 'inactive') {
      watchdog = setTimeout(() => finish(null), 3000);
      try { recorder.stop(); } catch { finish(null); }
    }
    return done;
  }
  recorder.ondataavailable = e => chunks.push(e.data);
  recorder.onerror = () => finish(null);
  recorder.onstop = () => {
    const blob = new Blob(chunks, { type: mimeType });
    if (!blob.size || blob.size > maxBytes) return finish(null);
    const reader = new FileReader();
    reader.onload = () => finish(reader.result);
    reader.onerror = () => finish(null);
    reader.readAsDataURL(blob);
  };
  const timer = setTimeout(stop, seconds * 1000);
  try { recorder.start(); } catch (error) { clearTimeout(timer); throw error; }
  return { stop, done };
}

export function sampleLesson(stream, minutes) {
  const samples = [];
  let active;
  function capture() {
    try {
      active = recordClip(stream, 30, 800000);
      samples.push(active.done);
    } catch { /* Keep the voice lesson working without a recording. */ }
  }
  const timers = [0, 1, 2].map(i => setTimeout(capture, i * minutes * 20000));
  return () => {
    timers.forEach(clearTimeout);
    active?.stop();
    return Promise.all(samples).then(values => values.filter(Boolean));
  };
}
