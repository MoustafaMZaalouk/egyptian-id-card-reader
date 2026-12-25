# Egyptian national ID card reader

Reads an Egyptian national ID card (الرقم القومي) from a photo and pulls the data
out of it. One static page, no build step, no server, no account: the photo never
leaves the device.

**Live page:** https://moustafamzaalouk.github.io/egyptian-id-card-reader/

Arabic interface first, English one tap away. Works on a phone in landscape or
portrait, and in a desktop browser.

| Front | Back |
| --- | --- |
| ![Front side after a run on the sample card](docs/screenshot-front.png) | ![Back side, two fields flagged yellow](docs/screenshot-back.png) |

*Screenshots from real runs on the built-in sample cards, which are drawn in the
page from invented data. Front: the number was read from the image, parsed, and
the name and address came out right. Back: the fields are wrong in the way the
numbers above describe - and the expiry, though mangled, still passed the date
shape test and shows as read, which is a known gap in the review rule rather than
the rule working.*

---

## The honest summary

There are two layers, and they are not equally good.

| Layer | How it works | How reliable |
| --- | --- | --- |
| The 14-digit number | Parsed arithmetically: century, birth date, governorate, sex, check digit | **Exact.** No OCR involved. |
| Name, address, other printed fields (front and back) | tesseract.js with the Arabic model, in the browser | **Weak.** Suggestions only, flagged for review when the content looks wrong. |

Measured on 8 synthetic card images (see [Accuracy](#accuracy-what-we-actually-measured)):
the 14-digit number comes out exactly **2/8** times, the name **4/4**, the address
**0/4**. The number is still a field to check and correct by hand; the parsed panel
below it is then exact. OCR is there to save you typing a name, not to replace
checking it.

If you want automatic reading of the printed fields to be dependable, browser
Arabic OCR is the wrong tool. The realistic alternatives are an Android build
using Google ML Kit's on-device text recognition (much stronger on Arabic than
Tesseract), or a server-side OCR service. Neither is in this version, and the
README will not pretend otherwise.

---

## What the number contains

Fourteen digits, five fields:

```
C  YYMMDD  GG  SSSS  K
```

| Digits | Meaning |
| --- | --- |
| 1 | Century of birth: `2` = 1900-1999, `3` = 2000-2099 |
| 2-7 | Date of birth, `YYMMDD` |
| 8-9 | Governorate code (see below) |
| 10-13 | Serial; the last of these (digit 13) is odd for male, even for female |
| 14 | Check digit |

The app validates the structure: exactly 14 digits, a known century digit, a real
calendar date that is not in the future, and an assigned governorate code. When
one of those fails it says which one, in the language of the interface, instead
of guessing.

### Governorate codes

`01` Cairo, `02` Alexandria, `03` Port Said, `04` Suez, `11` Damietta,
`12` Dakahlia, `13` Sharqia, `14` Qalyubia, `15` Kafr El Sheikh, `16` Gharbia,
`17` Monufia, `18` Beheira, `19` Ismailia, `21` Giza, `22` Beni Suef, `23` Faiyum,
`24` Minya, `25` Asyut, `26` Sohag, `27` Qena, `28` Aswan, `29` Luxor,
`31` Red Sea, `32` New Valley, `33` Matrouh, `34` North Sinai,
`35` South Sinai, `88` born abroad.

Source: the table in [baselprof2020/egyptian-national-id](https://github.com/baselprof2020/egyptian-national-id)
(`src/egyptian_national_id/core.py`, MIT licence), which matches the codes used by
several other public parsers. Note the gaps: `05`-`10`, `20` and `30` are not
assigned.

### The check digit

**There is no officially published check-digit algorithm for the Egyptian
national ID.** What exists is a widely copied community reverse-engineering:

```
weights = [2,7,6,5,4,3,2,7,6,5,4,3,2]   over digits 1-13
check   = 11 - (sum mod 11),  with 10 and 11 mapped to 0
```

This app computes it and shows the result as a **hint, never as a rejection**.
That is deliberate: the scheme disagrees with numbers in circulation. Two
documented examples:

- `29902140100115` - the scheme produces a different 14th digit than the number
  carries ([egyptian-id-dotnet README](https://github.com/AhmedMohamedGaber/egyptian-id-dotnet)).
- `30101010123458` - the scheme computes `9` for the first 13 digits, the number
  ends in `8` ([Egypt.Net.Core README](https://github.com/abdulrhmanhossam/egypt-net-core)).

So a mismatch is shown in amber as "does not match the common scheme", and the
number is still treated as structurally valid. If you know of an official
algorithm, please open an issue.

---

## The review rule (the yellow state)

Every OCR field is editable and carries one of two states:

- **yellow background, yellow border, yellow "راجعها" chip** — do not trust it yet.
- **grey "مقروءة" chip** — nothing in the content looked wrong.

The test is content-based and identical to the Android build:

- the value is shorter than three characters;
- the value is itself another label (a misread line);
- Latin letters inside a field that should be Arabic (name, address, place of
  birth, job, employer, spouse);
- digits inside a name or a spouse name;
- the same label was read twice with different values;
- a date field whose value is not date-shaped;
- the number field, when the digits do not pass structural validation.

Editing a field clears its yellow state, because you have looked at it. The page
quality figure next to each side ("جودة القراءة 76%") is Tesseract's own mean
confidence for that image, not a per-field probability.

## Front and back are read separately

Each side has its own capture, its own corner correction, its own OCR pass and its
own field set:

- **Front:** name, address, place of birth, sex, religion, marital status, job.
- **Back:** job/employer, marital status, religion, spouse name, issuing office,
  issue date, expiry.

Because Tesseract often emits a whole column of labels and then a whole column of
values, the extractor keeps every line's vertical position and orders the lines by
row before pairing label with value. Reading order alone pairs the wrong ones -
that was the difference between two correct fields and eight on the sample back.

---

## Accuracy: what we actually measured

Two tools, both in `tools/`, and both run against **synthetic cards only**:
invented names, addresses, numbers and dates, drawn by `tools/render_samples.py`
and photographed with tilt, perspective, blur, JPEG loss, noise and uneven light.

`tools/score.mjs` runs the code the page ships - the corner guess, the 3200 px
perspective correction, the orientation template, the band crops, the slot and
label readers - with tesseract.js and the same Arabic model, then compares each
field with the truth the renderer used. Correctness, not "something appeared".

Eight sides, sixty field instances, about 28 seconds:

| field | correct / wrong / missing | |
| --- | --- | --- |
| number | **2 / 2 / 4** | read glyph by glyph, see below |
| name | 4 / 0 / 0 | |
| address | 0 / 4 / 0 | every one off by a misread Arabic-Indic digit inside it |
| job | 1 / 3 / 4 | the front has no job slot; found only when labels are printed |
| employer | 1 / 3 / 0 | |
| marital | 5 / 0 / 3 | |
| religion | 4 / 1 / 3 | |
| gender | 2 / 0 / 2 | |
| spouse | 2 / 2 / 0 | |
| issue office | 4 / 0 / 0 | |
| issue date | 0 / 2 / 2 | |
| expiry | 0 / 4 / 0 | dates come out mangled; flagged yellow, never passed off as read |

Orientation was right on 8 of 8 sides, and the "as shipped" and "forced upright"
columns of the harness are identical, so orientation is no longer what costs
reads.

### Why the number needed its own reader

Tesseract's Arabic model cannot name Arabic-Indic digits. Measured
(`tools/digit_classes_probe.py`), asked to read one isolated, padded glyph at a
time:

```
Arabic-Indic ٠-٩ with the Arabic model : 1 of 10 correct
Latin digits 0-9 with the same model   : 10 of 10 correct
Arabic-Indic ٠-٩ with the English model: 0 of 10 correct
```

So resolution and the choice of Arabic model were never the problem: the digit
classes themselves are. `js/digits.js` reads the number the other way round. The
band is binarised, split into glyphs, and each glyph is compared with templates of
٠-٩ rendered in the page's own font at run time. The assembled number is then
validated exactly as before - checksum, birth date, governorate - so a misread
digit shows up as a yellow field, never as a silent wrong value.

That took the number from 0 of 8 to 2 of 8 on these samples, and both of those are
front sides; it is the part that still needs work. The failures are segmentation,
not classification: on a soft photo two glyphs touch and merge, or one is cut in
half, and the line no longer has fourteen members.

### Caveats, in both directions

- These are **synthetic renders, not photographs of real cards**. They carry no
  security printing, no microdots, no laminate glare from a real lamp, and the
  layout is our own reading of one card generation.
- The print is clean and large, so these numbers are a **floor for layout and OCR
  behaviour**, not a promise about a real card.
- The back side is read row by row in the order the card prints its fields, which
  is an assumption about the card, not a measured fact.

Rerun it yourself:

```bash
npm install tesseract.js canvas        # in the repository root
python3 tools/render_samples.py --out /tmp/id-samples
curl -L -o /tmp/tessdata-best/ara.traineddata \
  https://github.com/tesseract-ocr/tessdata_best/raw/main/ara.traineddata
LANG_DIR=/tmp/tessdata-best node tools/score.mjs --samples /tmp/id-samples
```

---

## How it works

1. **Intake.** Camera (`getUserMedia`) or a file. Nothing is uploaded.
2. **Corners.** The card's four corners are guessed (Otsu threshold on a
   downscaled copy, then the four extreme points of the bright mask) and drawn as
   draggable handles. The guess is a starting point, not an answer.
3. **Perspective correction.** A homography maps the quadrilateral to a
   3200x2022 rectangle (the card is 85.6x54 mm), sampled bilinearly. The size
   matters: at 1000 px the 14-digit number's digit line is only 8-11 px tall,
   which no engine resolves. The general pass then works on a 2000 px copy; the
   number pass uses the full rectification.
4. **Preprocessing.** Grayscale, 2nd/98th percentile contrast stretch, upscale to
   1600 px wide.
5. **OCR.** [tesseract.js](https://github.com/naptha/tesseract.js) 5.1.1 with the
   `ara` model from `tessdata_best` - the most accurate of the three official
   Arabic models, and the same file the Android build ships - loaded from a CDN on
   first use (12.6 MB, pinned to a commit, then cached by the browser). A separate
   digits-only pass runs on the number bands.
6. **The number.** Read glyph by glyph against locally rendered templates, then
   validated: checksum, birth date, governorate. See
   [Why the number needed its own reader](#why-the-number-needed-its-own-reader).
7. **Number pass.** The 14-digit number gets its own pass: the top strip and
   both short edges, rotated to horizontal, read digits-only, and a candidate is
   kept only when it parses as a real number.
8. **Field extraction.** Two passes. The first is positional: a real Egyptian
   card prints **no field labels**, so words are assigned to the field whose
   region of the card they fall in (`js/slots.js`), and the three fields with a
   fixed vocabulary - religion, marital status, gender - are read by the word
   itself. Numbers and dates are found by shape anywhere on the side. The second
   pass is the older label matcher (`js/fields.js`), kept as a fallback for
   printed specimens that do carry labels. Every value still carries the review
   flag described above.
9. **Review.** Everything OCR produced is an editable field with a confidence
   badge. Nothing is presented as fact.

## Install and run

**Use it:** open the live page. Nothing to install.

**Run it locally:**

```bash
git clone https://github.com/MoustafaMZaalouk/egyptian-id-card-reader.git
cd egyptian-id-card-reader
python3 -m http.server 8000     # then open http://localhost:8000
```

Opening `index.html` straight from disk also works; a local server is only
tidier. There is no build step and no dependency to install: the OCR engine is
fetched from jsDelivr at runtime.

**Run the tests** (parser only, no browser needed):

```bash
node --test tests/*.test.mjs
```

## Privacy

- The image, the cropped card and the recognised text stay in the page. There is
  no backend to send them to.
- The only network requests are the OCR engine, the Arabic model and the worker
  script from public CDNs.
- A national ID number is personal data. Treat anything you export the same way
  you would treat a photocopy of the card. This tool is not an official
  verification service and does not prove a card is genuine.

## Limits, and what is deliberately not here

- **No authenticity check.** A printed or photoshopped fake reads exactly like a
  real card.
- **Each side is a separate capture.** Front and back are read in separate runs, each with
  its own corner correction and field set; there is no single two-sided pass, and the back
  is only as good as its own photo.
- **No batch mode**, no CSV export (JSON only).
- **OCR of the printed fields is unreliable**, as measured above.
- **The sample card is drawn in the browser** (`js/sample-card.js`) from invented
  data. No card image, and no real person's data, is stored in this repository.
- Tested in Chrome on Android and on desktop. iOS Safari will work but the first
  OCR run is slower.

## Licence and credits

MIT (see `LICENSE`). Dependencies and data:

- [tesseract.js](https://github.com/naptha/tesseract.js) - Apache-2.0
- [tessdata](https://github.com/tesseract-ocr/tessdata) - Apache-2.0, `ara` model
  served from `tessdata.projectnaptha.com`
- Governorate table and the check-digit scheme were cross-checked against
  [baselprof2020/egyptian-national-id](https://github.com/baselprof2020/egyptian-national-id)
  (MIT). No GPL code is used in this project.

---

## بالعربي، باختصار

الصفحة بتقرا صورة البطاقة على جهازك، مفيش رفع ولا سيرفر.

- **الرقم الـ١٤ بيتفك بالحساب، مش بالـOCR**: تاريخ الميلاد، المحافظة، النوع، وخانة
  التحقق. النتيجة دقيقة ١٠٠٪ لو الرقم مكتوب صح.
- **الاسم والعنوان**: بيتقروا بالـOCR وثقتهم ضعيفة. في ٨ صور تجريبية، الاسم طلع صح ٤/٤،
  العنوان ٠/٤، والرقم ٢/٨. عشان كده كل خانة منهم قابلة للتعديل ومكتوب
  جنبها نسبة الثقة — راجعها قبل ما تعتمد عليها.
- **خانة التحقق الأخيرة** مفيش لها طريقة رسمية منشورة. الطريقة الشائعة بتتعرض
  كتنبيه بس، ومش بترفض الرقم لو مش متوافقة.
- الصورة مش بتطلع من الجهاز. أول مرة بس بينزّل محرك القراءة (حوالي ١٢.٦ ميجا) من
  الإنترنت.
