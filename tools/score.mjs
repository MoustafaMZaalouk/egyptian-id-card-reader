/* Measure the reader on synthetic card photos, field by field.
 *
 * It runs the code the page actually ships: js/warp.js for the corner guess and
 * the perspective correction, js/orient.js for which way up the card is,
 * js/bands.js for the number bands, js/slots.js and js/fields.js for the
 * extraction, and tesseract.js with the same Arabic model (tessdata_best) the
 * page downloads. Only the canvas element is supplied by node-canvas instead of
 * a browser.
 *
 * What it measures: correctness per field against the truth the renderer used,
 * not whether some text merely appeared somewhere.
 * What it does NOT measure: real cards. The samples are invented renders
 * (tools/render_samples.py), so they lack the security printing, the microdots
 * and the print quality of a real card, and the layout is my own reading of one.
 *
 *   node tools/score.mjs --samples /tmp/id-samples [--json out.json]
 */
import { createCanvas, loadImage } from 'canvas';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
// Load tesseract.js before the window shim: it decides "browser or node" by
// looking for a global window, and it must take the node path here.
const { createWorker } = require('tesseract.js');

globalThis.window = globalThis;
globalThis.document = {
  location: { href: 'file:///workspace/' },
  createElement(tag) {
    if (tag !== 'canvas') throw new Error('shim only makes canvases: ' + tag);
    return createCanvas(1, 1);
  }
};

require('../js/warp.js');
const warp = globalThis.CardWarp;
const orient = require('../js/orient.js');
const bands = require('../js/bands.js');
const slots = require('../js/slots.js');
const fields = require('../js/fields.js');
const idparse = require('../js/id-parse.js');
const digits = require('../js/digits.js');
const pipeline = require('../js/pipeline.js');
// The page gets these from its script tags; here they are handed over the same
// way so js/pipeline.js runs unchanged.
globalThis.IDSlots = slots;
globalThis.IDFields = fields;
globalThis.IDParse = idparse;
globalThis.IDDigits = digits;
globalThis.IDPipeline = pipeline;

const RECT_W = 3200;
const RECT_H = 2022;
const OCR_W = 2000;

const FRONT_KEYS = ['number', 'name', 'address', 'gender', 'religion', 'marital', 'job'];
const BACK_KEYS = ['number', 'job', 'employer', 'marital', 'religion', 'spouse', 'issue', 'issueDate', 'expiry'];
const DATE_KEYS = { issueDate: 1, expiry: 1 };

const AR = '٠١٢٣٤٥٦٧٨٩';

function toAsciiDigits(s) {
  let out = '';
  for (const c of String(s || '')) {
    const i = AR.indexOf(c);
    out += i >= 0 ? String(i) : c;
  }
  return out;
}

function norm(s) {
  return toAsciiDigits(s)
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200e\u200f\u202a-\u202e]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[،,.:؛;'"()\[\]{}\-–—_/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function digitsOf(s) {
  return toAsciiDigits(s).replace(/[^0-9]/g, '');
}

function compare(key, got, want) {
  const g = String(got || '').trim();
  const w = String(want || '').trim();
  if (!g) return 'missing';
  if (!w) return 'n/a';
  if (DATE_KEYS[key]) return digitsOf(g) === digitsOf(w) ? 'correct' : 'wrong';
  return norm(g) === norm(w) ? 'correct' : 'wrong';
}

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : def;
}

async function loadPhoto(file) {
  const img = await loadImage(file);
  const c = createCanvas(img.width, img.height);
  c.getContext('2d').drawImage(img, 0, 0);
  c.naturalWidth = img.width;
  c.naturalHeight = img.height;
  return c;
}

async function main() {
  const sampleDir = arg('samples', '/tmp/id-samples');
  const outJson = arg('json', '');
  const only = arg('only', '');
  const langDir = arg('lang-dir', process.env.LANG_DIR || '/tmp/tessdata-best');
  const truthAll = JSON.parse(fs.readFileSync(path.join(sampleDir, 'truth.json'), 'utf8'));

  const worker = await createWorker('ara', 1, { langPath: langDir, gzip: false, cacheMethod: 'none' });
  await worker.setParameters({ tessedit_pageseg_mode: '3' });

  const results = [];
  for (const file of Object.keys(truthAll).sort()) {
    if (only && !file.includes(only)) continue;
    const truth = truthAll[file];
    const side = truth.side;
    const t0 = Date.now();
    const photo = await loadPhoto(path.join(sampleDir, file));
    const corners = warp.guessCorners(photo);
    const px = corners.map((p) => [p[0] * photo.width, p[1] * photo.height]);
    const warped = warp.warp(photo, px, RECT_W, RECT_H);

    const small = createCanvas(400, Math.round((warped.height * 400) / warped.width));
    small.getContext('2d').drawImage(warped, 0, 0, small.width, small.height);
    const sc = small.getContext('2d');
    const orientation = orient.score(sc.getImageData(0, 0, small.width, small.height), side);

    // As shipped: rotate by what the layout template decided.
    const shipped = orientation.rotation ? bands.rotateCanvas(warped, orientation.rotation) : warped;
    const preparedShipped = warp.prepare(shipped, { scale: OCR_W / RECT_W });
    const frame = { w: preparedShipped.width, h: preparedShipped.height };
    await worker.setParameters({ tessedit_char_whitelist: '' });
    const shippedData = (await worker.recognize(preparedShipped.toBuffer('image/png'), {}, { blocks: true })).data;
    const shippedFields = pipeline.merge(side, shippedData, frame);

    // Control: the same photo with the card assumed upright, which separates an
    // orientation mistake from an OCR or extraction mistake.
    const preparedUpright = warp.prepare(warped, { scale: OCR_W / RECT_W });
    const uprightData = (await worker.recognize(preparedUpright.toBuffer('image/png'), {}, { blocks: true })).data;
    const uprightFields = pipeline.merge(side, uprightData, frame);

    // Number pass: digits only, one band at a time, first candidate that parses.
    let numberFromBands = '';
    let numberFromGlyphs = '';
    let glyphDigits = [];
    for (const band of bands.numberBands(shipped)) {
      if (!numberFromGlyphs) {
        const g = digits.read(band.canvas);
        if (process.env.SCORE_DEBUG) console.log('[band]', band.canvas.width, band.canvas.height, JSON.stringify(g.candidates), g.digits.length);
        glyphDigits = glyphDigits.length ? glyphDigits : g.digits;
        let pick = null;
        for (const cand of (g.candidates || [])) {
          const parsed = idparse.parse(cand);
          if (!parsed.ok) continue;
          if (!parsed.warnings.length) { pick = parsed; break; }
          if (!pick) pick = parsed;
        }
        if (pick) numberFromGlyphs = pick.digits;
        if (process.env.SCORE_DEBUG) console.log('[pick]', pick && pick.number, 'fromGlyphs', numberFromGlyphs);
      }
      await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '0123456789' + AR });
      const d = (await worker.recognize(band.canvas.toBuffer('image/png'), {}, { blocks: true })).data;
      const found = idparse.findCandidates(d.text || '').filter((c) => c.ok);
      if (found.length && !numberFromBands) numberFromBands = found[0].number;
    }
    await worker.setParameters({ tessedit_pageseg_mode: '3', tessedit_char_whitelist: '' });

    const keys = side === 'front' ? FRONT_KEYS : BACK_KEYS;
    const shippedScore = {};
    const uprightScore = {};
    for (const key of keys) {
      const want = truth.fields[key];
      shippedScore[key] = {
        verdict: compare(key, shippedFields[key] && shippedFields[key].value, want),
        got: (shippedFields[key] && shippedFields[key].value) || '',
        want: want || ''
      };
      uprightScore[key] = {
        verdict: compare(key, uprightFields[key] && uprightFields[key].value, want),
        got: (uprightFields[key] && uprightFields[key].value) || '',
        want: want || ''
      };
    }
    // The number field as the page fills it: structural parse of the read text,
    // with the dedicated band pass as the fallback.
    // The page's own rule: a number the OCR text produced is kept only if it
    // parses structurally; otherwise the dedicated band pass fills it in.
    const ocrShipped = shippedFields.number && shippedFields.number.value;
    const ocrShippedParsed = ocrShipped ? idparse.parse(ocrShipped) : null;
    const numberShipped = (ocrShippedParsed && ocrShippedParsed.ok)
      ? ocrShipped
      : (numberFromGlyphs || numberFromBands || ocrShipped || '');
    if (process.env.SCORE_DEBUG) console.log('[num]', JSON.stringify({ ocrShipped, numberFromGlyphs, numberFromBands, numberShipped }));
    shippedScore.number = {
      verdict: compare('number', numberShipped, truth.fields.number),
      got: numberShipped,
      want: truth.fields.number
    };
    const ocrUpright = uprightFields.number && uprightFields.number.value;
    const ocrUprightParsed = ocrUpright ? idparse.parse(ocrUpright) : null;
    const numberUpright = (ocrUprightParsed && ocrUprightParsed.ok)
      ? ocrUpright
      : (numberFromGlyphs || numberFromBands || ocrUpright || '');
    uprightScore.number = {
      verdict: compare('number', numberUpright, truth.fields.number),
      got: numberUpright,
      want: truth.fields.number
    };

    results.push({
      file, card: truth.card, layout: truth.layout, side,
      orientation,
      shipped: shippedScore,
      upright: uprightScore,
      glyphDigits,
      rawText: { shipped: shippedData.text, upright: uprightData.text },
      seconds: Math.round((Date.now() - t0) / 100) / 10
    });
    const verdicts = keys.map((k) => shippedScore[k].verdict);
    console.log(`${file} orient=${orientation.rotation}(${orientation.margin.toFixed(2)}) ` +
      `shipped[${verdicts.map((v, i) => keys[i] + ':' + v[0]).join(' ')}] ${results[results.length - 1].seconds}s`);
  }
  await worker.terminate();

  const keys = FRONT_KEYS.concat(BACK_KEYS.filter((k) => !FRONT_KEYS.includes(k)));
  const tally = (which) => {
    const out = {};
    for (const r of results) {
      for (const key of Object.keys(r[which])) {
        const v = r[which][key].verdict;
        if (v === 'n/a') continue;
        out[key] = out[key] || { correct: 0, wrong: 0, missing: 0 };
        out[key][v]++;
      }
    }
    return out;
  };

  const shippedTally = tally('shipped');
  const uprightTally = tally('upright');
  console.log('\nfield            shipped c/w/m      upright c/w/m');
  for (const key of keys) {
    const s = shippedTally[key], u = uprightTally[key];
    if (!s && !u) continue;
    const f = (t) => (t ? `${t.correct}/${t.wrong}/${t.missing}` : '-');
    console.log(`${key.padEnd(16)} ${f(s).padEnd(18)} ${f(u)}`);
  }
  const orientRight = results.filter((r) => r.orientation.rotation === 0).length;
  console.log(`\norientation correct: ${orientRight}/${results.length}`);
  console.log(`sides: ${results.length}, total time: ${Math.round(results.reduce((a, r) => a + r.seconds, 0))}s`);

  if (outJson) fs.writeFileSync(outJson, JSON.stringify({ results, shippedTally, uprightTally }, null, 1));
  console.log('\nnumber pass per side:');
  for (const r of results) {
    console.log(`  ${r.file}: band=${r.shipped.number.got || '-'} want=${r.shipped.number.want} ${r.shipped.number.verdict}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
