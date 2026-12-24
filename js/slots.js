/*
 * Slot extraction: reads the card by where things sit, not by labels.
 *
 * Real Egyptian ID cards carry no printed field labels, so a label-matching
 * extractor finds nothing on a real card. This module works the way a person
 * does: it knows the layout, so it takes the words that fall inside a field's
 * region, and it recognises the handful of fields whose value is one of a few
 * fixed words (religion, marital status, gender) by the word itself.
 *
 * Slot rectangles are fractions of the rectified card frame, so they hold at
 * any output size. They are approximate on purpose: anything the geometry gets
 * wrong still passes through the review flag in fields.js and the UI shows it
 * in yellow.
 *
 * Everything returned here is a suggestion. Nothing is authoritative.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.IDSlots = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Front (photo on the left): number band across the top, name under it,
     address lines below the name. */
  var FRONT_SLOTS = [
    { key: 'number', x0: 0.30, y0: 0.03, x1: 1.0, y1: 0.22 },
    { key: 'name', x0: 0.28, y0: 0.20, x1: 1.0, y1: 0.40 },
    { key: 'address', x0: 0.28, y0: 0.38, x1: 1.0, y1: 0.66 }
  ];

  /* Back: identity band on top, then occupation / employer lines, then the
     validity phrase. The bottom quarter is the 2D barcode and is skipped. */
  var BACK_SLOTS = [
    { key: 'number', x0: 0.15, y0: 0.02, x1: 1.0, y1: 0.20 },
    { key: 'job', x0: 0.15, y0: 0.18, x1: 1.0, y1: 0.42 },
    { key: 'employer', x0: 0.15, y0: 0.40, x1: 1.0, y1: 0.58 },
    { key: 'expiry', x0: 0.05, y0: 0.56, x1: 1.0, y1: 0.82 }
  ];

  /* Fields whose value is one of a few fixed words. Matching the word is far
     more reliable than matching a label that is not printed. */
  var WORD_FIELDS = {
    religion: ['مسلم', 'مسلمة', 'مسيحي', 'مسيحية'],
    marital: ['أعزب', 'اعزب', 'عزباء', 'متزوج', 'متزوجة', 'مطلق', 'مطلقة', 'أرمل', 'ارمل', 'أرملة'],
    gender: ['ذكر', 'أنثى', 'انثى']
  };

  var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

  function normalizeDigits(s) {
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      var idx = AR_DIGITS.indexOf(c);
      out += idx >= 0 ? String(idx) : c;
    }
    return out;
  }

  function normalizeArabic(s) {
    return String(s || '')
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function clean(s) {
    return String(s || '')
      .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
      .replace(/^[\s:.\-–—]+/, '')
      .replace(/[\s:.\-–—]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function slotsFor(side) {
    return side === 'back' ? BACK_SLOTS : FRONT_SLOTS;
  }

  /* items: [{ text, x, y, w, h }] in pixel space of the rectified card.
     frame:  { w, h } of that same image. */
  function normalizeItems(items, frame) {
    var fw = frame && frame.w ? frame.w : 1;
    var fh = frame && frame.h ? frame.h : 1;
    return (items || []).map(function (item) {
      var x = Number(item.x) || 0;
      var y = Number(item.y) || 0;
      var w = Number(item.w) || 0;
      var h = Number(item.h) || 0;
      return {
        text: String(item.text || ''),
        cx: (x + w / 2) / fw,
        cy: (y + h / 2) / fh,
        x0: x / fw
      };
    }).filter(function (it) { return it.text.trim().length > 0; });
  }

  /* Words inside one slot, joined right-to-left as the card prints them. */
  function joinSlot(items) {
    if (!items.length) return '';
    var sorted = items.slice().sort(function (a, b) {
      if (Math.abs(a.cy - b.cy) > 0.035) return a.cy - b.cy;
      return b.x0 - a.x0;
    });
    return clean(sorted.map(function (i) { return i.text; }).join(' '));
  }

  /* Group items into printed rows by their vertical centre. A card's rows are
     well separated, so a tolerance of 3% of the card height is safe. */
  function toRows(items) {
    var sorted = items.slice().sort(function (a, b) { return a.cy - b.cy; });
    var rows = [];
    sorted.forEach(function (item) {
      var row = rows[rows.length - 1];
      if (row && Math.abs(item.cy - row.cy) <= 0.028) {
        row.items.push(item);
        row.cy = (row.cy * (row.items.length - 1) + item.cy) / row.items.length;
      } else {
        rows.push({ cy: item.cy, items: [item] });
      }
    });
    rows.forEach(function (row) { row.text = joinSlot(row.items); });
    return rows;
  }

  function findWordField(items, key) {
    var words = WORD_FIELDS[key];
    for (var i = 0; i < items.length; i++) {
      var norm = normalizeArabic(items[i].text);
      for (var j = 0; j < words.length; j++) {
        if (norm === normalizeArabic(words[j]) || norm.indexOf(normalizeArabic(words[j])) === 0) {
          return items[i].text;
        }
      }
    }
    return '';
  }

  function findNumber(items) {
    for (var i = 0; i < items.length; i++) {
      var digits = normalizeDigits(items[i].text).replace(/[^0-9]/g, '');
      if (digits.length === 14) return digits;
    }
    return '';
  }

  var DATE_LIKE = /[0-9]{1,4}\s*[\/.\-]\s*[0-9]{1,2}\s*[\/.\-]\s*[0-9]{1,4}/;

  function findDate(items) {
    for (var i = 0; i < items.length; i++) {
      var norm = normalizeDigits(items[i].text);
      if (DATE_LIKE.test(norm)) {
        var m = norm.match(DATE_LIKE);
        return m ? m[0] : '';
      }
    }
    return '';
  }

  /* The back prints one value per row, in a fixed order, with no labels. Read it
     row by row instead of by fixed rectangles: the rectangles were tall enough to
     swallow three rows at once, which is how a job came out as
     "job + employer + marital". Rows are taken top to bottom; a row that is a
     known word or a date fills its own field, and the remaining rows fill the
     remaining text fields in the order the card prints them. */
  var BACK_TEXT_ORDER = ['job', 'employer', 'spouse', 'issue'];

  var BACK_LABELS = {
    job: 'المهنة', employer: 'جهة العمل', marital: 'الحالة الاجتماعية',
    religion: 'الديانة', spouse: 'اسم الزوجة', issue: 'جهة الإصدار',
    issueDate: 'تاريخ الإصدار', expiry: 'تاريخ الانتهاء'
  };

  function extractBack(norm) {
    var out = {};
    var rows = toRows(norm);
    var dates = [];
    var texts = [];

    rows.forEach(function (row) {
      var num = findNumber([{ text: row.text }]);
      if (num) {
        if (!out.number) out.number = { value: num, source: 'pattern' };
        return;
      }
      // Fixed-vocabulary fields are matched word by word: one printed row can
      // carry two of them ("ذكر مسلم أعزب"), and a row-level match would take
      // the first and lose the rest.
      var leftover = [];
      row.items.forEach(function (item) {
        var word = findWordField([item], 'religion');
        if (word && !out.religion) { out.religion = { value: clean(word), source: 'word' }; return; }
        word = findWordField([item], 'marital');
        if (word && !out.marital) { out.marital = { value: clean(word), source: 'word' }; return; }
        word = findWordField([item], 'gender');
        if (word && !out.gender) { out.gender = { value: clean(word), source: 'word' }; return; }
        leftover.push(item);
      });
      var text = joinSlot(leftover);
      if (!text) return;
      var date = findDate([{ text: text }]);
      if (date) { dates.push(date); return; }
      if (text.length >= 3) texts.push(text);
    });

    // The last date on the back is the expiry; the one before it, when there is
    // one, is the issue date.
    if (dates.length === 1) out.expiry = { value: dates[0], source: 'row' };
    if (dates.length >= 2) {
      out.issueDate = { value: dates[dates.length - 2], source: 'row' };
      out.expiry = { value: dates[dates.length - 1], source: 'row' };
    }

    BACK_TEXT_ORDER.forEach(function (key, i) {
      if (texts[i] && !out[key]) out[key] = { value: texts[i], source: 'row' };
    });

    // A row that is only a label ("المهنة :") is not a value.
    Object.keys(out).forEach(function (key) {
      var v = normalizeArabic(out[key].value);
      for (var labelKey in BACK_LABELS) {
        if (normalizeArabic(BACK_LABELS[labelKey]) === v) delete out[key];
      }
    });
    return out;
  }

  /* An address is two or three tightly spaced lines. Anything further down is a
     different field that happens to fall inside the same rectangle - the job line
     sat inside the address slot and came out glued to the address. Lines are
     grouped by spacing, and only the first group is the address. */
  function addressRows(rows) {
    if (rows.length <= 1) return rows;
    var gaps = [];
    for (var i = 1; i < rows.length; i++) gaps.push(rows[i].cy - rows[i - 1].cy);
    gaps.sort(function (a, b) { return a - b; });
    // The tightest line spacing is the address's own; a gap noticeably larger
    // than that belongs to the next field down.
    var tight = gaps[0];
    var out = [rows[0]];
    for (var j = 1; j < rows.length; j++) {
      var gap = rows[j].cy - rows[j - 1].cy;
      if (gap > tight * 1.8) break;
      out.push(rows[j]);
    }
    return out;
  }

  /* extract(items, side, frame) -> { key: { value, source } }
     source is 'slot' (positional), 'row' (one printed row), 'word' (fixed
     vocabulary) or 'pattern'. */
  function extract(items, side, frame) {
    var norm = normalizeItems(items, frame);
    if (!norm.length) return {};
    if (side === 'back') return extractBack(norm);

    var out = {};
    var slots = slotsFor(side);

    slots.forEach(function (slot) {
      var inside = norm.filter(function (it) {
        return it.cx >= slot.x0 && it.cx <= slot.x1 && it.cy >= slot.y0 && it.cy <= slot.y1;
      });
      if (!inside.length) return;

      if (slot.key === 'number') {
        var num = findNumber(inside) || findNumber(norm);
        if (num) out.number = { value: num, source: 'pattern' };
        return;
      }

      // A slot that holds several printed rows takes the top one: the first row
      // under a region's top edge is the value printed for it.
      var rows = toRows(inside);
      var chosen = slot.key === 'address' ? addressRows(rows) : rows.slice(0, 1);
      var text = joinSlot(chosen.reduce(function (acc, r) { return acc.concat(r.items); }, []));
      if (text.length >= 3) out[slot.key] = { value: text, source: 'slot' };
    });

    Object.keys(WORD_FIELDS).forEach(function (key) {
      var word = findWordField(norm, key);
      if (word) out[key] = { value: clean(word), source: 'word' };
    });

    return out;
  }

  return {
    FRONT_SLOTS: FRONT_SLOTS,
    BACK_SLOTS: BACK_SLOTS,
    WORD_FIELDS: WORD_FIELDS,
    extract: extract,
    toRows: toRows,
    normalizeDigits: normalizeDigits,
    normalizeArabic: normalizeArabic
  };
});
