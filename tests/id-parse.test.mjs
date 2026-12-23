import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const IDParse = require('../js/id-parse.js');

const TODAY = new Date(Date.UTC(2026, 11, 23)); // 2026-12-23, fixed so tests stay stable

function p(value) {
  return IDParse.parse(value, { today: TODAY });
}

// Every number in this file is synthetic: built from the public format rules,
// not copied from anyone's card.

test('parses a synthetic 1995 number completely', () => {
  const r = p('29503082904221');
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
  assert.equal(r.fields.birthDate, '1995-03-08');
  assert.equal(r.fields.governorate.code, '29');
  assert.equal(r.fields.governorate.en, 'Luxor');
  assert.equal(r.fields.governorate.ar, 'الأقصر');
  assert.equal(r.fields.gender, 'female');
  assert.equal(r.fields.serial, '0422');
  assert.equal(r.fields.checkDigit, 1);
  assert.equal(r.fields.checksumMatch, true);
  assert.equal(r.fields.age, 31);
});

test('accepts Arabic-Indic digits, spaces and dashes', () => {
  assert.equal(p('٢٩٥٠٣٠٨٢٩٠٤٢٢١').fields.birthDate, '1995-03-08');
  assert.equal(p('2950 3082-9042 21').fields.birthDate, '1995-03-08');
  assert.equal(p('2950-3082-9042-21').ok, true);
});

test('century 3 means 2000s, and digit 13 odd means male', () => {
  const r = p('30101010123458');
  assert.equal(r.ok, true);
  assert.equal(r.fields.birthDate, '2001-01-01');
  assert.equal(r.fields.governorate.code, '01');
  assert.equal(r.fields.serial, '2345');
  assert.equal(r.fields.gender, 'male');
});

test('rejects the wrong length', () => {
  const r = p('123');
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].code, 'length');
  assert.equal(r.fields, null);
});

test('rejects an unassigned century digit', () => {
  const r = p('49503082904221');
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.code === 'century'));
});

test('rejects 30 February', () => {
  const r = p('29502302904221');
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.code === 'date'));
});

test('rejects an unknown governorate code', () => {
  const r = p('29503089904221');
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.code === 'governorate'));
  assert.equal(r.fields.governorate.ar, null);
});

test('rejects a birth date in the future', () => {
  const r = p('39912312904221');
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.code === 'future'));
});

test('a check-digit mismatch is a warning, not an error', () => {
  // Same as the valid number above but with the last digit changed.
  const r = p('29503082904222');
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
  assert.equal(r.warnings.length, 1);
  assert.equal(r.warnings[0].code, 'checksum');
  assert.equal(r.fields.checkDigitExpected, 1);
});

test('check digit follows the community mod-11 scheme', () => {
  assert.equal(IDParse.computeCheckDigit('2950308290422'), 1);
  // The example number 30101010123458 (used in another project's README) ends in 8;
  // this scheme computes 9 for its first 13 digits, which is why it is a warning only.
  assert.equal(IDParse.computeCheckDigit('3010101012345'), 9);
  // Documented counter-example: a real-world number whose 14th digit disagrees
  // with this scheme (github.com/AhmedMohamedGaber/egyptian-id-dotnet README).
  assert.notEqual(IDParse.computeCheckDigit('2990214010011'), 5);
});

test('governorate table covers the assigned codes and nothing invented', () => {
  const codes = Object.keys(IDParse.GOVERNORATES);
  assert.equal(codes.length, 28);
  assert.ok(codes.includes('88'));
  for (const code of codes) {
    assert.match(code, /^(0[1-4]|[123][1-9]|88)$/);
    assert.ok(IDParse.GOVERNORATES[code].ar.length > 1);
    assert.ok(IDParse.GOVERNORATES[code].en.length > 1);
  }
});

test('findCandidates picks a valid 14-digit run out of noisy text', () => {
  const text = 'جمهورية مصر العربية ٢٩٥٠٣٠٨٢٩٠٤٢٢١ بطاقة';
  const found = IDParse.findCandidates(text);
  assert.ok(found.length > 0);
  assert.equal(found[0].ok, true);
});

/*
 * Check-digit behaviour, on a made-up number: 2 90 01 01 12 3456 K.
 * Nothing here belongs to a real card.
 */
const SYNTH = '2900101123456'; // first 13 digits
const SYNTH_OK = SYNTH + '4'; // 4 is what the common (unofficial) scheme gives

test('a structurally valid number with the expected check digit raises nothing', () => {
  const p = IDParse.parse(SYNTH_OK, { today: new Date('2026-12-23T00:00:00Z') });
  assert.equal(p.ok, true);
  assert.equal(p.warnings.length, 0);
  assert.equal(p.fields.checksumMatch, true);
  assert.equal(p.fields.checkDigitExpected, 4);
});

test('one wrong digit in the serial is caught by the check digit', () => {
  const typo = '2900101123466' + '4'; // serial ...456 -> ...466, same check digit
  const p = IDParse.parse(typo, { today: new Date('2026-12-23T00:00:00Z') });
  assert.equal(p.ok, true); // still the right shape
  assert.equal(p.warnings.length, 1);
  assert.equal(p.warnings[0].code, 'checksum');
  assert.notEqual(p.fields.checkDigitExpected, p.fields.checkDigit);
});

test('one wrong digit in the birth date is caught as a real-date error', () => {
  const p = IDParse.parse('29013011234564', { today: new Date('2026-12-23T00:00:00Z') });
  assert.equal(p.ok, false);
  assert.ok(p.errors.some((e) => e.code === 'date'));
});

test('one wrong digit in the governorate is caught against the table', () => {
  const p = IDParse.parse('29001019234564', { today: new Date('2026-12-23T00:00:00Z') });
  assert.equal(p.ok, false);
  assert.ok(p.errors.some((e) => e.code === 'governorate'));
});

test('a 13-digit number is rejected on length alone', () => {
  const p = IDParse.parse(SYNTH, { today: new Date('2026-12-23T00:00:00Z') });
  assert.equal(p.ok, false);
  assert.ok(p.errors.some((e) => e.code === 'length'));
});
