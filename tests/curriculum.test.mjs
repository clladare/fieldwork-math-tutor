import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gradeSkills,
  makeProblem,
  checkAnswer,
  newQuiz,
  advanceQuiz,
  MAX_LEVEL,
  levels,
  levelLabel,
  normalizePlacement,
  practiceCeiling,
  quizPlacement,
} from '../curriculum.js';

test('each grade rotates skills and every generated problem has an accepted exact solution', () => {
  for (let grade = 1; grade <= MAX_LEVEL; grade++) {
    const skills = gradeSkills(grade);
    assert.ok(skills.length >= (grade <= 8 ? 4 : 6));
    assert.equal(new Set(skills.map((s) => s.id)).size, skills.length);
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

test('passing a level unlocks its successor and the Grade 1 starting floor needs evidence', () => {
  assert.equal(practiceCeiling(null), 1);
  assert.equal(practiceCeiling(undefined), 1);
  const floors = [newQuiz(1), answer(newQuiz(1), true)];
  for (let quiz of floors) {
    for (let miss = 0; miss < 5; miss++) quiz = answer(quiz, false);
    assert.deepEqual(quizPlacement(quiz), { grade: 1, passed: false });
    assert.equal(practiceCeiling(quizPlacement(quiz)), 1);
  }
  let passed = answer(answer(newQuiz(1), true), true);
  for (let miss = 0; miss < 5; miss++) passed = answer(passed, false);
  assert.equal(passed.done, true);
  assert.deepEqual(quizPlacement(passed), { grade: 1, passed: true });
  assert.equal(practiceCeiling(quizPlacement(passed)), 2);
  assert.equal(practiceCeiling({ grade: 1, at: 1234 }), 1);
  assert.equal(practiceCeiling({ grade: 8, at: 1234 }), 9);
  let middleSchool = newQuiz(8);
  for (let i = 0; i < 3; i++) middleSchool = answer(middleSchool, true);
  for (let miss = 0; miss < 5; miss++) middleSchool = answer(middleSchool, false);
  assert.deepEqual(quizPlacement(middleSchool), { grade: 8, passed: true });
  assert.equal(levelLabel(practiceCeiling(quizPlacement(middleSchool))), 'Algebra I');
  assert.equal(practiceCeiling({ grade: MAX_LEVEL, passed: true }), MAX_LEVEL);
  assert.equal(practiceCeiling({ grade: MAX_LEVEL }), MAX_LEVEL);
});

test('a high diagnostic starting level and incomplete or failed results do not grant practice access', () => {
  let quiz = newQuiz(MAX_LEVEL);
  assert.equal(quiz.grade, MAX_LEVEL);
  quiz = answer(quiz, true);
  for (let miss = 0; miss < 5; miss++) quiz = answer(quiz, false);
  assert.equal(quiz.done, true);
  assert.deepEqual(quizPlacement(quiz), { grade: 1, passed: false });
  assert.equal(practiceCeiling(quizPlacement(quiz)), 1);
  for (const placement of [
    { grade: 8, passed: false },
    { grade: 8, passed: 'true' },
    { grade: 15 },
  ]) {
    assert.equal(practiceCeiling(placement), 1);
  }
  assert.deepEqual(normalizePlacement({ grade: 8, passed: false }), { grade: 1, passed: false });
  const passedSkills = gradeSkills(8)
    .slice(0, 3)
    .map((skill) => skill.id);
  assert.deepEqual(
    quizPlacement({
      level: 12,
      records: {
        12: { correctSkills: ['unknown', 'unknown', 'unrecognized'] },
        9: { correctSkills: Array(4).fill(gradeSkills(9)[0].id) },
        8: { correctSkills: passedSkills },
      },
    }),
    { grade: 8, passed: true }
  );
});

test('an instructor assignment sets the exact ceiling until quiz-based access is restored', () => {
  const placed = { grade: 8, passed: true };
  for (const level of [1, 2, 9, MAX_LEVEL]) {
    assert.equal(practiceCeiling(null, { level }), level);
    assert.equal(practiceCeiling(placed, { level }), level);
  }
  assert.equal(practiceCeiling(placed, null), 9);
  for (const level of [0, MAX_LEVEL + 1, 2.5, '8']) {
    assert.equal(practiceCeiling(null, { level }), 1);
    assert.equal(practiceCeiling(placed, { level }), 9);
  }
});

test('releasing an assignment starts progression at that level and counts only matching quizzes', () => {
  const oldPlacement = { grade: 11, passed: true };
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const released = { level: null, baselineLevel: 3, resetId: second };
  assert.equal(practiceCeiling(oldPlacement, released), 3);
  assert.equal(practiceCeiling(oldPlacement, released, { [first]: 11 }), 3);
  assert.equal(practiceCeiling(oldPlacement, released, { [second]: 1 }), 3);
  assert.equal(practiceCeiling(oldPlacement, released, { [second]: 3 }), 4);
  assert.equal(practiceCeiling(null, released, { [second]: 8 }), 9);
  assert.equal(practiceCeiling(null, released, { [second]: MAX_LEVEL }), MAX_LEVEL);
  assert.equal(practiceCeiling(oldPlacement, { ...released, baselineLevel: 14 }), 14);
  for (const grade of ['8', 0, MAX_LEVEL + 1, { grade: 8 }])
    assert.equal(practiceCeiling(oldPlacement, released, { [second]: grade }), 3);
  assert.equal(practiceCeiling(oldPlacement, { ...released, level: 5 }, { [second]: 10 }), 5);
  assert.equal(practiceCeiling(oldPlacement, { level: null }, { [second]: 2 }), 12);
});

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
  const seen = new Set([1]);
  while (!q.done && q.count < MAX_LEVEL * 4) {
    const previous = q.grade;
    q = answer(q, true);
    assert.ok(q.grade === previous || q.grade === previous + 1);
    seen.add(q.grade);
  }
  assert.equal(q.level, MAX_LEVEL);
  assert.equal(q.count, 37);
  assert.equal(q.done, true);
  assert.deepEqual(
    [...seen],
    levels.map((level) => level.id)
  );
  assert.equal(q.misses, 0);
  assert.equal(answer(q, false), q);
  assert.deepEqual(JSON.parse(JSON.stringify(q)), q);
});

test('secondary course labels match the practice order and the ceiling is enforced', () => {
  assert.deepEqual(
    levels.slice(8).map((level) => level.label),
    ['Algebra I', 'Geometry', 'Algebra II', 'Precalculus', 'Calculus AB', 'Calculus BC']
  );
  assert.equal(levelLabel(1), 'Grade 1');
  assert.equal(levelLabel(8), 'Grade 8');
  assert.equal(newQuiz(100).grade, MAX_LEVEL);
  assert.equal(levelLabel(makeProblem(15).grade), 'Calculus BC');
  const bcSkills = gradeSkills(MAX_LEVEL).map((s) => s.id);
  for (const skill of [
    'series-convergence',
    'taylor',
    'series-radius',
    'parts-integral',
    'polar-area',
    'parametric',
  ]) {
    assert.ok(bcSkills.includes(skill));
    for (let i = 1; i < MAX_LEVEL; i++) assert.ok(!gradeSkills(i).some((s) => s.id === skill));
  }
});

test('advanced answers grade exact multiples of π, ordered pairs, solution sets, and convergence classifications', () => {
  const correct = (answerType, answer, submission, fields = {}) =>
    checkAnswer({ answerType, answer, ...fields }, submission);
  for (const entry of ['2π/6', '(1/3) pi', '1/3 × π', 'π/3'])
    assert.ok(correct('pi', '1/3π', entry), entry);
  for (const entry of ['(-2/3)π', '-(2/3)π', '−2π/3'])
    assert.ok(correct('pi', '-2π/3', entry), entry);
  for (const entry of ['0.33333π', 'π/0', '2π + 1', 'pi radians^2'])
    assert.equal(correct('pi', '1/3π', entry), false, entry);
  assert.ok(correct('pi', '3π', '3pi cubic centimeters', { unit: 'cm³' }));
  assert.ok(correct('pair', '(0.5, −3)', '(1/2, -3)'));
  assert.equal(correct('pair', '(3, 5)', '(5, 3)'), false);
  assert.equal(correct('pair', '(3, 5)', '(3, 5, 0)'), false);
  assert.ok(correct('set', '{30, 150}', '{150°, 30°}', { unit: 'degree' }));
  assert.equal(correct('set', '{30, 150}', '{30, 30}'), false);
  assert.ok(correct('classification', 'conditionally convergent', 'Converges conditionally.'));
  assert.equal(correct('classification', 'conditionally convergent', 'converges'), false);
});

test('representative upper-course prompts agree with independently worked answers', (t) => {
  t.mock.method(Math, 'random', () => 0);
  for (const [grade, skill, fragment, solution] of [
    [9, 'systems', '2x + y = 4', '(1, 2)'],
    [10, 'solid-volume', 'radius 2 cm and height 2 cm', '8π/3'],
    [11, 'radical-equations', '√(x + 1) = x − 1', '3'],
    [12, 'periodic-functions', '2 sin(2x) + 1', 'π'],
    [13, 'substitution', '∫ 2x(x² + 1)² dx', '7/3'],
    [14, 'parts-integral', '∫ 2x sin(2x) dx', '-π'],
    [14, 'polar-area', 'θ = π/2', 'π/2'],
    [14, 'taylor', 'coefficient of x²', '2'],
    [14, 'parametric', 'y = 2t³', '3'],
    [14, 'series-radius', '[2(x − 1)]ⁿ', '0.5'],
    [14, 'improper', '2/x²', '1'],
    [14, 'alternating-error', '(−1)ⁿ 2/n²', '1/8'],
  ]) {
    const problem = makeProblem(grade, { skill });
    assert.ok((problem.prompt + ' ' + problem.expression).includes(fragment), skill);
    assert.ok(checkAnswer(problem, solution), skill);
  }
});
