/*
 * The sample cards, drawn in the browser. Both sides are generated from the format
 * rules and contain invented data only: no real person's card, name, address or
 * number is stored in this repository.
 */
(function (root) {
  'use strict';

  var FRONT = {
    number: '29503082904221',
    numberAr: '٢٩٥٠٣٠٨٢٩٠٤٢٢١',
    name: 'فاطمة أحمد علي',
    address: '١٢ شارع النموذج، الأقصر',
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

  function noise(ctx, w, h) {
    var img = ctx.getImageData(0, 0, w, h);
    var d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      var n = (Math.random() - 0.5) * 12;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  }

  function header(ctx, w, h) {
    ctx.fillStyle = '#1f6b4f';
    ctx.fillRect(0, 0, w, h * 0.13);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.font = '600 ' + Math.round(h * 0.052) + 'px "Noto Sans Arabic", "Segoe UI", Arial, sans-serif';
    ctx.fillText('جمهورية مصر العربية', w - h * 0.05, h * 0.062);
    ctx.textAlign = 'left';
    ctx.font = '500 ' + Math.round(h * 0.036) + 'px "Noto Sans Arabic", "Segoe UI", Arial, sans-serif';
    ctx.fillText('بطاقة تحقيق الشخصية', h * 0.05, h * 0.06);
  }

  function drawFront(ctx, w, h) {
    ctx.fillStyle = '#e9eee4';
    ctx.fillRect(0, 0, w, h);
    header(ctx, w, h);

    var pw = w * 0.19, ph = h * 0.44;
    var px = w - pw - h * 0.05, py = h * 0.19;
    ctx.fillStyle = '#c9d3cc';
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = '#9aa8a0';
    ctx.beginPath();
    ctx.arc(px + pw / 2, py + ph * 0.36, ph * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(px + pw / 2, py + ph * 0.92, pw * 0.34, ph * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();

    var labelX = px - w * 0.03;
    var rows = [
      ['الاسم', FRONT.name],
      ['العنوان', FRONT.address],
      ['تاريخ الميلاد', FRONT.birthDate],
      ['محل الميلاد', FRONT.birthPlace],
      ['الجنس', FRONT.gender],
      ['الديانة', FRONT.religion],
      ['الحالة الاجتماعية', FRONT.marital],
      ['المهنة', FRONT.job]
    ];
    ctx.textAlign = 'right';
    rows.forEach(function (row, i) {
      var y = h * 0.22 + i * h * 0.075;
      ctx.fillStyle = '#4c5a52';
      ctx.font = '500 ' + Math.round(h * 0.026) + 'px "Noto Sans Arabic", "Segoe UI", Arial, sans-serif';
      ctx.fillText(row[0] + ' :', labelX, y);
      ctx.fillStyle = '#16211c';
      ctx.font = '600 ' + Math.round(h * 0.032) + 'px "Noto Sans Arabic", "Segoe UI", Arial, sans-serif';
      ctx.fillText(row[1], labelX - w * 0.22, y);
    });

    numberBox(ctx, w, h, FRONT.numberAr);
    footerNote(ctx, w, h);
  }

  function drawBack(ctx, w, h) {
    ctx.fillStyle = '#e9eee4';
    ctx.fillRect(0, 0, w, h);
    header(ctx, w, h);

    var rows = [
      ['الرقم القومي', BACK.numberAr],
      ['المهنة', BACK.job],
      ['جهة العمل', BACK.employer],
      ['الحالة الاجتماعية', BACK.marital],
      ['الديانة', BACK.religion],
      ['اسم الزوجة', BACK.spouse],
      ['جهة الإصدار', BACK.issue],
      ['تاريخ الإصدار', BACK.issueDate],
      ['تاريخ الانتهاء', BACK.expiry]
    ];
    var labelX = w - h * 0.06;
    ctx.textAlign = 'right';
    rows.forEach(function (row, i) {
      var y = h * 0.19 + i * h * 0.078;
      ctx.fillStyle = '#4c5a52';
      ctx.font = '500 ' + Math.round(h * 0.026) + 'px "Noto Sans Arabic", "Segoe UI", Arial, sans-serif';
      ctx.fillText(row[0] + ' :', labelX, y);
      ctx.fillStyle = '#16211c';
      ctx.font = '600 ' + Math.round(h * 0.031) + 'px "Noto Sans Arabic", "Segoe UI", Arial, sans-serif';
      ctx.fillText(row[1], labelX - w * 0.26, y);
    });

    footerNote(ctx, w, h);
  }

  function numberBox(ctx, w, h, number) {
    var nbY = h * 0.87;
    ctx.strokeStyle = '#1f6b4f';
    ctx.lineWidth = Math.max(2, h * 0.004);
    ctx.strokeRect(w * 0.05, nbY - h * 0.055, w * 0.62, h * 0.075);
    ctx.fillStyle = '#16211c';
    ctx.textAlign = 'center';
    ctx.font = '700 ' + Math.round(h * 0.046) + 'px "SF Mono", Consolas, monospace';
    ctx.fillText(number, w * 0.36, nbY);
  }

  function footerNote(ctx, w, h) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7d8a83';
    ctx.font = '500 ' + Math.round(h * 0.022) + 'px "Segoe UI", Arial, sans-serif';
    ctx.fillText('نموذج تجريبي — بيانات غير حقيقية', w * 0.05, h * 0.965);
  }

  /* Render a side as a slightly tilted "photo" on a dark surface, which is what
     the corner step and the OCR pass have to cope with. */
  function render(side) {
    var W = 1400, H = 1050;
    var scene = document.createElement('canvas');
    scene.width = W;
    scene.height = H;
    var ctx = scene.getContext('2d');

    ctx.fillStyle = '#22262b';
    ctx.fillRect(0, 0, W, H);

    var cardW = 1180, cardH = Math.round(cardW * 54 / 85.6);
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
