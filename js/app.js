/* UI wiring. Everything runs locally: the photo is drawn to a canvas, corrected,
   preprocessed and read by tesseract.js in the page. Nothing is uploaded. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  // Rectify at 3200 px wide. The 14-digit number is printed with microdots
  // between the digits; at 1000 px the digit line is only 8-11 px tall and no
  // engine can resolve it. Detail has to be kept from the source photo, not
  // invented by upscaling afterwards.
  var RECT_W = 3200;
  var RECT_H = 2022; // Egyptian ID card is 85.6 x 54 mm
  var OCR_W = 2000; // general pass size; the number pass uses the full rectification

  var FRONT_ORDER = ['name', 'address', 'birthPlace', 'gender', 'religion', 'marital', 'job'];
  var BACK_ORDER = ['job', 'employer', 'marital', 'religion', 'spouse', 'issue', 'issueDate', 'expiry'];

  function emptySide() {
    return { fields: {}, raw: '', quality: 0, scanned: false, prepared: null };
  }

  var state = {
    lang: 'ar',
    side: 'front',
    image: null,
    corners: null,
    sides: { front: emptySide(), back: emptySide() },
    numberHidden: false,
    numberFromImage: false
  };

  /* ---------- helpers ---------- */

  function t(key) {
    var dict = window.ID_I18N[state.lang] || {};
    return dict[key] !== undefined ? dict[key] : key;
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function sideName(side) {
    return t(side === 'back' ? 'section.back' : 'section.front');
  }

  function applyLang() {
    var html = document.documentElement;
    html.lang = state.lang;
    html.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
    $('langBtn').textContent = t('app.lang');
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    }
    var placeholders = document.querySelectorAll('[data-i18n-ph]');
    for (var j = 0; j < placeholders.length; j++) {
      placeholders[j].setAttribute('placeholder', t(placeholders[j].getAttribute('data-i18n-ph')));
    }
    $('camSide').textContent = ' ' + sideName(state.side);
    $('cornerSide').textContent = ' ' + sideName(state.side);
    $('revealBtn').textContent = state.numberHidden ? t('result.showNumber') : t('result.hiddenNumber');
    if (state.image) renderCorners();
    renderNumber();
    renderSides();
  }

  function showStep(name) {
    ['step-pick', 'step-camera', 'step-corners', 'step-result'].forEach(function (id) {
      $(id).classList.toggle('hidden', id !== 'step-' + name);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- image intake ---------- */

  function useImage(src, side) {
    var img = new Image();
    img.onload = function () {
      state.side = side;
      state.image = img;
      state.corners = window.CardWarp.guessCorners(img);
      $('camSide').textContent = ' ' + sideName(side);
      $('cornerSide').textContent = ' ' + sideName(side);
      showStep('corners');
      layoutCorners();
    };
    img.onerror = function () { alert(t('ocr.failed')); };
    img.src = src;
  }

  ['front', 'back'].forEach(function (side) {
    $('file' + side.charAt(0).toUpperCase() + side.slice(1)).addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { useImage(reader.result, side); };
      reader.readAsDataURL(file);
      e.target.value = '';
    });
  });

  var pickButtons = document.querySelectorAll('[data-action="sample"]');
  for (var b = 0; b < pickButtons.length; b++) {
    pickButtons[b].addEventListener('click', function (event) {
      var side = event.currentTarget.getAttribute('data-side');
      var canvas = window.SampleCard.render(side);
      useImage(canvas.toDataURL('image/jpeg', 0.9), side);
    });
  }

  /* ---------- camera ---------- */

  var stream = null;

  function stopCamera() {
    if (stream) {
      stream.getTracks().forEach(function (tr) { tr.stop(); });
      stream = null;
    }
    $('video').srcObject = null;
  }

  var cameraButtons = document.querySelectorAll('[data-action="camera"]');
  for (var c = 0; c < cameraButtons.length; c++) {
    cameraButtons[c].addEventListener('click', function (event) {
      state.side = event.currentTarget.getAttribute('data-side');
      $('camSide').textContent = ' ' + sideName(state.side);
      $('camError').classList.add('hidden');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        $('camError').classList.remove('hidden');
        showStep('camera');
        return;
      }
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        .then(function (s) {
          stream = s;
          $('video').srcObject = s;
          $('video').play();
          showStep('camera');
        })
        .catch(function () {
          $('camError').classList.remove('hidden');
          showStep('camera');
        });
    });
  }

  $('shootBtn').addEventListener('click', function () {
    var video = $('video');
    if (!video.videoWidth) return;
    var canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    var dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    stopCamera();
    useImage(dataUrl, state.side);
  });

  $('cancelCamBtn').addEventListener('click', function () {
    stopCamera();
    showStep('pick');
  });

  /* ---------- corner editor ---------- */

  var canvas = $('cornerCanvas');
  var ctx = canvas.getContext('2d');
  var dragging = -1;

  function layoutCorners() {
    if (!state.image) return;
    var wrapW = canvas.parentElement.clientWidth || 360;
    var scale = Math.min(1, wrapW / state.image.naturalWidth);
    canvas.width = Math.round(state.image.naturalWidth * scale);
    canvas.height = Math.round(state.image.naturalHeight * scale);
    renderCorners();
  }

  function renderCorners() {
    if (!state.image) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(state.image, 0, 0, canvas.width, canvas.height);
    if (!state.corners) return;
    var pts = state.corners.map(function (p) {
      return [p[0] * canvas.width, p[1] * canvas.height];
    });
    ctx.save();
    ctx.strokeStyle = '#2fbf9e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = 'rgba(47, 191, 158, 0.14)';
    ctx.fill();
    pts.forEach(function (p) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], 15, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 20, 23, 0.7)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#2fbf9e';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p[0], p[1], 4, 0, Math.PI * 2);
      ctx.fillStyle = '#2fbf9e';
      ctx.fill();
    });
    ctx.restore();
  }

  function pointerPos(e) {
    var rect = canvas.getBoundingClientRect();
    return [
      (e.clientX - rect.left) * (canvas.width / rect.width),
      (e.clientY - rect.top) * (canvas.height / rect.height)
    ];
  }

  function nearestCorner(pos) {
    var best = -1;
    var bestD = 40 * 40;
    state.corners.forEach(function (p, idx) {
      var dx = p[0] * canvas.width - pos[0];
      var dy = p[1] * canvas.height - pos[1];
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = idx; }
    });
    return best;
  }

  canvas.addEventListener('pointerdown', function (e) {
    if (!state.corners) return;
    dragging = nearestCorner(pointerPos(e));
    if (dragging >= 0) {
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
  });

  canvas.addEventListener('pointermove', function (e) {
    if (dragging < 0) return;
    var pos = pointerPos(e);
    state.corners[dragging] = [
      Math.max(0, Math.min(1, pos[0] / canvas.width)),
      Math.max(0, Math.min(1, pos[1] / canvas.height))
    ];
    renderCorners();
    e.preventDefault();
  });

  canvas.addEventListener('pointerup', function () { dragging = -1; });
  canvas.addEventListener('pointercancel', function () { dragging = -1; });

  window.addEventListener('resize', function () {
    if (state.image && !$('step-corners').classList.contains('hidden')) layoutCorners();
  });

  $('autoCornersBtn').addEventListener('click', function () {
    if (!state.image) return;
    state.corners = window.CardWarp.guessCorners(state.image);
    renderCorners();
  });

  $('backFromCornersBtn').addEventListener('click', function () { showStep('pick'); });

  /* ---------- read one side ---------- */

  $('nextBtn').addEventListener('click', function () {
    if (!state.image || !state.corners) return;
    var side = state.side;
    var px = state.corners.map(function (p) {
      return [p[0] * state.image.naturalWidth, p[1] * state.image.naturalHeight];
    });
    var warped = window.CardWarp.warp(state.image, px, RECT_W, RECT_H);
    if (!warped) {
      alert(t('ocr.failed'));
      return;
    }
    // Which way up is it? Matched from the card's printed corner features, not
    // from OCR: Arabic read upside down still looks like Arabic to a recogniser.
    var orientation = orientWarped(warped, side);
    var upright = orientation.rotation ? rotateCanvas(warped, orientation.rotation) : warped;
    state.sides[side].orientation = orientation;
    state.sides[side].prepared = window.CardWarp.prepare(upright, { scale: OCR_W / RECT_W });
    state.sides[side].bands = numberBands(upright);
    state.sides[side].scanned = true;
    showStep('result');
    renderNumber();
    renderSides();
    runOcr(side);
  });

  function orientWarped(canvas, side) {
    if (!window.IDOrient) return { rotation: 0, margin: 0 };
    var small = document.createElement('canvas');
    small.width = 400;
    small.height = Math.round(canvas.height * (400 / canvas.width));
    var ctx = small.getContext('2d');
    ctx.drawImage(canvas, 0, 0, small.width, small.height);
    try {
      return window.IDOrient.score(ctx.getImageData(0, 0, small.width, small.height), side);
    } catch (e) {
      return { rotation: 0, margin: 0 };
    }
  }

  /* Bands that can carry the 14-digit number, in card space: the top strip and
     the two short edges rotated to horizontal (on this card generation the
     number runs along a short edge). Full rectification resolution. */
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

  /* Dedicated number pass: digits only, one band at a time. A candidate is used
     only when it parses as a real Egyptian number. */
  function runNumberPass(side) {
    var bands = state.sides[side].bands || [];
    var best = null;
    var chain = Promise.resolve();
    bands.forEach(function (band) {
      chain = chain.then(function () {
        return window.IDOcr.recognize(band.canvas, { digitsOnly: true }).then(function (data) {
          var found = window.IDParse.findCandidates(data.text || '');
          found.forEach(function (c) {
            if (c.ok && !best) best = c;
          });
        }).catch(function () {});
      });
    });
    return chain.then(function () {
      if (!best) return;
      var input = $('numberInput');
      if (input && !window.IDParse.parse(input.value).ok) {
        input.value = best.number;
        state.numberFromImage = true;
        renderNumber();
      }
    });
  }

  function runOcr(side) {
    var prepared = state.sides[side].prepared;
    if (!prepared) return;
    var host = document.querySelector('[data-side-block="' + side + '"] .side-status');
    if (host) host.textContent = t('ocr.loading');

    window.IDOcr.recognize(prepared, {
      onProgress: function (m) {
        if (!m || !host) return;
        if (m.status === 'recognizing text') {
          host.textContent = t('ocr.working') + ' ' + Math.round((m.progress || 0) * 100) + '%';
        }
      }
    }).then(function (data) {
      applyResult(side, data);
      return runNumberPass(side);
    }).catch(function (err) {
      var node = document.querySelector('[data-side-block="' + side + '"] .side-status');
      if (node) node.textContent = t('ocr.failed');
      if (window.console) console.warn(err);
    });
  }

  function applyResult(side, data) {
    // Keep each line's vertical position: Tesseract can emit a whole column of
    // labels and then a whole column of values, and only geometry pairs them.
    var lines = (data.lines && data.lines.length)
      ? data.lines.map(function (l) {
          var box = l.bbox;
          return {
            text: l.text,
            x: box ? box.x0 : null,
            y: box ? (box.y0 + box.y1) / 2 : null
          };
        })
      : String(data.text || '').split('\n');

    var keys = side === 'front' ? window.IDFields.FRONT_KEYS : window.IDFields.BACK_KEYS;

    // Positional pass first: a real card prints no field labels, so geometry and
    // fixed vocabularies carry the read. The label pass stays as a fallback for
    // the printed specimens that do carry labels.
    var prepared = state.sides[side].prepared;
    var frame = { w: (prepared && prepared.width) || 0, h: (prepared && prepared.height) || 0 };
    var boxed = (data.lines || []).map(function (l) {
      var b = l.bbox || {};
      return {
        text: l.text,
        x: b.x0, y: b.y0,
        w: (b.x1 - b.x0) || 0, h: (b.y1 - b.y0) || 0
      };
    });
    var slotHits = (window.IDSlots && frame.w && frame.h)
      ? window.IDSlots.extract(boxed, side, frame)
      : {};

    var fields = window.IDFields.extract(lines, keys, true);
    Object.keys(slotHits).forEach(function (key) {
      var hit = slotHits[key];
      fields[key] = {
        value: hit.value,
        status: window.IDFields.statusFor(key, hit.value, false, true),
        source: hit.source
      };
    });

    // The number field's state comes from real structural validation, not a guess.
    // A number that is structurally valid but whose check digit disagrees is NOT
    // presented as read: one wrong digit is exactly what that warning catches.
    if (fields.number) {
      var parsed = window.IDParse.parse(fields.number.value);
      fields.number.status = (parsed.ok && parsed.warnings.length === 0) ? 'read' : 'check';
    }

    state.sides[side] = {
      fields: fields,
      raw: data.text || '',
      quality: Math.round(Number(data.confidence) || 0),
      scanned: true,
      prepared: state.sides[side].prepared,
      bands: state.sides[side].bands
    };

    if (!$('numberInput').value) {
      var found = window.IDParse.findCandidates(data.text || '').filter(function (c) { return c.ok; });
      if (found.length) {
        $('numberInput').value = found[0].number;
        state.numberFromImage = true;
        renderNumber();
      }
    }
    renderSides();
  }

  /* ---------- number panel ---------- */

  function renderNumber() {
    var input = $('numberInput');
    if (!input) return;
    var parsed = window.IDParse.parse(input.value);
    var status = $('statusLine');
    var list = $('errorList');
    var grid = $('parsedGrid');
    var note = $('checksumNote');

    list.innerHTML = '';
    grid.innerHTML = '';

    if (!parsed.digits) {
      status.textContent = '';
      status.className = 'status';
      note.classList.add('hidden');
      return;
    }

    if (parsed.ok && parsed.warnings.length) {
      status.textContent = t('result.checksumWarn');
      status.className = 'status warn';
    } else if (parsed.ok && state.numberFromImage) {
      status.textContent = t('result.fromImage');
      status.className = 'status warn';
    } else if (parsed.ok) {
      status.textContent = t('result.valid');
      status.className = 'status ok';
    } else {
      status.textContent = t('result.invalid');
      status.className = 'status bad';
      parsed.errors.forEach(function (err) {
        var li = document.createElement('li');
        li.textContent = err.text[state.lang];
        list.appendChild(li);
      });
    }

    if (!parsed.fields) {
      note.classList.add('hidden');
      return;
    }

    var f = parsed.fields;
    var cells = [
      { k: 'result.birth', v: f.birthDate ? formatDate(f.birthDate) : '—' },
      { k: 'result.age', v: f.age !== null ? String(f.age) + ' ' + t('result.years') : '—' },
      { k: 'result.gender', v: t(f.gender === 'male' ? 'result.male' : 'result.female') },
      {
        k: 'result.gov',
        v: f.governorate
          ? (state.lang === 'ar' ? (f.governorate.ar || '—') : (f.governorate.en || '—')) + ' (' + f.governorate.code + ')'
          : '—'
      },
      { k: 'result.serial', v: f.serial },
      { k: 'result.check', v: String(f.checkDigit) }
    ];
    cells.forEach(function (cell) {
      var box = el('div', 'cell');
      box.appendChild(el('span', 'k', t(cell.k)));
      box.appendChild(el('span', 'v', cell.v));
      grid.appendChild(box);
    });

    note.textContent = f.checksumMatch ? t('result.checksumOk') : t('result.checksumNote');
    note.classList.toggle('hidden', false);
  }

  function formatDate(iso) {
    var parts = iso.split('-');
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  /* ---------- side panels ---------- */

  function renderSides() {
    var host = $('sideCards');
    if (!host) return;
    host.className = 'sides';
    host.innerHTML = '';

    ['front', 'back'].forEach(function (side) {
      var data = state.sides[side];
      var block = el('div', 'side-card');
      block.setAttribute('data-side-block', side);

      var head = el('div', 'side-head');
      head.appendChild(el('h3', null, sideName(side)));
      if (data.scanned) {
        head.appendChild(el('span', 'hint', t('result.quality') + ' ' + data.quality + '%'));
      }
      block.appendChild(head);

      var actions = el('div', 'actions');
      var rescan = el('button', 'btn btn-ghost small', t(data.scanned ? 'result.rescan' : (side === 'front' ? 'result.scanFront' : 'result.scanBack')));
      rescan.type = 'button';
      rescan.addEventListener('click', function () { showStep('pick'); });
      actions.appendChild(rescan);
      block.appendChild(actions);

      if (!data.scanned) {
        block.appendChild(el('p', 'side-empty', t('side.empty')));
        host.appendChild(block);
        return;
      }

      var statusLine = el('p', 'hint side-status', '');
      block.appendChild(statusLine);

      var order = side === 'front' ? FRONT_ORDER : BACK_ORDER;
      var any = false;
      order.forEach(function (key) {
        var field = data.fields[key];
        if (!field) return;
        any = true;
        block.appendChild(fieldRow(side, key, field));
      });

      if (!any) {
        block.appendChild(el('p', 'side-warn', t('side.noFields')));
      }

      if (data.raw) {
        var raw = el('details', 'raw');
        var summary = el('summary', null, t('raw.show'));
        raw.appendChild(summary);
        raw.appendChild(el('pre', null, data.raw));
        block.appendChild(raw);
      }

      host.appendChild(block);
    });
  }

  function fieldRow(side, key, field) {
    var wrap = el('div', 'field' + (field.status === 'check' ? ' check' : ''));
    var head = el('div', 'field-head');
    head.appendChild(el('span', 'name', t('field.' + key)));
    var chip = el('span', 'chip-state' + (field.status === 'check' ? ' check' : ''),
      t(field.status === 'check' ? 'state.check' : 'state.read'));
    head.appendChild(chip);

    var input = document.createElement('input');
    input.type = 'text';
    input.value = field.value;
    input.addEventListener('input', function () {
      field.value = input.value;
      if (field.status === 'check') {
        field.status = 'read';
        wrap.classList.remove('check');
        chip.className = 'chip-state';
        chip.textContent = t('state.read');
      }
      if (key === 'number') {
        $('numberInput').value = input.value;
        state.numberFromImage = false;
        renderNumber();
      }
    });

    wrap.appendChild(head);
    wrap.appendChild(input);
    return wrap;
  }

  /* ---------- number input, reveal, export ---------- */

  $('numberInput').addEventListener('input', function () {
    state.numberFromImage = false;
    renderNumber();
  });

  $('revealBtn').addEventListener('click', function () {
    state.numberHidden = !state.numberHidden;
    $('numberInput').type = state.numberHidden ? 'password' : 'text';
    $('revealBtn').textContent = state.numberHidden ? t('result.showNumber') : t('result.hiddenNumber');
  });

  $('manualBtn').addEventListener('click', function () {
    var value = $('manualInput').value;
    if (!window.IDParse.normalize(value)) return;
    $('numberInput').value = value;
    showStep('result');
    renderNumber();
    renderSides();
  });

  $('againBtn').addEventListener('click', function () {
    stopCamera();
    state.image = null;
    state.corners = null;
    state.sides = { front: emptySide(), back: emptySide() };
    $('numberInput').value = '';
    $('manualInput').value = '';
    renderNumber();
    renderSides();
    showStep('pick');
  });

  function buildExport() {
    var parsed = window.IDParse.parse($('numberInput').value);
    var out = {
      tool: 'egyptian-id-card-reader',
      generatedAt: new Date().toISOString(),
      number: parsed.digits || null,
      structureValid: parsed.ok,
      errors: parsed.errors.map(function (e) { return e.code; }),
      birthDate: parsed.fields ? parsed.fields.birthDate : null,
      age: parsed.fields ? parsed.fields.age : null,
      gender: parsed.fields ? parsed.fields.gender : null,
      governorate: parsed.fields ? parsed.fields.governorate : null,
      serial: parsed.fields ? parsed.fields.serial : null,
      checkDigit: parsed.fields ? parsed.fields.checkDigit : null,
      checksumMatchesCommonScheme: parsed.fields ? parsed.fields.checksumMatch : null,
      front: {},
      back: {}
    };
    ['front', 'back'].forEach(function (side) {
      Object.keys(state.sides[side].fields).forEach(function (key) {
        var field = state.sides[side].fields[key];
        out[side][key] = {
          value: field.value,
          state: field.status,
          source: 'ocr-suggestion'
        };
      });
    });
    return out;
  }

  $('exportBtn').addEventListener('click', function () {
    var data = buildExport();
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'id-' + (data.number || 'card') + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  });

  $('copyBtn').addEventListener('click', function () {
    var text = JSON.stringify(buildExport(), null, 2);
    if (!navigator.clipboard || !navigator.clipboard.writeText) return;
    navigator.clipboard.writeText(text).then(function () {
      var btn = $('copyBtn');
      var old = btn.textContent;
      btn.textContent = t('result.copied');
      setTimeout(function () { btn.textContent = old; }, 1400);
    }, function () {});
  });

  /* ---------- boot ---------- */

  $('langBtn').addEventListener('click', function () {
    state.lang = state.lang === 'ar' ? 'en' : 'ar';
    applyLang();
  });

  $('manualInput').setAttribute('data-i18n-ph', 'pick.numberPlaceholder');
  applyLang();
  showStep('pick');
})();
