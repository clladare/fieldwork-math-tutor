import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceCapture, markDiscussionTarget } from '../discussion-view.js';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function fixture({ getMedia, transcribe, Recorder } = {}) {
  let stops = 0,
    timeout = null,
    recurringDelay = null,
    calls = 0;
  const states = [],
    transcripts = [],
    track = {
      stop() {
        stops++;
      },
    };
  const stream = { getTracks: () => [track] };
  class MockRecorder extends EventTarget {
    static isTypeSupported(type) {
      return type === 'audio/webm;codecs=opus';
    }
    constructor(s, options) {
      super();
      assert.equal(s, stream);
      this.mimeType = options.mimeType;
      this.state = 'inactive';
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        const e = new Event('dataavailable');
        e.data = new Blob(['voice'], { type: this.mimeType });
        this.dispatchEvent(e);
        this.dispatchEvent(new Event('stop'));
      });
    }
  }
  const controller = createVoiceCapture({
    mediaDevices: {
      getUserMedia: async (options) => {
        assert.deepEqual(options, { audio: true });
        return getMedia ? getMedia(stream) : stream;
      },
    },
    Recorder: Recorder || MockRecorder,
    transcribe: async (blob) => {
      calls++;
      assert.ok(blob instanceof Blob);
      assert.equal(await blob.text(), 'voice');
      return transcribe ? transcribe(blob) : 'What happened in the first line?';
    },
    onState: (...args) => states.push(args),
    onTranscript: (words) => transcripts.push(words),
    setTimer: (fn, delay) => {
      recurringDelay = delay;
      timeout = fn;
      return 1;
    },
    clearTimer: () => {
      timeout = null;
    },
  });
  return {
    controller,
    states,
    transcripts,
    get stops() {
      return stops;
    },
    get calls() {
      return calls;
    },
    get deadline() {
      return recurringDelay;
    },
    tick() {
      timeout?.();
    },
  };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test('native permission denial leaves typing available and sends no audio', async () => {
  const f = fixture({
    getMedia: () => {
      throw Object.assign(new Error('Denied'), { name: 'NotAllowedError' });
    },
  });
  await f.controller.start();
  assert.equal(f.states.at(-1)[0], 'idle');
  assert.match(f.states.at(-1)[1], /denied/);
  assert.equal(f.calls, 0);
});

test('stop transcribes once, stops every track, and only returns an editable transcript', async () => {
  const f = fixture();
  await f.controller.start();
  assert.equal(f.deadline, 60000);
  f.controller.stop();
  await flush();
  assert.equal(f.stops, 1);
  assert.equal(f.calls, 1);
  assert.deepEqual(
    f.states.map((r) => r[0]),
    ['requesting', 'recording', 'transcribing', 'idle']
  );
  assert.deepEqual(f.transcripts, ['What happened in the first line?']);
});

test('the 60 second limit stops recording even without a second click', async () => {
  const f = fixture();
  await f.controller.start();
  f.tick();
  await flush();
  assert.equal(f.stops, 1);
  assert.equal(f.calls, 1);
});

test('cancel during permission request releases a later grant without recording', async () => {
  const wait = deferred();
  const f = fixture({
    getMedia: async (stream) => {
      await wait.promise;
      return stream;
    },
  });
  const pending = f.controller.start();
  f.controller.cancel();
  wait.resolve();
  await pending;
  assert.equal(f.stops, 1);
  assert.equal(f.calls, 0);
  assert.deepEqual(f.transcripts, []);
});

test('cancel while recording discards audio and a cancelled transcription cannot edit another step', async () => {
  const pending = deferred();
  const f = fixture({ transcribe: () => pending.promise });
  await f.controller.start();
  f.controller.cancel();
  await flush();
  assert.equal(f.stops, 1);
  assert.equal(f.calls, 0);
  await f.controller.start();
  f.controller.stop();
  await flush();
  assert.equal(f.calls, 1);
  f.controller.cancel();
  pending.resolve('stale transcript');
  await flush();
  assert.deepEqual(f.transcripts, []);
  assert.equal(f.stops, 2);
});

test('mark identity survives reordering and changes when a recheck replaces a correction', () => {
  const mark = {
    observed: '6 × 7 = 41',
    correction: 'Count six groups of seven.',
    bounds: { left: 40, top: 80, right: 120, bottom: 150 },
  };
  assert.equal(markDiscussionTarget(mark, 0).key, markDiscussionTarget(mark, 1).key);
  assert.notEqual(
    markDiscussionTarget(mark, 0).key,
    markDiscussionTarget({ ...mark, correction: 'Another note.' }, 0).key
  );
});
