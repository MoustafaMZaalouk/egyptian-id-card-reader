/*
 * The 14-digit number, read glyph by glyph.
 *
 * Measured: Tesseract's Arabic model cannot name Arabic-Indic digits. Asked to
 * read one isolated, padded ٠-٩ glyph at a time it gets 1 of 10 right, while the
 * same model names Latin digits 10 of 10. More pixels and the best Arabic model
 * therefore do not help: the digit classes themselves are the ceiling.
 *
 * So the number is read the other way round. The band is binarised, split into
 * connected glyphs, and each glyph is compared with templates of ٠-٩ drawn in the
 * page's own font at run time. Nothing is learned offline and nothing is
 * uploaded; the templates are rendered locally the first time they are needed.
 *
 * A glyph match is still a suggestion. The caller validates the assembled number
 * with the checksum, the birth date and the governorate code, so a misread digit
 * becomes a yellow field for review, never a silent wrong value.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.IDDigits = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var AR = '٠١٢٣٤٥٦٧٨٩';
  var GRID = 24;
  var FONT_STACK = '"Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';

  function toArray(digits) {
    var out = '';
    for (var i = 0; i < digits.length; i++) {
      var c = digits.charAt(i);
      var idx = AR.indexOf(c);
      out += idx >= 0 ? String(idx) : c;
    }
    return out;
  }

  /* ---------- bitmap helpers ---------- */

  function gray(imageData) {
    var d = imageData.data;
    var n = imageData.width * imageData.height;
    var g = new Uint8Array(n);
    for (var i = 0; i < n; i++) {
      g[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) | 0;
    }
    return { w: imageData.width, h: imageData.height, g: g };
  }

  function otsu(gs) {
    var hist = new Uint32Array(256);
    for (var i = 0; i < gs.g.length; i++) hist[gs.g[i]]++;
    var total = gs.g.length;
    var sum = 0;
    for (var t = 0; t < 256; t++) sum += t * hist[t];
    var sumB = 0, wB = 0, best = 0, thr = 128;
    for (var t2 = 0; t2 < 256; t2++) {
      wB += hist[t2];
      if (!wB) continue;
      var wF = total - wB;
      if (!wF) break;
      sumB += t2 * hist[t2];
      var mB = sumB / wB;
      var mF = (sum - sumB) / wF;
      var between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; thr = t2; }
    }
    return thr;
  }

  /* Resample one glyph to GRID x GRID of 0/1 by drawing it into a small canvas. */
  function normalise(gs, box, thr) {
    var c = document.createElement('canvas');
    c.width = GRID;
    c.height = GRID;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    var img = ctx.createImageData(GRID, GRID);
    var bw = Math.max(1, box.x1 - box.x0);
    var bh = Math.max(1, box.y1 - box.y0);
    for (var y = 0; y < GRID; y++) {
      for (var x = 0; x < GRID; x++) {
        var sx = box.x0 + Math.floor((x + 0.5) * bw / GRID);
        var sy = box.y0 + Math.floor((y + 0.5) * bh / GRID);
        var v = gs.g[sy * gs.w + sx] < thr ? 0 : 255;
        var i = (y * GRID + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    var out = new Uint8Array(GRID * GRID);
    for (var k = 0; k < out.length; k++) out[k] = img.data[k * 4] < 128 ? 1 : 0;
    return out;
  }

  function iou(a, b) {
    var inter = 0, union = 0;
    for (var i = 0; i < a.length; i++) {
      if (a[i] && b[i]) inter++;
      if (a[i] || b[i]) union++;
    }
    return union ? inter / union : 0;
  }

  /* ---------- templates ---------- */

  var templates = null;

  function buildTemplates() {
    if (templates) return templates;
    templates = [];
    var size = 96;
    // Two weights: a card prints the number bold, and the page's font may be a
    // fallback whose bold is synthesised, so both are rendered and the glyph
    // takes whichever matches better.
    [400, 700].forEach(function (weight) {
      for (var d = 0; d < 10; d++) {
        var c = document.createElement('canvas');
        c.width = size * 2;
        c.height = size * 2;
        var ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.fillStyle = '#000000';
        ctx.font = weight + ' ' + size + 'px ' + FONT_STACK;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(AR.charAt(d), c.width / 2, c.height / 2);
        var gs = gray(ctx.getImageData(0, 0, c.width, c.height));
        var thr = otsu(gs);
        var box = inkBox(gs, thr);
        if (box) templates.push({ digit: String(d), bits: normalise(gs, box, thr) });
      }
    });
    return templates;
  }

  function inkBox(gs, thr) {
    var x0 = gs.w, y0 = gs.h, x1 = -1, y1 = -1;
    for (var y = 0; y < gs.h; y++) {
      for (var x = 0; x < gs.w; x++) {
        if (gs.g[y * gs.w + x] < thr) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    return x1 < 0 ? null : { x0: x0, y0: y0, x1: x1 + 1, y1: y1 + 1 };
  }

  /* ---------- glyph segmentation ---------- */

  /* Connected components of ink. */
  function components(gs, thr) {
    var w = gs.w, h = gs.h;
    var seen = new Uint8Array(w * h);
    var comps = [];
    var stack = new Int32Array(w * h);
    for (var i = 0; i < w * h; i++) {
      if (seen[i] || gs.g[i] >= thr) continue;
      var sp = 0;
      stack[sp++] = i;
      seen[i] = 1;
      var minX = w, maxX = -1, minY = h, maxY = -1, count = 0;
      while (sp) {
        var p = stack[--sp];
        var py = (p / w) | 0;
        var px = p - py * w;
        count++;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        for (var dy = -1; dy <= 1; dy++) {
          for (var dx = -1; dx <= 1; dx++) {
            var nx = px + dx, ny = py + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            var q = ny * w + nx;
            if (seen[q] || gs.g[q] >= thr) continue;
            seen[q] = 1;
            stack[sp++] = q;
          }
        }
      }
      comps.push({ x0: minX, y0: minY, x1: maxX + 1, y1: maxY + 1, count: count });
    }
    return comps;
  }

  /* Which components are the printed number line?
   *
   * The band also carries the emblem, the crest and the top of the text block, so
   * "keep everything" is useless. Digit-sized components are the ones whose
   * height is comparable to the median height in the band and that are narrow
   * enough not to be a block; those are then clustered by their vertical centre
   * and the biggest line wins. */
  function numberLine(comps, bandW, bandH, lenient) {
    var minArea = lenient ? 6 : 12;
    var areaFloor = lenient ? 0 : 0.0001 * bandW * bandH;
    var usable = comps.filter(function (c) {
      var ch = c.y1 - c.y0;
      var cw = c.x1 - c.x0;
      return ch >= 6 && cw >= 2 && c.count >= minArea && c.count >= areaFloor;
    });
    if (usable.length < 6) return [];

    var heights = usable.map(function (c) { return c.y1 - c.y0; }).sort(function (a, b) { return a - b; });
    var medianH = heights[Math.floor(heights.length / 2)] || 10;

    // digit-sized: same order of height as the median, and not a wide block
    var candidates = usable.filter(function (c) {
      var ch = c.y1 - c.y0;
      var cw = c.x1 - c.x0;
      var floor = lenient ? 0.04 : 0.1;
      return ch >= medianH * floor && ch <= medianH * 2.4 && cw <= medianH * 2.2;
    });
    if (candidates.length < 6) return [];

    var tol = Math.max(4, medianH * 0.7);
    candidates.sort(function (a, b) { return (a.y0 + a.y1) - (b.y0 + b.y1); });
    var clusters = [];
    candidates.forEach(function (c) {
      var cy = (c.y0 + c.y1) / 2;
      var last = clusters[clusters.length - 1];
      if (last && Math.abs(cy - last.cy) <= tol) {
        last.items.push(c);
        last.cy = (last.cy * (last.items.length - 1) + cy) / last.items.length;
      } else {
        clusters.push({ cy: cy, items: [c] });
      }
    });

    var best = null;
    clusters.forEach(function (cl) {
      if (cl.items.length < 6) return;
      var minX = Infinity, maxX = -Infinity;
      cl.items.forEach(function (c) {
        minX = Math.min(minX, c.x0);
        maxX = Math.max(maxX, c.x1);
      });
      var span = (maxX - minX) / bandW;
      var countScore = 1 - Math.min(1, Math.abs(cl.items.length - 14) / 14);
      var score = span * (0.5 + 0.5 * countScore);
      if (!best || score > best.score) best = { score: score, items: cl.items };
    });
    if (!best) return [];

    return best.items.sort(function (a, b) { return a.x0 - b.x0; });
  }

  /* Split a blob that really is two digits touching, at the thinnest column
   * between them. A glyph that is merely wide must not be cut in half, so the
   * cut is only made when the thinnest column is nearly empty compared with the
   * rest of the blob. */
  function splitWide(gs, box, thr, out) {
    var bw = box.x1 - box.x0;
    var bh = box.y1 - box.y0;
    if (bw < bh * 1.35) {
      out.push(box);
      return;
    }
    var bestX = -1, bestInk = Infinity, inkTotal = 0, cols = 0;
    var lo = box.x0 + Math.floor(bw * 0.32);
    var hi = box.x0 + Math.ceil(bw * 0.68);
    for (var x = lo; x <= hi; x++) {
      var ink = 0;
      for (var y = box.y0; y < box.y1; y++) if (gs.g[y * gs.w + x] < thr) ink++;
      inkTotal += ink;
      cols++;
      if (ink < bestInk) { bestInk = ink; bestX = x; }
    }
    var meanInk = cols ? inkTotal / cols : 0;
    var emptyEnough = bestInk <= Math.max(1, meanInk * 0.25);
    if (!emptyEnough || bestX <= box.x0 + 1 || bestX >= box.x1 - 1) {
      out.push(box);
      return;
    }
    splitWide(gs, { x0: box.x0, y0: box.y0, x1: bestX, y1: box.y1 }, thr, out);
    splitWide(gs, { x0: bestX, y0: box.y0, x1: box.x1, y1: box.y1 }, thr, out);
  }

  /* One pass at a fixed threshold: segment, match every glyph, join. */
  function readAt(gs, thr) {
    var tpl = buildTemplates();
    if (!tpl.length) return null;
    var all = components(gs, thr);
    var comps = numberLine(all, gs.w, gs.h, false);
    // A dot-shaped ٠ is much smaller than the other digits; when the strict pass
    // comes out short, the line is retried with the size floor lowered. The
    // fourteen-glyph requirement is what keeps dust from passing.
    if (comps.length < 13) {
      var lenient = numberLine(all, gs.w, gs.h, true);
      if (lenient.length > comps.length) comps = lenient;
    }
    var boxes = [];
    comps.forEach(function (c) { splitWide(gs, c, thr, boxes); });
    boxes.sort(function (a, b) { return a.x0 - b.x0; });

    var digits = [];
    var total = 0;
    boxes.forEach(function (box) {
      var bits = normalise(gs, box, thr);
      var best = null;
      tpl.forEach(function (t) {
        var score = iou(bits, t.bits);
        if (!best || score > best.score) best = { digit: t.digit, score: score };
      });
      total += best.score;
      digits.push({ digit: best.digit, score: Math.round(best.score * 100) / 100, box: box });
    });
    if (!digits.length) return null;
    return {
      digits: digits,
      number: digits.length === 14 ? digits.map(function (d) { return d.digit; }).join('') : '',
      mean: total / digits.length
    };
  }

  /*
   * read(canvas) -> { number, candidates, digits }
   *
   * A phone photo is unevenly lit and soft, so one global threshold is not
   * enough. The band is read at a few thresholds around Otsu's; every result
   * with exactly fourteen glyphs becomes a candidate, best mean match first.
   * The caller validates each candidate with the checksum, the birth date and
   * the governorate code, so a misread digit becomes a yellow field rather than
   * a silent wrong number.
   */
  function read(canvas) {
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    var gs = gray(ctx.getImageData(0, 0, canvas.width, canvas.height));
    var base = otsu(gs);

    var passes = [];
    [0, -16, 16].forEach(function (delta) {
      var thr = Math.max(20, Math.min(235, base + delta));
      var pass = readAt(gs, thr);
      if (pass) passes.push(pass);
    });
    if (!passes.length) return { number: '', candidates: [], digits: [] };

    var withNumber = passes.filter(function (p) { return p.number; });
    withNumber.sort(function (a, b) { return b.mean - a.mean; });
    var candidates = [];
    withNumber.forEach(function (p) {
      if (candidates.indexOf(p.number) < 0) candidates.push(p.number);
    });

    var best = passes.slice().sort(function (a, b) { return b.mean - a.mean; })[0];
    return { number: candidates[0] || '', candidates: candidates, digits: best.digits };
  }

  return {
    read: read,
    toArray: toArray,
    AR: AR
  };
});
