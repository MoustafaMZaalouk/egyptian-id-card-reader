import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const slots = require('../js/slots.js');

// Geometry in the pixel space of a rectified 1000x632 card. Text here is made up.
const FRAME = { w: 1000, h: 632 };

function word(text, x, y, w = 80, h = 30) {
  return { text, x, y, w, h };
}

test('takes the name from the name band, not from a label', () => {
  const items = [
    word('محمد', 700, 170, 90, 34),
    word('سالم', 600, 172, 80, 34),
    word('شارع', 700, 300, 70, 30)
  ];
  const f = slots.extract(items, 'front', FRAME);
  assert.ok(f.name);
  assert.equal(f.name.source, 'slot');
  assert.ok(f.name.value.includes('سالم'));
  assert.ok(!f.name.value.includes('شارع'));
});

test('joins the address lines below the name', () => {
  const items = [
    word('اسم', 720, 170, 60, 30),
    word('شارع', 720, 300, 70, 30),
    word('النيل', 620, 302, 70, 30)
  ];
  const f = slots.extract(items, 'front', FRAME);
  assert.ok(f.address.value.includes('شارع'));
  assert.ok(f.address.value.includes('النيل'));
});

test('finds a 14-digit number in Arabic-Indic digits and converts it', () => {
  const items = [word('٢٩٩٠٢١٤٠١٠٠١١٥', 600, 60, 340, 40)];
  const f = slots.extract(items, 'front', FRAME);
  assert.equal(f.number.value, '29902140100115');
  assert.equal(f.number.source, 'pattern');
});

test('reads fixed-vocabulary fields by the word itself', () => {
  const items = [
    word('مسلم', 800, 400, 70, 30),
    word('أعزب', 600, 402, 70, 30),
    word('ذكر', 860, 300, 60, 30)
  ];
  const f = slots.extract(items, 'back', FRAME);
  assert.equal(f.religion.value, 'مسلم');
  assert.equal(f.marital.value, 'أعزب');
  assert.equal(f.gender.value, 'ذكر');
});

test('finds the validity date in the expiry band', () => {
  const items = [word('٢٠٣٢/١١/٠٣', 700, 440, 200, 34)];
  const f = slots.extract(items, 'back', FRAME);
  assert.ok(f.expiry);
  assert.match(f.expiry.value, /2032\/11\/03/);
});

test('ignores the barcode band entirely', () => {
  const items = [word('K00547019', 900, 590, 120, 30)];
  const f = slots.extract(items, 'back', FRAME);
  assert.equal(f.number, undefined);
});
