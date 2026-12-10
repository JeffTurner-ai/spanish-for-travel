// Explicit turns keep room noise out of the conversation between answers.
export function createTapControls({ send, setMicrophone, interrupt, changed, now = Date.now }) {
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
      send({ type: 'response.create' });
      changed(false);
    },
    discard,
    close() { discard(); closed = true; },
  };
}
