const questionLimit = 1000;
const savedTurns = 20;
const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function contentKey(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

export function markDiscussionTarget(mark, index) {
  const observed = clean(mark?.observed, 180),
    correction = clean(mark?.correction, 450);
  const detail = [observed, correction].filter(Boolean).join(' — ');
  const box = mark?.bounds;
  const position = box ? [box.left, box.top, box.right, box.bottom] : [];
  return {
    key: 'mark:' + contentKey(JSON.stringify([detail, position])),
    label: `Correction ${index + 1}`,
    detail,
    bounds: box || null,
  };
}

function targets(sheet, lines, includeSavedThreads) {
  const items = [];
  const add = (key, label, text) => {
    const detail = clean(text, 1400);
    if (detail) items.push({ key, label, detail });
  };
  add('feedback', 'Tutor feedback', sheet.review.feedback);
  add('next', 'Suggested next step', sheet.review.nextStep);
  for (const [i, mark] of (sheet.review.annotations || []).entries()) {
    if (mark?.observed && mark.correction) items.push(markDiscussionTarget(mark, i));
  }
  items.push(...lines);
  if (sheet.mode === 'practice') {
    for (const [i, step] of (sheet.problem?.steps || []).entries())
      add(`worked:${i}`, `Worked step ${i + 1}`, step);
  }
  for (const [key, stored] of Object.entries(sheet.discussions || {})) {
    const detail = clean(stored?.detail, 180);
    if (detail && key === workKey(detail))
      items.push({ key, label: `My work · ${detail}`, detail });
  }
  if (sheet.summaryOnly) {
    add('result', 'Recorded result', sheet.review.correct ? 'Correct' : 'Incorrect');
  } else {
    items.push({ key: 'work', label: 'My handwritten work', detail: '' });
  }
  if (includeSavedThreads) {
    const known = new Set(items.map((item) => item.key));
    for (const [key, stored] of Object.entries(sheet.discussions || {})) {
      if (known.has(key) || !Array.isArray(stored?.turns) || !stored.turns.length) continue;
      items.push({
        key,
        label: clean(stored.label, 180) || 'Earlier discussion',
        detail: clean(stored.detail, 1400),
      });
    }
  }
  return items;
}

function workKey(detail) {
  return 'work:' + contentKey(detail.toLowerCase().replace(/\s+/g, ' '));
}

function historyFor(sheet, key, detail) {
  const entry = sheet?.discussions?.[key];
  if (entry?.detail !== detail || !Array.isArray(entry.turns)) return [];
  return entry.turns
    .filter((turn) => typeof turn?.question === 'string' && typeof turn.reply === 'string')
    .slice(-savedTurns);
}

// Each request owns its stream and recorder. A late permission grant is stopped
// immediately. A late transcription cannot edit another question or account.
export function createVoiceCapture({
  mediaDevices = globalThis.navigator?.mediaDevices,
  Recorder = globalThis.MediaRecorder,
  transcribe,
  onState,
  onTranscript,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let current = null;
  const available =
    typeof mediaDevices?.getUserMedia === 'function' && typeof Recorder === 'function';
  const stopTracks = (stream) => {
    for (const track of stream?.getTracks() || []) track.stop();
  };
  function release(session) {
    clearTimer(session.timer);
    if (session.recorder?.state === 'recording') {
      try {
        session.recorder.stop();
      } catch {
        /* The device may already have disconnected. */
      }
    }
    stopTracks(session.stream);
    session.stream = null;
    session.chunks.length = 0;
  }
  function cancel(message = '') {
    const session = current;
    current = null;
    if (session) release(session);
    onState('idle', message);
  }
  function stop() {
    const rec = current?.recorder;
    if (rec?.state !== 'recording') return;
    clearTimer(current.timer);
    try {
      rec.stop();
    } catch {
      cancel('The recording stopped unexpectedly. You can try again or type your question.');
    }
  }
  async function start() {
    if (current) return;
    if (!available) {
      onState('idle', 'Voice recording is unavailable in this browser. Type your question below.');
      return;
    }
    const session = { chunks: [], stream: null, recorder: null, timer: null, bytes: 0 };
    current = session;
    onState('requesting', 'Allow microphone access in your browser to start recording.');
    try {
      const stream = await mediaDevices.getUserMedia({ audio: true });
      if (current !== session) {
        stopTracks(stream);
        return;
      }
      session.stream = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((type) =>
        Recorder.isTypeSupported?.(type)
      );
      const rec = new Recorder(stream, mimeType ? { mimeType } : undefined);
      session.recorder = rec;
      rec.addEventListener('dataavailable', (event) => {
        if (current !== session || !event.data?.size) return;
        session.bytes += event.data.size;
        if (session.bytes > 10 * 1024 * 1024) {
          cancel('This recording is too large. Try a shorter question.');
          return;
        }
        session.chunks.push(event.data);
      });
      rec.addEventListener('error', () => {
        if (current === session)
          cancel('Your microphone disconnected. Try again or type your question.');
      });
      rec.addEventListener(
        'stop',
        async () => {
          if (current !== session) return;
          const audio = new Blob(session.chunks, {
            type: rec.mimeType || session.chunks[0]?.type || 'audio/webm',
          });
          release(session);
          if (!audio.size) {
            cancel('No audio was captured. Try recording again.');
            return;
          }
          onState('transcribing', 'Transcribing your recording…');
          try {
            const words = await transcribe(audio);
            if (current !== session) return;
            if (typeof words !== 'string' || !words.trim()) {
              cancel('No speech was recognized. Try again or type your question.');
              return;
            }
            current = null;
            onState('idle', 'Transcript ready. Review or edit it before sending.');
            onTranscript(words.trim());
          } catch (error) {
            if (current === session)
              cancel(
                error instanceof Error
                  ? error.message
                  : 'Transcription did not finish. Try again or type your question.'
              );
          }
        },
        { once: true }
      );
      rec.start();
      session.timer = setTimer(() => {
        if (current === session) stop();
      }, 60000);
      onState('recording', 'Recording… Stop when you finish speaking.');
    } catch (error) {
      if (current !== session) return;
      const denied = ['NotAllowedError', 'SecurityError'].includes(error?.name);
      cancel(
        denied
          ? 'Microphone access was denied. You can type your question or allow the microphone in your browser.'
          : 'The microphone could not start. Check the device or type your question.'
      );
    }
  }
  return { available, start, stop, cancel };
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
const control = (tag, role, text) => {
  const node = el(tag, `discussion-${role}`, text);
  node.dataset.discussion = role;
  if (tag === 'button') node.type = 'button';
  return node;
};

export function createDiscussion({
  container,
  getSheet,
  getWork,
  getLineTargets = () => [],
  persist,
  ask,
  transcribe,
  canAsk = () => true,
  includeSavedThreads = false,
}) {
  let sheet = null,
    review = null,
    key = null,
    ui = null,
    entry = null,
    voicePhase = 'idle';
  let version = 0,
    sending = false;
  const current = () => sheet && sheet === getSheet() && sheet.review === review;
  const choicesForSheet = () => targets(sheet, getLineTargets(), includeSavedThreads);
  const voice = createVoiceCapture({
    transcribe(audio) {
      if (!current()) throw new Error('This question has closed.');
      return transcribe(audio);
    },
    onState(phase, message) {
      voicePhase = phase;
      if (ui && current()) {
        ui.status.textContent = message;
        setControls();
      }
    },
    onTranscript(text) {
      if (!ui || !current()) return;
      ui.question.value = [ui.question.value.trimEnd(), text].filter(Boolean).join(' ');
      if (ui.question.value.length > questionLimit)
        ui.status.textContent = `Shorten your question to ${questionLimit} characters before sending.`;
      ui.question.focus();
      setControls();
    },
  });
  function invalidate() {
    version++;
    sending = false;
    voice.cancel();
  }
  function reset() {
    sheet = null;
    review = null;
    key = null;
    ui = null;
    entry = null;
    invalidate();
    container.replaceChildren();
    container.hidden = true;
  }
  function close(focus = true) {
    ui = null;
    key = null;
    invalidate();
    container.replaceChildren();
    if (!current()) {
      reset();
      return;
    }
    const title = sheet.summaryOnly
      ? canAsk()
        ? 'Ask about this result'
        : 'View result discussions'
      : canAsk()
        ? 'Ask about a step'
        : 'View step discussions';
    entry = control('button', 'open', title);
    entry.setAttribute('aria-expanded', 'false');
    entry.addEventListener('click', () => open());
    container.append(entry);
    container.hidden = false;
    if (focus) entry.focus();
  }
  function refresh() {
    const next = getSheet();
    if (!next?.review) {
      if (sheet || !container.hidden) reset();
      return;
    }
    if (next === sheet && next.review === review) return;
    reset();
    sheet = next;
    review = sheet.review;
    close(false);
  }
  function setControls() {
    if (!ui) return;
    const active = voicePhase !== 'idle';
    ui.record.hidden = !voice.available || active;
    ui.record.disabled = sending;
    ui.stop.hidden = voicePhase !== 'recording';
    ui.cancel.hidden = !active;
    ui.submit.disabled =
      sending || active || !ui.question.value.trim() || ui.question.value.length > questionLimit;
    ui.submit.textContent = sending ? 'Asking…' : 'Send question';
    ui.question.readOnly = sending;
    ui.description.readOnly = sending || active;
  }
  function selected() {
    const defaults = choicesForSheet();
    const item = defaults.find((item) => item.key === key) || defaults[0];
    if (item.key === 'work') {
      const detail = clean(ui?.description.value, 180);
      return { target: { ...item, detail }, storeKey: detail ? workKey(detail) : item.key };
    }
    return {
      target: item.key.startsWith('work:') ? { ...item, key: 'work' } : item,
      storeKey: item.key,
    };
  }
  function renderHistory() {
    const { target, storeKey } = selected();
    const history = historyFor(sheet, storeKey, target.detail);
    ui.history.replaceChildren();
    ui.history.hidden = !history.length;
    for (const turn of history) {
      const pair = el('li', 'discussion-turn');
      pair.append(
        el('span', 'discussion-who', canAsk() ? 'You' : 'Student'),
        el('p', 'discussion-message', turn.question),
        el('span', 'discussion-who', 'Tutor'),
        el('p', 'discussion-message', turn.reply)
      );
      ui.history.append(pair);
    }
  }
  function options() {
    ui.picker.replaceChildren();
    for (const item of choicesForSheet()) {
      const option = el('option', '', item.label);
      option.value = item.key;
      ui.picker.append(option);
    }
    ui.picker.value = key;
  }
  function select(next, focus = false) {
    invalidate();
    key = next;
    ui.picker.value = next;
    ui.question.value = '';
    ui.description.value = '';
    const { target } = selected();
    ui.detail.textContent = target.detail;
    ui.detail.hidden = !target.detail;
    ui.describe.hidden = next !== 'work';
    ui.status.textContent = '';
    ui.question.placeholder =
      target.key === 'work'
        ? 'What would you like to ask about your handwriting?'
        : 'What would you like the tutor to explain?';
    renderHistory();
    if (!canAsk() && ui.history.hidden) ui.status.textContent = 'No questions saved for this step.';
    setControls();
    if (focus && canAsk()) ui.question.focus();
  }
  async function send() {
    if (!ui || !current() || !canAsk() || sending || voicePhase !== 'idle') return;
    const question = ui.question.value.trim();
    if (!question || question.length > questionLimit) return;
    const active = ++version,
      { target, storeKey } = selected();
    const history = historyFor(sheet, storeKey, target.detail);
    sending = true;
    ui.status.textContent = 'Your tutor is reading your question…';
    setControls();
    try {
      const {
        workImage = null,
        workEvidence = null,
        stepImage = null,
      } = (await getWork(target)) || {};
      if (active !== version || !current()) return;
      const reply = await ask({
        question,
        history: history.slice(-6),
        target,
        problem: sheet.problem,
        review,
        mode: sheet.mode,
        summaryOnly: sheet.summaryOnly === true,
        workImage,
        workEvidence,
        stepImage,
      });
      if (active !== version || !current()) return;
      if (typeof reply !== 'string' || !reply.trim())
        throw new Error('The tutor did not return an answer. Please try again.');
      sheet.discussions = {
        ...(sheet.discussions || {}),
        [storeKey]: {
          label: target.label,
          detail: target.detail,
          turns: [
            ...history,
            { id: crypto.randomUUID(), at: Date.now(), question, reply: reply.trim() },
          ].slice(-savedTurns),
        },
      };
      persist();
      if (storeKey !== key) {
        key = storeKey;
        options();
        ui.describe.hidden = true;
        ui.detail.textContent = target.detail;
        ui.detail.hidden = false;
      }
      ui.question.value = '';
      renderHistory();
      ui.status.textContent = 'Tutor reply added.';
      ui.history.scrollTop = ui.history.scrollHeight;
    } catch (error) {
      if (active === version && current())
        ui.status.textContent =
          error instanceof Error
            ? error.message
            : 'Your question could not be answered. Please try again.';
    } finally {
      if (active === version && current()) {
        sending = false;
        setControls();
      }
    }
  }
  function open(requested) {
    refresh();
    if (!current()) return false;
    const choices = choicesForSheet(),
      requestedKey = typeof requested === 'string' ? requested : requested?.key;
    const choice = choices.find(
      (item) =>
        item.key === requestedKey &&
        (typeof requested !== 'object' || !requested?.detail || item.detail === requested.detail)
    );
    if (!ui) {
      const panel = el('section', 'discussion-panel');
      const title = sheet.summaryOnly
        ? canAsk()
          ? 'Ask about this result'
          : 'Result discussions'
        : canAsk()
          ? 'Ask about a step'
          : 'Step discussions';
      panel.setAttribute('aria-label', title);
      const header = el('div', 'discussion-header');
      const closeButton = control('button', 'close', 'Close');
      header.append(el('h3', '', title), closeButton);
      const targetLabel = el('label', 'discussion-field', 'Discuss');
      const picker = control('select', 'target');
      targetLabel.append(picker);
      const detail = control('p', 'detail');
      const describe = el('label', 'discussion-field', 'Step description (optional)');
      const description = control('input', 'step-detail');
      description.maxLength = 180;
      description.placeholder = 'For example, the second line';
      describe.append(description);
      const history = control('ol', 'history');
      history.setAttribute('aria-label', 'Questions and replies for this step');
      const questionLabel = el('label', 'discussion-field', 'Your question');
      const question = control('textarea', 'question');
      question.rows = 3;
      question.maxLength = questionLimit;
      questionLabel.append(question);
      const privacy = el(
        'p',
        'discussion-privacy',
        voice.available
          ? 'Voice sends up to 60 seconds of audio to Puter and OpenAI for transcription. You can edit the text before sending your question.'
          : 'Voice recording is unavailable in this browser. You can type your question.'
      );
      const actions = el('div', 'discussion-actions');
      const record = control('button', 'record', 'Record question');
      const stop = control('button', 'stop', 'Stop recording'),
        cancel = control('button', 'cancel', 'Cancel voice'),
        submit = control('button', 'send', 'Send question');
      actions.append(record, stop, cancel, submit);
      const status = control('p', 'status');
      status.setAttribute('role', 'status');
      panel.append(header, targetLabel, detail);
      if (canAsk()) panel.append(describe);
      panel.append(history);
      if (canAsk()) panel.append(questionLabel, privacy, actions);
      panel.append(status);
      ui = {
        picker,
        detail,
        describe,
        description,
        history,
        question,
        record,
        stop,
        cancel,
        submit,
        status,
      };
      container.replaceChildren(panel);
      container.hidden = false;
      options();
      closeButton.onclick = () => close();
      picker.onchange = () => select(picker.value, true);
      description.oninput = renderHistory;
      question.oninput = setControls;
      submit.onclick = send;
      question.onkeydown = (event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          void send();
        }
      };
      record.onclick = () => {
        if (current() && canAsk()) void voice.start();
      };
      stop.onclick = voice.stop;
      cancel.onclick = () => voice.cancel('Voice input cancelled.');
    } else if (!requestedKey || key === choice?.key) {
      (canAsk() ? ui.question : ui.picker).focus();
      return true;
    }
    select(choice?.key || choices[0].key);
    if (requestedKey && !choice)
      ui.status.textContent =
        'That step changed in the latest review. Choose a step from the list.';
    (canAsk() ? ui.question : ui.picker).focus({ preventScroll: true });
    container.scrollIntoView({ block: 'nearest' });
    return true;
  }
  window.addEventListener('pagehide', () => {
    if (voicePhase !== 'idle') voice.cancel();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && voicePhase !== 'idle')
      voice.cancel('Voice input cancelled when this tab was hidden.');
  });
  refresh();
  function refreshTargets() {
    if (ui && current()) options();
  }
  return { refresh, refreshTargets, open, reset };
}
