// Coordinates are in drawing-space pixels. A uniform scale keeps handwriting legible
// when a worksheet moves between a wide monitor and a portrait tablet.
const DEFAULT_INK = '#263e34';
const MAX_UNDO = 80;
const ERASER_RADIUS = 10;
// The user's palm can land on the answer box while the pen is working on the larger board.
let recentPenTime = -Infinity;
let penBoard = null;
let touchBoard = null;

function cleanColor(value) {
  return typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)
    ? value
    : DEFAULT_INK;
}

function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function widthAt(stroke, point) {
  return stroke.width * (0.48 + 0.96 * point.p);
}

function dab(ctx, stroke, point) {
  ctx.fillStyle = stroke.color;
  ctx.beginPath();
  ctx.arc(point.x, point.y, widthAt(stroke, point) / 2, 0, Math.PI * 2);
  ctx.fill();
}

function drawPiece(ctx, stroke, index, finish = false) {
  const points = stroke.points;
  const prev = points[index - 1];
  const last = points[index];
  const middle = midpoint(prev, last);
  const start = finish ? middle : index === 1 ? prev : midpoint(points[index - 2], prev);
  const control = finish ? last : prev;
  const end = finish ? last : middle;
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = widthAt(stroke, control);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.quadraticCurveTo(control.x, control.y, end.x, end.y);
  ctx.stroke();
}

function paintStroke(ctx, stroke, complete = true) {
  dab(ctx, stroke, stroke.points[0]);
  for (let i = 1; i < stroke.points.length; i++) drawPiece(ctx, stroke, i);
  if (complete && stroke.points.length > 1) drawPiece(ctx, stroke, stroke.points.length - 1, true);
}

function segmentDistanceSquared(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared
    ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared))
    : 0;
  return (a.x + t * dx - point.x) ** 2 + (a.y + t * dy - point.y) ** 2;
}

function hitStroke(stroke, point, radius) {
  const limit = (radius + stroke.width / 2) ** 2;
  return stroke.points.some(
    (end, i, points) => segmentDistanceSquared(point, points[Math.max(0, i - 1)], end) <= limit
  );
}

function strokeExtent(stroke) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const p of stroke.points) {
    const radius = widthAt(stroke, p) / 2;
    left = Math.min(left, p.x - radius);
    top = Math.min(top, p.y - radius);
    right = Math.max(right, p.x + radius);
    bottom = Math.max(bottom, p.y + radius);
  }
  return { left, top, right, bottom };
}

function union(a, b) {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

function padded(box, margin, page) {
  return {
    left: Math.max(page.left, box.left - margin),
    top: Math.max(page.top, box.top - margin),
    right: Math.min(page.right, box.right + margin),
    bottom: Math.min(page.bottom, box.bottom + margin),
  };
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

// A return to an earlier mark is a useful place to show a before/after view.
// This measures only geometry and order. The same intersection can occur in an
// ordinary digit, a plus, a strike-through, a fraction, or a diagram.
function revisitedRegion(strokes, boxes) {
  let best;
  for (let i = Math.max(2, strokes.length - 140); i < strokes.length; i++) {
    const current = strokes[i];
    const first = current.points[0],
      last = current.points.at(-1);
    const length = Math.hypot(last.x - first.x, last.y - first.y);
    if (length < current.width * 2) continue;
    // A stroke whose path doubles back on itself (such as a looped numeral)
    // should not be approximated by its endpoint chord for the intersection test.
    let travelled = 0;
    for (let k = 1; k < current.points.length && travelled <= length * 1.12; k++) {
      travelled += Math.hypot(
        current.points[k].x - current.points[k - 1].x,
        current.points[k].y - current.points[k - 1].y
      );
    }
    if (travelled > length * 1.12) continue;
    let region = boxes[i],
      oldest = i,
      hits = 0;
    const side = (p) => (last.x - first.x) * (p.y - first.y) - (last.y - first.y) * (p.x - first.x);
    for (let j = Math.max(0, i - 180); j < i; j++) {
      if (!overlaps(boxes[i], boxes[j])) continue;
      const points = strokes[j].points;
      const step = Math.max(1, Math.floor(points.length / 40));
      let a = points[0],
        sa = side(a);
      for (let k = 1; k < points.length; k += step) {
        const b = points[Math.min(k + step - 1, points.length - 1)],
          sb = side(b);
        if (sa < 0 !== sb < 0) {
          const t = sa / (sa - sb);
          const cross = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
          const along =
            ((cross.x - first.x) * (last.x - first.x) + (cross.y - first.y) * (last.y - first.y)) /
            length ** 2;
          if (along > 0.05 && along < 0.95) {
            region = union(region, boxes[j]);
            oldest = Math.min(oldest, j);
            hits++;
            break;
          }
        }
        a = b;
        sa = sb;
      }
    }
    if (!hits) continue;
    const score = Math.min(18, i - oldest) + Math.min(hits, 3) * 2;
    if (!best || score > best.score) best = { region, index: i, score };
  }
  return best;
}

function drawEvidencePanel(ctx, strokes, boxes, through, crop, x, y, w, h, maxZoom) {
  const width = crop.right - crop.left,
    height = crop.bottom - crop.top;
  const zoom = Math.min(maxZoom, w / width, h / height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x + (w - width * zoom) / 2, y + (h - height * zoom) / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-crop.left, -crop.top);
  // Clip in drawing coordinates as well, so unequal frame aspect ratios never
  // reveal neighboring ink outside the declared crop.
  ctx.beginPath();
  ctx.rect(crop.left, crop.top, width, height);
  ctx.clip();
  for (let i = 0; i < through; i++) if (overlaps(boxes[i], crop)) paintStroke(ctx, strokes[i]);
  ctx.restore();
}

// The guide adds rulers to a copy of the exported PNG. Its 0–1000 axes describe
// the original white image only. The UI always shows the clean original PNG.
export async function prepareReviewGuide(workImage) {
  const image = new Image();
  image.src = workImage;
  await image.decode();
  const w = image.naturalWidth;
  const h = image.naturalHeight;
  if (!w || !h || w > 1600 || h > 1600) throw new Error('Unsupported review image size');

  const canvas = document.createElement('canvas');
  const labelSize = Math.max(10, Math.min(16, Math.round(w / 90)));
  const left = Math.ceil(labelSize * 3.5);
  const top = labelSize * 2;
  canvas.width = left + w + Math.ceil(labelSize * 1.6);
  canvas.height = top + h + labelSize;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#f2f5f8';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, left, top);
  // Read student ink before adding any ruler lines. A box containing only
  // whitespace cannot become a correction mark, even if the model suggested it.
  const pixels = ctx.getImageData(left, top, w, h).data;
  ctx.strokeStyle = '#557291';
  ctx.lineWidth = 1;
  ctx.strokeRect(left - 0.5, top - 0.5, w + 1, h + 1);
  ctx.font = `${labelSize}px sans-serif`;
  ctx.fillStyle = '#385370';
  ctx.textBaseline = 'middle';
  ctx.setLineDash([3, 5]);
  ctx.strokeStyle = '#748fa540';
  ctx.beginPath();
  const xStep = w < 450 ? 250 : 100;
  const yStep = h < labelSize * 18 ? 250 : 100;
  for (let tick = 0; tick <= 1000; tick += xStep) {
    const x = left + (w * tick) / 1000;
    ctx.textAlign = 'center';
    ctx.fillText(String(tick), x, top / 2);
    if (tick && tick < 1000) {
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + h);
    }
  }
  for (let tick = 0; tick <= 1000; tick += yStep) {
    const y = top + (h * tick) / 1000;
    ctx.textAlign = 'right';
    ctx.fillText(String(tick), left - 4, y);
    if (tick && tick < 1000) {
      ctx.moveTo(left, y);
      ctx.lineTo(left + w, y);
    }
  }
  ctx.stroke();

  function locateInk(bounds) {
    const x0 = Math.floor((bounds.left * w) / 1000);
    const x1 = Math.ceil((bounds.right * w) / 1000);
    const y0 = Math.floor((bounds.top * h) / 1000);
    const y1 = Math.ceil((bounds.bottom * h) / 1000);
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    let count = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4;
        if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 198) continue;
        count++;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    if (count < 3) return null;
    // Trim excess whitespace from the model's box without seeking other ink.
    const pad = Math.max(2, Math.round(Math.min(w, h) * 0.008));
    return {
      left: Math.floor((Math.max(0, minX - pad) * 1000) / w),
      top: Math.floor((Math.max(0, minY - pad) * 1000) / h),
      right: Math.ceil((Math.min(w, maxX + 1 + pad) * 1000) / w),
      bottom: Math.ceil((Math.min(h, maxY + 1 + pad) * 1000) / h),
    };
  }
  return { image: canvas.toDataURL('image/png'), locateInk };
}

export class InkBoard {
  constructor(canvas, { onChange = () => {} } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onChange = onChange;
    this.strokes = [];
    this.past = [];
    this.future = [];
    this.color = DEFAULT_INK;
    this.tool = 'pen';
    this.scale = 1;
    this.active = null;
    this.events = new AbortController();
    const options = { signal: this.events.signal, passive: false };
    canvas.style.touchAction = 'none';
    canvas.style.userSelect = 'none';
    canvas.addEventListener('pointerdown', (e) => this.start(e), options);
    canvas.addEventListener('pointermove', (e) => this.move(e), options);
    canvas.addEventListener('pointerup', (e) => this.end(e), options);
    for (const name of ['pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(
        name,
        (e) => {
          if (this.active?.id === e.pointerId) this.cancel();
        },
        options
      );
    }
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), options);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    window.addEventListener('resize', () => this.resize(), { signal: this.events.signal });
    this.resize();
  }

  setTool(tool) {
    this.tool = tool === 'eraser' ? 'eraser' : 'pen';
  }
  setColor(color) {
    this.color = cleanColor(color);
  }
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  hasInk() {
    return this.strokes.length > 0;
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    // Bound memory on unusually large high-DPI screens while retaining CSS-space coordinates.
    const dpr = Math.min(window.devicePixelRatio || 1, 4096 / width, 4096 / height);
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    const changed =
      this.width !== width ||
      this.height !== height ||
      this.canvas.width !== pixelWidth ||
      this.canvas.height !== pixelHeight;
    if (!changed) return;
    this.width = width;
    this.height = height;
    this.canvas.width = pixelWidth;
    this.canvas.height = pixelHeight;
    this.fitInk();
    this.render();
  }

  fitInk() {
    if (!this.width || !this.height) return;
    let right = this.width;
    let bottom = this.height;
    const strokes = this.active?.stroke ? [...this.strokes, this.active.stroke] : this.strokes;
    for (const stroke of strokes) {
      for (const point of stroke.points) {
        right = Math.max(right, point.x + stroke.width / 2);
        bottom = Math.max(bottom, point.y + stroke.width / 2);
      }
    }
    this.scale = Math.min(this.width / right, this.height / bottom);
  }

  render() {
    if (!this.width || !this.height) return;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.setTransform(
      (this.canvas.width / this.width) * this.scale,
      0,
      0,
      (this.canvas.height / this.height) * this.scale,
      0,
      0
    );
    for (const stroke of this.strokes) paintStroke(this.ctx, stroke);
    if (this.active?.stroke) paintStroke(this.ctx, this.active.stroke, false);
  }

  point(event, rect, lastPressure) {
    const pressure = event.pointerType === 'pen' ? event.pressure || lastPressure || 0.45 : 0.55;
    return {
      x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)) / this.scale,
      y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)) / this.scale,
      p: Math.round(Math.max(0.08, Math.min(1, pressure)) * 100) / 100,
    };
  }

  start(event) {
    const penEraser =
      event.pointerType === 'pen' && (event.button === 5 || (event.buttons & 32) !== 0);
    if (event.button !== 0 && !penEraser) return;
    if (event.pointerType === 'pen') {
      recentPenTime = performance.now();
      touchBoard?.cancel();
    }
    if (
      this.active ||
      (event.pointerType === 'touch' &&
        (touchBoard || penBoard || performance.now() - recentPenTime < 600))
    )
      return;
    event.preventDefault();
    this.resize();
    const initialPoint = this.point(event, this.canvas.getBoundingClientRect());
    const erasing = penEraser || this.tool === 'eraser';
    const stroke = erasing
      ? null
      : { color: this.color, width: 2.85 / this.scale, points: [initialPoint] };
    this.active = {
      id: event.pointerId,
      type: event.pointerType,
      before: this.strokes,
      stroke,
      last: initialPoint,
    };
    if (event.pointerType === 'pen') penBoard = this;
    if (event.pointerType === 'touch') touchBoard = this;
    this.canvas.setPointerCapture(event.pointerId);
    if (stroke) dab(this.ctx, stroke, initialPoint);
    else this.eraseTo(initialPoint);
  }

  move(event) {
    if (event.pointerType === 'pen') recentPenTime = performance.now();
    if (this.active?.id !== event.pointerId) return;
    event.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    for (const sample of event.getCoalescedEvents?.() || [])
      this.append(this.point(sample, rect, this.active.last.p));
    this.append(this.point(event, rect, this.active.last.p));
  }

  append(point) {
    const { last, stroke } = this.active;
    if (Math.hypot(point.x - last.x, point.y - last.y) * this.scale < 0.35) return;
    if (stroke) {
      stroke.points.push(point);
      drawPiece(this.ctx, stroke, stroke.points.length - 1);
    } else {
      this.eraseTo(point);
    }
    this.active.last = point;
  }

  eraseTo(point) {
    const radius = ERASER_RADIUS / this.scale;
    const last = this.active.last;
    const steps = Math.max(1, Math.ceil(Math.hypot(point.x - last.x, point.y - last.y) / radius));
    let remaining = this.strokes;
    for (let step = 1; step <= steps && remaining.length; step++) {
      const t = step / steps;
      const at = { x: last.x + t * (point.x - last.x), y: last.y + t * (point.y - last.y) };
      remaining = remaining.filter((stroke) => !hitStroke(stroke, at, radius));
    }
    if (remaining.length !== this.strokes.length) {
      this.strokes = remaining;
      this.render();
    }
  }

  end(event) {
    if (this.active?.id !== event.pointerId) return;
    event.preventDefault();
    this.append(this.point(event, this.canvas.getBoundingClientRect(), this.active.last.p));
    const { before, stroke } = this.active;
    if (stroke) {
      if (stroke.points.length > 1) drawPiece(this.ctx, stroke, stroke.points.length - 1, true);
      this.strokes = [...this.strokes, stroke];
    }
    this.release();
    if (before !== this.strokes) this.remember(before);
  }

  release() {
    const id = this.active.id;
    this.active = null;
    if (penBoard === this) {
      penBoard = null;
      recentPenTime = performance.now();
    }
    if (touchBoard === this) touchBoard = null;
    if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
  }

  cancel() {
    if (!this.active) return;
    this.strokes = this.active.before;
    this.release();
    this.render();
  }

  remember(before) {
    this.past.push(before);
    if (this.past.length > MAX_UNDO) this.past.shift();
    this.future = [];
    this.onChange(this);
  }

  undo() {
    this.cancel();
    if (!this.canUndo) return;
    this.future.push(this.strokes);
    this.strokes = this.past.pop();
    this.fitInk();
    this.render();
    this.onChange(this);
  }

  redo() {
    this.cancel();
    if (!this.canRedo) return;
    this.past.push(this.strokes);
    this.strokes = this.future.pop();
    this.fitInk();
    this.render();
    this.onChange(this);
  }

  clear() {
    this.cancel();
    if (!this.hasInk()) return;
    const before = this.strokes;
    this.strokes = [];
    this.scale = 1;
    this.render();
    this.remember(before);
  }

  serialize() {
    return this.strokes.map(({ color, width, points }) => ({
      color,
      width,
      points: points.map(({ x, y, p }) => ({ x, y, p })),
    }));
  }

  restore(strokes) {
    this.cancel();
    this.strokes = [];
    for (const source of Array.isArray(strokes) ? strokes : []) {
      if (!Array.isArray(source?.points)) continue;
      const points = source.points
        .filter((pt) => pt && Number.isFinite(pt.x) && Number.isFinite(pt.y))
        .map(({ x, y, p }) => ({
          x: Math.max(0, x),
          y: Math.max(0, y),
          p: Number.isFinite(p) ? Math.max(0.08, Math.min(1, p)) : 0.55,
        }));
      if (!points.length) continue;
      const width = Number.isFinite(source.width) ? Math.max(0.1, source.width) : 2.85;
      this.strokes.push({ color: cleanColor(source.color), width, points });
    }
    this.past = [];
    this.future = [];
    this.fitInk();
    this.render();
    this.onChange(this);
  }

  toDataURL() {
    const exported = document.createElement('canvas');
    // The model needs readable ink. Exclude the decorative grid and device-specific excess pixels.
    const ratio = Math.min(1, 1600 / Math.max(this.canvas.width, this.canvas.height));
    exported.width = Math.max(1, Math.round(this.canvas.width * ratio));
    exported.height = Math.max(1, Math.round(this.canvas.height * ratio));
    const context = exported.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, exported.width, exported.height);
    context.drawImage(this.canvas, 0, 0, exported.width, exported.height);
    return exported.toDataURL('image/png');
  }

  // A supplementary high-resolution view of the same submitted, retained ink.
  // Pen order is already part of legacy vector drafts. An erased/undone stroke
  // is intentionally absent from every panel, just as it is on the student's page.
  reviewEvidence() {
    const count = this.strokes.length;
    if (!count || this.active || !this.width || !this.height) return null;
    const scale = this.scale;
    const page = { left: 0, top: 0, right: this.width / scale, bottom: this.height / scale };
    const boxes = this.strokes.map(strokeExtent);
    const crop = padded(boxes.reduce(union), 5 / scale, page);
    const width = crop.right - crop.left,
      height = crop.bottom - crop.top;
    if (!(width > 0 && height > 0)) return null;
    const normalized = (box) => ({
      left: Math.floor((box.left / page.right) * 1000),
      top: Math.floor((box.top / page.bottom) * 1000),
      right: Math.ceil((box.right / page.right) * 1000),
      bottom: Math.ceil((box.bottom / page.bottom) * 1000),
    });
    const region = revisitedRegion(this.strokes, boxes);
    const detail = region
      ? padded(
          region.region,
          Math.max(
            12 / scale,
            Math.min(
              90 / scale,
              Math.max(
                region.region.right - region.region.left,
                region.region.bottom - region.region.top
              )
            )
          ),
          crop
        )
      : crop;
    // The exact before/after frames are shown for a return to existing ink. If
    // none is located, evenly spaced prefixes give an ordinary drawing timeline.
    const cuts =
      count === 1
        ? []
        : [
            ...new Set(
              region
                ? [region.index, region.index + 1, count]
                : [Math.max(1, Math.round(count / 3)), Math.round((2 * count) / 3), count]
            ),
          ];
    const zoom = Math.min(4 * scale, 1000 / width, 450 / height);
    const panelHeight = Math.max(44, Math.ceil(height * zoom));
    const canvas = document.createElement('canvas');
    const gutter = 12;
    canvas.width = Math.max(cuts.length ? 660 : 175, Math.ceil(width * zoom) + 2 * gutter);
    const frameWidth = (canvas.width - (cuts.length + 1) * gutter) / Math.max(1, cuts.length);
    const detailHeight = Math.max(
      60,
      Math.min(
        180,
        Math.ceil((frameWidth * (detail.bottom - detail.top)) / (detail.right - detail.left))
      )
    );
    const detailTop = panelHeight + 83;
    canvas.height = cuts.length ? detailTop + detailHeight + gutter : panelHeight + 43;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = '15px sans-serif';
    ctx.fillStyle = '#293a45';
    ctx.fillText('Submitted ink', gutter, 21);
    drawEvidencePanel(
      ctx,
      this.strokes,
      boxes,
      count,
      crop,
      gutter,
      29,
      canvas.width - 2 * gutter,
      panelHeight,
      zoom
    );
    if (cuts.length) {
      const position = normalized(detail);
      ctx.fillStyle = '#eef2f4';
      ctx.fillRect(0, detailTop - 48, canvas.width, 48);
      ctx.fillStyle = '#293a45';
      ctx.font = '14px sans-serif';
      ctx.fillText(
        `Same region over time · page x ${position.left}–${position.right}, y ${position.top}–${position.bottom}`,
        gutter,
        detailTop - 28
      );
      for (const [i, through] of cuts.entries()) {
        const x = gutter + i * (frameWidth + gutter);
        ctx.fillText(`Through stroke ${through} of ${count}`, x, detailTop - 7);
        drawEvidencePanel(
          ctx,
          this.strokes,
          boxes,
          through,
          detail,
          x + 2,
          detailTop + 2,
          frameWidth - 4,
          detailHeight - 4,
          6 * scale
        );
        ctx.strokeStyle = '#c0cbd1';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, detailTop, frameWidth, detailHeight);
      }
    }
    return { image: canvas.toDataURL('image/png'), bounds: normalized(crop), strokeCount: count };
  }

  destroy() {
    this.cancel();
    this.resizeObserver.disconnect();
    this.events.abort();
  }
}
