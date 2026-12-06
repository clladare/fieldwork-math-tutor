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

  destroy() {
    this.cancel();
    this.resizeObserver.disconnect();
    this.events.abort();
  }
}
