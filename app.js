import { InkBoard } from './board.js';
import {
  makeProblem,
  newQuiz,
  advanceQuiz,
  gradeSkills,
  isPracticeResetId,
  practiceCeiling,
  quizPlacement,
  MAX_LEVEL,
  levelLabel,
} from './curriculum.js';
import { existingUser, signIn, signOut, presentProblem, reviewWork } from './tutor.js';
import { Progress, read, write } from './progress.js';
import { $, fillIcons, showDialog, escapeHtml as esc, loadSdk, toast } from './ui.js';
import { drawGeometry } from './geometry.js';
import { QuestionTimer, bindQuestionTimer } from './timing.js';
import { renderMarkup, createWhiteboardMarks } from './markup.js';
import { renderTrends } from './trends.js';
import { createRosterController } from './roster-view.js';
import { studentPracticeSetting } from './roster.js';
import { askAboutStep, transcribeQuestion } from './discussion.js';
import { createDiscussion, markDiscussionTarget } from './discussion-view.js';
import { HistoryStore } from './history-store.js';
import { createHistoryView } from './history-view.js';

const welcome = {
  label: 'Getting started',
  title: 'Let’s work it out.',
  text: 'Use the whiteboard to show your thinking, then write your final answer in the box below.',
};
let user = null,
  ledger = new Progress(null),
  current,
  workBoard,
  whiteboardMarks,
  answerBoard;
let busy = false,
  accountChanging = false,
  restoring = false,
  expanded = false,
  requestNumber = 0,
  sdkDialog = 0;
let note = welcome,
  lastFocus = null;
const profileId = () => user?.id ?? 'guest';
const normalDraftKey = () => 'desk:' + profileId();
const practiceDraftKey = () => 'history-practice:' + profileId();
let historyPractice = false;
const draftKey = () => (historyPractice ? practiceDraftKey() : normalDraftKey());
const historyView = createHistoryView();
let archive = null;
let historyWrites = Promise.resolve();
let historyReady = Promise.resolve();
let practiceAssignment = null;
let practiceSettingKnown = false;
let needsInstructorSync = false;
let settingRequest = null;
function maxGrade(summary = ledger.summary()) {
  if (!practiceSettingKnown) return 1;
  return practiceCeiling(
    summary.highestPlacement ?? summary.placement,
    practiceAssignment,
    summary.resetPasses
  );
}
function describePracticeAccess() {
  const next = maxGrade();
  if (needsInstructorSync)
    return 'Ask your instructor to reopen your student record to sync the level they assigned.';
  if (!practiceSettingKnown)
    return 'Grade 1 is available while your account reconnects to check your practice level.';
  if (practiceAssignment?.level)
    return 'Your instructor set your highest practice level to ' + levelLabel(next) + '.';
  if (practiceAssignment?.resetId) {
    if (next === MAX_LEVEL) return 'All levels through Calculus BC are open for practice.';
    return (
      'You can practice through ' +
      levelLabel(next) +
      '. Pass ' +
      levelLabel(next) +
      ' in a new placement quiz to unlock ' +
      levelLabel(next + 1) +
      '.'
    );
  }
  if (next === 1) return 'Grade 1 is open. Pass Grade 1 in a placement quiz to unlock Grade 2.';
  const sum = ledger.summary();
  return (
    'You passed ' +
    levelLabel((sum.highestPlacement ?? sum.placement).grade) +
    ' and can practice through ' +
    levelLabel(next) +
    '.'
  );
}
const bound = (n, max = MAX_LEVEL) => Math.min(max, Math.max(1, Math.round(Number(n) || 1)));
const timer = new QuestionTimer();
let timerBinding;
let preferences = { timed: false, skills: {} };
let viewSave;
const discussion = createDiscussion({
  container: $('discussion'),
  getSheet: () => (user && current?.review ? current : null),
  getWork: discussionWork,
  getLineTargets: () => whiteboardMarks?.lines() ?? [],
  persist: () => {
    capture();
    if (current?.historyId) void persistDiscussion(current.historyId, current.discussions);
  },
  ask: askAboutStep,
  transcribe: transcribeQuestion,
});
const askAboutMark = (annotation, index) =>
  discussion.open(markDiscussionTarget(annotation, index));
async function discussionWork(target) {
  const frame = current.reviewFrame ?? whiteboardMarks?.frame();
  if (current.reviewImage && !frame) {
    return {
      workImage: current.reviewImage,
      stepImage: target?.bounds ? await whiteboardMarks.cropSaved(target.bounds) : null,
    };
  }
  if (!workBoard.hasInk()) return {};
  const source = frame || workBoard.captureFrame();
  const workImage = current.reviewImage || workBoard.toDataURL(source);
  const result = { workImage, workEvidence: workBoard.reviewEvidence(source) };
  if (frame && target?.bounds) {
    const b = target.bounds;
    const crop = workBoard.worldBounds(
      {
        left: Math.max(0, b.left - 10),
        top: Math.max(0, b.top - 10),
        right: Math.min(1000, b.right + 10),
        bottom: Math.min(1000, b.bottom + 10),
      },
      frame
    );
    if (crop) result.stepImage = workBoard.toDataURL(crop);
  }
  return result;
}
const roster = createRosterController({
  getUser: () => user,
  getSummary: () => ledger.summary(),
  getHistory: () => archive,
  onEnrollmentChange: (change) => {
    if (!user) return;
    if (change === 'stopped' || change === 'joined') {
      practiceAssignment = null;
      practiceSettingKnown = change === 'stopped';
      needsInstructorSync = false;
      settingRequest = null;
      write(
        'practice-assignment:' + user.id,
        practiceSettingKnown ? { version: 2, level: null } : null
      );
      reconcilePracticeAccess();
      if (change === 'stopped') return;
    }
    return refreshPracticeSetting(true);
  },
  onOpenHistory: ({ source, studentName }) => openHistory(source, studentName),
  requestSignIn: () => openAccount(),
  requestAccountSwitch: () => choosePuterAccount(),
  onRole: (owner) => {
    $('admin-nav').hidden = !owner;
  },
});
const gradeOptions = (max, selected) =>
  Array.from(
    { length: max },
    (_, i) =>
      '<option value="' +
      (i + 1) +
      '"' +
      (i + 1 === selected ? ' selected' : '') +
      '>' +
      esc(levelLabel(i + 1)) +
      '</option>'
  ).join('');
const validDraft = (d) =>
  d?.problem?.id &&
  Array.isArray(d.problem.steps) &&
  ['practice', 'quiz'].includes(d.mode) &&
  (d.mode === 'quiz' ? d.quiz?.records && Number.isInteger(d.quiz.count) : !d.quiz) &&
  Number.isInteger(d.grade) &&
  d.grade === d.problem.grade &&
  d.problem.grade >= 1 &&
  d.problem.grade <= MAX_LEVEL;

function newDesk(grade, quiz = null, sequence = 0, previous = null, skillOverride) {
  grade = quiz ? bound(quiz.grade) : bound(grade, maxGrade());
  const options = quiz
    ? { skill: quiz.skill, sequence: quiz.count, difficulty: quiz.probe ? 'support' : 'standard' }
    : {
        sequence,
        skill:
          skillOverride ??
          (preferences.skills?.[grade] || (grade === 3 && sequence === 0 ? 'products' : undefined)),
      };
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
  return freshDesk(problem, quiz, sequence);
}
function freshDesk(problem, quiz = null, sequence = 0) {
  return {
    mode: quiz ? 'quiz' : 'practice',
    grade: problem.grade,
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
  if (!user || !current || restoring) return false;
  current.work = workBoard.serialize();
  current.workView = workBoard.getView();
  current.answer = answerBoard.serialize();
  current.typed = $('typed').value;
  current.note = note;
  current.timing = timer.snapshot();
  if (write(draftKey(), current, true)) return true;
  if (current.reviewFrame && current.reviewImage) {
    // A large sheet can regenerate its submitted image from the saved vectors and frame.
    return write(draftKey(), { ...current, reviewImage: null }, true);
  }
  return false;
}
function queueHistory(action, id) {
  const store = archive;
  if (!store) return Promise.resolve(false);
  const operation = historyWrites.then(async () => {
    if (archive !== store) return false;
    await action(store);
    if (archive === store) void roster.publishHistory(id);
    return true;
  });
  historyWrites = operation.catch(() => {
    if (archive === store)
      toast('Problem history could not save this change. Keep this tab open and reconnect.');
  });
  return operation;
}
function persistDiscussion(id, discussions) {
  const snapshot = structuredClone(discussions || {});
  return queueHistory((store) => store.saveDiscussions(id, snapshot), id);
}
function saveReviewedDesk(sheet) {
  const copy = structuredClone(sheet);
  return queueHistory(
    (store) =>
      store.save(copy, {
        id: copy.historyId,
        at: copy.historyAt,
        elapsedMs: copy.historyElapsedMs ?? null,
      }),
    copy.historyId
  );
}
function restoreHistory(draft) {
  const recent = ledger.historicalReviews();
  if (recent.length) void queueHistory((store) => store.retainSummaries(recent));
  if (!validDraft(draft) || typeof draft.review?.correct !== 'boolean') return;
  const recorded = recent.find((entry) => entry.id === draft.problem.id);
  if (!draft.historyId) {
    const matchesFirst = !recorded || recorded.correct === draft.review.correct;
    draft.historyId = matchesFirst ? draft.problem.id : crypto.randomUUID();
    draft.historyAt = matchesFirst && recorded ? recorded.at : Date.now();
    draft.historyElapsedMs = matchesFirst ? (recorded?.elapsedMs ?? null) : null;
    if (draft === current) capture();
  }
  void saveReviewedDesk(draft);
}
function openHistory(source = null, studentName = '') {
  const store = source || archive;
  if (!store || !user || busy) return;
  const own = !source;
  historyView.open({
    studentName,
    readOnly: !own,
    onClose: () => {
      if (location.hash === '#history')
        history.replaceState(history.state, '', location.pathname + location.search);
    },
    list: async () => {
      if (own) {
        await historyReady;
        await historyWrites;
      }
      const rows = await store.list();
      if (!own) return rows;
      const merged = new Map(
        ledger.historicalReviews().map((e) => [e.id, { ...e, hasWorksheet: false }])
      );
      for (const row of rows) merged.set(row.id, row);
      return Array.from(merged.values()).sort((a, b) => b.at - a.at);
    },
    get: (id) => store.get(id),
    getDiscussions: (id) => store.getDiscussions(id),
    saveDiscussions: own
      ? async (id, threads) => {
          await persistDiscussion(id, threads);
          if (archive === store && current?.historyId === id) {
            current.discussions = { ...current.discussions, ...structuredClone(threads) };
            capture();
          }
        }
      : undefined,
    practice: own ? practiceFromHistory : undefined,
    getPracticeCeiling: own ? maxGrade : undefined,
  });
}
function practiceFromHistory(problem, entry) {
  if (busy || !user) return false;
  if (entry.grade > maxGrade() || (problem && problem.grade > maxGrade())) {
    toast('Your highest practice level is ' + levelLabel(maxGrade()) + '.');
    return false;
  }
  const skill = gradeSkills(entry.grade).find((s) => s.id === entry.skill);
  if (!problem && !skill) return false;
  if (!capture()) {
    toast('Your current worksheet could not be saved. Free some browser storage and try again.');
    return false;
  }
  const item = problem
    ? { ...structuredClone(problem), id: crypto.randomUUID() }
    : makeProblem(entry.grade, { skill: skill.id });
  const desk = freshDesk(item);
  desk.answerMode = current.answerMode;
  desk.practiceSource = entry.id;
  desk.historySkill = item.skill;
  historyPractice = true;
  if ($('dialog').open) $('dialog').close();
  installDesk(desk);
  scrollDesk();
  return true;
}
function returnToSession() {
  if (!historyPractice || busy) return;
  historyPractice = false;
  write(practiceDraftKey(), null, true);
  const saved = read(normalDraftKey(), null, true);
  installDesk(validDraft(saved) ? saved : newDesk(maxGrade()));
  scrollDesk();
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
  if (!restoring && !busy && current?.awaitingRetry) resumeEditing();
  paintInkState();
  capture();
}
function resumeEditing() {
  if (!current?.awaitingRetry) return;
  current.awaitingRetry = false;
  timer.setPaused('review', false);
}
function setTool(tool) {
  workBoard.setTool(tool);
  updateToolButtons();
}
function updateToolButtons() {
  const readOnly = !!current?.review || busy;
  for (const [id, tool] of [
    ['pen', 'pen'],
    ['eraser', 'eraser'],
    ['pan', 'hand'],
  ]) {
    const selected = (readOnly ? 'hand' : workBoard.tool) === tool;
    $(id).disabled = readOnly && tool !== 'hand';
    $(id).classList.toggle('selected', selected);
    $(id).setAttribute('aria-pressed', String(selected));
  }
  for (const button of document.querySelectorAll('.swatch')) button.disabled = readOnly;
}
function onBoardView(board) {
  const { x, y, zoom } = board.getView();
  $('zoom-percent').textContent = zoom < 0.01 ? '<1%' : Math.round(zoom * 100) + '%';
  const spacing = 17 * zoom * 2 ** Math.max(0, Math.ceil(Math.log2(0.55 / zoom)));
  const area = $('work-area');
  area.style.backgroundSize = spacing + 'px ' + spacing + 'px';
  area.style.backgroundPosition = ((-x * zoom) % spacing) + 'px ' + ((-y * zoom) % spacing) + 'px';
  whiteboardMarks?.refresh();
  clearTimeout(viewSave);
  if (!restoring && current && user) viewSave = setTimeout(capture, 180);
}
function renderBoardReview(sheet) {
  const review = sheet?.review;
  if (review && !sheet.reviewImage && workBoard.hasInk()) {
    sheet.reviewFrame ??= workBoard.captureFrame();
    sheet.reviewImage = workBoard.toDataURL(sheet.reviewFrame);
  }
  renderMarkup(
    $('review-markup'),
    review ? sheet.reviewImage : null,
    review?.annotations,
    askAboutMark,
    {
      whiteboard: whiteboardMarks,
      frame: sheet?.reviewFrame,
    }
  );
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
  const openLevel = maxGrade(sum);
  $('count-reviewed').textContent = sum.reviewed;
  $('count-correct').textContent = sum.correct;
  $('level-caption').textContent = q
    ? 'Quiz · ' + q.count + ' reviewed · ' + q.misses + ' of 5 misses'
    : needsInstructorSync
      ? describePracticeAccess()
      : 'Practice through ' +
        levelLabel(openLevel) +
        (practiceAssignment?.level ? ' · Instructor assigned' : '');
  $('level-dots').innerHTML = Array.from(
    { length: MAX_LEVEL },
    (_, i) => '<b class="' + (i < openLevel ? 'filled' : '') + '"></b>'
  ).join('');
  $('account-name').textContent = user ? user.name : 'Sign in';
  $('tutor-status').textContent = user ? 'OpenAI tutor' : 'Practice guide';
}
function render() {
  const q = current.quiz,
    reviewed = !!current.review,
    frozen = busy || reviewed;
  $('page-title').textContent = q
    ? 'Placement quiz'
    : historyPractice
      ? 'Practice from history'
      : 'Practice desk';
  $('practice-nav').classList.toggle('current', !q);
  $('quiz-nav').classList.toggle('current', !!q);
  $('grade').innerHTML = gradeOptions(q ? MAX_LEVEL : maxGrade(), current.grade);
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
  document
    .querySelector('.problem-card')
    .classList.toggle('long-expression', (current.problem.expression ?? '').length > 30);
  $('practice-settings').hidden = !!q;
  $('return-session').hidden = !historyPractice;
  $('return-session').disabled = busy;
  $('history-nav').disabled = busy;
  $('practice-skill').innerHTML =
    '<option value="">Mixed skills</option>' +
    gradeSkills(current.grade)
      .map((s) => '<option value="' + esc(s.id) + '">' + esc(s.label) + '</option>')
      .join('');
  $('practice-skill').value = current.historySkill ?? preferences.skills?.[current.grade] ?? '';
  $('practice-skill').disabled = $('toggle-timed').disabled = busy;
  $('toggle-timed').setAttribute('aria-pressed', String(timer.enabled));
  $('toggle-timed').querySelector('span').textContent = timer.enabled
    ? 'Stop timed practice'
    : 'Timed practice';
  $('clock-chip').hidden = !timer.enabled;
  timerBinding?.refresh();
  $('quiz-tile-title').textContent = q ? 'Placement in progress' : 'Find your level';
  $('quiz-tile-text').textContent = q
    ? q.done
      ? 'See your result'
      : 'View quiz details'
    : 'Take the placement quiz';
  $('hint').hidden = !!q || reviewed;
  $('view-marks').hidden =
    !reviewed || (!workBoard.hasInk() && !current.review?.annotations?.length);
  $('mark-previous').hidden = !reviewed || !workBoard.hasInk();
  $('mark-previous').disabled = busy;
  $('mark-previous').querySelector('span').textContent =
    reviewed && busy ? 'Rereading your steps…' : 'Recheck written steps';
  $('retry').disabled = busy;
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
  $('submit-help').textContent =
    reviewed && timer.enabled
      ? 'Response time · ' + (timer.elapsedMs() / 1000).toFixed(1) + ' s'
      : reviewed
        ? 'Review your tutor notes.'
        : busy
          ? 'Your tutor is reading your work.'
          : 'Put only your final result in this box.';
  workBoard.setReadOnly(frozen);
  updateToolButtons();
  $('fullscreen-ask').hidden = !reviewed || !expanded;
  $('answer-canvas').style.pointerEvents = frozen ? 'none' : '';
  $('typed').readOnly = frozen;
  for (const id of ['draw-mode', 'type-mode', 'quiz-nav', 'practice-nav', 'quiz-tile', 'account'])
    $(id).disabled = busy || ((id === 'draw-mode' || id === 'type-mode') && reviewed);
  metrics();
  paintInkState();
  discussion.refresh();
}
function installDesk(d, requestIntro = false) {
  if (d.mode === 'practice' && d.grade > maxGrade()) {
    // Keep unfinished work for the next time this level is available in this tab.
    if (!d.review && (d.work?.length || d.answer?.length || d.typed?.trim()))
      write('paused-desk:' + profileId() + ':' + d.grade, d, true);
    if (historyPractice) {
      historyPractice = false;
      write(practiceDraftKey(), null, true);
      const previous = read(normalDraftKey(), null, true);
      if (validDraft(previous)) return installDesk(previous);
    }
    d = newDesk(maxGrade());
    requestIntro = true;
  }
  discussion.reset();
  requestNumber++;
  restoring = true;
  current = d;
  timer.reset(d.timing, !!user && preferences.timed && !d.quiz && !d.firstGraded);
  if (d.awaitingRetry) timer.setPaused('review', true);
  $('typed').value = d.typed ?? '';
  answerMode(d.answerMode ?? 'draw');
  workBoard.restore(d.work ?? [], d.workView);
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
  renderBoardReview(d);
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
  const old = current;
  grade = bound(grade, maxGrade());
  if (!sequence && !historyPractice) {
    const key = 'paused-desk:' + profileId() + ':' + grade;
    const paused = read(key, null, true);
    if (validDraft(paused) && paused.mode === 'practice' && paused.grade === grade) {
      installDesk(paused);
      write(key, null, true);
      scrollDesk();
      return;
    }
  }
  const sameHistoryLevel = historyPractice && grade === old?.grade;
  const skill = sameHistoryLevel ? old.historySkill : undefined;
  const next = newDesk(grade, null, sequence, old?.problem, skill);
  if (historyPractice) {
    next.historySkill = skill ?? preferences.skills?.[next.grade] ?? '';
    next.practiceSource = old.practiceSource;
  }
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
function displayReview(result) {
  current.review = result;
  const title = result.correct ? 'That’s correct.' : 'Let’s revisit that.';
  const transcript = result.answerRead ? 'I read your answer as “' + result.answerRead + '”. ' : '';
  renderBoardReview(current);
  changeNote('OpenAI review', title, transcript + result.feedback, result.nextStep);
}
function submitFeedback(result) {
  const { correct, feedback, nextStep } = result;
  if (correct === null) {
    resumeEditing();
    changeNote('Needs clarification', 'Let’s read that again.', feedback, nextStep);
    render();
    capture();
    showFeedback();
    return;
  }
  if (current.quiz) current.quiz = advanceQuiz(current.quiz, current.problem, correct);
  current.historyId ??= current.firstGraded ? crypto.randomUUID() : current.problem.id;
  current.historyAt = Date.now();
  current.historyElapsedMs = null;
  if (!current.firstGraded) {
    current.historyElapsedMs = timer.freeze();
    ledger.submit(
      current.problem,
      correct,
      current.quiz?.done ? quizPlacement(current.quiz) : null,
      {
        elapsedMs: current.historyElapsedMs,
        mode: current.mode,
        resetId:
          current.quiz?.done && current.quiz.resetId === practiceAssignment?.resetId
            ? current.quiz.resetId
            : undefined,
        feedback,
        nextStep,
      }
    );
    current.firstGraded = true;
    void roster.publish();
  }
  current.awaitingRetry = false;
  timer.setPaused('review', false);
  displayReview(result);
  render();
  capture();
  void saveReviewedDesk(current);
  if (current.quiz?.done) placementResult();
  else if (result.annotations?.length) showMarks();
  else showFeedback();
}
async function checkWork() {
  if (!user) {
    openAccount();
    return;
  }
  if (busy) return;
  if (current.mode === 'practice' && current.grade > maxGrade()) {
    reconcilePracticeAccess();
    return;
  }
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
  current.awaitingRetry = true;
  timer.setPaused('review', true);
  capture();
  requestNumber++;
  busy = true;
  render();
  try {
    const problem = current.problem;
    const hasWork = workBoard.hasInk();
    const frame = hasWork ? workBoard.captureFrame() : null;
    const workImage = hasWork ? workBoard.toDataURL(frame) : null;
    const result = await reviewWork({
      problem,
      mode: current.mode,
      typedAnswer: typed,
      workImage,
      workEvidence: hasWork ? workBoard.reviewEvidence(frame) : null,
      hasWork,
      hasAnswer: drawing,
      answerImage: drawing ? answerBoard.toDataURL() : null,
    });
    current.reviewImage = result.correct !== null ? workImage : null;
    current.reviewFrame = result.correct !== null ? frame : null;
    current.answerImage = result.correct !== null && drawing ? answerBoard.toDataURL() : null;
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
  } finally {
    if (current?.mode === 'practice' && current.grade > maxGrade()) reconcilePracticeAccess();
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
    const earlierQuiz =
      practiceAssignment?.resetId && current.quiz.resetId !== practiceAssignment.resetId;
    showDialog(
      'Placement quiz',
      'Quiz in progress',
      '<p>You’ve reviewed ' +
        current.quiz.count +
        ' questions with ' +
        current.quiz.misses +
        ' misses. After a miss, you’ll try a related question. The quiz ends after five misses or at the top of the grade range.</p>' +
        (earlierQuiz
          ? '<p>Your instructor reset your level after you started this quiz. Start a new quiz to advance from ' +
            esc(levelLabel(maxGrade())) +
            '.</p>'
          : '') +
        '<div class="dialog-actions"><button class="primary" id="continue-quiz">Continue quiz</button>' +
        (earlierQuiz
          ? '<button class="outline-btn" id="restart-placement">Start a new quiz</button>'
          : '') +
        '</div>'
    );
    $('continue-quiz').onclick = () => $('dialog').close();
    if (earlierQuiz) $('restart-placement').onclick = () => showQuizSetup();
    return;
  }
  showQuizSetup();
}
function showQuizSetup() {
  const restarting = Boolean(current.quiz);
  const limit = practiceAssignment?.resetId ? maxGrade() : MAX_LEVEL;
  const selected = practiceAssignment?.resetId ? limit : current.grade;
  showDialog(
    'Placement quiz',
    'Find your practice level',
    '<p>Choose a familiar level for the first quiz question. Pass a level across different skills to unlock the next one for practice. A missed answer leads to a closer look at that skill.</p><p>The quiz ends after five misses, 56 questions, or a Calculus BC pass.</p>' +
      (needsInstructorSync ? '<p>' + esc(describePracticeAccess()) + '</p>' : '') +
      (practiceAssignment?.level
        ? '<p>' +
          esc(describePracticeAccess()) +
          ' This assignment stays in effect after the quiz.</p>'
        : '') +
      '<label class="dialog-field" for="quiz-start-grade">First quiz level <select id="quiz-start-grade">' +
      gradeOptions(limit, selected) +
      '</select></label><small>' +
      (restarting
        ? 'Starting a new quiz saves your previous answers in History and ends this quiz.'
        : 'Your current practice problem will be replaced.') +
      '</small><div class="dialog-actions"><button class="primary" id="start-quiz">Start quiz</button><button class="outline-btn" id="cancel-quiz">' +
      (restarting ? 'Keep current quiz' : 'Keep practicing') +
      '</button></div>'
  );
  $('start-quiz').onclick = () => {
    const ceiling = practiceAssignment?.resetId ? maxGrade() : MAX_LEVEL;
    const q = newQuiz(bound($('quiz-start-grade').value, ceiling));
    if (practiceAssignment?.resetId) q.resetId = practiceAssignment.resetId;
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
  const assessed = quizPlacement(q);
  const next = maxGrade();
  showDialog(
    'Placement complete',
    'Practice at ' + levelLabel(next),
    '<p>You answered ' +
      (q.count - q.misses) +
      ' of ' +
      q.count +
      ' questions correctly. ' +
      esc(
        assessed.passed
          ? 'This quiz recorded a pass at ' + levelLabel(assessed.grade) + '. '
          : 'This quiz did not record a level pass. '
      ) +
      (practiceAssignment?.resetId && q.resetId !== practiceAssignment.resetId
        ? 'This quiz began before your level was reset. '
        : '') +
      esc(describePracticeAccess()) +
      '</p><div class="dialog-actions"><button class="primary" id="practice-result">Practice ' +
      esc(levelLabel(next)) +
      '</button><button class="outline-btn" id="result-notes">Review last answer</button></div>'
  );
  $('practice-result').onclick = () => {
    $('dialog').close();
    startPractice(next);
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
      esc(describePracticeAccess()) +
      '</p>' +
      '<section id="timing-history"></section>' +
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
  renderTrends($('timing-history'), sum, { level: current.grade });
  $('close-progress').onclick = () => $('dialog').close();
}
function reconcilePracticeAccess() {
  if (!current || !user) return;
  historyView.refreshAccess();
  if (busy) return;
  if (current.mode === 'practice' && current.grade > maxGrade()) {
    capture();
    installDesk(current);
    toast('Your highest practice level is now ' + levelLabel(maxGrade()) + '.');
  } else render();
  if ($('dialog').open && $('close-progress')) progressDialog();
  if ($('dialog').open && $('practice-result')) placementResult();
  if ($('dialog').open && $('quiz-start-grade')) showQuizSetup();
  else if ($('dialog').open && $('continue-quiz')) startQuizDialog();
}
function readPracticeAssignment(setting) {
  if (setting?.level === null) {
    if (setting.resetId === undefined && setting.baselineLevel === undefined)
      return { level: null };
    if (
      isPracticeResetId(setting.resetId) &&
      Number.isInteger(setting.baselineLevel) &&
      setting.baselineLevel >= 1 &&
      setting.baselineLevel <= MAX_LEVEL
    )
      return { level: null, baselineLevel: setting.baselineLevel, resetId: setting.resetId };
  }
  if (Number.isInteger(setting?.level) && setting.level >= 1 && setting.level <= MAX_LEVEL)
    return { level: setting.level };
  return null;
}
function refreshPracticeSetting(force = false) {
  if (!user) return Promise.resolve();
  if (settingRequest && !force) return settingRequest;
  const profile = user;
  const request = studentPracticeSetting(profile.id)
    .then(
      (setting) => {
        if (user !== profile || settingRequest !== request) return;
        const next = readPracticeAssignment(setting ?? { level: null });
        if (!next) return;
        const changed =
          !practiceSettingKnown ||
          practiceAssignment?.level !== next.level ||
          practiceAssignment?.resetId !== next.resetId ||
          practiceAssignment?.baselineLevel !== next.baselineLevel;
        practiceAssignment = next;
        practiceSettingKnown = true;
        needsInstructorSync = false;
        write('practice-assignment:' + profile.id, { version: 2, ...next });
        if (changed) reconcilePracticeAccess();
      },
      (error) => {
        // Ordinary connection failures keep the last confirmed setting. An unpaired
        // historical release needs the instructor's copy of the original assignment.
        if (
          user !== profile ||
          settingRequest !== request ||
          error?.code !== 'practice_baseline_unavailable' ||
          needsInstructorSync
        )
          return;
        practiceAssignment = null;
        practiceSettingKnown = false;
        needsInstructorSync = true;
        write('practice-assignment:' + profile.id, null);
        reconcilePracticeAccess();
      }
    )
    .finally(() => {
      if (settingRequest === request) settingRequest = null;
    });
  settingRequest = request;
  return request;
}
function useProfile(profile) {
  if (expanded) expandBoard();
  capture();
  historyView.close();
  discussion.reset();
  ledger.active = false;
  archive?.close();
  historyWrites = Promise.resolve();
  historyReady = Promise.resolve();
  archive = profile ? new HistoryStore(profile) : null;
  historyPractice = false;
  current = null;
  requestNumber++;
  settingRequest = null;
  needsInstructorSync = false;
  const cachedSetting = profile ? read('practice-assignment:' + profile.id, null) : null;
  // An old cached null did not distinguish an instructor release from first-time placement.
  practiceAssignment =
    cachedSetting?.version === 2 || cachedSetting?.level
      ? readPracticeAssignment(cachedSetting)
      : null;
  practiceSettingKnown = Boolean(practiceAssignment);
  user = profile;
  ledger = new Progress(profile);
  preferences = profile
    ? read('practice-preferences:' + profile.id, { timed: false, skills: {} })
    : { timed: false, skills: {} };
  $('desk').hidden = true;
  $('navigation').hidden = true;
  $('login-gate').hidden = false;
  $('login-start').hidden = !!profile;
  $('login-status').textContent = profile ? 'Loading your placement and practice level…' : '';
  $('account-name').textContent = profile?.name ?? 'Sign in';
  $('admin-nav').hidden = true;
  if (!profile) {
    restoring = true;
    workBoard.restore([]);
    answerBoard.restore([]);
    $('typed').value = '';
    timer.reset(null, false);
    renderBoardReview(null);
    $('note-text').textContent = '';
    $('note-step').textContent = '';
    restoring = false;
    void roster.onLogin(null);
    return;
  }
  const priorDesk = read(normalDraftKey(), null, true);
  const priorPractice = read(practiceDraftKey(), null, true);
  historyPractice = validDraft(priorPractice) && priorPractice.mode === 'practice';
  const draft = historyPractice ? priorPractice : priorDesk;
  void roster.onLogin(profile);
  const store = archive;
  void store.sync().catch(() => {});
  historyReady = Promise.all([ledger.sync(), refreshPracticeSetting()]).then(() => {
    if (store !== archive) return;
    if (validDraft(draft)) ledger.recoverLastReview(draft);
    restoreHistory(draft);
    if (historyPractice && priorDesk !== draft && validDraft(priorDesk) && priorDesk.review)
      restoreHistory(priorDesk);
    $('desk').hidden = false;
    $('navigation').hidden = false;
    $('login-gate').hidden = true;
    installDesk(validDraft(draft) ? draft : newDesk(maxGrade()), !validDraft(draft));
    void roster.publish();
    if (location.hash === '#history') openHistory();
  });
}
function openAccount() {
  if (accountChanging || busy) return;
  if (user) {
    showDialog(
      'Puter account',
      user.name,
      '<p>Your checked worksheets, tutor discussions, and timing records sync to your Puter account. Your unfinished worksheet stays in this tab.</p><p><a href="./account.html" target="_blank" rel="noopener">View account identity</a></p><small>' +
        esc(ledger.syncState) +
        '</small><div class="dialog-actions">' +
        '<button class="primary" id="switch-account">Switch account</button>' +
        (roster.isEnrolled()
          ? '<button class="outline-btn" id="manage-sharing">Manage instructor sharing</button>'
          : '') +
        '<button class="outline-btn" id="sign-out">Sign out</button></div>'
    );
    $('switch-account').onclick = choosePuterAccount;
    if ($('manage-sharing')) $('manage-sharing').onclick = () => roster.manageEnrollment();
    $('sign-out').onclick = async () => {
      accountChanging = true;
      $('sign-out').disabled = true;
      $('switch-account').disabled = true;
      $('dialog-close').disabled = true;
      try {
        await ledger.pending;
        await historyWrites;
        await archive?.sync().catch(() => {});
        await roster.settled();
        await signOut();
        write('connected', false);
        $('dialog').close();
        useProfile(null);
        toast('Signed out of your practice desk.');
      } catch {
        if ($('sign-out')) $('sign-out').disabled = false;
        if ($('switch-account')) $('switch-account').disabled = false;
        toast('Sign-out did not finish. Try again.');
      } finally {
        accountChanging = false;
        $('dialog-close').disabled = false;
      }
    };
    return;
  }
  showSignIn();
}
function showSignIn(choose = false, message = '') {
  const stamp = ++sdkDialog;
  showDialog(
    'Puter sign-in',
    choose ? 'Choose your tutor account' : 'Connect your tutor',
    (choose
      ? '<p>Select the Puter account you want to use for this practice desk.</p>'
      : '<p>Your Puter account saves your checked worksheets, tutor discussions, practice level and response times across devices.</p><p>Checking your work sends the problem and submitted boards to Puter and OpenAI. You can also share your problem history with your instructor through their roster invitation.</p><small>Puter is for ages 13 and up, subject to local age rules. Each reading uses your account’s AI allowance. <a href="https://docs.puter.com/user-pays-model/" target="_blank" rel="noreferrer">Usage details</a> · <a href="https://puter.com/terms" target="_blank" rel="noreferrer">Terms</a></small>') +
      '<p id="sign-message" role="status"></p><div class="dialog-actions"><button class="primary" id="sign-in" disabled>Connecting…</button></div>'
  );
  const button = $('sign-in');
  $('sign-message').textContent = message;
  function prepare() {
    button.disabled = true;
    button.textContent = 'Connecting…';
    loadSdk()
      .then(() => {
        if (stamp !== sdkDialog || !button.isConnected) return;
        button.disabled = false;
        button.textContent = choose ? 'Choose Puter account' : 'Sign in with Puter';
        button.onclick = choosePuterAccount;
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
}
async function choosePuterAccount() {
  if (accountChanging || busy) return;
  accountChanging = true;
  ++sdkDialog;
  const previous = user;
  const providerToken = globalThis.puter?.authToken;
  capture();
  // Start the provider popup inside the click event. Local history can finish
  // saving under the outgoing profile while the user chooses their account.
  const chosen = signIn();
  showDialog(
    'Puter sign-in',
    'Choose your account',
    '<p role="status">In the Puter window, select your username or choose <strong>Add Another Account</strong> to sign in with a different account.</p>'
  );
  $('dialog-close').disabled = true;
  try {
    const profile = await chosen;
    await historyWrites;
    write('connected', true);
    if (location.hash === '#switch-account')
      history.replaceState(history.state, '', location.pathname + location.search);
    $('dialog').close();
    if (previous?.id !== profile.id) useProfile(profile);
    else if (roster.hasInvite()) await roster.acceptInvite();
    toast('Signed in as ' + profile.name + '.');
  } catch (error) {
    // A canceled popup normally keeps the old session. If the provider did
    // replace its token, verify the active identity before showing a desk.
    if (
      previous &&
      (providerToken !== globalThis.puter?.authToken || !globalThis.puter?.auth?.isSignedIn())
    ) {
      const active = await existingUser().catch(() => null);
      if (active?.id !== previous.id) {
        await historyWrites;
        write('connected', Boolean(active));
        useProfile(active);
      }
    }
    if (user && roster.hasInvite()) {
      await roster.acceptInvite();
      toast(error.message);
    } else showSignIn(Boolean(previous) || location.hash === '#switch-account', error.message);
  } finally {
    accountChanging = false;
    $('dialog-close').disabled = false;
  }
}
function expandBoard() {
  const card = $('board-card');
  const question = $('problem-card');
  expanded = !expanded;
  document.body.classList.toggle('board-open', expanded);
  card.classList.toggle('expanded', expanded);
  if (expanded) {
    lastFocus = document.activeElement;
    card.prepend(question);
    $('board-discussion-slot').append($('discussion'));
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
  } else {
    card.before(question);
    $('desk-discussion-slot').append($('discussion'));
    card.removeAttribute('role');
    card.removeAttribute('aria-modal');
  }
  $('fullscreen-ask').hidden = !expanded || !current?.review;
  for (const element of document.querySelectorAll(
    '.masthead, .desk-heading, .practice-settings, .rail, #review-markup, .answer-card'
  ))
    element.inert = expanded;
  $('expand').setAttribute('aria-label', expanded ? 'Reduce whiteboard' : 'Expand whiteboard');
  $('expand').setAttribute('aria-expanded', String(expanded));
  $('expand').title = expanded ? 'Reduce whiteboard' : 'Expand whiteboard';
  $('expand').firstElementChild.dataset.icon = expanded ? 'shrink' : 'expand';
  fillIcons($('expand'));
  workBoard.resize();
  if (current?.review) {
    const selected = whiteboardMarks.keepSelectionVisible();
    if (!selected && !expanded && workBoard.hasInk()) workBoard.fitToInk();
  }
  if (expanded) {
    $('expand').focus({ preventScroll: true });
  } else (lastFocus?.isConnected ? lastFocus : $('expand')).focus({ preventScroll: true });
}
fillIcons();
drawGeometry($('geometry'));
drawGeometry($('welcome-geometry'));
workBoard = new InkBoard($('work-canvas'), {
  navigable: true,
  onChange: onInk,
  onViewChange: onBoardView,
});
whiteboardMarks = createWhiteboardMarks({
  area: $('work-area'),
  board: workBoard,
  onAsk: askAboutMark,
  onAskLine: (target) => discussion.open(target),
  onLinesChange: () => discussion.refreshTargets(),
});
answerBoard = new InkBoard($('answer-canvas'), { onChange: onInk });
workBoard.setColor('#263e34');
answerBoard.setColor('#263e34');
$('expand').onclick = expandBoard;
$('pan').onclick = () => setTool('hand');
$('zoom-in').onclick = () => workBoard.zoomBy(1.25);
$('zoom-out').onclick = () => workBoard.zoomBy(1 / 1.25);
$('fit-work').onclick = () => workBoard.fitToInk();
$('fullscreen-ask').onclick = () => discussion.open();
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
$('typed').oninput = () => {
  resumeEditing();
  capture();
};
$('typed').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    void checkWork();
  }
};
$('review').onclick = checkWork;
$('retry').onclick = () => {
  discussion.reset();
  current.historyId = null;
  current.discussions = {};
  current.review = null;
  current.reviewImage = null;
  current.reviewFrame = null;
  current.answerImage = null;
  renderBoardReview(null);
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
      'Starting a different level replaces this problem and its board.',
      'Start ' + levelLabel(grade),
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
    startPractice(maxGrade());
    return;
  }
  confirmChange(
    'Leave this quiz?',
    'Your completed reviews are saved. Leaving ends this quiz before it assigns a placement.',
    'Return to practice',
    () => startPractice(maxGrade())
  );
};
function openQuiz() {
  if (historyPractice) returnToSession();
  startQuizDialog();
}
$('quiz-nav').onclick = openQuiz;
$('quiz-tile').onclick = openQuiz;
$('return-session').onclick = returnToSession;
$('history-nav').onclick = () => openHistory();
$('progress-nav').onclick = progressDialog;
$('admin-nav').onclick = () => roster.showAdmin();
function showMarks() {
  $('board-card').scrollIntoView({ block: 'center' });
  whiteboardMarks.focusFirst();
}
$('view-marks').onclick = showMarks;
$('mark-previous').onclick = async () => {
  if (!user || busy || !current.review || !workBoard.hasInk()) return;
  const sheet = current;
  const previous = sheet.review;
  const frame = workBoard.captureFrame();
  const workImage = workBoard.toDataURL(frame);
  // This action rechecks the steps leading to the already recorded final answer.
  const submitted = sheet.answerMode === 'type' ? $('typed').value : previous.answerRead;
  const drawn = !submitted && answerBoard.hasInk();
  busy = true;
  render();
  try {
    const review = await reviewWork({
      problem: current.problem,
      mode: current.mode,
      workImage,
      workEvidence: workBoard.reviewEvidence(frame),
      hasWork: true,
      answerImage: drawn ? answerBoard.toDataURL() : null,
      hasAnswer: drawn,
      typedAnswer: submitted || '',
    });
    if (current !== sheet) return;
    if (review.correct !== previous.correct) {
      toast(
        'The new reading disagrees about the final answer. Your saved review is still available.'
      );
      return;
    }
    current.reviewImage = workImage;
    current.reviewFrame = frame;
    discussion.reset();
    displayReview({ ...review, answerRead: previous.answerRead || review.answerRead });
    if (ledger.updateReviewFeedback(sheet.problem.id, previous, current.review))
      void roster.publish();
    capture();
    if (sheet.historyId) {
      const revision = {
        review: structuredClone(sheet.review),
        reviewFrame: frame,
        reviewImage: workImage,
      };
      void queueHistory((store) => store.updateReview(sheet.historyId, revision), sheet.historyId);
    }
    if (review.annotations?.length) showMarks();
    else showFeedback();
  } catch (error) {
    toast(error.message);
  } finally {
    busy = false;
    reconcilePracticeAccess();
  }
};
$('login-start').onclick = () => openAccount();
function changePracticeSettings(action) {
  if (!user || current.quiz || busy) return;
  const apply = () => {
    action();
    write('practice-preferences:' + user.id, preferences);
    startPractice(current.grade, current.sequence + 1);
  };
  if (!current.review && (workBoard.hasInk() || answerBoard.hasInk() || $('typed').value.trim())) {
    render();
    confirmChange(
      'Start a fresh problem?',
      'Changing your practice settings starts a new question and resets its clock.',
      'Start problem',
      apply
    );
  } else apply();
}
$('toggle-timed').onclick = () =>
  changePracticeSettings(() => {
    preferences.timed = !timer.enabled;
  });
$('practice-skill').onchange = () => {
  const selection = $('practice-skill').value;
  changePracticeSettings(() => {
    if (historyPractice) current.historySkill = selection;
    else preferences.skills = { ...preferences.skills, [current.grade]: selection };
  });
};
$('account').onclick = () => openAccount();
$('dialog-close').onclick = () => $('dialog').close();
$('dialog').addEventListener('cancel', (event) => {
  if (accountChanging) event.preventDefault();
});
$('dialog').addEventListener('click', (e) => {
  if (!accountChanging && e.target === $('dialog')) {
    const r = $('dialog').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      $('dialog').close();
  }
});
document.addEventListener('keydown', (e) => {
  if (!expanded || $('dialog').open) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    expandBoard();
  } else if (e.key === 'Tab') {
    const controls = Array.from(
      $('board-card').querySelectorAll(
        'button:enabled, textarea:enabled, select:enabled, input:enabled, [tabindex="0"]'
      )
    ).filter((el) => el.getClientRects().length);
    const first = controls[0],
      last = controls.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  }
});
window.addEventListener('pagehide', capture);
window.addEventListener('online', () => {
  if (archive) void archive.sync().catch(() => {});
  void refreshPracticeSetting();
});
window.addEventListener('focus', () => void refreshPracticeSetting());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refreshPracticeSetting();
});
window.setInterval(() => {
  if (!document.hidden && user) void refreshPracticeSetting();
}, 60000);
timerBinding = bindQuestionTimer(timer, { output: $('time-display'), onSave: capture });
window.addEventListener('hashchange', () => {
  if (accountChanging) return;
  if (location.hash === '#switch-account') {
    if (!busy) showSignIn(true);
    return;
  }
  if (location.hash === '#history') {
    if (user) openHistory();
    return;
  }
  if (!roster.hasInvite()) return;
  if (user) roster.acceptInvite();
  else
    $('login-status').textContent =
      'Sign in with your own account to accept your student invitation.';
});
if (location.hash === '#switch-account') showSignIn(true);
else if (read('connected', false)) {
  $('login-status').textContent = 'Restoring your practice desk…';
  loadSdk()
    .then(existingUser)
    .then((profile) => {
      if (profile && !user && !busy && !accountChanging && !sdkDialog) useProfile(profile);
      else if (!profile) {
        write('connected', false);
        $('login-status').textContent = 'Sign in to continue.';
      }
    })
    .catch(() => {
      $('login-status').textContent = 'Could not reconnect. Sign in to try again.';
    });
} else if (roster.hasInvite())
  $('login-status').textContent =
    'Sign in with your own account to accept your student invitation.';
