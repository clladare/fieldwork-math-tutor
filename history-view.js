import { InkBoard } from './board.js';
import { levels, levelLabel } from './curriculum.js';
import { createDiscussion, markDiscussionTarget } from './discussion-view.js';
import { askAboutStep, transcribeQuestion } from './discussion.js';
import { cropReviewPng, isFrame, isReviewPng } from './ink-regions.js';
import { createWhiteboardMarks } from './markup.js';
import { formatDuration } from './timing.js';
import { fillIcons } from './ui.js';

const pageSize = 12;
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const subjectName = (s) =>
  s === 'math' ? 'Mathematics' : s?.replace(/^./, (c) => c.toUpperCase());
const subjectOf = (row) => row.subject || 'math';
const skillOf = (row) => row.skill || row.skillLabel || '';
const resultName = (row) => (row.correct ? 'Correct' : 'Incorrect');
const modeName = (row) => (row.mode === 'quiz' ? 'Quiz' : 'Practice');
const canReplay = (problem) => problem?.answer != null && String(problem.answer).trim() !== '';

export function historyPage(rows, filters, page = 1) {
  const matches = rows.filter(
    (row) =>
      (!filters.subject || subjectOf(row) === filters.subject) &&
      (!filters.level || String(row.grade) === filters.level) &&
      (!filters.skill || skillOf(row) === filters.skill) &&
      (!filters.mode || row.mode === filters.mode) &&
      (!filters.result || String(row.correct) === filters.result)
  );
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const current = Math.max(1, Math.min(page, pages));
  const start = (current - 1) * pageSize;
  return {
    rows: matches.slice(start, start + pageSize),
    total: matches.length,
    pages,
    current,
    start,
  };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function describe(row) {
  return [
    subjectName(subjectOf(row)),
    row.grade && levelLabel(row.grade),
    row.skillLabel,
    modeName(row),
  ]
    .filter(Boolean)
    .join(' · ');
}

function formattedDate(row) {
  return Number.isFinite(row.at) && row.at > 0 ? date.format(row.at) : '';
}

function buildView() {
  const dialog = el('dialog', 'history-dialog');
  dialog.setAttribute('aria-labelledby', 'history-title');
  // Only fixed markup lives in this template. All learner and tutor text uses textContent.
  dialog.innerHTML = `
    <header class="history-heading">
      <div><p id="history-student" class="dialog-kicker" hidden></p><h2 id="history-title">Problem history</h2></div>
      <button class="icon-btn" data-control="close" type="button" aria-label="Close problem history"><i data-icon="close"></i></button>
    </header>
    <div class="history-body">
      <section data-pane="list" aria-label="Problems">
        <div class="history-filters">
          <label>Subject<select name="subject"><option value="">All subjects</option></select></label>
          <label>Level<select name="level"><option value="">All levels</option></select></label>
          <label>Skill<select name="skill"><option value="">All skills</option></select></label>
          <label>Session<select name="mode" aria-label="Practice or quiz"><option value="">Practice and quiz</option><option value="practice">Practice</option><option value="quiz">Quiz</option></select></label>
          <label>Result<select name="result"><option value="">All results</option><option value="true">Correct</option><option value="false">Incorrect</option></select></label>
        </div>
        <p id="history-status" class="history-status" role="status"></p>
        <button class="outline-btn" data-control="retry-list" type="button" hidden>Retry loading history</button>
        <ol class="history-list" aria-label="Reviewed problems"></ol>
        <div class="history-pagination" aria-label="History pages" hidden>
          <button class="outline-btn" data-control="previous" type="button">Previous</button>
          <span data-info="page"></span><button class="outline-btn" data-control="next" type="button">Next</button>
        </div>
      </section>
      <section data-pane="detail" aria-label="Archived result" hidden>
        <button class="history-back" data-control="back" type="button">← All problems</button>
        <p id="history-detail-status" class="history-status" role="status"></p>
        <button class="outline-btn" data-control="retry-detail" type="button" hidden>Retry opening worksheet</button>
        <article data-pane="worksheet" hidden>
          <div class="history-problem">
            <p data-info="metadata"></p><h3 tabindex="-1" data-info="prompt"></h3><p class="history-expression" data-info="expression"></p>
          </div>
          <div class="history-resultbar"><span data-info="result"></span><span data-info="when"></span><span data-info="time"></span>
            <button class="primary" type="button" data-control="practice">Practice this problem</button>
            <small data-info="practice-access" role="status" hidden></small>
          </div>
          <div class="history-sheet">
            <div class="history-work">
              <section class="panel board-card" data-pane="board" aria-label="Submitted whiteboard">
                <div class="board-titlebar"><h3>Whiteboard</h3><div class="board-view-tools" aria-label="Whiteboard view" role="group">
                  <button class="icon-btn" data-control="zoom-out" aria-label="Zoom out"><i data-icon="minus"></i></button>
                  <button class="icon-btn" data-control="zoom-in" aria-label="Zoom in"><i data-icon="plus"></i></button>
                  <button class="icon-btn" data-control="fit" aria-label="Fit all writing"><i data-icon="fit"></i></button>
                </div></div>
                <div class="board-area"><canvas tabindex="0" aria-label="Submitted whiteboard. Drag to pan or pinch to zoom."></canvas></div>
              </section>
              <section class="history-answer" data-pane="answer">
                <h3>Submitted answer</h3><p data-info="answer"></p>
                <img data-info="answer-image" alt="Submitted handwritten answer" hidden />
                <div class="answer-area" hidden><canvas aria-label="Submitted handwritten answer"></canvas></div>
                <p data-info="answer-read"></p>
              </section>
              <p class="history-legacy" data-info="legacy" hidden></p>
            </div>
            <div class="history-notes"><section data-pane="feedback">
              <h3>Tutor feedback</h3><p data-info="feedback"></p><p data-info="next-step"></p>
            </section>
              <div data-pane="discussion" hidden></div>
              <p class="history-status" data-info="save-status" role="status" hidden></p>
              <button class="outline-btn" data-control="retry-save" type="button" hidden>Retry saving discussion</button>
            </div>
          </div>
        </article>
      </section>
    </div>`;
  document.body.append(dialog);
  fillIcons(dialog);
  const $ = (selector) => dialog.querySelector(selector);
  const pane = (name) => $(`[data-pane="${name}"]`);
  const control = (name) => $(`[data-control="${name}"]`);
  const info = (name) => $(`[data-info="${name}"]`);
  const select = (name) => $(`select[name="${name}"]`);
  const setText = (node, value) => {
    node.textContent = value ?? '';
    node.hidden = !node.textContent;
  };
  for (const { id, label } of levels) select('level').add(new Option(label, String(id)));

  let source,
    rows = [],
    page = 1,
    activeRow = null,
    sheet = null;
  let generation = 0,
    saveNumber = 0,
    board,
    answerBoard,
    marks,
    picture,
    frame;
  let listScroll = 0;
  const talk = createDiscussion({
    container: pane('discussion'),
    getSheet: () => sheet,
    getLineTargets: () => marks?.lines() || [],
    async getWork(target) {
      return {
        workImage: picture,
        stepImage: picture && target?.bounds ? await cropReviewPng(picture, target.bounds) : null,
        workEvidence: frame && board.hasInk() ? board.reviewEvidence(frame) : null,
      };
    },
    persist: () => void saveConversation(),
    ask: askAboutStep,
    transcribe: transcribeQuestion,
    canAsk: () => !!source && !source.readOnly,
    includeSavedThreads: true,
  });

  async function saveConversation() {
    if (!sheet || source?.readOnly || !source?.saveDiscussions) return;
    const sequence = ++saveNumber,
      token = generation;
    control('retry-save').hidden = true;
    try {
      await source.saveDiscussions(activeRow.id, sheet.discussions);
      if (sequence === saveNumber && token === generation) setText(info('save-status'), '');
    } catch {
      if (sequence !== saveNumber || token !== generation) return;
      setText(
        info('save-status'),
        'This reply is open here. Its history update could not be saved.'
      );
      control('retry-save').hidden = false;
    }
  }

  function clearDetail() {
    sheet = null;
    activeRow = null;
    talk.reset();
    marks?.clear();
    board?.restore([]);
    answerBoard?.restore([]);
    info('answer-image').removeAttribute('src');
    picture = frame = null;
    control('retry-save').hidden = true;
    setText(info('save-status'), '');
    pane('worksheet').hidden = true;
  }

  function renderList() {
    const subject = select('subject').value,
      level = select('level').value;
    const skill = select('skill'),
      previous = skill.value,
      options = new Map();
    for (const row of rows) {
      if ((subject && subjectOf(row) !== subject) || (level && String(row.grade) !== level))
        continue;
      const id = skillOf(row);
      if (id) options.set(id, row.skillLabel || id);
    }
    skill.replaceChildren(new Option('All skills', ''));
    for (const [id, label] of [...options].sort((a, b) => a[1].localeCompare(b[1])))
      skill.add(new Option(label, id));
    if (options.has(previous)) skill.value = previous;
    const filters = Object.fromEntries(
      Array.from(dialog.querySelectorAll('.history-filters select'), (s) => [s.name, s.value])
    );
    const found = historyPage(rows, filters, page);
    page = found.current;
    const list = $('.history-list');
    list.replaceChildren();
    for (const row of found.rows) {
      const item = el('li'),
        button = el('button', 'history-row');
      button.type = 'button';
      button.dataset.attempt = String(row.id);
      const body = el('span', 'history-row-main');
      const title =
        [row.prompt, row.expression].filter(Boolean).join(' ') ||
        row.skillLabel ||
        'Earlier problem';
      body.append(el('strong', '', title), el('span', '', describe(row)));
      const outcome = el('span', 'history-row-outcome');
      outcome.append(
        el('span', 'history-result ' + (row.correct ? 'right' : 'wrong'), resultName(row)),
        el('span', 'history-date', formattedDate(row))
      );
      button.append(body, outcome);
      button.onclick = () => {
        listScroll = dialog.scrollTop;
        void openDetail(row);
      };
      item.append(button);
      list.append(item);
    }
    const filtered = Object.values(filters).some(Boolean);
    const status = found.total
      ? `${found.start + 1}–${found.start + found.rows.length} of ${found.total} reviewed problem${found.total === 1 ? '' : 's'}`
      : filtered
        ? 'No problems match these filters.'
        : 'No reviewed problems yet.';
    setText($('#history-status'), status);
    $('.history-pagination').hidden = found.pages < 2;
    control('previous').disabled = page === 1;
    control('next').disabled = page === found.pages;
    info('page').textContent = `Page ${page} of ${found.pages}`;
  }

  async function loadList() {
    const token = ++generation;
    rows = [];
    for (const field of dialog.querySelectorAll('.history-filters select')) field.disabled = true;
    $('.history-list').replaceChildren();
    $('.history-pagination').hidden = control('retry-list').hidden = true;
    setText($('#history-status'), 'Loading problem history…');
    try {
      const items = await source.list();
      if (token !== generation || !dialog.open) return;
      rows = [...items].sort((a, b) => b.at - a.at || String(a.id).localeCompare(String(b.id)));
      const prevSubject = select('subject').value;
      select('subject').replaceChildren(new Option('All subjects', ''));
      for (const subject of [...new Set(rows.map(subjectOf))].sort())
        select('subject').add(new Option(subjectName(subject), subject));
      select('subject').value = prevSubject;
      for (const field of dialog.querySelectorAll('.history-filters select'))
        field.disabled = false;
      renderList();
    } catch (error) {
      if (token !== generation) return;
      setText($('#history-status'), error.message || 'Problem history could not be loaded.');
      control('retry-list').hidden = false;
    }
  }

  function fitWork() {
    if (board.hasInk()) {
      board.fitToInk();
    } else {
      board.restore([], { x: 0, y: 0, zoom: 1 });
      marks.show({ workImage: picture, annotations: sheet?.review.annotations || [] });
    }
  }

  function prepareBoards() {
    if (board) return;
    board = new InkBoard($('.board-area canvas'), {
      navigable: true,
      onViewChange: () => marks?.refresh(),
    });
    board.setReadOnly(true);
    board.setTool('hand');
    answerBoard = new InkBoard($('.answer-area canvas'));
    answerBoard.setReadOnly(true);
    marks = createWhiteboardMarks({
      area: $('.board-area'),
      board,
      onAsk: (mark, index) => talk.open(markDiscussionTarget(mark, index)),
      onAskLine: (step) => talk.open(step),
      onLinesChange: () => talk.refreshTargets(),
      viewOnly: () => !!source?.readOnly,
    });
  }

  function displayWork(saved) {
    const strokes = saved?.work || [];
    picture = [saved?.reviewImage, saved?.workImage].find(isReviewPng) || null;
    const hasBoard = !!picture || strokes.length > 0;
    pane('board').hidden = !hasBoard;
    const answerImage = info('answer-image');
    answerImage.hidden = !isReviewPng(saved?.answerImage);
    if (!answerImage.hidden) answerImage.src = saved.answerImage;
    const hasAnswerInk =
      !!saved?.answer?.length && saved?.answerMode !== 'type' && answerImage.hidden;
    $('.answer-area').hidden = !hasAnswerInk;
    const submitted = saved?.answerMode === 'type' ? saved.typed : '';
    const reading = saved?.review?.answerRead?.trim();
    setText(info('answer'), submitted);
    setText(
      info('answer-read'),
      reading && reading !== submitted ? 'Tutor read “' + reading + '”.' : ''
    );
    pane('answer').hidden = !submitted && !reading && !hasAnswerInk && answerImage.hidden;
    if (!hasBoard && !hasAnswerInk) return;
    prepareBoards();
    if (hasAnswerInk) {
      answerBoard.resize();
      answerBoard.restore(saved.answer);
    }
    if (hasBoard) {
      board.resize();
      board.restore(strokes);
      frame = board.hasInk() && isFrame(saved.reviewFrame) ? saved.reviewFrame : null;
      if (!picture && board.hasInk()) {
        frame ||= board.captureFrame();
        picture = board.toDataURL(frame);
      }
      board.fitToInk();
      marks.show({ workImage: picture, frame, annotations: saved.review.annotations || [] });
    }
  }

  function refreshAccess() {
    if (!activeRow || !source || !sheet) return;
    const limit = source.getPracticeCeiling?.();
    const locked =
      !source.readOnly &&
      Number.isInteger(limit) &&
      Math.max(activeRow.grade || 0, sheet.problem?.grade || 0) > limit;
    control('practice').disabled = locked;
    setText(
      info('practice-access'),
      locked ? 'Your highest practice level is ' + levelLabel(limit) + '.' : ''
    );
  }
  function displayDetail(row, saved, discussions = {}) {
    // A completed quiz is now a practice discussion. Keep its recorded mode and score on the row.
    sheet = saved
      ? { ...saved, mode: 'practice' }
      : {
          summaryOnly: true,
          mode: 'practice',
          problem: {
            id: row.id,
            grade: row.grade,
            skillLabel: row.skillLabel,
            prompt: row.prompt || '',
            expression: row.expression || '',
          },
          review: {
            correct: row.correct,
            feedback: row.feedback || '',
            nextStep: row.nextStep || '',
          },
          discussions,
        };
    pane('worksheet').hidden = false;
    setText($('#history-detail-status'), '');
    setText(info('metadata'), describe(row));
    setText(
      info('prompt'),
      saved?.problem.prompt || row.prompt || row.skillLabel || 'Earlier problem'
    );
    setText(info('expression'), saved?.problem.expression || row.expression);
    const result = info('result');
    result.className = 'history-result ' + (row.correct ? 'right' : 'wrong');
    result.textContent = resultName(row);
    setText(info('when'), formattedDate(row));
    setText(
      info('time'),
      Number.isFinite(row.elapsedMs) ? formatDuration(row.elapsedMs) + ' timed' : ''
    );
    setText(info('feedback'), saved?.review.feedback || row.feedback);
    setText(info('next-step'), saved?.review.nextStep || row.nextStep);
    pane('feedback').hidden = info('feedback').hidden && info('next-step').hidden;
    setText(info('legacy'), saved ? '' : 'Only a result summary is available for this problem.');
    displayWork(saved);
    const practice = control('practice');
    const exact = canReplay(saved?.problem);
    practice.hidden = source.readOnly || !source.practice || (!exact && !row.skill);
    practice.textContent = exact ? 'Practice this problem' : 'Practice this skill';
    refreshAccess();
    talk.refresh();
    info('prompt').focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }

  async function openDetail(row) {
    const token = ++generation;
    clearDetail();
    activeRow = row;
    pane('list').hidden = true;
    pane('detail').hidden = false;
    control('retry-detail').hidden = true;
    setText($('#history-detail-status'), 'Opening worksheet…');
    control('back').focus();
    dialog.scrollTop = 0;
    try {
      let saved = null;
      if (row.hasWorksheet !== false) {
        const result = await source.get(row.id);
        if (token !== generation || !dialog.open) return;
        saved = result?.sheet || (result?.problem && result?.review ? result : null);
        if (!saved && row.hasWorksheet)
          throw new Error('This worksheet could not be loaded. Try opening it again.');
      }
      let discussions;
      if (!saved && source.getDiscussions) {
        try {
          discussions = await source.getDiscussions(row.id);
        } catch {
          if (token !== generation || !dialog.open) return;
          displayDetail(row, null);
          talk.reset();
          setText(
            $('#history-detail-status'),
            'The result is available. Its discussions could not be loaded.'
          );
          control('retry-detail').hidden = false;
          return;
        }
        if (token !== generation || !dialog.open) return;
      }
      displayDetail(row, saved, discussions || {});
    } catch (error) {
      if (token !== generation) return;
      pane('worksheet').hidden = true;
      setText($('#history-detail-status'), error.message || 'This worksheet could not be opened.');
      control('retry-detail').hidden = false;
    }
  }

  function backToList() {
    ++generation;
    const id = activeRow?.id;
    clearDetail();
    pane('list').hidden = false;
    pane('detail').hidden = true;
    const entry = [...dialog.querySelectorAll('.history-row')].find(
      (row) => row.dataset.attempt === id
    );
    (entry || select('subject')).focus({ preventScroll: true });
    dialog.scrollTop = listScroll;
  }
  for (const filter of dialog.querySelectorAll('.history-filters select'))
    filter.onchange = () => {
      page = 1;
      renderList();
    };
  for (const [name, difference] of [
    ['previous', -1],
    ['next', 1],
  ])
    control(name).onclick = () => {
      page += difference;
      renderList();
      $('.history-row')?.focus();
    };
  control('back').onclick = backToList;
  control('retry-list').onclick = loadList;
  control('retry-detail').onclick = () => void openDetail(activeRow);
  control('retry-save').onclick = saveConversation;
  control('zoom-in').onclick = () => board?.zoomBy(1.25);
  control('zoom-out').onclick = () => board?.zoomBy(1 / 1.25);
  control('fit').onclick = fitWork;
  control('practice').onclick = async () => {
    if (!activeRow || !source?.practice || source.readOnly) return;
    const token = generation;
    control('practice').disabled = true;
    try {
      const started = await source.practice(
        canReplay(sheet?.problem) ? sheet.problem : null,
        activeRow
      );
      if (started !== false && token === generation) dialog.close();
    } catch (error) {
      if (token === generation)
        setText($('#history-detail-status'), error.message || 'Practice could not be opened.');
    } finally {
      if (token === generation) refreshAccess();
    }
  };
  control('close').onclick = () => dialog.close();
  function release() {
    if (dialog.open || !source) return;
    ++generation;
    const done = source.onClose;
    clearDetail();
    source = null;
    rows = [];
    $('.history-list').replaceChildren();
    // The closed dialog remains reusable across account switches. Remove all student content.
    for (const n of dialog.querySelectorAll(
      '[data-info], #history-student, #history-status, #history-detail-status'
    ))
      n.textContent = '';
    done?.();
  }
  dialog.addEventListener('close', release);
  return {
    refreshAccess,
    open(options) {
      source = options;
      clearDetail();
      page = 1;
      listScroll = 0;
      for (const field of dialog.querySelectorAll('.history-filters select')) field.value = '';
      setText($('#history-student'), options.studentName);
      pane('list').hidden = false;
      pane('detail').hidden = true;
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
      return loadList();
    },
    close() {
      if (dialog.open) {
        dialog.close();
        release();
      }
    },
  };
}

export function createHistoryView() {
  let view;
  return {
    refreshAccess() {
      view?.refreshAccess();
    },
    open(options) {
      view ||= buildView();
      return view.open(options);
    },
    close() {
      view?.close();
    },
  };
}
