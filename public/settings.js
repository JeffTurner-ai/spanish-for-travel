export function settingsPanel({ $, text, post, current, resetLesson }) {
  const dialog = $('preferences'), audio = $('preview');
  let audioURL, previewRequest, busy = false;
  function stopPreview() {
    previewRequest?.abort();
    previewRequest = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.hidden = true;
    if (audioURL) URL.revokeObjectURL(audioURL);
    audioURL = null;
    $('sample-status').textContent = '';
  }
  async function listen(item) {
    stopPreview();
    const request = previewRequest = new AbortController();
    const status = $('sample-status');
    status.textContent = 'Preparing ' + item.name + '…';
    try {
      const response = await fetch('/api/sample', { method: 'POST', signal: request.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accent: item.id }) });
      if (!response.ok) throw Error((await response.json()).error);
      const blob = await response.blob();
      if (previewRequest !== request) return;
      audio.src = audioURL = URL.createObjectURL(blob);
      audio.hidden = false;
      status.textContent = item.name + ' · ' + item.region;
      await audio.play().catch(() => { if (previewRequest === request) status.textContent = 'Tap play to hear ' + item.name + '.'; });
    } catch (error) { if (previewRequest === request) status.textContent = error.message; }
  }
  function showPeople() {
    $('people').replaceChildren(...current().people.map(person => {
      const row = text('div', '', 'person');
      const state = person.disabled ? 'Access off' : person.joined ? 'Joined' : person.expires > Date.now() ? 'Invited' : 'Link expired';
      row.append(text('strong', person.name), text('small', state));
      if (!person.disabled) {
        const link = text('button', 'New link', 'text-button');
        link.onclick = () => invite({ id: person.id }, person.name);
        row.append(link);
      }
      const toggle = text('button', person.disabled ? 'Restore' : 'Revoke', 'text-button');
      toggle.onclick = () => {
        if (!person.disabled && !confirm('Sign ' + person.name + ' out on all devices and stop their practice? History will be kept.')) return;
        invite({ id: person.id, action: person.disabled ? 'enable' : 'disable' }, person.name);
      };
      row.append(toggle);
      return row;
    }));
  }
  async function invite(input, name) {
    if (busy) return;
    busy = true;
    const status = $('invite-status');
    status.textContent = 'Updating…';
    clearLink();
    try {
      const result = await post('/api/invites', input);
      current().people = result.people;
      showPeople();
      status.textContent = result.link ? '' : input.action === 'enable' ? 'Access restored. Create a new link to sign in.' : 'Access revoked.';
      if (result.link && dialog.open) {
        $('person-name').value = '';
        $('link-label').textContent = 'Private link for ' + name;
        $('invite-url').value = result.link;
        $('share-link').hidden = !navigator.share;
        $('link-panel').hidden = false;
        $('link-panel').scrollIntoView({ block: 'nearest' });
      }
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; }
  }
  function clearLink() {
    $('invite-url').value = '';
    $('link-panel').hidden = true;
  }
  $('copy-link').onclick = async () => {
    try { await navigator.clipboard.writeText($('invite-url').value); $('invite-status').textContent = 'Link copied.'; }
    catch { $('invite-url').select(); $('invite-status').textContent = 'Copy the selected link.'; }
  };
  $('share-link').onclick = async () => {
    try { await navigator.share({ title: 'Spanish for Travel', url: $('invite-url').value }); }
    catch (e) { if (e.name !== 'AbortError') $('invite-status').textContent = 'Use Copy link instead.'; }
  };
  $('invite-form').onsubmit = e => {
    e.preventDefault();
    const name = $('person-name').value.trim();
    if (current().people.some(p => p.name.toLowerCase() === name.toLowerCase())) {
      $('invite-status').textContent = 'That name is in use. Choose New link below for the same history, or enter a different name.';
      return;
    }
    invite({ name }, name);
  };
  $('manage-people').onclick = () => {
    $('sharing').scrollIntoView({ block: 'start' });
    $('person-name').focus({ preventScroll: true });
  };
  $('settings').onclick = () => {
    const { profile, people, accents, sampleText, dailyLimit, voiceReady } = current();
    $('identity').textContent = 'Signed in as ' + profile.name;
    $('sample-text').textContent = sampleText;
    $('return-note').textContent = people ? '' : 'After signing out, ask your host for a new link to return to these lessons.';
    $('accent-list').replaceChildren(...accents.map(item => {
      const row = text('div', '', 'accent-row'), label = text('label', ''), input = document.createElement('input');
      input.type = 'radio'; input.name = 'pronunciation'; input.value = item.id; input.checked = item.id === profile.prefs.accent;
      const words = text('span', item.name);
      words.append(text('small', item.region));
      label.append(input, words);
      const listenButton = text('button', 'Listen', 'text-button');
      listenButton.disabled = !voiceReady;
      listenButton.setAttribute('aria-label', 'Listen to ' + item.name);
      listenButton.onclick = () => listen(item);
      row.append(label, listenButton);
      return row;
    }));
    fillRegions($, current(), 'default');
    $('manage-people').hidden = $('sharing').hidden = !people;
    if (people) {
      $('limits').textContent = 'Each person gets their own history and preferences. Everyone shares your daily limit of ' + dailyLimit + ' sessions and uses your OpenAI account for voice costs.';
      showPeople();
    }
    $('save-status').textContent = $('invite-status').textContent = '';
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  $('save-settings').onclick = async () => {
    const prefs = { accent: dialog.querySelector('input:checked').value, vocabulary: $('default-vocabulary').value, listening: $('default-listening').value };
    $('save-settings').disabled = true;
    try {
      current().profile.prefs = await post('/api/preferences', prefs);
      resetLesson();
      $('save-status').textContent = 'Saved for future lessons.';
    } catch (e) { $('save-status').textContent = e.message; }
    finally { $('save-settings').disabled = false; }
  };
  $('close-settings').onclick = () => dialog.close();
  dialog.onclose = () => { stopPreview(); clearLink(); $('person-name').value = ''; };
}

export function fillRegions($, data, prefix) {
  for (const key of ['accent', 'vocabulary', 'listening']) {
    const field = $(prefix + '-' + key);
    if (!field) continue;
    const options = data.accents.map(a => new Option(a.name + ' · ' + a.region, a.id));
    if (key === 'vocabulary') options.unshift(new Option('Match the situation', 'scenario'));
    if (key === 'listening') options.unshift(new Option('Match my pronunciation', 'same'));
    field.replaceChildren(...options);
    field.value = data.profile.prefs[key];
  }
}
