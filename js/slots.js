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

  /* extract(items, side, frame) -> { key: { value, source } }
     source is 'slot' (positional), 'word' (fixed vocabulary) or 'pattern'. */
  function extract(items, side, frame) {
    var norm = normalizeItems(items, frame);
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

      if (slot.key === 'expiry') {
        var date = findDate(inside);
        if (date) out.expiry = { value: date, source: 'pattern' };
        return;
      }

      var text = joinSlot(inside);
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
    normalizeDigits: normalizeDigits,
    normalizeArabic: normalizeArabic
  };
});
