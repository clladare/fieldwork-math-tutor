import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeSkills, makeProblem, checkAnswer, newQuiz, advanceQuiz } from '../curriculum.js';

test('each grade rotates skills and every generated problem has an accepted exact solution', () => {
  for (let grade = 1; grade <= 8; grade++) {
    const skills = gradeSkills(grade);
    assert.equal(new Set(skills.map((s) => s.id)).size, 4);
    for (let sequence = 0; sequence < skills.length; sequence++) {
      assert.equal(makeProblem(grade, { sequence }).skill, skills[sequence].id);
    }
    for (const { id: skill } of skills) {
      assert.notEqual(makeProblem(grade, { excludeSkill: skill }).skill, skill);
      for (const difficulty of ['standard', 'support']) {
        for (let sample = 0; sample < 20; sample++) {
          const p = makeProblem(grade, { skill, difficulty });
          assert.equal(p.grade, grade);
          assert.equal(p.skill, skill);
          assert.ok(p.id && p.skillLabel && p.prompt && p.hint && p.steps.length >= 2);
          assert.ok(checkAnswer(p, p.answer), `ungradable target for ${p.skill}: ${p.answer}`);
          assert.equal(checkAnswer(p, ''), false);
          assert.equal(checkAnswer(p, '-8888888'), false);
        }
      }
    }
  }
});

test('exact numeric grading handles equivalent representations and rejects partial input', () => {
  const check = (target, value, fields = {}) => checkAnswer({ answer: target, ...fields }, value);
  for (const equivalent of ['2/4', '0.50', '.5', '½', '+1 / 2', '1⁄2'])
    assert.ok(check('1/2', equivalent));
  for (const equivalent of ['-1.5', '−1 1/2', '−1½', '-6/4']) assert.ok(check('-3/2', equivalent));
  for (const wrong of [
    '',
    'x = 1/2',
    '2/0',
    '1/2 is maybe right',
    '5/10 or 3/4',
    '.',
    '12,3',
    '0.499999999999999999',
  ]) {
    assert.equal(check('1/2', wrong), false);
  }
  assert.ok(check('1200', '1,200'));
  assert.ok(check('3', 'X = 3', { variable: 'x' }));
  assert.equal(check('3', 'y = 3', { variable: 'x' }), false);
  assert.ok(check('6', '6 square centimetres', { unit: 'cm²' }));
  assert.ok(check('6', '6 cm^2', { unit: 'cm²' }));
  assert.equal(check('6', '6 cm', { unit: 'cm²' }), false);
  assert.ok(check('3', '$3.00', { unit: 'dollar' }));
  assert.equal(check('3', '$3', { unit: 'cent' }), false);
});

function answer(quiz, correct) {
  const problem = makeProblem(quiz.grade, {
    skill: quiz.skill,
    difficulty: quiz.probe ? 'support' : 'standard',
  });
  return advanceQuiz(quiz, problem, correct);
}

test('a correct answer advances to a different domain and two domains increase the grade', () => {
  const start = newQuiz(3),
    first = answer(start, true),
    second = answer(first, true);
  assert.equal(first.grade, 3);
  assert.notEqual(first.skill, start.skill);
  assert.equal(second.grade, 4);
  assert.equal(second.level, 3);
  assert.equal(start.count, 0);
  assert.deepEqual(start.records, {});
});

test('a miss triggers same-skill diagnostic, then repeated misses test prerequisites', () => {
  const start = newQuiz(7),
    first = answer(start, false),
    second = answer(first, false);
  assert.equal(first.grade, start.grade);
  assert.equal(first.skill, start.skill);
  assert.equal(first.probe, true);
  assert.ok(second.grade < first.grade);
  assert.equal(second.probe, false);
  let state = second;
  for (let i = 0; i < 3; i++) state = answer(state, false);
  assert.equal(state.misses, 5);
  assert.equal(state.done, true);
  assert.equal(state.level, 1);
});

test('placement retains independently demonstrated levels if higher work is too difficult', () => {
  let state = newQuiz(4);
  state = answer(answer(state, true), true);
  assert.equal(state.level, 4);
  for (let i = 0; i < 5; i++) state = answer(state, false);
  assert.equal(state.done, true);
  assert.equal(state.level, 4);
});

test('one correct diagnostic moves on, and repeated attempts on one skill cannot raise placement', () => {
  let q = newQuiz(6);
  q = answer(q, false);
  const diagnosticSkill = q.skill;
  q = answer(q, true);
  assert.equal(q.probe, false);
  assert.equal(q.grade, 6);
  assert.notEqual(q.skill, diagnosticSkill);
  assert.equal(q.records[6].correctSkills.length, 1);
});

test('perfect placement ends at the ceiling, stopped attempts and duplicate submissions are idempotent', () => {
  const start = newQuiz(1),
    first = makeProblem(1, { skill: start.skill });
  let q = advanceQuiz(start, first, true);
  assert.equal(advanceQuiz(q, first, false), q);
  while (!q.done && q.count < 32) q = answer(q, true);
  assert.equal(q.level, 8);
  assert.equal(q.count, 17);
  assert.equal(q.misses, 0);
  assert.equal(answer(q, false), q);
  assert.deepEqual(JSON.parse(JSON.stringify(q)), q);
});
