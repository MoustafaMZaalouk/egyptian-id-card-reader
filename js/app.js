/* UI wiring. Everything runs locally: the photo is drawn to a canvas, corrected,
   preprocessed and read by tesseract.js in the page. Nothing is uploaded. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var FIELD_ORDER = ['name', 'address', 'birthPlace', 'job', 'marital', 'religion', 'issue', 'expiry'];
  var RECT_W = 1000;
  var RECT_H = 632; // Egyptian ID card is 85.6 x 54 mm

  var state = {
    lang: 'ar',
    image: null,
    corners: null,      // normalised [ [x,y] x4 ] in TL, TR, BR, BL order
    rectified: null,    // canvas
    prepared: null,     // canvas fed to OCR
    ocr: null,          // { fields, number, raw, overall }
    fieldValues: {},    // editable values shown in the result
    numberHidden: false,
    numberFromImage: false,
    busy: false
  };

  /* ---------- language ---------- */

  function t(key) {
    var dict = window.ID_I18N[state.lang] || {};
    return dict[key] !== undefined ? dict[key] : key;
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
    var inputs = document.querySelectorAll('[data-i18n-ph]');
    for (var j = 0; j < inputs.length; j++) {
      inputs[j].setAttribute('placeholder', t(inputs[j].getAttribute('data-i18n-ph')));
    }
    $('revealBtn').textContent = state.numberHidden ? t('result.showNumber') : t('result.hiddenNumber');
    if (state.image) renderCorners();
    renderResult();
    renderFields();
  }

  /* ---------- steps ---------- */

  function showStep(name) {
    ['step-pick', 'step-camera', 'step-corners', 'step-result'].forEach(function (id) {
      $(id).classList.toggle('hidden', id !== 'step-' + name);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- image intake ---------- */

  function useImage(src) {
    var img = new Image();
    img.onload = function () {
      state.image = img;
      state.rectified = null;
      state.prepared = null;
      state.ocr = null;
      state.fieldValues = {};
      state.numberFromImage = false;
      $('numberInput').value = '';
      $('ocrFields').innerHTML = '';
      $('rawText').textContent = '';
      $('rawWrap').classList.add('hidden');
      $('previewWrap').classList.add('hidden');
      state.corners = window.CardWarp.guessCorners(img);
      showStep('corners');
      layoutCorners();
    };
    img.onerror = function () { alert(t('err.noimage')); };
    img.src = src;
  }

  $('fileInput').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { useImage(reader.result); };
    reader.readAsDataURL(file);
    e.target.value = '';
  });

  $('sampleBtn').addEventListener('click', function () {
    // Drawn in the page from invented data, so the repo ships no card image.
    if (window.SampleCard) {
      useImage(window.SampleCard.render().toDataURL('image/jpeg', 0.9));
    } else {
      useImage('assets/sample-card.png');
    }
  });

  /* camera */
  var stream = null;

  function stopCamera() {
    if (stream) {
      stream.getTracks().forEach(function (tr) { tr.stop(); });
      stream = null;
    }
    $('video').srcObject = null;
  }

  $('cameraBtn').addEventListener('click', function () {
    $('camError').classList.add('hidden');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('camError').classList.remove('hidden');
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

  $('shootBtn').addEventListener('click', function () {
    var video = $('video');
    if (!video.videoWidth) return;
    var c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    var dataUrl = c.toDataURL('image/jpeg', 0.92);
    stopCamera();
    useImage(dataUrl);
  });

  $('cancelCamBtn').addEventListener('click', function () {
    stopCamera();
    showStep('pick');
  });

  /* ---------- corner editor ---------- */

  var canvas = $('cornerCanvas');
  var ctx = canvas.getContext('2d');
  var viewScale = 1;
  var dragging = -1;

  function layoutCorners() {
    if (!state.image) return;
    var wrapW = canvas.parentElement.clientWidth || 360;
    viewScale = Math.min(1, wrapW / state.image.naturalWidth);
    canvas.width = Math.round(state.image.naturalWidth * viewScale);
    canvas.height = Math.round(state.image.naturalHeight * viewScale);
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
    ctx.strokeStyle = '#4db6ac';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = 'rgba(77, 182, 172, 0.14)';
    ctx.fill();
    pts.forEach(function (p) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], 15, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(11, 15, 20, 0.65)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#4db6ac';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p[0], p[1], 4, 0, Math.PI * 2);
      ctx.fillStyle = '#4db6ac';
      ctx.fill();
    });
    ctx.restore();
  }

  function pointerPos(e) {
    var rect = canvas.getBoundingClientRect();
    var x = (e.clientX - rect.left) * (canvas.width / rect.width);
    var y = (e.clientY - rect.top) * (canvas.height / rect.height);
    return [x, y];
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
    var pos = pointerPos(e);
    dragging = nearestCorner(pos);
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

  $('backFromCornersBtn').addEventListener('click', function () {
    showStep('pick');
  });

  /* ---------- read ---------- */

  $('nextBtn').addEventListener('click', function () {
    if (!state.image || !state.corners) return;
    var px = state.corners.map(function (p) {
      return [p[0] * state.image.naturalWidth, p[1] * state.image.naturalHeight];
    });
    var warped = window.CardWarp.warp(state.image, px, RECT_W, RECT_H);
    if (!warped) {
      alert(t('ocr.failed'));
      return;
    }
    state.rectified = warped;
    var scale = 1600 / RECT_W;
    state.prepared = window.CardWarp.prepare(warped, { scale: scale });
    state.ocr = null;
    state.fieldValues = {};
    state.numberFromImage = false;
    showStep('result');
    renderPreview();
    renderFields();
    renderResult();
    if (!$('numberInput').value) $('numberInput').focus();
    runOcr();
  });

  function renderPreview() {
    var preview = $('previewCanvas');
    if (!state.rectified) return;
    preview.width = 640;
    preview.height = Math.round(640 * RECT_H / RECT_W);
    var pctx = preview.getContext('2d');
    pctx.drawImage(state.rectified, 0, 0, preview.width, preview.height);
    $('previewWrap').classList.remove('hidden');
  }

  function setOcrStatus(text) {
    $('ocrStatus').textContent = text;
  }

  function runOcr() {
    if (!state.prepared) return;
    setOcrStatus(t('ocr.loading'));
    window.IDOcr.recognize(state.prepared, {
      onProgress: function (m) {
        if (!m) return;
        if (m.status === 'loading tesseract core' || m.status === 'loading language traineddata') {
          setOcrStatus(t('ocr.loading') + ' ' + Math.round((m.progress || 0) * 100) + '%');
        } else if (m.status === 'recognizing text') {
          setOcrStatus(t('ocr.working') + ' ' + Math.round((m.progress || 0) * 100) + '%');
        }
      }
    }).then(function (data) {
      applyOcr(data, false);
      setOcrStatus(t('ocr.done'));
    }).catch(function (err) {
      setOcrStatus(t('ocr.failed'));
      $('digitPassBtn').classList.remove('hidden');
      if (window.console) console.warn(err);
    });
  }

  function applyOcr(data, digitsOnly) {
    var extracted = window.IDOcr.extractFields(data);
    if (digitsOnly) {
      var found = window.IDParse.findCandidates(extracted.raw || '').filter(function (c) { return c.ok; });
      if (found.length) {
        setNumberFromImage(found[0].number);
      }
      return;
    }
    state.ocr = extracted;
    if (extracted.number && extracted.number.value) {
      setNumberFromImage(extracted.number.value);
    }
    FIELD_ORDER.forEach(function (key) {
      if (extracted.fields[key] && !state.fieldValues[key]) {
        state.fieldValues[key] = extracted.fields[key].value;
      }
    });
    renderFields();
    renderResult();
    var raw = $('rawText');
    raw.textContent = extracted.raw || '';
    $('rawWrap').classList.toggle('hidden', !extracted.raw);
    if (!extracted.number) $('digitPassBtn').classList.remove('hidden');
  }

  function setNumberFromImage(number) {
    var input = $('numberInput');
    if (input.value && window.IDParse.normalize(input.value).length === 14) return;
    input.value = number;
    state.numberFromImage = true;
    renderResult();
  }

  $('digitPassBtn').addEventListener('click', function () {
    if (!state.prepared) return;
    setOcrStatus(t('ocr.working'));
    window.IDOcr.recognize(state.prepared, { digitsOnly: true }).then(function (data) {
      applyOcr(data, true);
      setOcrStatus(t('ocr.digitPassDone'));
    }).catch(function () {
      setOcrStatus(t('ocr.failed'));
    });
  });

  /* ---------- result rendering ---------- */

  function currentParsed() {
    return window.IDParse.parse($('numberInput').value);
  }

  function renderResult() {
    var input = $('numberInput');
    if (!input) return;
    var parsed = currentParsed();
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

    if (parsed.ok && state.numberFromImage) {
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
        v: f.governorate ? (state.lang === 'ar' ? (f.governorate.ar || '—') : (f.governorate.en || '—')) + ' (' + f.governorate.code + ')' : '—'
      },
      { k: 'result.serial', v: f.serial },
      {
        k: 'result.check',
        v: String(f.checkDigit),
        cls: f.checksumMatch ? '' : 'warn'
      }
    ];
    cells.forEach(function (c) {
      var div = document.createElement('div');
      div.className = 'cell' + (c.cls ? ' ' + c.cls : '');
      var k = document.createElement('span');
      k.className = 'k';
      k.textContent = t(c.k);
      var v = document.createElement('span');
      v.className = 'v';
      v.textContent = c.v;
      div.appendChild(k);
      div.appendChild(v);
      grid.appendChild(div);
    });

    var checkNote = f.checksumMatch ? t('result.checksumOk') : t('result.checksumBad');
    var checkCell = document.createElement('p');
    checkCell.className = 'hint';
    checkCell.textContent = checkNote;
    grid.appendChild(checkCell);
    note.classList.toggle('hidden', f.checksumMatch);
  }

  function formatDate(iso) {
    var parts = iso.split('-');
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  function renderFields() {
    var host = $('ocrFields');
    if (!host) return;
    host.innerHTML = '';
    var ocr = state.ocr;
    if (!ocr) return;
    if (!Object.keys(state.fieldValues).length) {
      var empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = t('result.noOcr');
      host.appendChild(empty);
      return;
    }
    FIELD_ORDER.forEach(function (key) {
      var value = state.fieldValues[key];
      if (!value) return;
      var conf = (ocr.fields[key] && ocr.fields[key].confidence) || 0;
      var wrap = document.createElement('div');
      wrap.className = 'field';

      var head = document.createElement('div');
      head.className = 'field-head';
      var name = document.createElement('span');
      name.className = 'name';
      name.textContent = t('field.' + key);
      var badge = document.createElement('span');
      badge.className = 'badge ' + (conf >= 75 ? 'good' : 'low');
      badge.textContent = t('result.confidence') + ' ' + conf + '% — ' + t('result.review');
      head.appendChild(name);
      head.appendChild(badge);

      var input = document.createElement('input');
      input.type = 'text';
      input.value = value;
      input.addEventListener('input', function () {
        state.fieldValues[key] = input.value;
      });

      wrap.appendChild(head);
      wrap.appendChild(input);
      host.appendChild(wrap);
    });
  }

  /* ---------- number input, reveal, export ---------- */

  $('numberInput').addEventListener('input', function () {
    state.numberFromImage = false;
    renderResult();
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
    state.ocr = null;
    state.fieldValues = {};
    $('ocrFields').innerHTML = '';
    $('previewWrap').classList.add('hidden');
    $('rawWrap').classList.add('hidden');
    showStep('result');
    renderFields();
    renderResult();
  });

  $('againBtn').addEventListener('click', function () {
    stopCamera();
    showStep('pick');
    $('numberInput').value = '';
    $('manualInput').value = '';
    state.ocr = null;
    state.fieldValues = {};
    $('ocrFields').innerHTML = '';
  });

  function buildExport() {
    var parsed = currentParsed();
    var fields = {};
    FIELD_ORDER.forEach(function (key) {
      if (state.fieldValues[key]) {
        fields[key] = {
          value: state.fieldValues[key],
          confidence: (state.ocr && state.ocr.fields[key] && state.ocr.fields[key].confidence) || null,
          source: 'ocr-suggestion'
        };
      }
    });
    return {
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
      fields: fields,
      ocrText: (state.ocr && state.ocr.raw) || ''
    };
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
    var done = function () {
      var btn = $('copyBtn');
      var old = btn.textContent;
      btn.textContent = t('result.copied');
      setTimeout(function () { btn.textContent = old; }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {});
    }
  });

  /* ---------- boot ---------- */

  $('langBtn').addEventListener('click', function () {
    state.lang = state.lang === 'ar' ? 'en' : 'ar';
    applyLang();
  });

  // Keep the placeholder text bilingual.
  $('manualInput').setAttribute('data-i18n-ph', 'pick.numberPlaceholder');
  applyLang();
  showStep('pick');
})();
