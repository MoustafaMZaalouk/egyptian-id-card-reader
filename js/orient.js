/*
 * Which way up is the card?
 *
 * Not by OCR: Arabic read upside down still produces Arabic characters, so a
 * text-based guess is a coin flip. This matches the card's own printed layout
 * instead. Each side has four corner features, and they sit in fixed corners on
 * an upright card:
 *
 *   front:  top-left  green security emblem (eagle + "بطاقة تحقيق الشخصية")
 *           bottom-left  the portrait
 *           top-right  the eagle crest
 *           bottom-right  the serial block
 *   back:   bottom  the PDF417 barcode band
 *           left    the pharaoh mask
 *           top     the number and date line
 *
 * Every candidate rotation is scored on how well those features land where they
 * belong, and the best one wins. The caller gets the rotation and the margin
 * between the winner and the runner-up, so a low-confidence answer can be
 * treated as "ask the user" rather than silently rotating.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.IDOrient = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function toGray(imageData) {
    var d = imageData.data;
    var n = imageData.width * imageData.height;
    var g = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    }
    return g;
  }

  /* Fraction of pixels in a rectangle that satisfy `test(r,g,b)`. */
  function regionFraction(imageData, x0, y0, x1, y1, test) {
    var w = imageData.width;
    var h = imageData.height;
    var ax = Math.max(0, Math.floor(x0 * w));
    var bx = Math.min(w, Math.ceil(x1 * w));
    var ay = Math.max(0, Math.floor(y0 * h));
    var by = Math.min(h, Math.ceil(y1 * h));
    if (bx <= ax || by <= ay) return 0;
    var d = imageData.data;
    var hit = 0;
    var total = 0;
    for (var y = ay; y < by; y++) {
      for (var x = ax; x < bx; x++) {
        var i = (y * w + x) * 4;
        if (test(d[i], d[i + 1], d[i + 2])) hit++;
        total++;
      }
    }
    return total ? hit / total : 0;
  }

  function isGreen(r, g, b) {
    return g > r * 1.06 && g > b * 1.10 && g > 40;
  }

  function isDark(r, g, b) {
    return 0.299 * r + 0.587 * g + 0.114 * b < 110;
  }

  /* Dark density of a horizontal strip, and how "stripy" it is (the barcode). */
  function stripStats(gray, width, height, y0, y1) {
    var ay = Math.max(0, Math.floor(y0 * height));
    var by = Math.min(height, Math.ceil(y1 * height));
    var dark = 0;
    var total = 0;
    var grad = 0;
    var gradN = 0;
    for (var y = ay; y < by; y++) {
      for (var x = 0; x < width; x++) {
        var v = gray[y * width + x];
        if (v < 128) dark++;
        total++;
        if (x > 0) {
          grad += Math.abs(v - gray[y * width + x - 1]);
          gradN++;
        }
      }
    }
    return {
      dark: total ? dark / total : 0,
      grad: gradN ? grad / gradN : 0
    };
  }

  /* Rotate a fractional rectangle by a multiple of 90 degrees (clockwise). */
  function rotateRect(rect, rot) {
    var x0 = rect[0];
    var y0 = rect[1];
    var x1 = rect[2];
    var y1 = rect[3];
    if (rot === 0) return [x0, y0, x1, y1];
    if (rot === 90) return [1 - y1, x0, 1 - y0, x1];
    if (rot === 180) return [1 - x1, 1 - y1, 1 - x0, 1 - y0];
    return [y0, 1 - x1, y1, 1 - x0];
  }

  /* Corner expectations, expressed as fractions of the upright card. */
  var TEMPLATE = {
    front: [
      { name: 'emblem', rect: [0.02, 0.02, 0.34, 0.42], kind: 'green', weight: 2.0 },
      { name: 'portrait', rect: [0.03, 0.50, 0.42, 0.98], kind: 'dark', weight: 1.2 },
      { name: 'crest', rect: [0.72, 0.02, 0.99, 0.40], kind: 'dark', weight: 0.6 }
    ],
    back: [
      { name: 'barcode', rect: [0.05, 0.78, 0.95, 0.99], kind: 'stripes', weight: 2.4 },
      { name: 'mask', rect: [0.01, 0.05, 0.30, 0.60], kind: 'dark', weight: 0.8 },
      { name: 'numberline', rect: [0.25, 0.02, 0.95, 0.22], kind: 'dark', weight: 0.5 }
    ]
  };

  function measure(imageData, rect, kind) {
    if (kind === 'green') {
      return regionFraction(imageData, rect[0], rect[1], rect[2], rect[3], isGreen);
    }
    if (kind === 'dark') {
      return regionFraction(imageData, rect[0], rect[1], rect[2], rect[3], isDark);
    }
    var gray = toGray(imageData);
    var s = stripStats(gray, imageData.width, imageData.height, rect[1], rect[3]);
    return s.dark * s.grad / 100; // both high only for the barcode band
  }

  /*
   * score(imageData, side) -> { rotation, margin, scores }
   *
   * `rotation` is the clockwise rotation to apply to make the card upright.
   */
  function score(imageData, side) {
    var template = TEMPLATE[side === 'back' ? 'back' : 'front'];
    var scores = {};
    [0, 90, 180, 270].forEach(function (rot) {
      var total = 0;
      template.forEach(function (feature) {
        var rect = rotateRect(feature.rect, rot);
        total += feature.weight * measure(imageData, rect, feature.kind);
      });
      scores[rot] = total;
    });
    var order = [0, 90, 180, 270].sort(function (a, b) { return scores[b] - scores[a]; });
    // A match at r means the card is already turned r degrees clockwise, so the
    // rotation that makes it upright is the other way round.
    return {
      rotation: (360 - order[0]) % 360,
      margin: scores[order[0]] - scores[order[1]],
      scores: scores
    };
  }

  return { score: score, TEMPLATE: TEMPLATE, rotateRect: rotateRect };
});
