/*
 * One recognised side in, one set of fields out.
 *
 * This is the step the page and the measurement harness share, so the numbers
 * in the README come from the same code the app runs:
 *
 *   - the positional reader (js/slots.js) gets word boxes, because that is what
 *     it was written for: a slot is a region, and a field is the words inside
 *     it. It used to be handed whole OCR lines, which meant a fixed-word field
 *     like religion only matched when the value happened to sit alone on a line.
 *   - the label reader (js/fields.js) gets lines, because a label and its value
 *     can share a line or be split across two.
 *   - positional hits win over label hits, and the number's state comes from
 *     real structural validation rather than a guess.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.IDPipeline = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function mod(name) {
    var g = typeof window !== 'undefined' ? window : globalThis;
    return g[name];
  }

  /* tesseract.js hands back a tree (blocks -> paragraphs -> lines -> words).
     Flatten it to the word boxes the slot reader wants. */
  function words(data) {
    var out = [];
    var blocks = (data && data.blocks) || [];
    blocks.forEach(function (b) {
      (b.paragraphs || []).forEach(function (p) {
        (p.lines || []).forEach(function (l) {
          (l.words || []).forEach(function (w) {
            if (!w.text || !w.text.trim() || !w.bbox) return;
            out.push({
              text: w.text,
              x: w.bbox.x0,
              y: w.bbox.y0,
              w: w.bbox.x1 - w.bbox.x0,
              h: w.bbox.y1 - w.bbox.y0
            });
          });
        });
      });
    });
    return out;
  }

  function lines(data) {
    return ((data && data.lines) || []).map(function (l) {
      var b = l.bbox || {};
      return { text: l.text, x: b.x0, y: (b.y0 + b.y1) / 2 };
    });
  }

  /* merge(side, data, frame) -> { key: { value, status, source } } */
  function merge(side, data, frame) {
    var IDSlots = mod('IDSlots');
    var IDFields = mod('IDFields');
    var IDParse = mod('IDParse');
    var keys = side === 'front' ? IDFields.FRONT_KEYS : IDFields.BACK_KEYS;

    var fields = IDFields.extract(lines(data), keys, true);
    var slotHits = (IDSlots && frame && frame.w)
      ? IDSlots.extract(words(data), side, frame)
      : {};
    Object.keys(slotHits).forEach(function (key) {
      fields[key] = {
        value: slotHits[key].value,
        status: IDFields.statusFor(key, slotHits[key].value, false, true),
        source: slotHits[key].source
      };
    });

    if (fields.number) {
      var parsed = IDParse.parse(fields.number.value);
      fields.number.status = (parsed.ok && parsed.warnings.length === 0) ? 'read' : 'check';
    }
    return fields;
  }

  return { merge: merge, words: words, lines: lines };
});
