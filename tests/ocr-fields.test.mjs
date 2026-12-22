import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const IDParse = require('../js/id-parse.js');
globalThis.IDParse = IDParse;
const IDOcr = require('../js/ocr.js');

// Lines copied from real tesseract.js output on a synthetic card, including the
// right-to-left ordering where the value comes before the label.
const LINES = [
  { text: 'فاطمة أحمد علي الاسم:', confidence: 55 },
  { text: '‏شارع النموذج, الأقصر ١٠ العنوان:', confidence: 93 },
  { text: 'الأقصر محل الميلاد:', confidence: 96 },
  { text: 'طالبة المهنة:', confidence: 92 },
  { text: 'عزباء الحالة الاجتماعية:', confidence: 93 },
  { text: 'مسلمة الديانة:', confidence: 92 },
  { text: '٢٩٥٠٣٠٨٢٩٠٤٢٢١', confidence: 40 }
];

test('reads values printed before the label (right-to-left lines)', () => {
  const out = IDOcr.extractFields({ lines: LINES, text: LINES.map((l) => l.text).join('\n'), confidence: 70 });
  assert.equal(out.fields.name.value, 'فاطمة أحمد علي');
  assert.equal(out.fields.birthPlace.value, 'الأقصر');
  assert.equal(out.fields.job.value, 'طالبة');
  assert.equal(out.fields.marital.value, 'عزباء');
  assert.equal(out.fields.religion.value, 'مسلمة');
  assert.ok(out.fields.address.value.includes('شارع النموذج'));
});

test('reads values printed after the label', () => {
  const out = IDOcr.extractFields({
    lines: [
      { text: 'الاسم : فاطمة أحمد علي', confidence: 80 },
      { text: 'المهنة: طالبة', confidence: 80 }
    ],
    text: ''
  });
  assert.equal(out.fields.name.value, 'فاطمة أحمد علي');
  assert.equal(out.fields.job.value, 'طالبة');
});

test('takes the value from the next line when the label stands alone', () => {
  const out = IDOcr.extractFields({
    lines: [
      { text: 'العنوان:', confidence: 70 },
      { text: '١٢ شارع النموذج، الأقصر', confidence: 88 }
    ],
    text: ''
  });
  assert.equal(out.fields.address.value, '١٢ شارع النموذج، الأقصر');
});

test('does not invent a field from a line that only looks similar', () => {
  const out = IDOcr.extractFields({ lines: [{ text: 'طة طالبة', confidence: 60 }], text: '' });
  assert.deepEqual(out.fields, {});
});

test('a number is only offered when all 14 digits survive', () => {
  const good = IDOcr.extractFields({ lines: LINES, text: LINES.map((l) => l.text).join('\n') });
  assert.equal(good.number.value, '29503082904221');
  const bad = IDOcr.extractFields({ lines: [{ text: '٢٩٠٤٢٢٢', confidence: 40 }], text: '٢٩٠٤٢٢٢' });
  assert.equal(bad.number, null);
});

test('strips bidi marks and separators from values', () => {
  const out = IDOcr.extractFields({
    lines: [{ text: '‏طالبة: المهنة:', confidence: 90 }],
    text: ''
  });
  assert.equal(out.fields.job.value, 'طالبة');
});
