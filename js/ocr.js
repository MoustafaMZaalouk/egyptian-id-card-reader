/*
 * OCR layer: tesseract.js (Arabic + digits), loaded lazily from a CDN, running
 * entirely in the browser. Plus the field heuristics that turn recognised text
 * into labelled candidates.
 *
 * Nothing here is authoritative: every value it produces is a suggestion the
 * user has to confirm, and confidence is reported so the UI can flag it.
 */
(function (root) {
  'use strict';

  var TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  var LANG_PATH = 'https://tessdata.projectnaptha.com/4.0.0';

  var workerPromise = null;
  var progressCb = null;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (window.Tesseract) return resolve();
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('could not load ' + src)); };
      document.head.appendChild(s);
    });
  }

  function getWorker(onProgress) {
    if (onProgress) progressCb = onProgress;
    if (!workerPromise) {
      workerPromise = loadScript(TESSERACT_CDN).then(function () {
        return window.Tesseract.createWorker('ara', 1, {
          langPath: LANG_PATH,
          logger: function (m) { if (progressCb) progressCb(m); }
        });
      });
      workerPromise.catch(function () { workerPromise = null; });
    }
    return workerPromise;
  }

  function setPsm(worker, value) {
    var PSM = (window.Tesseract && window.Tesseract.PSM) || {};
    var mapped = value === 6 ? (PSM.SINGLE_BLOCK || '6') : (PSM.AUTO || '3');
    return worker.setParameters({ tessedit_pageseg_mode: mapped });
  }

  /* Recognize a canvas. digitsOnly runs a single-block pass restricted to
     digits, which is what recovers the 14-digit number when the Arabic pass
     drops it. */
  function recognize(canvas, opts) {
    opts = opts || {};
    return getWorker(opts.onProgress).then(function (worker) {
      return setPsm(worker, opts.digitsOnly ? 6 : 3).then(function () {
        return worker.setParameters({
          tessedit_char_whitelist: opts.digitsOnly ? '0123456789٠١٢٣٤٥٦٧٨٩' : ''
        });
      }).then(function () {
        return worker.recognize(canvas);
      }).then(function (ret) {
        return ret.data;
      });
    });
  }

  function terminate() {
    if (!workerPromise) return Promise.resolve();
    var p = workerPromise;
    workerPromise = null;
    return p.then(function (w) { return w.terminate(); }).catch(function () {});
  }

  /* ---------- text cleanup ---------- */

  var AR_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

  function normalizeArabic(s) {
    return String(s || '')
      .replace(AR_DIACRITICS, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[«»"'`،.,:;()\[\]{}|\\/ـ_*#]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  var LABELS = [
    { key: 'name', ar: ['الاسم'], en: ['name'], multiline: false },
    { key: 'address', ar: ['العنوان'], en: ['address'], multiline: true },
    { key: 'birthPlace', ar: ['محل الميلاد'], en: ['place of birth'], multiline: false },
    { key: 'job', ar: ['المهنة', 'الوظيفة'], en: ['occupation', 'profession'], multiline: false },
    { key: 'marital', ar: ['الحالة الاجتماعية'], en: ['marital'], multiline: false },
    { key: 'religion', ar: ['الديانة'], en: ['religion'], multiline: false },
    { key: 'issue', ar: ['جهة الإصدار'], en: ['issuing'], multiline: false },
    { key: 'expiry', ar: ['تاريخ الانتهاء'], en: ['expiry', 'expires'], multiline: false }
  ];

  var SEP = '[\\s:.\\-\\u0640\\u200e\\u200f]*';

  function escapeRe(c) {
    return c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /* A label match that tolerates separators between letters and the common
     letter variants (أ/إ/آ for ا, ى for ي, ة for ه), so the index it reports is
     a real index in the raw line. Matching on a normalised copy instead would
     shift every index and slice the value in the wrong place. */
  function labelPattern(label) {
    var out = '';
    for (var i = 0; i < label.length; i++) {
      var c = label.charAt(i);
      if (c === ' ') continue;
      var cls;
      if (c === 'ا') cls = '[اأإآ]';
      else if (c === 'ي') cls = '[يى]';
      else if (c === 'ه') cls = '[هة]';
      else if (c === 'و') cls = '[وؤ]';
      else cls = escapeRe(c);
      out += cls + SEP;
    }
    return new RegExp(out, 'i');
  }

  var PATTERNS = LABELS.map(function (label) {
    return {
      label: label,
      regexes: label.ar.concat(label.en).map(labelPattern)
    };
  });

  function findLabel(rawLine) {
    for (var i = 0; i < PATTERNS.length; i++) {
      var entry = PATTERNS[i];
      for (var j = 0; j < entry.regexes.length; j++) {
        var m = entry.regexes[j].exec(rawLine);
        if (m && m[0].replace(/\s/g, '').length >= 3) {
          return { label: entry.label, start: m.index, end: m.index + m[0].length };
        }
      }
    }
    return null;
  }

  function cleanValue(s) {
    return String(s || '')
      .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
      .replace(/^[\s:.\-–—]+/, '')
      .replace(/[\s:.\-–—]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  /* Pull labelled fields out of the recognised lines.

     A card line can come out of OCR either as "الاسم : فاطمة أحمد علي" (label
     first) or as "فاطمة أحمد علي الاسم:" (value first, which is what a
     right-to-left layout usually produces). Both sides of the matched label are
     considered and the longer plausible one wins; a value shorter than two
     characters is rejected rather than guessed.

     Returns { fields: {key: {value, confidence}}, number: {value, confidence}|null } */
  function extractFields(data) {
    var lines = (data && data.lines && data.lines.length)
      ? data.lines
      : String((data && data.text) || '').split('\n').map(function (t) {
          return { text: t, confidence: 0 };
        });

    var fields = {};
    var usedNext = {};

    for (var i = 0; i < lines.length; i++) {
      var rawLine = String(lines[i].text || '');
      if (!rawLine.trim()) continue;
      var hit = findLabel(rawLine);
      if (!hit || fields[hit.label.key]) continue;

      var conf = Number(lines[i].confidence) || 0;
      var before = cleanValue(rawLine.slice(0, hit.start));
      var after = cleanValue(rawLine.slice(hit.end));
      var value = before.length >= after.length ? before : after;
      if (value.length < 2) value = before.length >= after.length ? after : before;

      if ((!value || value.length < 2) && lines[i + 1] && !usedNext[i + 1]) {
        var nextText = String(lines[i + 1].text || '');
        if (nextText.trim() && !findLabel(nextText)) {
          value = cleanValue(nextText);
          conf = Math.min(conf || 100, Number(lines[i + 1].confidence) || conf);
          usedNext[i + 1] = true;
          if (hit.label.multiline && lines[i + 2] && !usedNext[i + 2]) {
            var extraText = String(lines[i + 2].text || '');
            if (extraText.trim() && !findLabel(extraText)) {
              var extra = cleanValue(extraText);
              if (extra) value = (value + ' ' + extra).trim();
              usedNext[i + 2] = true;
            }
          }
        }
      }

      if (value && value.length >= 2) {
        fields[hit.label.key] = { value: value, confidence: Math.round(conf) };
      }
    }

    var number = null;
    if (root.IDParse) {
      var found = root.IDParse.findCandidates((data && data.text) || '');
      // Only a structurally valid candidate may pre-fill the field: a plausible
      // wrong number is worse than an empty field the user has to fill.
      found = found.filter(function (c) { return c.ok; });
      if (found.length) {
        var best = found[0];
        var lineConf = 0;
        for (var k = 0; k < lines.length; k++) {
          if (root.IDParse.normalize(lines[k].text).indexOf(best.number) !== -1) {
            lineConf = Number(lines[k].confidence) || 0;
            break;
          }
        }
        number = { value: best.number, confidence: Math.round(lineConf), structurallyValid: best.ok };
      }
    }

    return {
      fields: fields,
      number: number,
      raw: (data && data.text) || '',
      overall: Math.round(Number((data && data.confidence) || 0))
    };
  }

  root.IDOcr = {
    recognize: recognize,
    extractFields: extractFields,
    normalizeArabic: normalizeArabic,
    terminate: terminate
  };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module === 'object' && module.exports) module.exports = globalThis.IDOcr;
