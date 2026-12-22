/*
 * Card geometry: corner picking, perspective correction, and the light
 * preprocessing the OCR pass needs. No dependencies, no server.
 */
(function (root) {
  'use strict';

  /* ---------- linear algebra ---------- */

  // Solve A x = b for a small dense system (n <= 8) with partial pivoting.
  function solveLinear(A, b) {
    var n = b.length;
    var M = [];
    for (var i = 0; i < n; i++) M.push(A[i].concat([b[i]]));
    for (var col = 0; col < n; col++) {
      var pivot = col;
      for (var r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
      }
      if (Math.abs(M[pivot][col]) < 1e-12) return null;
      if (pivot !== col) {
        var tmp = M[pivot]; M[pivot] = M[col]; M[col] = tmp;
      }
      var pv = M[col][col];
      for (var c = col; c <= n; c++) M[col][c] /= pv;
      for (var r2 = 0; r2 < n; r2++) {
        if (r2 === col) continue;
        var f = M[r2][col];
        if (!f) continue;
        for (var c2 = col; c2 <= n; c2++) M[r2][c2] -= f * M[col][c2];
      }
    }
    var out = [];
    for (var k = 0; k < n; k++) out.push(M[k][n]);
    return out;
  }

  /* Homography that maps the unit-ish destination rectangle (0,0)-(w,0)-(w,h)-(0,h)
     onto the four source points, given in TL, TR, BR, BL order. Returned as
     8 coefficients, sampled as u = (h0 x + h1 y + h2) / (h6 x + h7 y + 1). */
  function homographyFromQuad(dstW, dstH, src) {
    var dst = [[0, 0], [dstW, 0], [dstW, dstH], [0, dstH]];
    var A = [];
    var b = [];
    for (var i = 0; i < 4; i++) {
      var x = dst[i][0], y = dst[i][1];
      var u = src[i][0], v = src[i][1];
      A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]);
      b.push(u);
      A.push([0, 0, 0, x, y, 1, -x * v, -y * v]);
      b.push(v);
    }
    return solveLinear(A, b);
  }

  /* ---------- perspective correction ---------- */

  /* Draw the quadrilateral described by `corners` (image pixel coordinates,
     TL, TR, BR, BL) into a new canvas of outW x outH, with bilinear sampling. */
  function warp(source, corners, outW, outH) {
    var srcCanvas = document.createElement('canvas');
    srcCanvas.width = source.naturalWidth || source.width;
    srcCanvas.height = source.naturalHeight || source.height;
    var sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(source, 0, 0);
    var srcData = sctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
    var sw = srcData.width, sh = srcData.height, sd = srcData.data;

    var out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    var octx = out.getContext('2d');
    var outData = octx.createImageData(outW, outH);
    var od = outData.data;

    var H = homographyFromQuad(outW, outH, corners);
    if (!H) return null;

    for (var y = 0; y < outH; y++) {
      for (var x = 0; x < outW; x++) {
        var den = H[6] * x + H[7] * y + 1;
        var u = (H[0] * x + H[1] * y + H[2]) / den;
        var v = (H[3] * x + H[4] * y + H[5]) / den;
        var di = (y * outW + x) * 4;
        if (u < 0 || v < 0 || u >= sw - 1 || v >= sh - 1) {
          od[di] = 0; od[di + 1] = 0; od[di + 2] = 0; od[di + 3] = 255;
          continue;
        }
        var x0 = Math.floor(u), y0 = Math.floor(v);
        var fx = u - x0, fy = v - y0;
        var i00 = (y0 * sw + x0) * 4;
        var i10 = i00 + 4;
        var i01 = i00 + sw * 4;
        var i11 = i01 + 4;
        for (var ch = 0; ch < 3; ch++) {
          var top = sd[i00 + ch] * (1 - fx) + sd[i10 + ch] * fx;
          var bot = sd[i01 + ch] * (1 - fx) + sd[i11 + ch] * fx;
          od[di + ch] = top * (1 - fy) + bot * fy;
        }
        od[di + 3] = 255;
      }
    }
    octx.putImageData(outData, 0, 0);
    return out;
  }

  /* ---------- corner guessing ---------- */

  /* Cheap first guess: the card is normally the brightest large object.
     Threshold with Otsu on a downscaled copy, keep the bright pixels, and take
     the four extreme points of that mask. The user can always drag them. */
  function guessCorners(source) {
    var W = 240;
    var ratio = source.naturalHeight ? source.naturalHeight / source.naturalWidth : source.height / source.width;
    var H = Math.max(40, Math.round(W * ratio));
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, W, H);
    var data = ctx.getImageData(0, 0, W, H).data;

    var hist = new Array(256).fill(0);
    var gray = new Uint8Array(W * H);
    for (var i = 0; i < W * H; i++) {
      var g = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
      gray[i] = g;
      hist[g]++;
    }
    var total = W * H;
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

    var top = null, right = null, bottom = null, left = null;
    var minSum = Infinity, maxSum = -Infinity, minDiff = Infinity, maxDiff = -Infinity;
    var count = 0;
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        if (gray[y * W + x] < thr) continue;
        count++;
        var s = x + y, d = x - y;
        if (s < minSum) { minSum = s; top = [x, y]; }
        if (s > maxSum) { maxSum = s; bottom = [x, y]; }
        if (d > maxDiff) { maxDiff = d; right = [x, y]; }
        if (d < minDiff) { minDiff = d; left = [x, y]; }
      }
    }
    var fallback = [
      [0.06, 0.08], [0.94, 0.08], [0.94, 0.92], [0.06, 0.92]
    ];
    if (count < total * 0.08 || !top || !right || !bottom || !left) return fallback;

    var pts = [top, right, bottom, left].map(function (p) { return [p[0] / W, p[1] / H]; });
    // Order them TL, TR, BR, BL around the centroid.
    var cx = 0, cy = 0;
    pts.forEach(function (p) { cx += p[0]; cy += p[1]; });
    cx /= 4; cy /= 4;
    pts.sort(function (a, b) { return Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx); });
    // Start from the point closest to the top-left corner.
    var startIdx = 0, bestD = Infinity;
    pts.forEach(function (p, idx) {
      var d2 = Math.pow(p[0], 2) + Math.pow(p[1], 2);
      if (d2 < bestD) { bestD = d2; startIdx = idx; }
    });
    var ordered = pts.slice(startIdx).concat(pts.slice(0, startIdx));
    // Reject a guess that collapsed to a line (bad mask).
    var area = 0;
    for (var k = 0; k < 4; k++) {
      var p1 = ordered[k], p2 = ordered[(k + 1) % 4];
      area += p1[0] * p2[1] - p2[0] * p1[1];
    }
    if (Math.abs(area / 2) < 0.05) return fallback;
    return ordered;
  }

  /* ---------- preprocessing ---------- */

  /* Grayscale + percentile contrast stretch, optionally scaled up.
     Laminated cards are low contrast and phone photos are soft, so this is
     what makes the difference for the OCR pass. */
  function prepare(canvas, opts) {
    opts = opts || {};
    var scale = opts.scale || 1;
    var out = document.createElement('canvas');
    out.width = Math.round(canvas.width * scale);
    out.height = Math.round(canvas.height * scale);
    var ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, out.width, out.height);
    var img = ctx.getImageData(0, 0, out.width, out.height);
    var d = img.data;
    var hist = new Uint32Array(256);
    for (var i = 0; i < d.length; i += 4) {
      var g = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;
      d[i] = d[i + 1] = d[i + 2] = g;
      hist[g]++;
    }
    var total = out.width * out.height;
    var lo = 0, hi = 255, acc = 0;
    for (var a = 0; a < 256; a++) { acc += hist[a]; if (acc > total * 0.02) { lo = a; break; } }
    acc = 0;
    for (var b = 255; b >= 0; b--) { acc += hist[b]; if (acc > total * 0.02) { hi = b; break; } }
    if (hi - lo < 12) { lo = 0; hi = 255; }
    var span = hi - lo;
    for (var j = 0; j < d.length; j += 4) {
      var v = ((d[j] - lo) / span) * 255;
      v = v < 0 ? 0 : v > 255 ? 255 : v;
      d[j] = d[j + 1] = d[j + 2] = v;
      d[j + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  root.CardWarp = {
    warp: warp,
    guessCorners: guessCorners,
    prepare: prepare,
    homographyFromQuad: homographyFromQuad
  };
})(window);
