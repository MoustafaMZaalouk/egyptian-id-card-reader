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
    { key: 'birthPlace', ar: ['محل الميلاد', 'محل الميلاد'], en: ['place of birth'], multiline: false },
    { key: 'job', ar: ['المهنه', 'الوظيفه'], en: ['occupation', 'profession'], multiline: false },
    { key: 'marital', ar: ['الحاله الاجتماعيه'], en: ['marital'], multiline: false },
    { key: 'religion', ar: ['الديانه'], en: ['religion'], multiline: false },
    { key: 'issue', ar: ['جهه الاصدار'], en: ['issuing'], multiline: false },
    { key: 'expiry', ar: ['تاريخ الانتهاء', 'الانتهاء'], en: ['expiry', 'expires'], multiline: false }
  ];

  function labelFor(normLine) {
    for (var i = 0; i < LABELS.length; i++) {
      var label = LABELS[i];
      var all = label.ar.concat(label.en);
      for (var j = 0; j < all.length; j++) {
        var l = all[j];
        var idx = normLine.indexOf(l);
        if (idx !== -1 && idx <= 6) return { label: label, at: idx, len: l.length };
      }
    }
    return null;
  }

  function cleanValue(s) {
    return String(s || '')
      .replace(/^[\s:.\-–—]+/, '')
      .replace(/[\s:.\-–—]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  /* Pull labelled fields out of the recognised lines.
     Returns { fields: {key: {value, confidence}}, number: {value, confidence}|null } */
  function extractFields(data) {
    var lines = (data && data.lines && data.lines.length)
      ? data.lines
      : String((data && data.text) || '').split('\n').map(function (t) {
          return { text: t, confidence: 0 };
        });

    var norm = lines.map(function (l) { return normalizeArabic(l.text); });
    var fields = {};
    var used = {};

    for (var i = 0; i < lines.length; i++) {
      var hit = labelFor(norm[i]);
      if (!hit || fields[hit.label.key]) continue;

      var rawLine = String(lines[i].text || '');
      var value = '';
      var conf = Number(lines[i].confidence) || 0;

      // Value on the same line after the label?
      var normPos = norm[i].indexOf(hit.len ? norm[i].substr(0, hit.len) : '');
      var afterLabel = rawLine;
      var labelIdx = -1;
      var candidates = hit.label.ar.concat(hit.label.en);
      for (var c = 0; c < candidates.length; c++) {
        var pos = normalizeArabic(rawLine).indexOf(normalizeArabic(candidates[c]));
        if (pos !== -1) { labelIdx = pos; break; }
      }
      if (labelIdx !== -1) {
        // Map the normalised index back roughly by slicing the raw line on the
        // same character count (Arabic normalisation is length-preserving here
        // except for dropped diacritics, which are rare on printed cards).
        afterLabel = rawLine.slice(Math.min(labelIdx + 6, rawLine.length));
      }
      value = cleanValue(afterLabel);

      if (!value && lines[i + 1]) {
        var nextNorm = norm[i + 1] || '';
        if (nextNorm && !labelFor(nextNorm)) {
          value = cleanValue(lines[i + 1].text);
          conf = Math.min(conf, Number(lines[i + 1].confidence) || conf);
          used[i + 1] = true;
          if (hit.label.multiline && lines[i + 2] && !labelFor(norm[i + 2]) && !used[i + 2]) {
            var extra = cleanValue(lines[i + 2].text);
            if (extra) value = value + ' ' + extra;
            used[i + 2] = true;
          }
        }
      }

      if (value) fields[hit.label.key] = { value: value, confidence: Math.round(conf) };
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
})(window);
