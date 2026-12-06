import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewWork, HANDWRITING_MODEL, TUTOR_MODEL } from '../tutor.js';

const problem = {
  grade: 9,
  skill: 'linear-models',
  skillLabel: 'Linear models',
  prompt: 'A rental costs $3 plus $5 per hour. The rider paid $28. Find the hours.',
  expression: '',
  answer: '5',
  hint: 'Separate the fixed charge from the charge for time.',
  steps: ['Subtract 3 from 28.', 'Divide 25 by 5.'],
};
const workImage = 'data:image/png;base64,V09SSw==',
  answerImage = 'data:image/png;base64,QU5TV0VS',
  detailImage = 'data:image/png;base64,REVUQUlM';
const workEvidence = {
  image: detailImage,
  bounds: { left: 10, top: 100, right: 900, bottom: 800 },
  strokeCount: 41,
};
const inverse = {
  status: 'error',
  before: '5h=25',
  after: 'h=20',
  numericStep: '25−5=20',
  operation: 'subtract',
  neededOperation: 'divide',
  operationMark: '−5',
  kind: 'inverse-operation',
  repair: '5h/5=25/5',
  bounds: { left: 200, top: 380, right: 880, bottom: 760 },
};
const badRead = {
  ...inverse,
  before: '8h=25',
  kind: 'modeling',
  operation: 'copy',
  operationMark: '8',
  repair: '8h=25',
  correction: 'A made-up error about 8h',
};
function mock(t, replies) {
  const calls = [],
    old = globalThis.puter;
  globalThis.puter = {
    auth: { isSignedIn: () => true },
    ai: {
      chat: async (messages, testMode, options) => {
        const name = options.outputFormat.name;
        calls.push({ name, messages, options });
        assert.equal(testMode, false);
        if (!Object.hasOwn(replies, name)) throw new Error('Unexpected request: ' + name);
        if (replies[name] instanceof Error) throw replies[name];
        return { message: { content: JSON.stringify(replies[name]) } };
      },
    },
  };
  t.after(() => {
    if (old === undefined) delete globalThis.puter;
    else globalThis.puter = old;
  });
  return calls;
}

test('two independent readings identify the active subtraction and exclude a correct setup or repeated result', async (t) => {
  const calls = mock(t, {
    math_answer_read: { status: 'clear', answerRead: '20' },
    math_work_read: inverse,
    math_work_verify: { ...inverse, operationMark: '-5', before: '5h = 25', after: 'h = 20' },
  });
  const out = await reviewWork({ problem, answerImage, workImage, workEvidence });
  assert.equal(out.correct, false);
  assert.equal(out.answerRead, '20');
  assert.equal(out.annotations.length, 1);
  assert.equal(out.annotations[0].observed, '5h=25 → h=20');
  assert.match(out.nextStep, /subtraction.*[Dd]ivide both sides by 5/);
  assert.doesNotMatch(JSON.stringify(out), /8h|3\s*\+\s*5h/);
  const read = calls.find((c) => c.name === 'math_answer_read');
  assert.ok(JSON.stringify(read.messages).includes(answerImage));
  assert.doesNotMatch(JSON.stringify(read.messages), /referenceAnswer|rental|V09SSw==|REVUQUlM/i);
  for (const call of calls.filter((c) => c.name.startsWith('math_work'))) {
    const content = JSON.stringify(call.messages);
    assert.ok(content.includes(workImage) && content.includes(detailImage));
    assert.ok(!content.includes(answerImage));
    assert.doesNotMatch(content, /5h\s*=\s*25|25−5=20|h=20|referenceAnswer/);
  }
  assert.ok(
    calls.every(
      (c) =>
        c.options.model === HANDWRITING_MODEL &&
        c.options.reasoning_effort === 'medium' &&
        c.options.fallback === false
    )
  );
});

test('a crossed-out or disputed expression cannot produce an accusation, markup or lower score', async (t) => {
  mock(t, {
    math_answer_read: { status: 'clear', answerRead: '5' },
    math_work_read: badRead,
    math_work_verify: { status: 'revised' },
  });
  const out = await reviewWork({ problem, workImage, answerImage });
  assert.equal(out.correct, true);
  assert.equal(out.answerRead, '5');
  assert.deepEqual(out.annotations, []);
  assert.doesNotMatch(out.feedback + out.nextStep, /8h|copied|wrong|subtracted/);
});

test('confirmed written 8h remains distinct from disputed 8h', async (t) => {
  const candidate = {
    ...badRead,
    before: '5h=25',
    after: '8h=25',
    kind: 'notation',
    repair: '5h=25',
  };
  mock(t, { math_work_read: candidate, math_work_verify: candidate });
  const out = await reviewWork({ problem, typedAnswer: '20', workImage });
  assert.equal(out.annotations.length, 1);
  assert.match(out.annotations[0].observed, /8h=25/);
});

test('a disputed coefficient can yield only the independently corroborated numerical move', async (t) => {
  mock(t, {
    math_work_read: { ...inverse, before: '8h=25', repair: '8h/5=25/5' },
    math_work_verify: inverse,
  });
  const out = await reviewWork({ problem, typedAnswer: '20', workImage });
  assert.equal(out.correct, false);
  assert.equal(out.annotations.length, 1);
  assert.equal(out.annotations[0].observed, '25−5=20');
  assert.doesNotMatch(JSON.stringify(out), /8h/);
});

test('a later number alone cannot establish subtraction, even when both readers guess it', async (t) => {
  const guess = { ...inverse, operationMark: '20', numericStep: 'h=20' };
  mock(t, { math_work_read: guess, math_work_verify: guess });
  const out = await reviewWork({ problem, typedAnswer: '20', workImage });
  assert.deepEqual(out.annotations, []);
  assert.match(out.nextStep, /Which operation/);
  assert.doesNotMatch(JSON.stringify(out), /subtraction|subtracted/);
});

test('sound cancellation is accepted without a second work request', async (t) => {
  const calls = mock(t, { math_work_read: { status: 'sound', correction: 'invented claim' } });
  const out = await reviewWork({ problem, typedAnswer: '5', workImage });
  assert.equal(out.correct, true);
  assert.deepEqual(out.annotations, []);
  assert.deepEqual(
    calls.map((c) => c.name),
    ['math_work_read']
  );
  assert.doesNotMatch(JSON.stringify(out), /invented/);
});

test('a failed work verifier does not alter a separately graded final answer', async (t) => {
  mock(t, { math_work_read: inverse, math_work_verify: new Error('service unavailable') });
  const out = await reviewWork({ problem, typedAnswer: '5', workImage });
  assert.equal(out.correct, true);
  assert.deepEqual(out.annotations, []);
  assert.match(out.feedback, /could not be verified/);
});

test('an ambiguous final answer is not graded or verified from scratch work', async (t) => {
  const calls = mock(t, {
    math_answer_read: { status: 'unclear', answerRead: '5?' },
    math_work_read: inverse,
  });
  const out = await reviewWork({ problem, answerImage, workImage });
  assert.equal(out.correct, null);
  assert.equal(out.answerRead, '');
  assert.deepEqual(out.annotations, []);
  assert.ok(!calls.some((c) => c.name === 'math_work_verify'));
});

test('placement never exposes a generated repair or worked answer', async (t) => {
  const leak = { ...inverse, repair: 'h=5', correction: 'The answer is five hours.' };
  mock(t, { math_work_read: leak, math_work_verify: leak });
  const out = await reviewWork({ problem, typedAnswer: '20', workImage, mode: 'quiz' });
  assert.equal(out.annotations.length, 1);
  assert.match(out.nextStep, /Which operation/);
  assert.doesNotMatch(JSON.stringify(out), /h=5\b|five hours|Divide 25 by 5/);
});

test('unrecognized equivalent forms use the text model without exposing images', async (t) => {
  const calls = mock(t, { math_answer_equivalence: { correct: true } });
  const out = await reviewWork({ problem, typedAnswer: 'five hours' });
  assert.equal(out.correct, true);
  assert.equal(calls[0].options.model, TUTOR_MODEL);
  assert.ok(!JSON.stringify(calls[0].messages).includes('data:image'));
});

function mockWorkPixels(t, pixels) {
  const oldDoc = globalThis.document,
    oldImage = globalThis.Image;
  const context = new Proxy(
    { getImageData: () => ({ data: pixels }) },
    { get: (obj, k) => obj[k] ?? (() => {}) }
  );
  globalThis.document = {
    createElement: () => ({ getContext: () => context, toDataURL: () => workImage }),
  };
  globalThis.Image = class {
    naturalWidth = 40;
    naturalHeight = 40;
    async decode() {}
  };
  t.after(() => {
    if (oldDoc === undefined) delete globalThis.document;
    else globalThis.document = oldDoc;
    if (oldImage === undefined) delete globalThis.Image;
    else globalThis.Image = oldImage;
  });
}

test('equivalent equation orientation and multiplication notation retain the confirmed transition as a text note when location contains no ink', async (t) => {
  mockWorkPixels(t, new Uint8ClampedArray(40 * 40 * 4).fill(255));
  const calls = mock(t, {
    math_work_read: inverse,
    math_work_verify: { ...inverse, before: '25 = 5 × h', after: '20 = h' },
  });
  const out = await reviewWork({ problem, typedAnswer: '20', workImage });
  assert.equal(out.annotations.length, 1);
  assert.equal(out.annotations[0].bounds, null);
  assert.match(out.nextStep, /Divide both sides by 5/);
  assert.ok(JSON.parse(calls[0].messages[1].content[0].text).workingCoordinateRulers);
});

test('the independent readers can both select the visible error row without estimating pixel coordinates', async (t) => {
  const pixels = new Uint8ClampedArray(40 * 40 * 4).fill(255);
  for (const top of [6, 24])
    for (let y = top; y < top + 4; y++)
      for (let x = 8; x < 28; x++) pixels.fill(32, (y * 40 + x) * 4, (y * 40 + x) * 4 + 3);
  mockWorkPixels(t, pixels);
  const sameRow = { ...inverse, bounds: null, inkRegionId: 2 };
  const calls = mock(t, { math_work_read: sameRow, math_work_verify: sameRow });
  const result = await reviewWork({ problem, typedAnswer: '20', workImage });
  assert.deepEqual(
    calls.map((c) => c.name),
    ['math_work_read', 'math_work_verify']
  );
  const groups = JSON.parse(calls[0].messages[1].content[0].text).inkRegions;
  assert.equal(groups.length, 2);
  assert.deepEqual(result.annotations[0].bounds, groups[1].bounds);
  assert.ok(result.annotations[0].bounds.top > 500);
});

test('upper-course work can retain a verified symbolic repair and provide a worked check on success', async (t) => {
  const calculus = {
    grade: 13,
    skillLabel: 'Derivatives',
    prompt: 'Evaluate the derivative at x = 2.',
    expression: 'f(x) = x³',
    answer: '12',
    hint: 'Apply the power rule before substituting x = 2.',
    steps: ['f′(x) = 3x².', 'At x = 2, f′(2) = 3 × 2² = 12.'],
  };
  const slip = {
    ...inverse,
    before: 'f(x)=x³',
    after: 'f′(x)=3x',
    kind: 'derivative-rule',
    operation: 'other',
    neededOperation: 'other',
    operationMark: '',
    numericStep: '',
    repair: 'f′(x)=3x²',
  };
  const replies = {
    math_work_read: slip,
    math_work_verify: { ...slip, before: 'f(x)=x^3', repair: 'f′(x)=3x^2' },
  };
  mock(t, replies);
  const incorrect = await reviewWork({ problem: calculus, typedAnswer: '6', workImage });
  assert.equal(incorrect.annotations.length, 1);
  assert.match(incorrect.nextStep, /differentiation rule/);
  assert.match(incorrect.nextStep, /f′\(x\)=3x²/);
  replies.math_work_read = { status: 'sound', after: 'f′(x)=3x²' };
  const sound = await reviewWork({ problem: calculus, typedAnswer: '12', workImage });
  assert.equal(sound.correct, true);
  assert.deepEqual(sound.annotations, []);
  assert.equal(sound.nextStep, calculus.steps[0]);
});
