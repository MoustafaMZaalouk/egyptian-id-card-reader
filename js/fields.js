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
    if (DATE_FIELDS[key] && (value.length < 6 || !DATE_LIKE.test(value))) return 'check';
    if (ARABIC_FIELDS[key] && LATIN.test(value)) return 'check';
    if ((key === 'name' || key === 'spouse') && ANY_DIGIT.test(value)) return 'check';
    if (key === 'number' && !numberOk) return 'check';
    return 'read';
  }

  var DATE_FIELDS = { issueDate: 1, expiry: 1 };
  var DATE_LIKE = /[0-9٠-٩]{1,4}\s*[\/.\-]\s*[0-9٠-٩]{1,2}\s*[\/.\-]\s*[0-9٠-٩]{1,4}/;

  /*
   * extract(items, keys, numberOk) -> { key: { value, status } }
   *
   * `items` is a list of recognised lines, either plain strings or objects with
   * { text, x, y }. When geometry is available the lines are ordered by their
   * vertical position first: Tesseract often emits a whole column of labels and
   * then a whole column of values, so reading order alone pairs the wrong ones.
   *
   * `numberOk` says whether the number field's value passed structural validation.
   */
  function extract(items, keys, numberOk) {
    var lines = (items || []).map(function (item) {
      if (typeof item === 'string') return { text: item, x: null, y: null };
      return { text: String(item.text || ''), x: item.x, y: item.y };
    });

    var geometric = lines.some(function (l) { return l.y !== null && l.y !== undefined; });
    if (geometric) {
      lines = lines.slice().sort(function (a, b) {
        var ay = a.y === null || a.y === undefined ? 0 : a.y;
        var by = b.y === null || b.y === undefined ? 0 : b.y;
        if (Math.abs(ay - by) > 8) return ay - by;
        var ax = a.x === null || a.x === undefined ? 0 : a.x;
        var bx = b.x === null || b.x === undefined ? 0 : b.x;
        return bx - ax; // right-to-left: the label sits to the right
      });
    }

    function usable(candidate) {
      if (!candidate) return false;
      var candidateValue = clean(candidate.text);
      if (candidateValue.length < 3) return false;
      if (findLabel(candidateValue)) return false; // a value that is itself a label is not a value
      return true;
    }

    function dy(a, b) {
      if (a.y === null || a.y === undefined || b.y === null || b.y === undefined) return null;
      return Math.abs(a.y - b.y);
    }

    var out = {};
    var seen = {};

    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i].text;
      if (!raw.trim()) continue;
      var hit = findLabel(raw);
      if (!hit) continue;
      var key = hit.def.key;
      if (keys.indexOf(key) === -1 || out[key]) continue;

      var before = clean(raw.slice(0, hit.start));
      var after = clean(raw.slice(hit.end));
      var value = before.length >= after.length ? before : after;
      if (value.length < 3 || findLabel(value)) value = before.length >= after.length ? after : before;
      if (value.length < 3 || findLabel(value)) value = '';

      if (!value) {
        var prev = lines[i - 1];
        var next = lines[i + 1];
        var prevOk = usable(prev);
        var nextOk = usable(next);
        if (prevOk && nextOk) {
          var dp = dy(lines[i], prev);
          var dn = dy(lines[i], next);
          value = (dp !== null && dn !== null) ? (dp <= dn ? clean(prev.text) : clean(next.text)) : clean(next.text);
        } else if (nextOk) {
          value = clean(next.text);
        } else if (prevOk) {
          value = clean(prev.text);
        }
      }

      if (!value || value.length < 3) continue;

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
