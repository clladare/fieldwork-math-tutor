import assert from 'node:assert/strict';
import test from 'node:test';
import { generatePerformanceReport } from '../tutor.js';
import { gradeSkills, levelLabel, MAX_LEVEL } from '../curriculum.js';

test('a legacy record with only lifetime totals does not generate an unsupported report', async () => {
  await assert.rejects(
    generatePerformanceReport({ reviewed: 20, correct: 18 }),
    /Complete a new problem/
  );
});

test('report shares at most 20 first scored reviews and verifies citations and weighted correct timing', async (t) => {
  const grade = MAX_LEVEL;
  const skill = gradeSkills(grade)[0];
  const start = Date.UTC(2026, 11, 1, 15);
  const recent = Array.from({ length: 25 }, (_, index) => ({
    id: 'private-id-' + index,
    at: start + index * 1000,
    day: '2026-12-01',
    grade,
    skill: skill.id,
    skillLabel: skill.label,
    correct: index % 2 === 0,
    elapsedMs: index % 2 === 0 ? index * 1000 : 999999,
    feedback: 'Check the domain. '.repeat(100),
    nextStep: 'Write the domain.',
    answer: 'private-answer',
    snapshot: 'private-snapshot',
    username: 'private-name',
  }));
  recent.push({ ...recent[24], at: start + 99999, correct: false });
  recent.reverse();
  let payload;
  const previous = globalThis.puter;
  t.after(() => {
    globalThis.puter = previous;
  });
  globalThis.puter = {
    auth: { isSignedIn: () => true },
    ai: {
      chat: async (messages, _, options) => {
        assert.equal(options.outputFormat.name, 'math_performance_report');
        payload = JSON.parse(messages[1].content);
        return {
          message: {
            content: JSON.stringify({
              overview: 'You answered some of these questions correctly.',
              strengths: [
                { text: 'Your most recent response was correct.', evidence: [1] },
                { text: 'Invalid', evidence: [900] },
              ],
              reviewAreas: [
                {
                  skill: skill.label,
                  reason: 'Recheck the domain.',
                  practice: 'Write the domain before simplifying.',
                  evidence: [2],
                },
                { skill: 'Imaginary skill', reason: 'Invalid', practice: 'Invalid', evidence: [1] },
              ],
            }),
          },
        };
      },
    },
  };
  const out = await generatePerformanceReport({ recent, username: 'private-name' });
  assert.equal(payload.reviews.length, 20);
  assert.equal(payload.reviews[0].correct, true);
  assert.equal(payload.reviews[0].feedback.length, 360);
  assert.deepEqual(payload.correctAnswerTimingByLevel, [
    { level: levelLabel(grade), timedCorrectAnswers: 10, meanActiveSeconds: 15 },
  ]);
  assert.doesNotMatch(JSON.stringify(payload), /private-|999999/);
  assert.equal(out.strengths.length, 1);
  assert.equal(out.reviewAreas.length, 1);
  assert.match(out.strengths[0], /2026-12-01/);
  assert.match(out.reviewAreas[0].reason, /incorrect/);
  assert.equal(out.reviewAreas[0].skill, skill.label);
  assert.equal(out.reviewAreas[0].practice, 'Write the domain before simplifying.');
});
