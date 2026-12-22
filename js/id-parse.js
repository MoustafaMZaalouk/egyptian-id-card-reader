/*
 * Egyptian national ID (الرقم القومي) parser.
 * Pure, offline, no dependencies. Works in the browser and in Node.
 *
 * Layout of the 14 digits:
 *   C YY MM DD GG SSSS K
 *   1  2  3  4  5  6  7
 *
 *   C     century of birth: 2 = 1900-1999, 3 = 2000-2099
 *   YYMMDD date of birth
 *   GG    governorate code (see GOVERNORATES)
 *   SSSS  serial; the last of these four digits (digit 13) is odd for male, even for female
 *   K     check digit
 *
 * The check digit has NO officially published algorithm. The scheme below is the
 * widely used community reverse-engineering (weights 2,7,6,5,4,3,2,7,6,5,4,3,2,
 * check = 11 - sum mod 11, with 10 and 11 mapped to 0). It is shown to the user as
 * a hint and never used to reject a number, because it is known to disagree with
 * real cards (see README, "The check digit").
 *
 * Governorate table cross-checked against the MIT-licensed project
 * github.com/baselprof2020/egyptian-national-id (src/egyptian_national_id/core.py).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.IDParse = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var GOVERNORATES = {
    '01': { en: 'Cairo', ar: 'القاهرة' },
    '02': { en: 'Alexandria', ar: 'الإسكندرية' },
    '03': { en: 'Port Said', ar: 'بورسعيد' },
    '04': { en: 'Suez', ar: 'السويس' },
    '11': { en: 'Damietta', ar: 'دمياط' },
    '12': { en: 'Dakahlia', ar: 'الدقهلية' },
    '13': { en: 'Sharqia', ar: 'الشرقية' },
    '14': { en: 'Qalyubia', ar: 'القليوبية' },
    '15': { en: 'Kafr El Sheikh', ar: 'كفر الشيخ' },
    '16': { en: 'Gharbia', ar: 'الغربية' },
    '17': { en: 'Monufia', ar: 'المنوفية' },
    '18': { en: 'Beheira', ar: 'البحيرة' },
    '19': { en: 'Ismailia', ar: 'الإسماعيلية' },
    '21': { en: 'Giza', ar: 'الجيزة' },
    '22': { en: 'Beni Suef', ar: 'بني سويف' },
    '23': { en: 'Faiyum', ar: 'الفيوم' },
    '24': { en: 'Minya', ar: 'المنيا' },
    '25': { en: 'Asyut', ar: 'أسيوط' },
    '26': { en: 'Sohag', ar: 'سوهاج' },
    '27': { en: 'Qena', ar: 'قنا' },
    '28': { en: 'Aswan', ar: 'أسوان' },
    '29': { en: 'Luxor', ar: 'الأقصر' },
    '31': { en: 'Red Sea', ar: 'البحر الأحمر' },
    '32': { en: 'New Valley', ar: 'الوادي الجديد' },
    '33': { en: 'Matrouh', ar: 'مطروح' },
    '34': { en: 'North Sinai', ar: 'شمال سيناء' },
    '35': { en: 'South Sinai', ar: 'جنوب سيناء' },
    '88': { en: 'Born abroad', ar: 'مولود بالخارج' }
  };

  var CHECK_WEIGHTS = [2, 7, 6, 5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  var FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

  /* Keep only digits, converting Arabic-Indic and Eastern Arabic digits to ASCII.
     Drops spaces, dashes, bidi marks and anything else. */
  function normalize(input) {
    if (input === null || input === undefined) return '';
    var s = String(input);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      var code = ch.charCodeAt(0);
      if (code >= 48 && code <= 57) {
        out += ch;
      } else if (code >= 0x0660 && code <= 0x0669) {
        out += String(code - 0x0660);
      } else if (code >= 0x06f0 && code <= 0x06f9) {
        out += String(code - 0x06f0);
      }
    }
    return out;
  }

  function computeCheckDigit(first13) {
    var d = normalize(first13);
    if (d.length !== 13) return null;
    var sum = 0;
    for (var i = 0; i < 13; i++) sum += Number(d.charAt(i)) * CHECK_WEIGHTS[i];
    var v = 11 - (sum % 11);
    if (v === 10 || v === 11) v = 0;
    return v;
  }

  function daysInMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function ageOn(birth, today) {
    var years = today.getUTCFullYear() - birth.getUTCFullYear();
    var m = today.getUTCMonth() - birth.getUTCMonth();
    if (m < 0 || (m === 0 && today.getUTCDate() < birth.getUTCDate())) years--;
    return years;
  }

  function msg(ar, en) {
    return { ar: ar, en: en };
  }

  /*
   * parse(input, {today: Date}) -> {
   *   input, digits, ok, errors[], warnings[], fields
   * }
   * ok means "structurally valid": 14 digits, known century, a real birth date
   * that is not in the future, and an assigned governorate code.
   * A check-digit mismatch is a warning, never an error.
   */
  function parse(input, options) {
    options = options || {};
    var today = options.today instanceof Date ? options.today : new Date();
    var raw = input === null || input === undefined ? '' : String(input);
    var digits = normalize(raw);
    var errors = [];
    var warnings = [];
    var result = {
      input: raw,
      digits: digits,
      ok: false,
      errors: errors,
      warnings: warnings,
      fields: null
    };

    if (digits.length !== 14) {
      errors.push({
        code: 'length',
        text: msg(
          'الرقم القومي لازم يكون ١٤ رقم بالظبط، اللي اتقرا ' + digits.length + '.',
          'A national ID is exactly 14 digits; got ' + digits.length + '.'
        )
      });
      return result;
    }

    var centuryDigit = digits.charAt(0);
    var centuryBase = centuryDigit === '2' ? 1900 : centuryDigit === '3' ? 2000 : null;
    if (centuryBase === null) {
      errors.push({
        code: 'century',
        text: msg(
          'أول رقم لازم يكون ٢ (مواليد ١٩٠٠–١٩٩٩) أو ٣ (مواليد ٢٠٠٠–٢٠٩٩).',
          'The first digit must be 2 (born 1900-1999) or 3 (born 2000-2099).'
        )
      });
    }

    var yy = Number(digits.substr(1, 2));
    var mm = Number(digits.substr(3, 2));
    var dd = Number(digits.substr(5, 2));
    var year = centuryBase === null ? null : centuryBase + yy;
    var birth = null;

    if (centuryBase !== null) {
      var realDate = mm >= 1 && mm <= 12 && dd >= 1 && dd <= daysInMonth(year, mm);
      if (!realDate) {
        errors.push({
          code: 'date',
          text: msg(
            'تاريخ الميلاد اللي جوه الرقم مش تاريخ حقيقي (' + pad2(dd) + '/' + pad2(mm) + '/' + year + ').',
            'The birth date inside the number is not a real date (' + pad2(dd) + '/' + pad2(mm) + '/' + year + ').'
          )
        });
      } else {
        birth = new Date(Date.UTC(year, mm - 1, dd));
        if (birth.getTime() > today.getTime()) {
          birth = null;
          errors.push({
            code: 'future',
            text: msg(
              'تاريخ الميلاد طالع في المستقبل.',
              'The birth date is in the future.'
            )
          });
        }
      }
    }

    var govCode = digits.substr(7, 2);
    var gov = GOVERNORATES[govCode] || null;
    if (!gov) {
      errors.push({
        code: 'governorate',
        text: msg(
          'كود المحافظة ' + govCode + ' مش موجود في جدول أكواد المحافظات.',
          'Governorate code ' + govCode + ' is not in the governorate table.'
        )
      });
    }

    var serial = digits.substr(9, 4);
    var gender = Number(serial.charAt(3)) % 2 === 1 ? 'male' : 'female';
    var expectedCheck = computeCheckDigit(digits.substr(0, 13));
    var checkDigit = Number(digits.charAt(13));
    var checksumMatch = expectedCheck === checkDigit;

    if (!checksumMatch) {
      warnings.push({
        code: 'checksum',
        text: msg(
          'خانة التحقق الأخيرة: الطريقة الشائعة (غير رسمية) بتطلع ' + expectedCheck +
            ' بدل ' + checkDigit + '. ده مش دليل إن الرقم غلط، بس راجع الأرقام تاني.',
          'Check digit: the common (unofficial) scheme gives ' + expectedCheck +
            ' instead of ' + checkDigit + '. That does not prove the number is wrong, but check the digits.'
        )
      });
    }

    result.ok = errors.length === 0;
    result.fields = {
      century: centuryDigit,
      birthDate: birth ? birth.toISOString().slice(0, 10) : null,
      birthDateParts: { year: year, month: mm, day: dd },
      age: birth ? ageOn(birth, today) : null,
      gender: gender,
      governorate: gov ? { code: govCode, ar: gov.ar, en: gov.en } : { code: govCode, ar: null, en: null },
      serial: serial,
      checkDigit: checkDigit,
      checkDigitExpected: expectedCheck,
      checksumMatch: checksumMatch,
      checksumOfficial: false
    };
    return result;
  }

  function isValid(input, options) {
    return parse(input, options).ok;
  }

  /* Find 14-digit candidates inside a blob of OCR text.
     Digit runs may be split by spaces, so those are stitched first. */
  function findCandidates(text) {
    var normalized = normalize(text);
    var seen = {};
    var out = [];
    for (var i = 0; i + 14 <= normalized.length; i++) {
      var slice = normalized.substr(i, 14);
      if (seen[slice]) continue;
      seen[slice] = true;
      var parsed = parse(slice);
      out.push({ number: slice, ok: parsed.ok, index: i });
      if (out.length >= 40) break;
    }
    out.sort(function (a, b) {
      if (a.ok !== b.ok) return a.ok ? -1 : 1;
      return a.index - b.index;
    });
    return out;
  }

  return {
    GOVERNORATES: GOVERNORATES,
    CHECK_WEIGHTS: CHECK_WEIGHTS,
    normalize: normalize,
    computeCheckDigit: computeCheckDigit,
    parse: parse,
    isValid: isValid,
    findCandidates: findCandidates
  };
});
