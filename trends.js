import { levels, gradeSkills } from './curriculum.js';
import { timingTrends } from './progress.js';

function dateKey(day) {
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-');
}

function daysAgo(today, count) {
  return dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - count, 12));
}

function displayDate(key, includeYear = false) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
}

function duration(ms) {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms === 0) return '0 s';
  if (ms < 1000) return `${Math.max(1, Math.round(ms))} ms`;
  const tenths = Math.round(ms / 100);
  if (tenths < 600) return `${(tenths / 10).toFixed(1)} s`;
  return `${Math.floor(tenths / 600)}m ${((tenths % 600) / 10).toFixed(1)}s`;
}

function percentage(row) {
  return row.timedAttempts ? (100 * row.timedCorrect) / row.timedAttempts : null;
}

function rounded(value) {
  return Number(value.toFixed(1)).toLocaleString();
}

function node(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
}

function selectField(label) {
  const wrapper = node('label', 'trend-field');
  wrapper.append(node('span', '', label));
  const select = node('select');
  select.setAttribute('aria-label', label);
  wrapper.append(select);
  return { wrapper, select };
}

function option(value, label) {
  const item = node('option', '', label);
  item.value = String(value);
  return item;
}

export function renderTrends(container, summary, { level } = {}) {
  const root = node('section', 'timing-trends');
  root.setAttribute('aria-label', 'Timed practice trends');
  root.append(node('h3', 'trend-heading', 'Timed practice trends'));
  const controls = node('div', 'trend-controls');
  const course = selectField('Course'),
    skill = selectField('Skill'),
    period = selectField('Period');
  course.select.append(
    option('', 'All courses'),
    ...levels.map((item) => option(item.id, item.label))
  );
  if (levels.some((item) => item.id === Number(level))) course.select.value = String(level);
  period.select.append(
    option('7', 'Last 7 days'),
    option('30', 'Last 30 days'),
    option('90', 'Last 90 days'),
    option('all', 'All time')
  );
  period.select.value = '30';
  controls.append(course.wrapper, skill.wrapper, period.wrapper);
  const results = node('div', 'trend-results');
  root.append(controls, results);
  container.replaceChildren(root);

  // The persisted label keeps older timed skills selectable if the curriculum changes.
  function listSkills() {
    const selected = skill.select.value;
    const courses = course.select.value
      ? levels.filter((item) => item.id === Number(course.select.value))
      : levels;
    const options = [option('', 'All skills')];
    for (const { id, label } of courses) {
      const choices = new Map(gradeSkills(id).map((item) => [item.id, item.label]));
      for (const row of summary?.daily ?? []) {
        if (
          row?.subject === 'math' &&
          row.grade === id &&
          typeof row.skill === 'string' &&
          !choices.has(row.skill)
        ) {
          choices.set(row.skill, row.skillLabel || row.skill);
        }
      }
      const group = node('optgroup');
      group.label = label;
      for (const [key, title] of choices) group.append(option(key, title));
      options.push(group);
    }
    skill.select.replaceChildren(...options);
    if ([...skill.select.options].some((item) => item.value === selected))
      skill.select.value = selected;
  }

  function update() {
    const today = new Date(),
      span = Number(period.select.value);
    const filter = {
      subject: 'math',
      grade: Number(course.select.value) || undefined,
      skill: skill.select.value || undefined,
    };
    const range = span ? { from: daysAgo(today, span - 1), to: dateKey(today) } : {};
    const current = timingTrends(summary, { ...filter, ...range });
    const { totals } = current;
    results.replaceChildren();
    const days = current.days.filter((day) => day.timedAttempts > 0);
    if (!days.length) {
      const empty = node(
        'p',
        'trend-empty',
        summary?.daily?.some((row) => row?.subject === 'math' && row.timedAttempts > 0)
          ? 'No timed responses match these filters.'
          : 'Timed responses will appear here after a problem is checked with the timer on.'
      );
      empty.setAttribute('role', 'status');
      results.append(empty);
      return;
    }
    const periodText = span
      ? `${displayDate(range.from, true)} – ${displayDate(range.to, true)}`
      : `${displayDate(days[0].day, true)} – ${displayDate(days.at(-1).day, true)}`;
    const description = node(
      'p',
      'trend-period',
      `${periodText} · ${totals.timedCorrect.toLocaleString()} correct of ${totals.timedAttempts.toLocaleString()} timed responses`
    );
    description.setAttribute('role', 'status');
    results.append(description);

    const pastRange = span
      ? { from: daysAgo(today, span * 2 - 1), to: daysAgo(today, span) }
      : null;
    const prior = pastRange ? timingTrends(summary, { ...filter, ...pastRange }).totals : null;
    const previousAccuracy = prior ? percentage(prior) : null;
    const accuracy = percentage(totals);
    const speedDelta =
      totals.meanMs !== null && prior?.meanMs != null ? totals.meanMs - prior.meanMs : null;
    const accDelta = previousAccuracy === null ? null : accuracy - previousAccuracy;
    const speedComparison =
      speedDelta === null
        ? ''
        : Math.round(speedDelta) === 0
          ? 'Same average time'
          : `${duration(Math.abs(speedDelta))} ${speedDelta < 0 ? 'faster' : 'slower'}`;
    const accComparison =
      accDelta === null
        ? ''
        : Math.abs(accDelta) < 0.05
          ? 'Same accuracy'
          : `${rounded(Math.abs(accDelta))} percentage ${Number(Math.abs(accDelta).toFixed(1)) === 1 ? 'point' : 'points'} ${accDelta > 0 ? 'higher' : 'lower'}`;
    const stats = node('dl', 'trend-stats');
    for (const [label, value, comparison] of [
      ['Average correct-answer time', duration(totals.meanMs), speedComparison],
      ['Timed accuracy', `${rounded(accuracy)}%`, accComparison],
    ]) {
      const metric = node('div', 'trend-metric');
      metric.append(node('dt', '', label), node('dd', 'trend-value', value));
      if (comparison) metric.append(node('dd', 'trend-change', comparison));
      stats.append(metric);
    }
    results.append(stats);
    if (prior?.timedAttempts)
      results.append(
        node(
          'p',
          'trend-comparison',
          `Compared with ${displayDate(pastRange.from, true)} – ${displayDate(pastRange.to, true)} (${prior.timedCorrect} correct of ${prior.timedAttempts} timed responses).`
        )
      );
    if (totals.timedCorrect === 0)
      results.append(
        node('p', 'trend-comparison', 'Average time appears with the first correct timed response.')
      );
    const table = node('table', 'trend-table');
    table.append(node('caption', '', 'Daily results'));
    const head = node('thead'),
      header = node('tr');
    for (const title of ['Date', 'Avg. correct time', 'Accuracy', 'Correct / timed']) {
      const cell = node('th', '', title);
      cell.scope = 'col';
      header.append(cell);
    }
    head.append(header);
    const body = node('tbody');
    table.append(head, body);
    results.append(table);
    const ordered = [...days].reverse();
    const load = node('button', 'trend-more');
    load.type = 'button';
    let count = 0;
    function more() {
      const stop = Math.min(count + 10, ordered.length);
      while (count < stop) {
        const row = ordered[count++],
          tr = node('tr'),
          dateCell = node('th'),
          day = node('time', '', displayDate(row.day, true));
        day.dateTime = row.day;
        dateCell.scope = 'row';
        dateCell.append(day);
        const acc = percentage(row),
          pct = node('td', 'trend-accuracy');
        pct.append(node('span', '', `${rounded(acc)}%`));
        const track = node('span', 'trend-track'),
          fill = node('span', 'trend-fill');
        track.setAttribute('aria-hidden', 'true');
        fill.style.width = `${acc}%`;
        track.append(fill);
        pct.append(track);
        tr.append(
          dateCell,
          node('td', '', duration(row.meanMs)),
          pct,
          node('td', '', `${row.timedCorrect} / ${row.timedAttempts}`)
        );
        body.append(tr);
      }
      load.hidden = count === ordered.length;
      load.textContent = `Show ${Math.min(10, ordered.length - count)} more ${ordered.length - count === 1 ? 'day' : 'days'}`;
    }
    more();
    load.addEventListener('click', more);
    results.append(load);
  }
  course.select.addEventListener('change', () => {
    listSkills();
    update();
  });
  skill.select.addEventListener('change', update);
  period.select.addEventListener('change', update);
  listSkills();
  update();
}
