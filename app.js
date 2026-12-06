import { InkBoard } from './board.js';
import { makeProblem, checkAnswer, newQuiz, advanceQuiz } from './curriculum.js';
import { existingUser, signIn, signOut, presentProblem, reviewWork } from './tutor.js';
import { Progress, read, write } from './progress.js';
import { $, fillIcons, showDialog, escapeHtml as esc, loadSdk, toast } from './ui.js';
import { drawGeometry } from './geometry.js';

const welcome = {
  label: 'Getting started',
  title: 'Let’s work it out.',
  text: 'Use the whiteboard to show your thinking, then write your final answer in the box below.',
};
let user = null,
  ledger = new Progress(null),
  current,
  workBoard,
  answerBoard;
let busy = false,
  restoring = false,
  expanded = false,
  requestNumber = 0,
  sdkDialog = 0;
let note = welcome,
  lastFocus = null;
const profileId = () => user?.id ?? 'guest';
const draftKey = () => 'desk:' + profileId();
const maxGrade = () => ledger.summary().placement?.grade ?? 8;
const bound = (n, max = 8) => Math.min(max, Math.max(1, Math.round(Number(n) || 3)));
const gradeOptions = (max, selected) =>
  Array.from(
    { length: max },
    (_, i) =>
      '<option value="' +
      (i + 1) +
      '"' +
      (i + 1 === selected ? ' selected' : '') +
      '>Grade ' +
      (i + 1) +
      '</option>'
  ).join('');
const validDraft = (d) =>
  d?.problem?.id &&
  Array.isArray(d.problem.steps) &&
  ['practice', 'quiz'].includes(d.mode) &&
  (d.mode !== 'quiz' || (d.quiz?.records && Number.isInteger(d.quiz.count))) &&
  d.problem.grade >= 1 &&
  d.problem.grade <= 8;

function newDesk(grade, quiz = null, sequence = 0, previous = null) {
  grade = bound(quiz?.grade ?? grade);
  const options = quiz
    ? { skill: quiz.skill, sequence: quiz.count, difficulty: quiz.probe ? 'support' : 'standard' }
    : { sequence, ...(grade === 3 && sequence === 0 ? { skill: 'products' } : {}) };
  let problem = makeProblem(grade, options);
  for (
    let i = 0;
    previous &&
    i < 5 &&
    problem.prompt === previous.prompt &&
    problem.expression === previous.expression;
    i++
  )
    problem = makeProblem(grade, options);
  return {
    mode: quiz ? 'quiz' : 'practice',
    grade,
    quiz,
    sequence,
    problem,
    answerMode: 'draw',
    typed: '',
    work: [],
    answer: [],
    review: null,
    hinted: false,
    firstGraded: false,
  };
}
function capture() {
  if (!current || restoring) return;
  current.work = workBoard.serialize();
  current.answer = answerBoard.serialize();
  current.typed = $('typed').value;
  current.note = note;
  write(draftKey(), current, true);
}
function changeNote(label, title, text, step = '') {
  note = { label, title, text, step };
  $('note-label').textContent = label;
  $('note-title').textContent = title;
  $('note-text').textContent = text;
  $('note-step').textContent = step;
  $('note-step').hidden = !step;
}
function paintInkState() {
  if (!workBoard || !answerBoard) return;
  $('work-placeholder').hidden = workBoard.hasInk();
  $('answer-placeholder').hidden = answerBoard.hasInk();
  $('undo').disabled = !workBoard.canUndo || busy || !!current?.review;
  $('redo').disabled = !workBoard.canRedo || busy || !!current?.review;
  $('clear-work').disabled = !workBoard.hasInk() || busy || !!current?.review;
  $('undo-answer').disabled = !answerBoard.canUndo || busy || !!current?.review;
  $('clear-answer').disabled = !answerBoard.hasInk() || busy || !!current?.review;
}
function onInk() {
  paintInkState();
  capture();
}
function setTool(tool) {
  workBoard.setTool(tool);
  for (const id of ['pen', 'eraser']) {
    $(id).classList.toggle('selected', tool === id);
    $(id).setAttribute('aria-pressed', String(tool === id));
  }
}
function answerMode(mode) {
  current.answerMode = mode;
  $('answer-area').hidden = mode !== 'draw';
  $('typed').hidden = mode !== 'type';
  for (const [id, val] of [
    ['draw-mode', 'draw'],
    ['type-mode', 'type'],
  ]) {
    $(id).classList.toggle('on', mode === val);
    $(id).setAttribute('aria-pressed', String(mode === val));
  }
  if (mode === 'draw') answerBoard.resize();
}
function metrics() {
  const sum = ledger.summary(),
    q = current.quiz;
  $('count-reviewed').textContent = sum.reviewed;
  $('count-correct').textContent = sum.correct;
  $('level-caption').textContent = q
    ? 'Quiz · ' + q.count + ' reviewed · ' + q.misses + ' of 5 misses'
    : sum.placement
      ? 'Placed at grade ' + sum.placement.grade
      : 'Grade ' + current.grade + ' practice';
  $('level-dots').innerHTML = Array.from(
    { length: 8 },
    (_, i) =>
      '<b class="' + (i < (sum.placement?.grade ?? current.grade) ? 'filled' : '') + '"></b>'
  ).join('');
  $('account-name').textContent = user ? user.name : 'Sign in';
  $('tutor-status').textContent = user ? 'OpenAI tutor' : 'Practice guide';
}
function render() {
  const q = current.quiz,
    reviewed = !!current.review,
    frozen = busy || reviewed;
  $('page-title').textContent = q ? 'Placement quiz' : 'Practice desk';
  $('practice-nav').classList.toggle('current', !q);
  $('quiz-nav').classList.toggle('current', !!q);
  $('grade').innerHTML = gradeOptions(q ? 8 : maxGrade(), current.grade);
  $('grade').disabled = !!q || busy;
  document.querySelector('.level-control label').textContent = q
    ? 'Question level'
    : 'Practice level';
  $('problem-number').textContent =
    (q ? 'Quiz question ' : 'Problem ') + String(current.sequence + 1).padStart(2, '0');
  $('skill').textContent = current.problem.skillLabel;
  $('problem-title').textContent = current.problem.prompt;
  $('problem-expression').textContent = current.problem.expression;
  $('problem-expression').hidden = !current.problem.expression;
  document.querySelector('.problem-card').classList.toggle('words', !current.problem.expression);
  $('quiz-tile-title').textContent = q ? 'Placement in progress' : 'Find your level';
  $('quiz-tile-text').textContent = q
    ? q.done
      ? 'See your result'
      : 'View quiz details'
    : 'Take the placement quiz';
  $('hint').hidden = !!q || reviewed;
  $('hint').disabled = busy;
  $('hint').querySelector('span').textContent = current.hinted ? 'Read hint again' : 'Get a hint';
  $('review').disabled = busy;
  $('review').querySelector('span').textContent = busy
    ? 'Reviewing…'
    : q?.done
      ? 'View placement'
      : reviewed
        ? q
          ? 'Next question'
          : 'Next problem'
        : 'Check my work';
  $('retry').hidden = !!q || !reviewed || current.review.correct;
  $('submit-help').textContent = reviewed
    ? 'Review your tutor notes.'
    : busy
      ? 'Your tutor is reading your work.'
      : 'Put only your final result in this box.';
  $('work-canvas').style.pointerEvents = frozen ? 'none' : '';
  $('answer-canvas').style.pointerEvents = frozen ? 'none' : '';
  $('typed').readOnly = frozen;
  for (const id of ['draw-mode', 'type-mode', 'quiz-nav', 'practice-nav', 'quiz-tile', 'account'])
    $(id).disabled = busy || ((id === 'draw-mode' || id === 'type-mode') && reviewed);
  metrics();
  paintInkState();
}
function installDesk(d, requestIntro = false) {
  requestNumber++;
  restoring = true;
  current = d;
  $('typed').value = d.typed ?? '';
  answerMode(d.answerMode ?? 'draw');
  workBoard.restore(d.work ?? []);
  answerBoard.restore(d.answer ?? []);
  const n =
    d.note ??
    (d.quiz
      ? {
          label: d.quiz.probe ? 'Skill follow-up' : 'Placement quiz',
          title: d.quiz.probe ? 'Try a closer look.' : 'Show what you know.',
          text: d.quiz.probe
            ? 'This question checks the same skill with a simpler example.'
            : 'Solve this question on your own. Your answers determine what comes next.',
        }
      : welcome);
  changeNote(n.label, n.title, n.text, n.step);
  restoring = false;
  render();
  capture();
  if (requestIntro && user) void introduce();
}
async function introduce() {
  const version = ++requestNumber,
    item = current.problem;
  const summary = ledger.summary(),
    t = summary.skills[item.skillLabel];
  try {
    const message = await presentProblem({
      problem: item,
      mode: current.mode,
      context: {
        skillReviewed: t?.reviewed ?? 0,
        skillCorrect: t?.correct ?? 0,
        previousSkill: summary.last?.skill,
        previousWasCorrect: summary.last?.correct,
      },
    });
    if (version !== requestNumber || busy || current.review || current.hinted) return;
    changeNote('From your tutor', current.quiz?.probe ? 'A closer look' : 'Your turn', message);
    capture();
  } catch {
    /* The verified curriculum question remains available while the tutor reconnects. */
  }
}
function startPractice(grade, sequence = 0) {
  const old = current,
    next = newDesk(bound(grade, maxGrade()), null, sequence, old?.problem);
  next.answerMode = old?.answerMode ?? 'draw';
  installDesk(next, true);
  scrollDesk();
}
function scrollDesk() {
  if (window.scrollY > 130) $('page-title').scrollIntoView({ block: 'start' });
}
function showFeedback() {
  const box = $('notes').getBoundingClientRect();
  if (box.top < 0 || box.bottom > innerHeight)
    $('tutor-heading').scrollIntoView({ block: 'center' });
}
function submitFeedback(result) {
  const { correct, answerRead, feedback, nextStep } = result;
  const signed = !!user;
  if (correct === null) {
    changeNote('Needs clarification', 'Let’s read that again.', feedback, nextStep);
    render();
    capture();
    showFeedback();
    return;
  }
  if (current.quiz) current.quiz = advanceQuiz(current.quiz, current.problem, correct);
  if (!current.firstGraded) {
    ledger.submit(current.problem, correct, current.quiz?.done ? current.quiz.level : null);
    current.firstGraded = true;
  }
  current.review = result;
  const label = signed ? 'OpenAI review' : 'Typed answer check';
  const title = correct ? 'That’s correct.' : 'Let’s revisit that.';
  const transcript = signed && answerRead ? 'I read your answer as “' + answerRead + '”. ' : '';
  changeNote(label, title, transcript + feedback, nextStep);
  render();
  capture();
  if (current.quiz?.done) placementResult();
  else showFeedback();
}
async function checkWork() {
  if (busy) return;
  if (current.review) {
    if (current.quiz?.done) {
      placementResult();
      return;
    }
    if (current.quiz) {
      const next = newDesk(current.quiz.grade, current.quiz, current.quiz.count, current.problem);
      next.answerMode = current.answerMode;
      installDesk(next, true);
      scrollDesk();
    } else startPractice(current.grade, current.sequence + 1);
    return;
  }
  const drawing = current.answerMode === 'draw',
    typed = drawing ? '' : $('typed').value.trim();
  if (drawing ? !answerBoard.hasInk() : !typed) {
    toast('Write or type your final answer first.');
    if (!drawing) $('typed').focus();
    return;
  }
  if (drawing && !user) {
    openAccount(true);
    return;
  }
  requestNumber++;
  busy = true;
  render();
  try {
    const problem = current.problem;
    let result;
    if (user) {
      const hasWork = workBoard.hasInk();
      result = await reviewWork({
        problem,
        mode: current.mode,
        typedAnswer: typed,
        workImage: hasWork ? workBoard.toDataURL() : null,
        hasWork,
        hasAnswer: drawing,
        answerImage: drawing ? answerBoard.toDataURL() : null,
      });
    } else {
      const correct = checkAnswer(problem, typed);
      result = {
        correct,
        answerRead: typed,
        feedback: correct
          ? 'Your typed answer matches the answer key.'
          : current.quiz
            ? 'This answer needs another look.'
            : 'Check this step: ' + problem.steps[0],
        nextStep: current.quiz
          ? 'Continue to the next question when you’re ready.'
          : correct
            ? 'Try another problem at this grade when you’re ready.'
            : problem.hint,
      };
    }
    busy = false;
    submitFeedback(result);
  } catch (error) {
    busy = false;
    changeNote(
      'Review paused',
      'Your work is here.',
      error.message,
      'You can submit this same answer again.'
    );
    render();
    capture();
    showFeedback();
  }
}
function confirmChange(title, body, label, run) {
  showDialog(
    'Your workspace',
    title,
    '<p>' +
      esc(body) +
      '</p><div class="dialog-actions"><button class="primary" id="confirm-action">' +
      esc(label) +
      '</button><button class="outline-btn" id="cancel-action">Keep working</button></div>'
  );
  $('confirm-action').onclick = () => {
    $('dialog').close();
    run();
  };
  $('cancel-action').onclick = () => $('dialog').close();
}
function startQuizDialog() {
  if (busy) return;
  if (current.quiz?.done) {
    placementResult();
    return;
  }
  if (current.quiz) {
    showDialog(
      'Placement quiz',
      'Quiz in progress',
      '<p>You’ve reviewed ' +
        current.quiz.count +
        ' questions with ' +
        current.quiz.misses +
        ' misses. After a miss, you’ll try a related question. The quiz ends after five misses or at the top of the grade range.</p><div class="dialog-actions"><button class="primary" id="continue-quiz">Continue quiz</button></div>'
    );
    $('continue-quiz').onclick = () => $('dialog').close();
    return;
  }
  showDialog(
    'Placement quiz',
    'Find your practice level',
    '<p>Start at a familiar grade. Correct answers across different skills move you up. A missed answer leads to a closer look at that skill.</p><p>The quiz gives you a practice level after five misses, or sooner if you master the top grade.</p><label class="dialog-field" for="quiz-start-grade">Starting grade <select id="quiz-start-grade">' +
      gradeOptions(8, current.grade) +
      '</select></label><small>Your current practice problem will be replaced.</small><div class="dialog-actions"><button class="primary" id="start-quiz">Start quiz</button><button class="outline-btn" id="cancel-quiz">Keep practicing</button></div>'
  );
  $('start-quiz').onclick = () => {
    const q = newQuiz(Number($('quiz-start-grade').value));
    const d = newDesk(q.grade, q);
    d.answerMode = current.answerMode;
    $('dialog').close();
    installDesk(d, true);
    scrollDesk();
  };
  $('cancel-quiz').onclick = () => $('dialog').close();
}
function placementResult() {
  const q = current.quiz;
  if (!q?.done) return;
  const grades = q.level > 1 ? 'Grades 1–' + q.level : 'Grade 1';
  showDialog(
    'Placement complete',
    'Practice at grade ' + q.level,
    '<p>You answered ' +
      (q.count - q.misses) +
      ' of ' +
      q.count +
      ' questions correctly. ' +
      esc(grades) +
      ' ' +
      (q.level > 1 ? 'are' : 'is') +
      ' now available for practice.</p><p>This is a starting point based on the skills in this quiz. You can take it again as you learn.</p><div class="dialog-actions"><button class="primary" id="practice-result">Practice grade ' +
      q.level +
      '</button><button class="outline-btn" id="result-notes">Review last answer</button></div>'
  );
  $('practice-result').onclick = () => {
    $('dialog').close();
    startPractice(q.level);
  };
  $('result-notes').onclick = () => {
    $('dialog').close();
    showFeedback();
  };
}
function progressDialog() {
  const sum = ledger.summary(),
    items = Object.entries(sum.skills).sort((a, b) => b[1].reviewed - a[1].reviewed);
  showDialog(
    'Learning record',
    'Your progress',
    '<p>' +
      sum.correct +
      ' correct out of ' +
      sum.reviewed +
      ' problems reviewed on the first try.</p><p>' +
      esc(
        sum.placement
          ? 'Your placement is grade ' + sum.placement.grade + '.'
          : 'Complete a placement quiz to set your practice level.'
      ) +
      '</p>' +
      (items.length
        ? '<ul class="progress-list">' +
          items
            .map(
              ([skill, val]) =>
                '<li><span>' +
                esc(skill) +
                '</span><strong>' +
                val.correct +
                ' / ' +
                val.reviewed +
                '</strong></li>'
            )
            .join('') +
          '</ul>'
        : '') +
      '<small>' +
      esc(ledger.syncState) +
      '</small><div class="dialog-actions"><button class="primary" id="close-progress">Back to desk</button></div>'
  );
  $('close-progress').onclick = () => $('dialog').close();
}
function useProfile(profile, allowTransfer = false, continueSubmission = false) {
  capture();
  const prior = current;
  ledger.active = false;
  user = profile;
  ledger = new Progress(profile);
  const draft = read(draftKey(), null, true);
  const handoff =
    allowTransfer &&
    !prior?.firstGraded &&
    (prior?.quiz || prior?.grade <= maxGrade()) &&
    (prior.work?.length || prior.answer?.length || prior.typed);
  const newProfileDesk = !handoff && !validDraft(draft);
  const d =
    handoff && (continueSubmission || !validDraft(draft))
      ? { ...prior, note: null }
      : validDraft(draft)
        ? draft
        : newDesk(ledger.summary().placement?.grade ?? 3);
  installDesk(d, !!profile && !validDraft(draft));
  if (profile)
    void ledger.sync(() => {
      const placement = ledger.summary().placement?.grade;
      const untouched =
        newProfileDesk &&
        current === d &&
        !current.review &&
        !busy &&
        !workBoard.hasInk() &&
        !answerBoard.hasInk() &&
        !$('typed').value.trim();
      if (
        current.mode === 'practice' &&
        placement &&
        (current.grade > placement || (untouched && current.grade !== placement))
      )
        startPractice(placement);
      else render();
    });
}
function openAccount(fromReview = false) {
  if (user) {
    showDialog(
      'Student account',
      user.name,
      '<p>Your OpenAI tutor is connected through Puter. Your private progress summary syncs across devices. The current board stays in this tab.</p><small>' +
        esc(ledger.syncState) +
        '</small><div class="dialog-actions"><button class="outline-btn" id="sign-out">Sign out</button></div>'
    );
    $('sign-out').onclick = async () => {
      $('sign-out').disabled = true;
      try {
        await ledger.pending;
        await signOut();
        write('connected', false);
        $('dialog').close();
        useProfile(null);
        toast('Signed out. Guest practice is ready.');
      } catch {
        $('sign-out').disabled = false;
        toast('Sign-out did not finish. Try again.');
      }
    };
    return;
  }
  const stamp = ++sdkDialog;
  showDialog(
    'Student sign-in',
    'Connect your tutor',
    '<p>Sign in with Puter to have OpenAI read your handwriting, review your steps, and remember your practice level across devices.</p><p>Checking your work sends this problem and the submitted boards to Puter and OpenAI. Your progress summary is saved privately with your account.</p><small>Puter is for ages 13 and up, subject to local age rules. AI requests use your account’s allowance. <a href="https://docs.puter.com/user-pays-model/" target="_blank" rel="noreferrer">Usage details</a> · <a href="https://puter.com/terms" target="_blank" rel="noreferrer">Terms</a></small><p id="sign-message" role="status"></p><div class="dialog-actions"><button class="primary" id="sign-in" disabled>Connecting…</button><button class="outline-btn" id="guest">' +
      (fromReview ? 'Type as guest' : 'Continue as guest') +
      '</button></div>'
  );
  const button = $('sign-in');
  function prepare() {
    button.disabled = true;
    button.textContent = 'Connecting…';
    $('sign-message').textContent = '';
    loadSdk()
      .then(() => {
        if (stamp !== sdkDialog || !button.isConnected) return;
        button.disabled = false;
        button.textContent = 'Sign in with Puter';
        button.onclick = async () => {
          button.disabled = true;
          button.textContent = 'Signing in…';
          try {
            const profile = await signIn();
            if (stamp !== sdkDialog || !$('dialog').open || !button.isConnected) return;
            write('connected', true);
            $('dialog').close();
            useProfile(profile, true, fromReview);
            toast('Tutor connected. Your practice desk is ready.');
          } catch (error) {
            if (button.isConnected) {
              $('sign-message').textContent = error.message;
              button.disabled = false;
              button.textContent = 'Sign in with Puter';
            }
          }
        };
      })
      .catch((error) => {
        if (stamp !== sdkDialog || !button.isConnected) return;
        $('sign-message').textContent = error.message;
        button.disabled = false;
        button.textContent = 'Reconnect';
        button.onclick = prepare;
      });
  }
  prepare();
  $('guest').onclick = () => {
    $('dialog').close();
    if (fromReview) {
      answerMode('type');
      $('typed').focus();
      capture();
    }
  };
}
function expandBoard() {
  expanded = !expanded;
  document.body.classList.toggle('board-open', expanded);
  $('board-card').classList.toggle('expanded', expanded);
  $('expand').setAttribute('aria-label', expanded ? 'Reduce whiteboard' : 'Expand whiteboard');
  $('expand').title = expanded ? 'Reduce whiteboard' : 'Expand whiteboard';
  $('expand').firstElementChild.dataset.icon = expanded ? 'shrink' : 'expand';
  fillIcons($('expand'));
  workBoard.resize();
  if (expanded) {
    lastFocus = document.activeElement;
    $('expand').focus();
  } else lastFocus?.focus();
}
fillIcons();
drawGeometry($('geometry'));
workBoard = new InkBoard($('work-canvas'), { onChange: onInk });
answerBoard = new InkBoard($('answer-canvas'), { onChange: onInk });
workBoard.setColor('#263e34');
answerBoard.setColor('#263e34');
$('expand').onclick = expandBoard;
$('pen').onclick = () => setTool('pen');
$('eraser').onclick = () => setTool('eraser');
for (const swatch of document.querySelectorAll('.swatch'))
  swatch.onclick = () => {
    workBoard.setColor(swatch.dataset.color);
    setTool('pen');
    for (const s of document.querySelectorAll('.swatch')) {
      s.classList.toggle('chosen', s === swatch);
      s.setAttribute('aria-pressed', String(s === swatch));
    }
  };
$('undo').onclick = () => workBoard.undo();
$('redo').onclick = () => workBoard.redo();
$('clear-work').onclick = () => workBoard.clear();
$('undo-answer').onclick = () => answerBoard.undo();
$('clear-answer').onclick = () => answerBoard.clear();
for (const [id, mode] of [
  ['draw-mode', 'draw'],
  ['type-mode', 'type'],
])
  $(id).onclick = () => {
    answerMode(mode);
    capture();
    if (mode === 'type') $('typed').focus();
  };
$('typed').oninput = capture;
$('typed').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    void checkWork();
  }
};
$('review').onclick = checkWork;
$('retry').onclick = () => {
  current.review = null;
  changeNote('Practice revision', 'Try that step again.', current.problem.hint);
  render();
  capture();
  if (current.answerMode === 'type') $('typed').focus();
};
$('hint').onclick = () => {
  current.hinted = true;
  requestNumber++;
  changeNote('Practice hint', 'Try this approach.', current.problem.hint);
  render();
  capture();
  showFeedback();
};
$('grade').onchange = () => {
  const grade = Number($('grade').value);
  $('grade').value = String(current.grade);
  if (!current.review && (workBoard.hasInk() || answerBoard.hasInk() || $('typed').value.trim()))
    confirmChange(
      'Change practice level?',
      'Starting a different grade replaces this problem and its board.',
      'Start grade ' + grade,
      () => startPractice(grade)
    );
  else startPractice(grade);
};
$('practice-nav').onclick = () => {
  if (!current.quiz) {
    scrollDesk();
    return;
  }
  if (current.quiz.done) {
    startPractice(current.quiz.level);
    return;
  }
  confirmChange(
    'Leave this quiz?',
    'Your completed reviews are saved. Leaving ends this quiz before it assigns a placement.',
    'Return to practice',
    () => startPractice(ledger.summary().placement?.grade ?? 3)
  );
};
$('quiz-nav').onclick = startQuizDialog;
$('quiz-tile').onclick = startQuizDialog;
$('progress-nav').onclick = progressDialog;
$('account').onclick = () => openAccount();
$('dialog-close').onclick = () => $('dialog').close();
$('dialog').addEventListener('click', (e) => {
  if (e.target === $('dialog')) {
    const r = $('dialog').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      $('dialog').close();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && expanded && !$('dialog').open) expandBoard();
});
const saved = read(draftKey(), null, true);
installDesk(validDraft(saved) ? saved : newDesk(ledger.summary().placement?.grade ?? 3));
if (read('connected', false))
  loadSdk()
    .then(existingUser)
    .then((profile) => {
      if (profile && !user && !busy) useProfile(profile);
      else if (!profile) write('connected', false);
    })
    .catch(() => toast('Account connection is offline. Guest practice is available.'));
