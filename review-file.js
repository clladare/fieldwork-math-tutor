import { InkBoard } from './board.js';
import { gradeSkills, levelLabel, MAX_LEVEL } from './curriculum.js';
import { HistoryStore } from './history-store.js';
import { Progress } from './progress.js';
import { askAboutStep, transcribeQuestion } from './discussion.js';
import { createDiscussion, markDiscussionTarget } from './discussion-view.js';
import { isReviewPng, cropReviewPng } from './ink-regions.js';
import { cleanAnnotations, createWhiteboardMarks } from './markup.js';
import { existingUser, signIn } from './tutor.js';
import { $, fillIcons, loadSdk } from './ui.js';

const fileError = 'Choose a Fieldwork worksheet JSON file with its original whiteboard image.';
const plain = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
let sheet = null;
let loadNumber = 0;
let marks;
let account = null;
let savedAttempt = null;

function validateReviewImage(source) {
  if (!isReviewPng(source)) throw new Error(fileError);
  // Inspect PNG dimensions before handing compressed pixels to the decoder.
  const header = atob(source.slice('data:image/png;base64,'.length).slice(0, 32));
  const bytes = Uint8Array.from(header, (ch) => ch.charCodeAt(0));
  if (
    header.length < 24 ||
    header.slice(0, 8) !== '\x89PNG\r\n\x1a\n' ||
    header.slice(12, 16) !== 'IHDR'
  )
    throw new Error(fileError);
  const dims = new DataView(bytes.buffer);
  const w = dims.getUint32(16),
    h = dims.getUint32(20);
  if (!w || !h || w > 1600 || h > 1600)
    throw new Error('Use a worksheet image up to 1,600 pixels on each side.');
}
function parseWorksheet(raw) {
  const { problem, review, workImage } = raw ?? {};
  if (
    raw?.version !== 1 ||
    !plain(problem?.prompt, 2400) ||
    !Number.isInteger(problem.grade) ||
    problem.grade < 1 ||
    problem.grade > MAX_LEVEL ||
    typeof review?.correct !== 'boolean'
  )
    throw new Error(fileError);
  validateReviewImage(workImage);
  if (raw.answerImage) validateReviewImage(raw.answerImage);
  const annotations = [];
  const discussions = {};
  for (const entry of Array.isArray(review.annotations) ? review.annotations.slice(0, 3) : []) {
    const [mark] = cleanAnnotations([entry]);
    if (!mark) continue;
    const target = markDiscussionTarget(mark, annotations.length);
    annotations.push(mark);
    if (!Array.isArray(entry.turns)) continue;
    const turns = entry.turns
      .slice(-20)
      .map((t) => ({
        question: plain(t?.question, 1000),
        reply: plain(t?.reply, 3200),
      }))
      .filter((t) => t.question && t.reply);
    if (turns.length) discussions[target.key] = { detail: target.detail, turns };
  }
  return {
    mode: raw.mode === 'quiz' ? 'quiz' : 'practice',
    problem: {
      id: plain(problem.id, 120) || 'saved-worksheet',
      grade: problem.grade,
      prompt: plain(problem.prompt, 2400),
      expression: plain(problem.expression, 1000),
      skillLabel: plain(problem.skillLabel, 140),
      skill: gradeSkills(problem.grade).find((s) => s.label === problem.skillLabel)?.id,
      answer:
        typeof problem.answer === 'number' && Number.isFinite(problem.answer)
          ? String(problem.answer)
          : plain(problem.answer, 250),
      unit: plain(problem.unit, 30),
      variable: plain(problem.variable, 15),
      answerType: plain(problem.answerType, 30),
      hint: plain(problem.hint, 550),
      steps: Array.isArray(problem.steps)
        ? problem.steps
            .slice(0, 20)
            .map((step) => plain(step, 1400))
            .filter(Boolean)
        : [],
    },
    review: {
      correct: review.correct,
      answerRead: plain(review.answerRead, 500),
      feedback: plain(review.feedback, 1200),
      nextStep: plain(review.nextStep, 550),
      annotations,
    },
    workImage,
    answerImage: isReviewPng(raw.answerImage) ? raw.answerImage : null,
    discussions,
  };
}

const discussion = createDiscussion({
  container: $('discussion'),
  getSheet: () => sheet,
  getLineTargets: () => marks?.lines() ?? [],
  async getWork(target) {
    const workImage = sheet.workImage;
    return {
      workImage,
      stepImage: target?.bounds ? await cropReviewPng(workImage, target.bounds) : null,
    };
  },
  ask: askAboutStep,
  transcribe: transcribeQuestion,
  persist() {
    if (savedAttempt)
      void savedAttempt.store.saveDiscussions(savedAttempt.id, sheet.discussions).catch(() => {
        $('restore-status').textContent =
          'Your reply is here. Reconnect and restore the worksheet again to save it.';
      });
  },
});

const board = new InkBoard($('work-canvas'), {
  navigable: true,
  onViewChange: () => marks?.refresh(),
});
board.setReadOnly(true);
board.setTool('hand');
marks = createWhiteboardMarks({
  area: $('work-area'),
  board,
  onAsk: (mark, index) => discussion.open(markDiscussionTarget(mark, index)),
  onAskLine: (target) => discussion.open(target),
  onLinesChange: () => discussion.refreshTargets(),
});
$('zoom-in').onclick = () => board.zoomBy(1.25);
$('zoom-out').onclick = () => board.zoomBy(1 / 1.25);
function fitSheet() {
  board.restore([], { x: 0, y: 0, zoom: 1 });
  marks.show({ workImage: sheet.workImage, annotations: sheet.review.annotations });
}
$('fit').onclick = fitSheet;

$('open-file').onclick = () => $('review-file').click();
$('review-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  const token = ++loadNumber;
  try {
    if (file.size > 7_000_000) throw new Error('Choose a worksheet file smaller than 7 MB.');
    const next = parseWorksheet(JSON.parse(await file.text()));
    const image = new Image();
    image.src = next.workImage;
    await image.decode();
    if (token !== loadNumber) return;
    discussion.reset();
    sheet = next;
    savedAttempt?.store.close();
    savedAttempt = null;
    $('restore-status').textContent = '';
    $('restore-history').hidden = !account;
    $('skill').textContent = [levelLabel(sheet.problem.grade), sheet.problem.skillLabel]
      .filter(Boolean)
      .join(' · ');
    $('problem-title').textContent = sheet.problem.prompt;
    $('expression').textContent = sheet.problem.expression;
    $('expression').hidden = !sheet.problem.expression;
    $('sheet').hidden = false;
    $('file-status').textContent = '';
    board.resize();
    fitSheet();
    discussion.refresh();
  } catch (error) {
    if (token !== loadNumber) return;
    $('file-status').textContent =
      error instanceof SyntaxError ||
      error?.name === 'EncodingError' ||
      error?.name === 'InvalidCharacterError'
        ? fileError
        : error.message || fileError;
  }
});

async function connectAccount(interactive = false) {
  const button = $('sign-in');
  button.disabled = true;
  try {
    const profile =
      interactive && globalThis.puter?.auth ? await signIn() : await loadSdk().then(existingUser);
    account = profile;
    $('restore-history').hidden = !sheet || !account;
    $('account-name').textContent = profile?.name || '';
    button.hidden = !!profile;
    button.textContent = 'Sign in';
    $('auth-status').textContent = profile ? '' : 'Sign in with Puter to ask the tutor a question.';
  } catch (error) {
    $('auth-status').textContent = error.message || 'The tutor could not connect.';
    button.hidden = false;
    button.textContent = globalThis.puter?.auth ? 'Sign in' : 'Reconnect';
  } finally {
    button.disabled = false;
  }
}
$('restore-history').onclick = async () => {
  const source = sheet,
    user = account;
  if (!source || !user) return;
  const button = $('restore-history'),
    status = $('restore-status');
  button.disabled = true;
  status.textContent = 'Finding the original result…';
  const store = new HistoryStore(user);
  try {
    const ledger = new Progress(user);
    await ledger.sync(() => {});
    const entries = ledger.historicalReviews();
    for (const row of await store.list()) {
      if (!entries.some((entry) => entry.id === row.id)) entries.push(row);
    }
    const candidates = entries.filter(
      (e) =>
        e.grade === source.problem.grade &&
        e.mode === source.mode &&
        e.correct === source.review.correct &&
        e.skillLabel === source.problem.skillLabel
    );
    const sameFeedback = candidates.filter(
      (e) =>
        (e.feedback && e.feedback === source.review.feedback) ||
        (e.nextStep && e.nextStep === source.review.nextStep)
    );
    const match =
      candidates.find((e) => e.id === source.problem.id) ||
      (sameFeedback.length === 1 ? sameFeedback[0] : null);
    if (!match)
      throw new Error(
        'A matching original result could not be identified in this account. You can still discuss the worksheet here.'
      );
    if (source !== sheet || user !== account) return;
    const existing = await store.get(match.id);
    if (existing && existing.sheet.problem.prompt !== source.problem.prompt)
      throw new Error(
        'The recorded problem has a different question. Choose its original worksheet file.'
      );
    await store.save(
      {
        ...source,
        reviewImage: source.workImage,
        answerMode: 'draw',
        problem: { ...source.problem, id: match.id, skill: match.skill },
      },
      match
    );
    if (source !== sheet || user !== account) return;
    savedAttempt = { store, id: match.id };
    status.textContent =
      'Restored to your problem history with the original result and discussion.';
    button.hidden = true;
  } catch (error) {
    if (source === sheet) status.textContent = error.message || 'Reconnect and try again.';
  } finally {
    if (savedAttempt?.store !== store) store.close();
    button.disabled = false;
  }
};
$('sign-in').onclick = () => connectAccount(true);
fillIcons();
void connectAccount();
