import test from 'node:test';
import assert from 'node:assert/strict';
import { askAboutStep, transcribeQuestion } from '../discussion.js';
import { HANDWRITING_MODEL } from '../tutor.js';

const base = {
  problem: {
    id: 'bike',
    grade: 9,
    prompt: 'Solve the equation.',
    expression: '5h = 25',
    steps: ['Divide both sides by 5.'],
    answer: 5,
  },
  target: { key: 'feedback', label: 'Tutor feedback', detail: 'Check the operation.' },
  review: {
    correct: false,
    answerRead: '20',
    feedback: 'I read 8h.',
    nextStep: 'Check the coefficient.',
  },
  question: 'I crossed out the 5. Why can’t I subtract it?',
  history: [{ question: 'Did you read an 8?', reply: 'Let’s check the previous line.' }],
};
const picture = 'data:image/png;base64,AAAA';

test('discussion sends just this step, its conversation and the submitted board to the handwriting model', async (t) => {
  let messages, options;
  t.after(() => {
    delete globalThis.puter;
  });
  globalThis.puter = {
    auth: { isSignedIn: () => true },
    ai: {
      chat: async (m, _s, o) => {
        messages = m;
        options = o;
        return { message: { content: 'The 5 multiplies h. Dividing both sides by 5 undoes it.' } };
      },
    },
  };
  const args = {
    ...base,
    mode: 'practice',
    workImage: picture,
    workEvidence: { image: picture },
    username: 'private',
    notes: 'unrelated',
  };
  assert.match(await askAboutStep(args), /Dividing/);
  const data = JSON.parse(messages[1].content[0].text);
  assert.equal(data.selectedStep.detail, base.target.detail);
  assert.deepEqual(data.conversation, base.history);
  assert.deepEqual(data.workedSolution, base.problem.steps);
  assert.equal(data.question, base.question);
  assert.equal(messages[1].content.filter((p) => p.type === 'image_url').length, 2);
  assert.equal(options.model, HANDWRITING_MODEL);
  assert.equal(options.fallback, false);
  assert.doesNotMatch(JSON.stringify(messages), /private|unrelated/);
  const bounds = { left: 100, top: 250, right: 450, bottom: 400 };
  const crop = 'data:image/png;base64,BBBB';
  await askAboutStep({ ...args, target: { ...args.target, bounds }, stepImage: crop });
  assert.deepEqual(
    JSON.parse(messages[1].content[0].text).selectedStep.boundsOnOriginalPage,
    bounds
  );
  assert.ok(messages[1].content.some((part) => part.image_url?.url === crop));
  await askAboutStep({ ...args, mode: 'quiz' });
  assert.equal(JSON.parse(messages[1].content[0].text).workedSolution, undefined);
  assert.match(messages[0].content, /Do not reveal the final answer/);
  await assert.rejects(askAboutStep({ ...args, review: null }), /Check your work/);
  await assert.rejects(askAboutStep({ ...args, question: '  ' }), /question/);
});

test('voice sends only an audio clip for OpenAI transcription and returns editable text', async (t) => {
  t.after(() => {
    delete globalThis.puter;
  });
  const audio = new Blob(['example'], { type: 'audio/webm' });
  let calls = 0;
  globalThis.puter = {
    auth: { isSignedIn: () => true },
    ai: {
      speech2txt: async (file, options) => {
        calls++;
        assert.equal(file, audio);
        assert.deepEqual(options, { provider: 'openai', response_format: 'text' });
        return { text: ' Why divide by five? ' };
      },
    },
  };
  assert.equal(await transcribeQuestion(audio), 'Why divide by five?');
  await assert.rejects(transcribeQuestion(new Blob([], { type: 'audio/webm' })), /recording/);
  assert.equal(calls, 1);
});

test('a historical result discussion supplies only known feedback and requests missing steps', async (t) => {
  t.after(() => {
    delete globalThis.puter;
  });
  let messages;
  globalThis.puter = {
    auth: { isSignedIn: () => true },
    ai: {
      chat: async (request) => {
        messages = request;
        return { message: { content: 'What equation did you write before that step?' } };
      },
    },
  };
  await askAboutStep({
    ...base,
    summaryOnly: true,
    mode: 'practice',
    problem: { id: 'summary-id', grade: 9, skillLabel: 'Linear models' },
    workImage: picture,
    stepImage: picture,
    workEvidence: { image: picture },
  });
  const data = JSON.parse(messages[1].content[0].text);
  assert.equal(data.recordType, 'result summary');
  assert.equal(data.previousReview.correct, false);
  assert.equal(data.previousReview.feedback, base.review.feedback);
  assert.equal(data.problem.question, undefined);
  assert.equal(data.workedSolution, undefined);
  assert.equal(messages[1].content.length, 1);
  assert.match(messages[0].content, /Never invent the original problem/);
  assert.match(messages[0].content, /practice discussion/);
});
