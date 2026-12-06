export { createWhiteboardMarks } from './whiteboard-marks.js';

const scale = 1000;
let instance = 0;

function validBounds(bounds) {
  if (!bounds || typeof bounds !== 'object') return false;
  const { left, top, right, bottom } = bounds;
  if (![left, top, right, bottom].every((n) => Number.isFinite(n) && n >= 0 && n <= scale))
    return false;
  // A full-page rectangle cannot identify a particular mathematical step.
  return right > left && bottom > top && (right - left) * (bottom - top) < scale * scale * 0.8;
}

function shortText(value, maxLength) {
  return typeof value === 'string' && value.trim().length <= maxLength ? value.trim() : '';
}

export function cleanAnnotations(input, locateInk) {
  const clean = [];
  if (!Array.isArray(input)) return clean;
  for (const candidate of input) {
    const observed = shortText(candidate?.observed, 180);
    const correction = shortText(candidate?.correction, 450);
    if (!observed || !correction) continue;
    const bounds = validBounds(candidate.bounds) ? candidate.bounds : null;
    clean.push({ observed, correction, bounds: bounds && locateInk ? locateInk(bounds) : bounds });
    if (clean.length === 3) break;
  }
  return clean;
}

function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

function createMark(bounds, number, description, onAsk) {
  const mark = element('button', 'markup-box');
  mark.type = 'button';
  mark.setAttribute(
    'aria-label',
    onAsk ? `Ask about correction ${number}` : `Read correction ${number}`
  );
  mark.setAttribute('aria-describedby', description.id);
  Object.assign(mark.style, {
    left: `${bounds.left / 10}%`,
    top: `${bounds.top / 10}%`,
    width: `${(bounds.right - bounds.left) / 10}%`,
    height: `${(bounds.bottom - bounds.top) / 10}%`,
  });
  const pin = element('span', 'markup-pin', String(number));
  if (bounds.top < 85) pin.classList.add('below-top');
  if (bounds.left > 880) pin.classList.add('near-right');
  mark.append(pin);
  mark.addEventListener('click', onAsk || (() => description.focus()));
  return mark;
}

// Reviewed work can live on the navigable board or in a standalone frozen
// figure. All corrections also remain reachable as ordinary text controls.
export function renderMarkup(container, workImage, annotations, onAsk, { whiteboard, frame } = {}) {
  container.replaceChildren();
  const notes = cleanAnnotations(annotations);
  whiteboard?.show({ workImage, annotations: notes, frame });
  container.hidden = !notes.length;
  if (!notes.length) return;
  const prefix = `work-corrections-${++instance}`;
  const panel = element('section', 'markup-panel');
  const title = element('h3', 'markup-title', 'Corrections on your work');
  title.id = `${prefix}-heading`;
  panel.setAttribute('aria-labelledby', title.id);
  const header = element('div', 'markup-header');
  header.append(title);
  panel.append(header);
  const list = element('ol', 'markup-list');
  const overlay = element('div', 'markup-overlay');
  for (const [index, note] of notes.entries()) {
    const number = index + 1;
    const item = element('li', 'markup-item');
    item.id = `${prefix}-${number}`;
    item.tabIndex = -1;
    const observed = element('span', 'markup-observed', note.observed);
    const fix = element('p', 'markup-correction', note.correction);
    item.append(observed, fix);
    if (onAsk) {
      const ask = element('button', 'markup-toggle', 'Ask about this step');
      ask.type = 'button';
      ask.setAttribute('aria-label', 'Ask about correction ' + number);
      ask.addEventListener('click', () =>
        whiteboard ? whiteboard.askCorrection(note, index) : onAsk(note, index)
      );
      item.append(ask);
    }
    list.append(item);
    if (note.bounds && !whiteboard)
      overlay.append(createMark(note.bounds, number, item, onAsk && (() => onAsk(note, index))));
  }
  if (
    !whiteboard &&
    typeof workImage === 'string' &&
    workImage.length <= 6_666_690 &&
    /^data:image\/png;base64,[a-z0-9+/]+=*$/i.test(workImage)
  ) {
    const figure = element('figure', 'markup-figure');
    const image = element('img', 'markup-image');
    image.alt = 'Copy of your submitted whiteboard.';
    figure.append(image, overlay);
    panel.append(figure);
    const toggle = element('button', 'markup-toggle', 'Hide marks');
    if (overlay.childElementCount) {
      toggle.type = 'button';
      overlay.id = `${prefix}-marks`;
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-controls', overlay.id);
      toggle.addEventListener('click', () => {
        overlay.hidden = !overlay.hidden;
        toggle.textContent = overlay.hidden ? 'Show marks' : 'Hide marks';
        toggle.setAttribute('aria-expanded', String(!overlay.hidden));
      });
      header.append(toggle);
    }
    image.addEventListener(
      'error',
      () => {
        figure.remove();
        toggle.remove();
      },
      { once: true }
    );
    image.src = workImage;
  }
  panel.append(list);
  container.append(panel);
}
