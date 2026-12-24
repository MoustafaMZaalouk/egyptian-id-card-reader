/*
 * The sample cards, drawn in the browser. Both sides are generated from the
 * format rules and contain invented data only: no real person's card, name,
 * address or number is stored in this repository.
 *
 * The layout deliberately matches a real card rather than a printed specimen:
 * green emblem top-left, crest top-right, portrait lower-left, the number across
 * the top, then name and address with no field labels. That is what the readers
 * are built for, so the sample exercises the same path a real photo does.
 */
(function (root) {
  'use strict';

  var FRONT = {
    number: '29503082904221',
    numberAr: '٢٩٥٠٣٠٨٢٩٠٤٢٢١',
    name: 'فاطمة أحمد علي',
    address: '١٢ شارع النموذج، الأقصر',
    address2: 'الأقصر',
    birthDate: '١٩٩٥/٠٣/٠٨',
    birthPlace: 'الأقصر',
    gender: 'أنثى',
    religion: 'مسلمة',
    marital: 'عزباء',
    job: 'طالبة'
  };

  var BACK = {
    numberAr: '٢٩٥٠٣٠٨٢٩٠٤٢٢١',
    job: 'طالبة',
    employer: 'معهد الدراسات العليا',
    marital: 'عزباء',
    religion: 'مسلمة',
    spouse: 'لا يوجد',
    issue: 'سجل مدني الأقصر',
    issueDate: '٢٠٢١/٠٥/١٢',
    expiry: '٢٠٢٨/٠٥/١١'
  };

  var CREAM = '#e9eee4';
  var INK = '#16211c';
  var GREEN = '#186044';
  var ARABIC = '"Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';

  function noise(ctx, w, h) {
    var img = ctx.getImageData(0, 0, w, h);
    var d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      var n = (Math.random() - 0.5) * 12;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  }

  function emblem(ctx, w, h) {
    var x0 = w * 0.02, y0 = h * 0.02, x1 = w * 0.30, y1 = h * 0.42;
    ctx.fillStyle = GREEN;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '600 ' + Math.round(h * 0.045) + 'px ' + ARABIC;
    ctx.fillText('جمهورية مصر العربية', (x0 + x1) / 2, y0 + h * 0.07);
    var cx = (x0 + x1) / 2, cy = y0 + h * 0.20;
    ctx.fillStyle = '#d4b45c';
    ctx.beginPath();
    ctx.moveTo(cx, cy - h * 0.06);
    ctx.lineTo(cx + w * 0.035, cy + h * 0.05);
    ctx.lineTo(cx - w * 0.035, cy + h * 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '500 ' + Math.round(h * 0.030) + 'px ' + ARABIC;
    ctx.fillText('بطاقة تحقيق الشخصية', (x0 + x1) / 2, y1 - h * 0.05);
  }

  function crest(ctx, w, h) {
    var cx = w * 0.885, cy = h * 0.105;
    ctx.fillStyle = '#2e3630';
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.042, h * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c6a858';
    ctx.beginPath();
    ctx.moveTo(cx, cy - h * 0.032);
    ctx.lineTo(cx + w * 0.022, cy + h * 0.028);
    ctx.lineTo(cx - w * 0.022, cy + h * 0.028);
    ctx.closePath();
    ctx.fill();
  }

  function portrait(ctx, w, h) {
    var x0 = w * 0.04, y0 = h * 0.50, x1 = w * 0.33, y1 = h * 0.96;
    ctx.fillStyle = '#3e4440';
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    var pw = x1 - x0, ph = y1 - y0;
    ctx.fillStyle = '#78706a';
    ctx.beginPath();
    ctx.ellipse(x0 + pw / 2, y0 + ph * 0.30, pw * 0.22, ph * 0.19, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#58544e';
    ctx.beginPath();
    ctx.ellipse(x0 + pw / 2, y0 + ph * 0.85, pw * 0.40, ph * 0.30, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function mask(ctx, w, h) {
    var x0 = w * 0.02, y0 = h * 0.08, x1 = w * 0.24, y1 = h * 0.58;
    ctx.fillStyle = '#3a423c';
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    var cx = (x0 + x1) / 2;
    ctx.fillStyle = '#b09450';
    ctx.beginPath();
    ctx.moveTo(cx, y0 + h * 0.03);
    ctx.lineTo(x1 - w * 0.015, y0 + h * 0.09);
    ctx.lineTo(cx, y1 - h * 0.03);
    ctx.lineTo(x0 + w * 0.015, y0 + h * 0.09);
    ctx.closePath();
    ctx.fill();
  }

  function barcode(ctx, w, h) {
    var x0 = w * 0.08, y0 = h * 0.80, x1 = w * 0.92, y1 = h * 0.96;
    ctx.fillStyle = '#fafaf8';
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = '#121614';
    var x = x0 + 10;
    var seed = 7;
    while (x < x1 - 14) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      var bw = 3 + (seed % 7);
      seed = (seed * 1103515245 + 12345) % 2147483648;
      if (seed % 10 < 6) ctx.fillRect(x, y0 + 8, bw, (y1 - y0) - 16);
      x += bw + 3 + (seed % 4);
    }
  }

  function numberLine(ctx, w, h, text) {
    ctx.fillStyle = INK;
    ctx.textAlign = 'right';
    ctx.font = '700 ' + Math.round(h * 0.052) + 'px ' + ARABIC;
    ctx.fillText(text, w * 0.72, h * 0.145);
  }

  function drawFront(ctx, w, h) {
    ctx.fillStyle = CREAM;
    ctx.fillRect(0, 0, w, h);
    emblem(ctx, w, h);
    crest(ctx, w, h);
    portrait(ctx, w, h);
    numberLine(ctx, w, h, FRONT.numberAr);

    var right = w * 0.96;
    ctx.textAlign = 'right';
    ctx.fillStyle = INK;
    ctx.font = '600 ' + Math.round(h * 0.046) + 'px ' + ARABIC;
    ctx.fillText(FRONT.name, right, h * 0.26);
    ctx.font = '500 ' + Math.round(h * 0.034) + 'px ' + ARABIC;
    ctx.fillText(FRONT.address, right, h * 0.41);
    ctx.fillText(FRONT.address2, right, h * 0.48);
    ctx.font = '500 ' + Math.round(h * 0.038) + 'px ' + ARABIC;
    ctx.fillText(FRONT.job, right, h * 0.62);
    ctx.fillStyle = '#4c5a52';
    ctx.font = '500 ' + Math.round(h * 0.034) + 'px ' + ARABIC;
    ctx.fillText(FRONT.gender + '   ' + FRONT.religion + '   ' + FRONT.marital, right, h * 0.70);
  }

  function drawBack(ctx, w, h) {
    ctx.fillStyle = CREAM;
    ctx.fillRect(0, 0, w, h);
    mask(ctx, w, h);
    barcode(ctx, w, h);

    var rows = [
      BACK.numberAr, BACK.job, BACK.employer, BACK.marital, BACK.religion,
      BACK.spouse, BACK.issue, BACK.issueDate, BACK.expiry
    ];
    var right = w * 0.96;
    ctx.textAlign = 'right';
    ctx.fillStyle = INK;
    ctx.font = '600 ' + Math.round(h * 0.030) + 'px ' + ARABIC;
    rows.forEach(function (value, i) {
      ctx.fillText(value, right, h * 0.14 + i * h * 0.073);
    });
  }

  /* Render a side as a slightly tilted "photo" on a dark surface, which is what
     the corner step and the OCR pass have to cope with. */
  function render(side) {
    var W = 1800, H = 1350;
    var scene = document.createElement('canvas');
    scene.width = W;
    scene.height = H;
    var ctx = scene.getContext('2d');

    ctx.fillStyle = '#22262b';
    ctx.fillRect(0, 0, W, H);

    var cardW = 1600, cardH = Math.round(cardW * 54 / 85.6);
    var card = document.createElement('canvas');
    card.width = cardW;
    card.height = cardH;
    var cctx = card.getContext('2d');
    if (side === 'back') drawBack(cctx, cardW, cardH);
    else drawFront(cctx, cardW, cardH);

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate((side === 'back' ? -2.4 : 3) * Math.PI / 180);
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.drawImage(card, -cardW / 2, -cardH / 2);
    ctx.restore();

    noise(ctx, W, H);
    return scene;
  }

  root.SampleCard = { render: render, front: FRONT, back: BACK };
})(window);
