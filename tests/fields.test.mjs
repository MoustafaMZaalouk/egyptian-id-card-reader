import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const IDFields = require('../js/fields.js');

// Lines shaped like real tesseract output on a synthetic card, including the
// right-to-left order where the value comes before the label.
const FRONT_LINES = [
  'فاطمة أحمد علي الاسم:',
  '١٢ شارع النموذج، الأقصر العنوان:',
  'الأقصر محل الميلاد:',
  'طالبة المهنة:',
  'عزباء الحالة الاجتماعية:',
  'مسلمة الديانة:'
];

test('reads values printed before the label', () => {
  const f = IDFields.extract(FRONT_LINES, IDFields.FRONT_KEYS, true);
  assert.equal(f.name.value, 'فاطمة أحمد علي');
  assert.equal(f.birthPlace.value, 'الأقصر');
  assert.equal(f.job.value, 'طالبة');
  assert.equal(f.marital.value, 'عزباء');
  assert.ok(f.address.value.includes('شارع النموذج'));
});

test('reads values printed after the label', () => {
  const f = IDFields.extract(['الاسم : فاطمة أحمد علي', 'المهنة: طالبة'], IDFields.FRONT_KEYS, true);
  assert.equal(f.name.value, 'فاطمة أحمد علي');
  assert.equal(f.job.value, 'طالبة');
});

test('takes the value from the next line when the label stands alone', () => {
  const f = IDFields.extract(['العنوان:', '١٢ شارع النموذج، الأقصر'], IDFields.FRONT_KEYS, true);
  assert.equal(f.address.value, '١٢ شارع النموذج، الأقصر');
});

test('does not invent a field from a near-miss line', () => {
  assert.deepEqual(IDFields.extract(['طة طالبة'], IDFields.FRONT_KEYS, true), {});
});

test('short values are rejected', () => {
  assert.deepEqual(IDFields.extract(['الاسم:'], IDFields.FRONT_KEYS, true), {});
});

test('back side has its own field set', () => {
  const f = IDFields.extract(
    ['طالبة المهنة:', 'معهد الدراسات العليا جهة العمل:', 'متزوجة الحالة الاجتماعية:', 'أحمد محمد اسم الزوج:'],
    IDFields.BACK_KEYS,
    true
  );
  assert.equal(f.job.value, 'طالبة');
  assert.equal(f.employer.value, 'معهد الدراسات العليا');
  assert.equal(f.marital.value, 'متزوجة');
  assert.equal(f.spouse.value, 'أحمد محمد');
  assert.equal(f.address, undefined);
});

test('latin text inside an Arabic name is flagged for review', () => {
  const f = IDFields.extract(['Fatma Ahmed الاسم:'], IDFields.FRONT_KEYS, true);
  assert.equal(f.name.status, 'check');
});

test('clean Arabic value is marked read', () => {
  const f = IDFields.extract(['فاطمة أحمد علي الاسم:'], IDFields.FRONT_KEYS, true);
  assert.equal(f.name.status, 'read');
});

test('an invalid number candidate is flagged, a valid one is not', () => {
  const bad = IDFields.extract(['١٠١١١٠٧٦١١٠٠٧٠ الرقم القومي:'], IDFields.FRONT_KEYS, false);
  assert.equal(bad.number.status, 'check');
  const good = IDFields.extract(['٢٩٥٠٣٠٨٢٩٠٤٢٢١ الرقم القومي:'], IDFields.FRONT_KEYS, true);
  assert.equal(good.number.status, 'read');
});

test('digits inside a name are flagged', () => {
  const f = IDFields.extract(['فاطمة ١٢ أحمد الاسم:'], IDFields.FRONT_KEYS, true);
  assert.equal(f.name.status, 'check');
});
