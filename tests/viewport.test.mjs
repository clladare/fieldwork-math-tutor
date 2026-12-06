import assert from 'node:assert/strict';
import test from 'node:test';
import { InkBoard } from '../board.js';

class Canvas extends EventTarget {
  constructor() {
    super();
    this.width = 0;
    this.height = 0;
    this.cssWidth = 400;
    this.cssHeight = 200;
    this.style = {};
    this.captures = new Set();
    this.commands = [];
    this.ctx = Object.fromEntries(
      [
        'arc',
        'fill',
        'fillText',
        'fillRect',
        'strokeRect',
        'drawImage',
        'stroke',
        'clearRect',
        'setTransform',
        'beginPath',
        'moveTo',
        'quadraticCurveTo',
        'save',
        'restore',
        'rect',
        'clip',
        'scale',
        'translate',
      ].map((name) => [name, (...args) => this.commands.push([name, ...args])])
    );
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.cssWidth, height: this.cssHeight };
  }
  getContext() {
    return this.ctx;
  }
  hasAttribute() {
    return false;
  }
  focus() {}
  setPointerCapture(id) {
    this.captures.add(id);
  }
  hasPointerCapture(id) {
    return this.captures.has(id);
  }
  releasePointerCapture(id) {
    this.captures.delete(id);
  }
  toDataURL() {
    return JSON.stringify({ size: [this.width, this.height], commands: this.commands });
  }
}
function setup(t, navigable = true) {
  const previous = [globalThis.window, globalThis.ResizeObserver, globalThis.document];
  globalThis.window = Object.assign(new EventTarget(), { devicePixelRatio: 2 });
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.document = { createElement: () => new Canvas() };
  const canvas = new Canvas();
  const board = new InkBoard(canvas, { navigable });
  t.after(() => {
    board.destroy();
    [globalThis.window, globalThis.ResizeObserver, globalThis.document] = previous;
  });
  return board;
}
function pointer(id, x, y, type = 'mouse', button = 0) {
  return {
    pointerId: id,
    clientX: x,
    clientY: y,
    pointerType: type,
    pressure: 0.55,
    button,
    buttons: button === 1 ? 4 : 1,
    preventDefault() {},
  };
}
function draw(board, id, x, y) {
  board.start(pointer(id, x, y));
  board.move(pointer(id, x + 10, y + 5));
  board.end(pointer(id, x + 15, y + 10));
}

test('drawing in distant and negative world coordinates survives reload and a viewport-independent export', (t) => {
  const b = setup(t);
  draw(b, 1, 20, 30);
  b.panBy(400, 300);
  draw(b, 2, 20, 30);
  b.setView({ x: 900, y: 700, zoom: 2 });
  draw(b, 3, 70, 90);
  const strokes = b.serialize(),
    frame = b.captureFrame(),
    state = b.getView();
  assert.deepEqual(
    strokes.map((s) => [s.points[0].x, s.points[0].y]),
    [
      [20, 30],
      [-380, -270],
      [935, 745],
    ]
  );
  const png = b.toDataURL(frame),
    evidence = b.reviewEvidence(frame);
  const picture = JSON.parse(png);
  assert.equal(picture.commands.filter((c) => c[0] === 'arc').length, 3);
  assert.ok(frame.left < -380 && frame.top < -270 && frame.right > 940 && frame.bottom > 745);
  assert.ok(Math.max(...picture.size) <= 1600);
  b.panBy(10000, 10000);
  b.zoomBy(3);
  assert.deepEqual(b.captureFrame(), frame);
  assert.equal(b.toDataURL(frame), png);
  assert.deepEqual(b.reviewEvidence(frame), evidence);
  b.restore(strokes, state);
  assert.deepEqual(b.getView(), state);
  assert.deepEqual(b.serialize(), strokes);
  assert.equal(b.toDataURL(), png);
  b.restore(strokes);
  const inkOnScreen = b.projectBounds(
    { left: 0, top: 0, right: 1000, bottom: 1000 },
    b.inkBounds()
  );
  assert.ok(inkOnScreen.left >= 0 && inkOnScreen.top >= 0);
  assert.ok(inkOnScreen.left + inkOnScreen.width <= b.width);
  assert.ok(inkOnScreen.top + inkOnScreen.height <= b.height);
});

test('normalized submission bounds project onto live CSS pixels after panning, resizing and reveal', (t) => {
  const b = setup(t);
  b.setView({ x: -25, y: 30, zoom: 2 });
  const frame = { left: -100, top: -40, right: 300, bottom: 160 };
  const mark = { left: 250, top: 500, right: 500, bottom: 750 };
  assert.deepEqual(b.worldBounds(mark, frame), { left: 0, top: 60, right: 100, bottom: 110 });
  assert.deepEqual(b.projectBounds(mark, frame), { left: 50, top: 60, width: 200, height: 100 });
  b.panBy(-90, 25);
  assert.deepEqual(b.projectBounds(mark, frame), { left: -40, top: 85, width: 200, height: 100 });
  b.canvas.cssWidth = 640;
  b.resize();
  assert.equal(b.getView().x, 20);
  assert.ok(b.revealBounds(mark, frame));
  const box = b.projectBounds(mark, frame);
  assert.ok(
    box.left >= 0 && box.top >= 0 && box.left + box.width <= 640 && box.top + box.height <= 200
  );
  assert.equal(b.projectBounds(mark, null), null);
});

test('second finger rolls back provisional ink, pinch holds the midpoint, and remaining finger pans', (t) => {
  const b = setup(t);
  b.start(pointer(1, 80, 60, 'touch'));
  b.move(pointer(1, 85, 60, 'touch'));
  b.start(pointer(2, 165, 60, 'touch'));
  assert.equal(b.active, null);
  b.move(pointer(2, 245, 60, 'touch'));
  const v = b.getView();
  assert.equal(v.zoom, 2);
  assert.equal(v.x + 165 / v.zoom, 125);
  assert.equal(v.y + 60 / v.zoom, 60);
  b.end(pointer(2, 245, 60, 'touch'));
  b.move(pointer(1, 95, 80, 'touch'));
  b.end(pointer(1, 95, 80, 'touch'));
  assert.equal(b.hasInk(), false);
  assert.equal(b.getView().x, v.x - 5);
  assert.equal(b.getView().y, v.y - 10);
});

test('read-only and hand gestures move the sheet without editing, and fixed answer canvas keeps prior behavior', (t) => {
  const b = setup(t);
  draw(b, 1, 20, 30);
  const ink = b.serialize();
  b.setReadOnly(true);
  const z = b.getView().zoom;
  b.start(pointer(2, 100, 100));
  b.move(pointer(2, 125, 120));
  b.end(pointer(2, 125, 120));
  assert.deepEqual(b.getView(), { x: -25, y: -20, zoom: z });
  b.clear();
  b.undo();
  assert.deepEqual(b.serialize(), ink);
  b.setReadOnly(false);
  b.setTool('hand');
  draw(b, 3, 100, 100);
  assert.deepEqual(b.serialize(), ink);
  b.setTool('pen');
  b.start(pointer(4, 100, 100, 'mouse', 1));
  b.move(pointer(4, 150, 130, 'mouse', 1));
  b.end(pointer(4, 150, 130, 'mouse', 1));
  assert.deepEqual(b.serialize(), ink);
  const answer = setup(t, false);
  answer.setTool('hand');
  assert.equal(answer.tool, 'pen');
  answer.zoomBy(2);
  assert.deepEqual(answer.getView(), { x: 0, y: 0, zoom: 1 });
  draw(answer, 5, 10, 10);
  assert.ok(answer.hasInk());
});
