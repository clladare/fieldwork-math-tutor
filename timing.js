// Only elapsed solving time goes into the draft. A performance.now() value
// belongs to the current document and cannot be restored on another page.
export class QuestionTimer {
  constructor(now = () => performance.now()) {
    this.now = now;
    this.reasons = new Set();
    this.reset(null, false);
  }

  reset(draft, enabled = false) {
    const valid =
      draft &&
      typeof draft.enabled === 'boolean' &&
      Number.isFinite(draft.elapsedMs) &&
      draft.elapsedMs >= 0;
    this.enabled = valid ? draft.enabled : Boolean(enabled);
    this.total = valid ? Math.round(draft.elapsedMs) : 0;
    this.frozen = Boolean(valid && draft.frozen);
    this.start = null;
    for (const reason of this.reasons) {
      if (!['hidden', 'blur', 'dialog', 'pagehide'].includes(reason)) this.reasons.delete(reason);
    }
    this.resumeIfReady();
  }

  setPaused(reason, paused) {
    if (this.reasons.has(reason) === Boolean(paused)) return;
    if (paused) {
      this.stopClock();
      this.reasons.add(reason);
    } else {
      this.reasons.delete(reason);
      this.resumeIfReady();
    }
  }

  resumeIfReady() {
    if (this.enabled && !this.frozen && !this.reasons.size && this.start === null) {
      this.start = this.now();
    }
  }

  stopClock() {
    if (this.start === null) return;
    this.total += Math.max(0, this.now() - this.start);
    this.start = null;
  }

  elapsedMs() {
    return Math.round(
      this.total + (this.start === null ? 0 : Math.max(0, this.now() - this.start))
    );
  }

  snapshot() {
    return { enabled: this.enabled, elapsedMs: this.elapsedMs(), frozen: this.frozen };
  }

  freeze() {
    this.stopClock();
    this.frozen = true;
    return this.enabled ? this.elapsedMs() : null;
  }
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

// Bind once per desk. The parent can call refresh() immediately after a desk
// switch. The timer is readable by assistive technology without announcements
// every second, while ordinary focus and visibility events save the draft.
export function bindQuestionTimer(timer, { output, onSave = () => {} }) {
  output?.setAttribute('role', 'timer');
  output?.setAttribute('aria-live', 'off');
  output?.setAttribute('aria-label', 'Active solving time');
  let lastCheckpoint = performance.now();
  const refresh = () => {
    if (!output) return;
    const text = formatDuration(timer.elapsedMs());
    if (output.textContent !== text) output.textContent = text;
  };
  const check = () => {
    timer.setPaused('hidden', document.visibilityState !== 'visible');
    timer.setPaused('blur', !document.hasFocus());
    timer.setPaused('dialog', Boolean(document.querySelector('dialog[open]')));
    refresh();
  };
  const checkpoint = () => {
    check();
    if (timer.enabled) onSave();
    lastCheckpoint = performance.now();
  };
  const hide = () => {
    timer.setPaused('pagehide', true);
    checkpoint();
  };
  const show = () => {
    timer.setPaused('pagehide', false);
    check();
  };
  const observer = new MutationObserver(checkpoint);
  // Dialog contents can be replaced during sign-in without changing which
  // elements are open. Observe the native open attribute across the document.
  observer.observe(document.documentElement, {
    attributes: true,
    subtree: true,
    attributeFilter: ['open'],
  });
  document.addEventListener('visibilitychange', checkpoint);
  window.addEventListener('blur', checkpoint);
  window.addEventListener('focus', check);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
  check();
  const interval = window.setInterval(() => {
    refresh();
    if (timer.start !== null && performance.now() - lastCheckpoint >= 15000) checkpoint();
  }, 250);
  return {
    refresh,
    destroy() {
      window.clearInterval(interval);
      observer.disconnect();
      document.removeEventListener('visibilitychange', checkpoint);
      window.removeEventListener('blur', checkpoint);
      window.removeEventListener('focus', check);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
    },
  };
}
