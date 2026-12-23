/*
 * Field extraction: turns recognised lines into labelled field candidates for one
 * side of the card, with the same review rule the Android build uses.
 *
 * A card line can come out of OCR either as "الاسم : فاطمة أحمد علي" (label first)
 * or as "فاطمة أحمد علي الاسم:" (value first, which a right-to-left layout usually
 * produces). Both sides of the matched label are considered and the longer
 * plausible one wins. A value shorter than three characters is not accepted, and a
 * field whose text looks wrong is flagged CHECK rather than presented as read.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.IDFields = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FRONT_KEYS = ['number', 'name', 'address', 'birthPlace', 'gender', 'religion', 'marital', 'job'];
  var BACK_KEYS = ['number', 'job', 'employer', 'marital', 'religion', 'spouse', 'issue', 'issueDate', 'expiry'];

  var LABELS = [
    { key: 'number', labels: ['الرقم القومي', 'national id'] },
    { key: 'name', labels: ['الاسم', 'name'] },
    { key: 'address', labels: ['العنوان', 'address'] },
    { key: 'birthPlace', labels: ['محل الميلاد', 'place of birth'] },
    { key: 'job', labels: ['المهنة', 'الوظيفة', 'occupation', 'profession'] },
    { key: 'employer', labels: ['جهة العمل', 'اسم جهة العمل', 'employer'] },
    { key: 'marital', labels: ['الحالة الاجتماعية', 'marital status', 'marital'] },
    { key: 'religion', labels: ['الديانة', 'religion'] },
    { key: 'spouse', labels: ['اسم الزوجة', 'اسم الزوج', 'الزوجة', 'الزوج', 'spouse'] },
    { key: 'issue', labels: ['جهة الإصدار', 'مكتب الإصدار', 'issuing office'] },
    { key: 'issueDate', labels: ['تاريخ الإصدار', 'issue date'] },
    { key: 'expiry', labels: ['تاريخ الانتهاء', 'الانتهاء', 'expiry'] }
  ];

  var SEP = '[\\s:.\\-\\u0640\\u200e\\u200f]*';

  function escapeRe(c) {
    return /[.\\+*?^$()\[\]{}|]/.test(c) ? '\\' + c : c;
  }

  function classFor(c) {
    if (c === 'ا') return '[اأإآ]';
    if (c === 'ي') return '[يى]';
    if (c === 'ه') return '[هة]';
    if (c === 'و') return '[وؤ]';
    return escapeRe(c);
  }

  function patternFor(label) {
    var out = '';
    for (var i = 0; i < label.length; i++) {
      var c = label.charAt(i);
      if (c === ' ') continue;
      out += classFor(c) + SEP;
    }
    return new RegExp(out, 'i');
  }

  var PATTERNS = LABELS.map(function (def) {
    return { def: def, regexes: def.labels.map(patternFor) };
  });

  function findLabel(line) {
    for (var i = 0; i < PATTERNS.length; i++) {
      var entry = PATTERNS[i];
      for (var j = 0; j < entry.regexes.length; j++) {
        var m = entry.regexes[j].exec(line);
        if (m && m[0].replace(/\s/g, '').length >= 3) {
          return { def: entry.def, start: m.index, end: m.index + m[0].length };
        }
      }
    }
    return null;
  }

  function clean(value) {
    return String(value || '')
      .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
      .replace(/^[\s:.\-–—]+/, '')
      .replace(/[\s:.\-–—]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  var LATIN = /[A-Za-z]/;
  var ANY_DIGIT = /[0-9٠-٩]/;
  var ARABIC_FIELDS = { name: 1, address: 1, birthPlace: 1, job: 1, employer: 1, spouse: 1 };

  /* Content-based review flag: the same test as the Android build. This is a
     heuristic, not a model probability. */
  function statusFor(key, value, duplicate, numberOk) {
    if (duplicate) return 'check';
    if (value.length < 3) return 'check';
    if (ARABIC_FIELDS[key] && LATIN.test(value)) return 'check';
    if ((key === 'name' || key === 'spouse') && ANY_DIGIT.test(value)) return 'check';
    if (key === 'number' && !numberOk) return 'check';
    return 'read';
  }

  /*
   * extract(lines, keys, numberOk) -> { key: { value, status } }
   * `numberOk` says whether the number field's value passed structural validation.
   */
  function extract(lines, keys, numberOk) {
    var out = {};
    var seen = {};

    for (var i = 0; i < lines.length; i++) {
      var raw = String(lines[i] || '');
      if (!raw.trim()) continue;
      var hit = findLabel(raw);
      if (!hit) continue;
      var key = hit.def.key;
      if (keys.indexOf(key) === -1 || out[key]) continue;

      var before = clean(raw.slice(0, hit.start));
      var after = clean(raw.slice(hit.end));
      var value = before.length >= after.length ? before : after;
      if (value.length < 3) value = before.length >= after.length ? after : before;

      if (value.length < 3 && i + 1 < lines.length) {
        var next = String(lines[i + 1] || '');
        if (next.trim() && !findLabel(next)) value = clean(next);
      }
      if (value.length < 3) continue;

      var values = seen[key] || (seen[key] = {});
      var duplicate = Object.keys(values).length > 0 && !values[value];
      values[value] = true;

      out[key] = {
        value: value,
        status: statusFor(key, value, duplicate, key === 'number' ? !!numberOk : true)
      };
    }
    return out;
  }

  return {
    FRONT_KEYS: FRONT_KEYS,
    BACK_KEYS: BACK_KEYS,
    extract: extract,
    statusFor: statusFor
  };
});
