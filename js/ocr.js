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

  /* The Arabic model is tessdata_best: the slowest and most accurate of the
     three official Arabic models, and the same file the Android build ships.
     The default model a tesseract.js CDN hands out is the smaller, weaker one.
     Pinned to a commit so the model cannot change under the app. It is 12.6 MB,
     downloaded once and then kept in the browser's cache. */
  var LANG_PATH = 'https://cdn.jsdelivr.net/gh/tesseract-ocr/tessdata_best@9ddc24e750eec0994223a9edc3fcb434a2244f3b';
  var MODEL_NAME = 'tessdata_best/ara';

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
          gzip: false,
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

  function normalizeArabic(s) {
    return String(s || '')
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ')
      .trim();
  }

  root.IDOcr = {
    recognize: recognize,
    normalizeArabic: normalizeArabic,
    terminate: terminate,
    MODEL_NAME: MODEL_NAME
  };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module === 'object' && module.exports) module.exports = globalThis.IDOcr;
