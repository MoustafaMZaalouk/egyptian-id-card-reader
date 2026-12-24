/*
 * The bands that can carry the 14-digit number, in rectified card space.
 *
 * The number is printed across the top of the card on this generation, and on
 * some cards it runs along a short edge instead. Both are tried: the top strip
 * as-is, and the two short edges rotated to horizontal. Crops are taken at the
 * full rectification resolution (3200 px), which is what makes the digit line
 * big enough to read at all.
 *
 * Shared by the page (js/app.js) and the measurement harness (tools/score.mjs)
 * so the two cannot drift apart.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.IDBands = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function cropCanvas(src, x0, y0, x1, y1) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(x1 - x0));
    c.height = Math.max(1, Math.round(y1 - y0));
    c.getContext('2d').drawImage(src, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
    return c;
  }

  function rotateCanvas(src, deg) {
    if (!deg) return src;
    var rad = (deg * Math.PI) / 180;
    var c = document.createElement('canvas');
    var swap = Math.abs(deg) === 90;
    c.width = swap ? src.height : src.width;
    c.height = swap ? src.width : src.height;
    var ctx = c.getContext('2d');
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(rad);
    ctx.drawImage(src, -src.width / 2, -src.height / 2);
    return c;
  }

  /* bands(warped) -> [{ canvas, rotate }] at the resolution of `warped`. */
  function numberBands(warped) {
    var w = warped.width;
    var h = warped.height;
    var out = [];
    out.push({ canvas: cropCanvas(warped, 0.18 * w, 0, w, 0.30 * h), rotate: 0 });
    out.push({ canvas: cropCanvas(warped, 0.70 * w, 0, w, h), rotate: -90 });
    out.push({ canvas: cropCanvas(warped, 0, 0, 0.30 * w, h), rotate: 90 });
    return out.map(function (b) {
      return { canvas: rotateCanvas(b.canvas, b.rotate), rotate: b.rotate };
    });
  }

  return {
    cropCanvas: cropCanvas,
    rotateCanvas: rotateCanvas,
    numberBands: numberBands
  };
});
