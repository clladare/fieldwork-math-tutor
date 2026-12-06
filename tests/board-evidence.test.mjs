import assert from 'node:assert/strict';
import test from 'node:test';
import { InkBoard } from '../board.js';

// Measure the vector drawing commands actually issued per frame. This catches
// later ink leaking into earlier views without depending on OS font rendering.
function instrumentCanvas(t) {
  const previous = globalThis.document;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const sheets = [];
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      let frame = '';
      const strokes = new Map();
      const noop = () => {};
      const ctx = {
        save: noop,
        restore: noop,
        beginPath: noop,
        fillRect: noop,
        rect: noop,
        clip: noop,
        translate: noop,
        scale: noop,
        moveTo: noop,
        quadraticCurveTo: noop,
        stroke: noop,
        fill: noop,
        strokeRect: noop,
        fillText(label) {
          frame = label;
          strokes.set(label, []);
        },
        arc(x, y) {
          strokes.get(frame).push([x, y]);
        },
      };
      const canvas = {
        getContext: () => ctx,
        toDataURL: () => 'data:image/png;base64,TEST',
        strokes,
      };
      sheets.push(canvas);
      return canvas;
    },
  };
  return sheets;
}

const path = (...points) => ({
  color: '#263e34',
  width: 2,
  points: points.map(([x, y]) => ({ x, y, p: 0.6 })),
});
const revised = [
  path([40, 40], [57, 40], [57, 54], [40, 54], [40, 40]),
  path([180, 61], [194, 61]),
  path([220, 52], [220, 57]),
  path([31, 60], [62, 28]),
  path([80, 39], [88, 43], [80, 47], [73, 52], [80, 56], [87, 52], [80, 47], [74, 43], [80, 39]),
];

function legacyBoard(strokes) {
  const board = Object.create(InkBoard.prototype);
  Object.assign(board, {
    width: 320,
    height: 144,
    scale: 1,
    active: null,
    render() {},
    onChange() {},
  });
  board.restore(strokes);
  return board;
}

test('crossing-stroke detail shows the actual before, after, and later visible writing', (t) => {
  const sheets = instrumentCanvas(t),
    board = legacyBoard(revised);
  const before = JSON.stringify(board.serialize());
  const { image, bounds, strokeCount } = board.reviewEvidence();
  assert.equal(strokeCount, 5);
  assert.equal(image, 'data:image/png;base64,TEST');
  assert.ok(bounds.left < 100 && bounds.right > 690 && bounds.top < 195 && bounds.bottom > 420);
  const sheet = sheets[0];
  assert.ok(sheet.width <= 1024 && sheet.height <= 800);
  assert.equal(sheet.strokes.get('Submitted ink').length, 5);
  assert.deepEqual(sheet.strokes.get('Through stroke 3 of 5'), [[40, 40]]);
  assert.deepEqual(sheet.strokes.get('Through stroke 4 of 5'), [
    [40, 40],
    [31, 60],
  ]);
  assert.deepEqual(sheet.strokes.get('Through stroke 5 of 5'), [
    [40, 40],
    [31, 60],
    [80, 39],
  ]);
  assert.equal(JSON.stringify(board.serialize()), before);
});

test('whole-page coordinates stay aligned under uniform resize and old draft restoration', (t) => {
  instrumentCanvas(t);
  const board = legacyBoard(revised),
    original = board.reviewEvidence();
  const restored = legacyBoard(JSON.parse(JSON.stringify(board.serialize())));
  Object.assign(restored, {
    width: board.width / 2,
    height: board.height / 2,
    scale: board.scale / 2,
  });
  const result = restored.reviewEvidence();
  // Scaling changes the breathing room around the thumbnail, but both normalized
  // boxes still include the unchanged positions on the complete drawing.
  for (const point of [
    [40, 40],
    [220, 57],
    [80, 39],
  ]) {
    const [x, y] = [(point[0] / board.width) * 1000, (point[1] / board.height) * 1000];
    for (const { bounds } of [original, result]) {
      assert.ok(bounds.left <= x && bounds.right >= x && bounds.top <= y && bounds.bottom >= y);
    }
  }
  assert.equal(result.strokeCount, revised.length);
});

test('blank and in-progress boards omit optional evidence; undo/redo includes only surviving ink', (t) => {
  const sheets = instrumentCanvas(t),
    board = legacyBoard([]);
  assert.equal(board.reviewEvidence(), null);
  board.restore(revised);
  board.active = { id: 1 };
  assert.equal(board.reviewEvidence(), null);
  board.active = null;
  board.past = [board.strokes.slice(0, 4)];
  board.undo();
  assert.equal(board.reviewEvidence().strokeCount, 4);
  assert.ok(
    [...sheets.at(-1).strokes.values()].every((points) =>
      points.every(([x, y]) => x !== 80 || y !== 39)
    )
  );
  board.redo();
  assert.equal(board.reviewEvidence().strokeCount, 5);
  board.clear();
  assert.equal(board.reviewEvidence(), null);
});
