import {
  cropReviewPng,
  isFrame,
  isReviewPng,
  readReviewPixels,
  recoverReviewFrame,
} from './ink-regions.js';

function node(tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
}

function button(cls, label, action) {
  const el = node('button', cls);
  el.type = 'button';
  el.setAttribute('aria-label', label);
  el.title = label;
  el.addEventListener('click', action);
  return el;
}

export function lineTarget({ id, bounds }) {
  const { left, top, right, bottom } = bounds;
  return {
    key: `ink:${id}:${left},${top},${right},${bottom}`,
    label: `Handwritten step ${id}`,
    detail: `Handwriting in region ${id} of the submitted page.`,
    bounds: { left, top, right, bottom },
  };
}

function rectangle(el, r) {
  for (const prop of ['left', 'top', 'width', 'height']) el.style[prop] = r[prop] + 'px';
}

function fitRect(width, height, containerWidth, containerHeight) {
  const scale = Math.min(containerWidth / width, containerHeight / height);
  return {
    left: (containerWidth - width * scale) / 2,
    top: (containerHeight - height * scale) / 2,
    width: width * scale,
    height: height * scale,
  };
}

function inRect(bounds, rect) {
  return {
    left: rect.left + (bounds.left / 1000) * rect.width,
    top: rect.top + (bounds.top / 1000) * rect.height,
    width: ((bounds.right - bounds.left) / 1000) * rect.width,
    height: ((bounds.bottom - bounds.top) / 1000) * rect.height,
  };
}

export function createWhiteboardMarks({
  area,
  board,
  onAsk,
  onAskLine,
  onLinesChange,
  viewOnly = () => false,
}) {
  const layer = node('div', 'whiteboard-mark-layer');
  layer.hidden = true;
  const fallback = node('img', 'whiteboard-mark-snapshot');
  fallback.alt = 'Your submitted handwriting';
  fallback.hidden = true;
  const tray = node('div', 'whiteboard-mark-tray');
  tray.hidden = true;
  area.append(fallback, layer);
  area.after(tray);
  board.attachNavigationLayer?.(layer);
  // Pointer capture makes a drag finish on the button it began on. Treat only
  // stationary taps as requests for a conversation, including after a pinch.
  const down = new Map();
  let moved = false;
  layer.addEventListener(
    'pointerdown',
    (e) => {
      if (!down.size) moved = false;
      down.set(e.pointerId, [e.clientX, e.clientY]);
      if (down.size > 1) moved = true;
    },
    true
  );
  layer.addEventListener(
    'pointermove',
    (e) => {
      const initial = down.get(e.pointerId);
      if (initial && Math.hypot(e.clientX - initial[0], e.clientY - initial[1]) > 6) moved = true;
    },
    true
  );
  layer.addEventListener('pointerup', (e) => down.delete(e.pointerId), true);
  layer.addEventListener(
    'pointercancel',
    (e) => {
      down.delete(e.pointerId);
      moved = true;
    },
    true
  );
  layer.addEventListener(
    'click',
    (e) => {
      if (moved && e.detail) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true
  );
  let version = 0,
    sheet = null,
    frame = null,
    lineTargets = [],
    marks = [],
    size = null,
    preview = false,
    previewFrame = null;
  let shown = true,
    toggle = null;
  let selection = null,
    holdUntil = 0;
  const stopFollowing = () => {
    holdUntil = 0;
  };
  const gestures = area.parentElement ?? area;
  for (const ev of ['pointerdown', 'wheel', 'keydown'])
    gestures.addEventListener(ev, stopFollowing, { capture: true, passive: true });
  const observer =
    globalThis.ResizeObserver &&
    new ResizeObserver(() => {
      refresh();
      if (holdUntil > performance.now()) bringSelectionIntoView();
    });
  observer?.observe(area);

  function clear() {
    version++;
    sheet = null;
    frame = null;
    size = null;
    preview = false;
    previewFrame = null;
    marks = [];
    shown = true;
    toggle = null;
    selection = null;
    holdUntil = 0;
    const hadLines = lineTargets.length > 0;
    lineTargets = [];
    if (hadLines) onLinesChange?.([]);
    layer.replaceChildren();
    tray.replaceChildren();
    layer.hidden = tray.hidden = fallback.hidden = true;
    area.classList.remove('review-snapshot-on');
    fallback.onload = null;
    fallback.removeAttribute('src');
  }

  function openMark(el, visual, bounds) {
    if (!shown) toggle?.click();
    const shownFrame = preview ? previewFrame : frame;
    if (bounds && shownFrame) {
      const r = board.projectBounds?.(bounds, shownFrame);
      // Keep the learner's chosen zoom and the surrounding algebra whenever
      // the marked ink is already in view. Offscreen marks come back in context.
      if (
        r &&
        (r.left + r.width <= 0 ||
          r.top + r.height <= 0 ||
          r.left >= area.clientWidth ||
          r.top >= area.clientHeight)
      ) {
        const padX = Math.max(60, (bounds.right - bounds.left) * 0.6),
          padY = Math.max(75, (bounds.bottom - bounds.top) * 1.5);
        board.revealBounds?.(
          {
            left: Math.max(0, bounds.left - padX),
            top: Math.max(0, bounds.top - padY),
            right: Math.min(1000, bounds.right + padX),
            bottom: Math.min(1000, bounds.bottom + padY),
          },
          shownFrame
        );
      }
    }
    refresh();
    const target = visual && !visual.hidden ? visual : el;
    if (!target) return false;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center', inline: 'nearest' });
    return true;
  }

  function focusFirst() {
    const first = marks.find((item) => item.kind === 'correction') || marks[0];
    if (!first) return false;
    return openMark(first.chip, first.el, first.bounds);
  }

  function bringSelectionIntoView() {
    const selectedFrame = preview ? previewFrame : frame;
    if (!selection || !selectedFrame) return;
    const r = board.projectBounds?.(selection, selectedFrame),
      cam = board.getView?.();
    const width = area.clientWidth,
      height = area.clientHeight;
    if (!r || !cam || !width || !height || r.width <= 0 || r.height <= 0) return;
    const marginX = Math.min(28, width * 0.09),
      marginY = Math.min(24, height * 0.12);
    const factor = Math.min((width - 2 * marginX) / r.width, (height - 2 * marginY) / r.height, 1);
    if (factor < 1) {
      const zoom = cam.zoom * factor;
      board.setView({
        x: cam.x + (r.left + r.width / 2) / cam.zoom - width / (2 * zoom),
        y: cam.y + (r.top + r.height / 2) / cam.zoom - height / (2 * zoom),
        zoom,
      });
      return;
    }
    const shift = (start, end, length, margin) =>
      start < margin ? margin - start : end > length - margin ? length - margin - end : 0;
    const dx = shift(r.left, r.left + r.width, width, marginX),
      dy = shift(r.top, r.top + r.height, height, marginY);
    if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) board.panBy(dx, dy);
  }

  // Opening the composer changes the board's grid dimensions. Adjust the
  // selected region only for that layout change; any subsequent gesture wins.
  function keepSelectionVisible() {
    if (!selection || !(preview ? previewFrame : frame)) return false;
    const token = version;
    holdUntil = performance.now() + 800;
    const adjust = () => {
      if (token === version && holdUntil > performance.now()) {
        refresh();
        bringSelectionIntoView();
      }
    };
    adjust();
    requestAnimationFrame(() => {
      adjust();
      requestAnimationFrame(adjust);
    });
    return true;
  }

  function discuss(bounds, action) {
    selection = bounds || null;
    const token = version;
    if (action() !== false && token === version) keepSelectionVisible();
  }

  function askCorrection(note, index) {
    discuss(note.bounds, () => onAsk?.(note, index));
  }

  function refresh() {
    if (!sheet) return;
    const width = area.clientWidth,
      height = area.clientHeight;
    if (!width || !height) return;
    let rect = null;
    if (preview && size) {
      rect = fitRect(size.width, size.height, width, height);
      const camera = board.getView?.();
      if (!previewFrame && camera?.zoom > 0) {
        previewFrame = {
          left: camera.x + rect.left / camera.zoom,
          top: camera.y + rect.top / camera.zoom,
          right: camera.x + (rect.left + rect.width) / camera.zoom,
          bottom: camera.y + (rect.top + rect.height) / camera.zoom,
        };
      }
      if (previewFrame)
        rect =
          board.projectBounds?.({ left: 0, top: 0, right: 1000, bottom: 1000 }, previewFrame) ||
          rect;
      rectangle(fallback, rect);
    }
    for (const { el, bounds } of marks) {
      if (!el) continue;
      const projected = rect ? inRect(bounds, rect) : frame && board.projectBounds?.(bounds, frame);
      el.hidden =
        !shown ||
        !projected ||
        projected.width <= 0 ||
        projected.height <= 0 ||
        projected.left + projected.width < 0 ||
        projected.top + projected.height < 0 ||
        projected.left > width ||
        projected.top > height;
      if (!el.hidden) {
        rectangle(el, projected);
        el.classList.toggle('pin-inside', projected.top < 20);
        el.classList.toggle('pin-right', projected.left < 24);
      }
    }
  }

  function addMark(kind, id, bounds, action, label, chip) {
    const classes = kind === 'correction' ? 'work-correction' : 'work-line';
    const el = button('whiteboard-mark ' + classes, label, action);
    if (kind === 'correction') el.dataset.correctionIndex = String(id - 1);
    else el.dataset.lineId = String(id);
    el.append(node('span', 'whiteboard-mark-pin', kind === 'correction' ? '! ' + id : String(id)));
    layer.append(el);
    marks.push({ kind, bounds, el, chip });
  }

  function render() {
    if (!sheet) return;
    const { notes } = sheet;
    layer.replaceChildren();
    tray.replaceChildren();
    marks = [];
    tray.hidden = !lineTargets.length && !notes.length;
    layer.hidden = tray.hidden || !shown;
    if (tray.hidden) return;
    const legend = node('div', 'whiteboard-mark-legend');
    if (lineTargets.length)
      legend.append(
        node('span', 'work-line-legend', viewOnly() ? 'Written steps' : 'Ask about a written step')
      );
    if (notes.some((n) => n.bounds))
      legend.append(node('span', 'work-correction-legend', 'Tutor correction'));
    if (legend.childElementCount) tray.append(legend);
    for (const [i, target] of lineTargets.entries())
      addMark(
        'line',
        i + 1,
        target.bounds,
        () => discuss(target.bounds, () => onAskLine?.(target)),
        (viewOnly() ? 'View handwritten step ' : 'Ask about handwritten step ') + (i + 1)
      );
    for (const [i, note] of notes.entries()) {
      const act = () => askCorrection(note, i),
        label = (viewOnly() ? 'View correction ' : 'Ask about correction ') + (i + 1);
      if (note.bounds && (frame || preview)) {
        addMark('correction', i + 1, note.bounds, act, label);
      } else {
        const chip = button('whiteboard-unlocated', label + ' · location unconfirmed', act);
        chip.dataset.unlocatedIndex = String(i);
        chip.append(
          node('strong', '', (viewOnly() ? 'View correction ' : 'Discuss correction ') + (i + 1)),
          node('span', '', 'Location unconfirmed')
        );
        tray.append(chip);
        marks.push({ kind: 'correction', bounds: null, el: null, chip });
      }
    }
    if (marks.some((m) => m.el)) {
      toggle = button('markup-toggle whiteboard-mark-toggle', 'Toggle whiteboard marks', () => {
        shown = !shown;
        layer.hidden = !shown;
        toggle.textContent = shown ? 'Hide marks' : 'Show marks';
        toggle.setAttribute('aria-pressed', String(shown));
        refresh();
      });
      toggle.textContent = shown ? 'Hide marks' : 'Show marks';
      toggle.setAttribute('aria-pressed', String(shown));
      tray.append(toggle);
    }
    refresh();
  }

  async function decode(source, originalFrame, token) {
    let raster;
    try {
      raster = await readReviewPixels(source);
      if (token !== version || !raster) return;
      size = { width: raster.width, height: raster.height };
      if (!originalFrame) {
        // First display the saved original at its true aspect ratio; only leave
        // it for the zoomable canvas after verifying the actual ink matches.
        preview = true;
        area.classList.add('review-snapshot-on');
        fallback.src = source;
        fallback.hidden = false;
        render();
        try {
          const referenceFrame = board.captureFrame?.();
          if (isFrame(referenceFrame) && board.hasInk?.()) {
            const reference = await readReviewPixels(board.toDataURL(referenceFrame));
            if (token !== version) return;
            frame = recoverReviewFrame(raster, reference, referenceFrame);
            if (frame) {
              preview = false;
              fallback.hidden = true;
              area.classList.remove('review-snapshot-on');
            }
          }
        } catch {
          /* The submitted PNG supplies an exact fallback. */
        }
      }
      if (token !== version) return;
      lineTargets = raster.bands.map(lineTarget);
      render();
      onLinesChange?.(lineTargets);
    } catch {
      if (token !== version) return;
      // If a valid PNG displays but pixel access fails, retain normalized
      // annotations directly on the original, with no invented line targets.
      if (!originalFrame) {
        fallback.onload = () => {
          if (token !== version) return;
          size = { width: fallback.naturalWidth, height: fallback.naturalHeight };
          preview = true;
          fallback.hidden = false;
          area.classList.add('review-snapshot-on');
          render();
        };
        fallback.src = source;
      }
    }
  }

  function show({ workImage, annotations = [], frame: givenFrame } = {}) {
    clear();
    if (!annotations.length && !isReviewPng(workImage)) return;
    const token = version;
    sheet = { notes: annotations, workImage };
    frame = isFrame(givenFrame) ? givenFrame : null;
    render();
    if (isReviewPng(workImage)) void decode(workImage, frame, token);
  }

  return {
    show,
    clear,
    refresh,
    focusFirst,
    keepSelectionVisible,
    askCorrection,
    async cropSaved(bounds) {
      try {
        return await cropReviewPng(sheet?.workImage, bounds);
      } catch {
        return null;
      }
    },
    lines: () => lineTargets,
    frame: () => frame,
    destroy() {
      clear();
      observer?.disconnect();
      for (const ev of ['pointerdown', 'wheel', 'keydown'])
        gestures.removeEventListener(ev, stopFollowing, true);
      layer.remove();
      fallback.remove();
      tray.remove();
    },
  };
}
