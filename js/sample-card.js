/*
 * The sample card, drawn in the browser. It is generated from the format rules
 * and contains invented data only: no real person's card, name, address or
 * number is stored in this repository.
 *
 * Drawing it at runtime (instead of shipping a photo) keeps the repo free of
 * any image that could be mistaken for a real ID, and lets the demo look the
 * same in Arabic on every device.
 */
(function (root) {
  'use strict';

  var SAMPLE = {
    number: '29503082904221',      // synthetic, valid structure, Luxor, 1995-03-08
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

  function noise(ctx, w, h) {
    var img = ctx.getImageData(0, 0, w, h);
    var d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      var n = (Math.random() - 0.5) * 12;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  }

  function drawCard(ctx, w, h) {
    // card body
    ctx.fillStyle = '#e9eee4';
    ctx.fillRect(0, 0, w, h);

    // header band
    ctx.fillStyle = '#1f6b4f';
    ctx.fillRect(0, 0, w, h * 0.13);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.font = '600 ' + Math.round(h * 0.052) + 'px "Segoe UI", "Noto Sans Arabic", Arial, sans-serif';
    ctx.fillText('جمهورية مصر العربية', w - h * 0.05, h * 0.062);
    ctx.textAlign = 'left';
    ctx.font = '500 ' + Math.round(h * 0.036) + 'px "Segoe UI", "Noto Sans Arabic", Arial, sans-serif';
    ctx.fillText('بطاقة تحقيق الشخصية', h * 0.05, h * 0.06);

    // photo placeholder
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

    // fields (right aligned, RTL)
    var labelX = px - w * 0.03;
    var startY = h * 0.22;
    var rowGap = h * 0.075;
    var rows = [
      ['الاسم', SAMPLE.name],
      ['العنوان', SAMPLE.address],
      ['تاريخ الميلاد', SAMPLE.birthDate],
      ['محل الميلاد', SAMPLE.birthPlace],
      ['الجنس', SAMPLE.gender],
      ['الديانة', SAMPLE.religion],
      ['الحالة الاجتماعية', SAMPLE.marital],
      ['المهنة', SAMPLE.job]
    ];
    ctx.textAlign = 'right';
    rows.forEach(function (row, i) {
      var y = startY + i * rowGap;
      ctx.fillStyle = '#4c5a52';
      ctx.font = '500 ' + Math.round(h * 0.026) + 'px "Segoe UI", "Noto Sans Arabic", Arial, sans-serif';
      ctx.fillText(row[0] + ' :', labelX, y);
      ctx.fillStyle = '#16211c';
      ctx.font = '600 ' + Math.round(h * 0.032) + 'px "Segoe UI", "Noto Sans Arabic", Arial, sans-serif';
      ctx.fillText(row[1], labelX - w * 0.22, y);
    });

    // number block
    var nbY = h * 0.87;
    ctx.strokeStyle = '#1f6b4f';
    ctx.lineWidth = Math.max(2, h * 0.004);
    ctx.strokeRect(w * 0.05, nbY - h * 0.055, w * 0.62, h * 0.075);
    ctx.fillStyle = '#16211c';
    ctx.textAlign = 'center';
    ctx.font = '700 ' + Math.round(h * 0.046) + 'px "SF Mono", "Cascadia Mono", Consolas, monospace';
    ctx.fillText(SAMPLE.numberAr, w * 0.36, nbY);

    // sample watermark
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7d8a83';
    ctx.font = '500 ' + Math.round(h * 0.022) + 'px "Segoe UI", Arial, sans-serif';
    ctx.fillText('نموذج تجريبي — بيانات غير حقيقية', w * 0.05, h * 0.96);
  }

  /* Render the card as a slightly tilted "photo" on a dark surface, which is
     what the corner step and the OCR pass have to cope with. */
  function render() {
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
    drawCard(card.getContext('2d'), cardW, cardH);

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(3 * Math.PI / 180);
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.drawImage(card, -cardW / 2, -cardH / 2);
    ctx.restore();

    noise(ctx, W, H);
    return scene;
  }

  root.SampleCard = { render: render, data: SAMPLE };
})(window);
