#!/usr/bin/env python3
"""Measure the OCR layer on synthetic card images.

The card is rendered with Pango (properly shaped Arabic), then placed into a
synthetic "photo" with a projective transform and degraded: blur, JPEG
artefacts, low light, glare. Each variant then goes through the same steps the
web app runs (perspective correction back to the card rectangle, grayscale,
contrast stretch, upscale) and through Tesseract with the Arabic model.

What this measures: how the pipeline behaves on synthetic renders.
What it does NOT measure: accuracy on real photographs of real cards. We have no
real card photos, and using one would mean putting a real person's data in a
test fixture. Treat these numbers as an upper bound, not a promise.

Usage:
    python3 tools/bench_ocr.py     # needs tesseract, ara.traineddata, ImageMagick with Pango
"""
import io
import json
import math
import os
import re
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

CARD_W, CARD_H = 1000, 632
PHOTO_W, PHOTO_H = 1400, 1050
TESSDATA = os.environ.get("TESSDATA_PREFIX", "/tmp/tessdata")

GROUND_TRUTH = {
    "number": "29503082904221",
    "name": "فاطمة أحمد علي",
    "address": "١٢ شارع النموذج، الأقصر",
    "birth_date": "١٩٩٥/٠٣/٠٨",
    "birth_place": "الأقصر",
    "job": "طالبة",
}

ROWS = [
    ("الاسم", GROUND_TRUTH["name"]),
    ("العنوان", GROUND_TRUTH["address"]),
    ("تاريخ الميلاد", GROUND_TRUTH["birth_date"]),
    ("محل الميلاد", GROUND_TRUTH["birth_place"]),
    ("المهنة", GROUND_TRUTH["job"]),
]

AR_DIGITS = "٠١٢٣٤٥٦٧٨٩"


# ---------------------------------------------------------------- geometry

def solve(a, b):
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(n):
        p = max(range(col, n), key=lambda r: abs(m[r][col]))
        if abs(m[p][col]) < 1e-12:
            raise ValueError("singular")
        m[col], m[p] = m[p], m[col]
        pv = m[col][col]
        m[col] = [v / pv for v in m[col]]
        for r in range(n):
            if r == col:
                continue
            f = m[r][col]
            if f:
                m[r] = [v - f * w for v, w in zip(m[r], m[col])]
    return [m[i][n] for i in range(n)]


def homography(src, dst):
    """8 coefficients mapping src quad -> dst quad (both TL,TR,BR,BL)."""
    a, b = [], []
    for (x, y), (u, v) in zip(src, dst):
        a.append([x, y, 1, 0, 0, 0, -x * u, -y * u]); b.append(u)
        a.append([0, 0, 0, x, y, 1, -x * v, -y * v]); b.append(v)
    return solve(a, b)


def card_rect():
    return [(0, 0), (CARD_W, 0), (CARD_W, CARD_H), (0, CARD_H)]


def rect_quad(scale=0.92, angle=0.0, jitter=0.0):
    w, h = CARD_W * scale, CARD_H * scale
    cx, cy = PHOTO_W / 2, PHOTO_H / 2
    pts = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    out = []
    for i, (x, y) in enumerate(pts):
        dx = jitter * (1 if i in (0, 3) else -1)
        dy = jitter * (1 if i in (0, 1) else -1)
        x, y = x + dx, y + dy
        ca, sa = math.cos(angle), math.sin(angle)
        out.append((cx + x * ca - y * sa, cy + x * sa + y * ca))
    return out


def make_photo(card, quad):
    """Render the card into a photo-sized frame at `quad`."""
    coeffs = homography(quad, card_rect())  # photo coords -> card coords
    return card.transform((PHOTO_W, PHOTO_H), Image.PERSPECTIVE, coeffs,
                          Image.BICUBIC, fillcolor=(34, 38, 43))


def rectify(photo, quad):
    """Undo the perspective: sample the photo back into the card rectangle."""
    coeffs = homography(card_rect(), quad)  # card coords -> photo coords
    return photo.transform((CARD_W, CARD_H), Image.PERSPECTIVE, coeffs, Image.BICUBIC)


# ---------------------------------------------------------------- rendering

def pango(text, size, colour):
    out = subprocess.run(
        ["magick", "-background", "none", "-fill", colour,
         'pango:<span font_desc="Noto Sans Arabic %d">%s</span>' % (size, text),
         "png:-"],
        capture_output=True, check=True,
    ).stdout
    return Image.open(io.BytesIO(out)).convert("RGBA")


def render_card():
    card = Image.new("RGB", (CARD_W, CARD_H), (233, 238, 228))
    d = ImageDraw.Draw(card)
    d.rectangle([0, 0, CARD_W, int(CARD_H * 0.13)], fill=(31, 107, 79))

    title = pango("جمهورية مصر العربية", 34, "#ffffff")
    card.paste(title, (CARD_W - title.width - 30, 18), title)
    sub = pango("بطاقة تحقيق الشخصية", 22, "#ffffff")
    card.paste(sub, (30, 34), sub)

    y = 120
    for label, value in ROWS:
        lab = pango(label + " :", 17, "#4c5a52")
        val = pango(value, 21, "#16211c")
        card.paste(lab, (CARD_W - lab.width - 250, y + 4), lab)
        card.paste(val, (CARD_W - val.width - 30, y), val)
        y += 58

    num = pango(GROUND_TRUTH["number"], 30, "#16211c")
    box_y = CARD_H - 105
    d.rectangle([40, box_y, CARD_W - 40, box_y + 76], outline=(31, 107, 79), width=3)
    card.paste(num, ((CARD_W - num.width) // 2, box_y + 18), num)
    return card


def jpeg_roundtrip(img, quality):
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=quality)
    buf.seek(0)
    return Image.open(buf).convert("RGB")


def variant(card, kind):
    if kind == "clean":
        return make_photo(card, rect_quad())
    if kind == "rotate":
        return make_photo(card, rect_quad(angle=math.radians(4)))
    if kind == "perspective":
        return make_photo(card, rect_quad(jitter=22))
    if kind == "blur":
        return make_photo(card, rect_quad()).filter(ImageFilter.GaussianBlur(1.3))
    if kind == "jpeg":
        return jpeg_roundtrip(make_photo(card, rect_quad()), 32)
    if kind == "dark":
        img = make_photo(card, rect_quad())
        img = ImageEnhance.Brightness(img).enhance(0.6)
        return ImageEnhance.Contrast(img).enhance(0.85)
    if kind == "glare":
        img = make_photo(card, rect_quad()).convert("RGBA")
        overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ImageDraw.Draw(overlay).ellipse(
            [PHOTO_W * 0.5, PHOTO_H * 0.22, PHOTO_W * 0.97, PHOTO_H * 0.78],
            fill=(255, 255, 255, 120))
        return Image.alpha_composite(img, overlay).convert("RGB")
    if kind == "worst":
        quad = rect_quad(angle=math.radians(3), jitter=14)
        img = make_photo(card, quad).filter(ImageFilter.GaussianBlur(1.0))
        img = jpeg_roundtrip(img, 40)
        return ImageEnhance.Brightness(img).enhance(0.78)
    raise ValueError(kind)


QUADS = {
    "clean": lambda: rect_quad(),
    "rotate": lambda: rect_quad(angle=math.radians(4)),
    "perspective": lambda: rect_quad(jitter=22),
    "blur": lambda: rect_quad(),
    "jpeg": lambda: rect_quad(),
    "dark": lambda: rect_quad(),
    "glare": lambda: rect_quad(),
    "worst": lambda: rect_quad(angle=math.radians(3), jitter=14),
}


# ---------------------------------------------------------------- OCR

def preprocess(img):
    g = img.convert("L")
    hist = g.histogram()
    total = sum(hist)
    lo, acc = 0, 0
    for i, v in enumerate(hist):
        acc += v
        if acc > total * 0.02:
            lo = i
            break
    hi, acc = 255, 0
    for i in range(255, -1, -1):
        acc += hist[i]
        if acc > total * 0.02:
            hi = i
            break
    if hi - lo < 12:
        lo, hi = 0, 255
    g = g.point(lambda v: max(0, min(255, int((v - lo) * 255 / max(1, hi - lo)))))
    return g.resize((1600, int(1600 * CARD_H / CARD_W)), Image.LANCZOS)


def run_tesseract(img, psm=3, digits=False):
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as f:
        path = f.name
    img.save(path)
    cmd = ["tesseract", path, "stdout", "-l", "ara", "--psm", str(psm)]
    if digits:
        cmd += ["-c", "tessedit_char_whitelist=0123456789" + AR_DIGITS]
    env = dict(os.environ, TESSDATA_PREFIX=TESSDATA)
    out = subprocess.run(cmd, capture_output=True, text=True, env=env).stdout
    os.unlink(path)
    return out


def similarity(a, b):
    a = re.sub(r"\s+", "", a)
    b = re.sub(r"\s+", "", b)
    if not a or not b:
        return 0.0
    return sum(1 for x, y in zip(a, b) if x == y) / max(len(a), len(b))


def to_ascii_digits(text):
    out = []
    for c in text:
        if c in AR_DIGITS:
            out.append(str(AR_DIGITS.index(c)))
        elif c.isdigit():
            out.append(c)
    return "".join(out)


def find_number(text):
    """True only when all 14 digits come out of the OCR, in order, with no gap."""
    return GROUND_TRUTH["number"] in to_ascii_digits(text)


def main():
    card = render_card()
    card.save("/tmp/bench-card-clean.png")
    results = []
    for kind in QUADS:
        photo = variant(card, kind)
        photo.save("/tmp/bench-photo-%s.png" % kind)
        rect = rectify(photo, QUADS[kind]())
        prepped = preprocess(rect)
        text = run_tesseract(prepped)
        digits_text = run_tesseract(prepped, psm=6, digits=True)
        row = {
            "variant": kind,
            "number": bool(find_number(text) or find_number(digits_text)),
            "name": GROUND_TRUTH["name"] in text,
            "address": GROUND_TRUTH["address"] in text,
            "job": GROUND_TRUTH["job"] in text,
            "chars": len(text.strip()),
        }
        results.append(row)
        print(json.dumps(row, ensure_ascii=False))

    n = len(results)
    print()
    print("number recovered: %d/%d" % (sum(r["number"] for r in results), n))
    print("name exact:       %d/%d" % (sum(r["name"] for r in results), n))
    print("address exact:    %d/%d" % (sum(r["address"] for r in results), n))
    print("job exact:        %d/%d" % (sum(r["job"] for r in results), n))
    with open("/tmp/bench-results.json", "w") as f:
        json.dump(results, f, ensure_ascii=False, indent=2)
    return results


if __name__ == "__main__":
    main()
