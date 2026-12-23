import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const IDOrient = require('../js/orient.js');

/* A synthetic card: flat cream, with the printed features painted where an
   upright card puts them. No real card, no real data. */
function makeCard(features, size = 200) {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = 238;
    data[i * 4 + 1] = 233;
    data[i * 4 + 2] = 216;
    data[i * 4 + 3] = 255;
  }
  for (const f of features) {
    const [x0, y0, x1, y1] = f.rect;
    for (let y = Math.floor(y0 * size); y < Math.floor(y1 * size); y++) {
      for (let x = Math.floor(x0 * size); x < Math.floor(x1 * size); x++) {
        const i = (y * size + x) * 4;
        if (f.kind === 'green') {
          data[i] = 24; data[i + 1] = 110; data[i + 2] = 62;
        } else if (f.kind === 'dark') {
          data[i] = 70; data[i + 1] = 70; data[i + 2] = 70;
        } else if (f.kind === 'stripes') {
          data[i] = x % 2 === 0 ? 20 : 240;
          data[i + 1] = data[i];
          data[i + 2] = data[i];
        }
      }
    }
  }
  return { data, width: size, height: size };
}

/* Rotate a square image clockwise by 0/90/180/270. */
function rotate(img, deg) {
  const { width: w, height: h, data } = img;
  if (!deg) return { data: new Uint8ClampedArray(data), width: w, height: h };
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx = x;
      let ny = y;
      if (deg === 90) { nx = h - 1 - y; ny = x; }
      if (deg === 180) { nx = w - 1 - x; ny = h - 1 - y; }
      if (deg === 270) { nx = y; ny = w - 1 - x; }
      const s = (y * w + x) * 4;
      const d = (ny * w + nx) * 4;
      out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

const FRONT_FEATURES = [
  { rect: [0.02, 0.02, 0.34, 0.42], kind: 'green' },
  { rect: [0.03, 0.50, 0.42, 0.98], kind: 'dark' },
  { rect: [0.72, 0.02, 0.99, 0.40], kind: 'dark' }
];

const BACK_FEATURES = [
  { rect: [0.05, 0.78, 0.95, 0.99], kind: 'stripes' },
  { rect: [0.01, 0.05, 0.30, 0.60], kind: 'dark' }
];

test('an upright front scores as already upright', () => {
  const card = makeCard(FRONT_FEATURES);
  const r = IDOrient.score(card, 'front');
  assert.equal(r.rotation, 0);
  assert.ok(r.margin > 0);
});

test('a front turned 90 degrees is detected and the undo rotation returned', () => {
  const card = rotate(makeCard(FRONT_FEATURES), 90);
  const r = IDOrient.score(card, 'front');
  assert.equal(r.rotation, 270);
});

test('a front turned 180 degrees is detected', () => {
  const card = rotate(makeCard(FRONT_FEATURES), 180);
  const r = IDOrient.score(card, 'front');
  assert.equal(r.rotation, 180);
});

test('a back turned 90 degrees is detected from the barcode band', () => {
  const card = rotate(makeCard(BACK_FEATURES), 90);
  const r = IDOrient.score(card, 'back');
  assert.equal(r.rotation, 270);
});

test('a back turned 180 degrees is detected', () => {
  const card = rotate(makeCard(BACK_FEATURES), 180);
  const r = IDOrient.score(card, 'back');
  assert.equal(r.rotation, 180);
});
