#!/usr/bin/env python3
"""Render synthetic Egyptian ID cards as "photos", with ground truth.

Everything here is invented: names, addresses, numbers, dates. No real person's
card is used and nothing in the output comes from one.

Two layouts:
  real      the corner features and slots the apps are built around: green
            emblem top-left, crest top-right, portrait lower-left, number band
            across the top, then name and address. No printed field labels,
            because a real card has none.
  specimen  label : value rows, the layout of the in-page sample card.

Each side is drawn at card size, then photographed: placed into a larger frame
with rotation, perspective, blur, JPEG loss, noise and uneven light. The output
is one PNG per side plus truth.json.

    python3 tools/render_samples.py --out /tmp/id-samples
"""
import argparse
import io
import json
import math
import os
import random

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

CARD_W, CARD_H = 1700, 1073          # 85.6 x 54 mm at ~500 dpi
PHOTO_W, PHOTO_H = 3000, 2250        # a phone photo, 4:3

FONT_DIR = "/usr/share/fonts/truetype/noto"
FONT_REG = os.path.join(FONT_DIR, "NotoSansArabic-Regular.ttf")
FONT_BOLD = os.path.join(FONT_DIR, "NotoSansArabic-Bold.ttf")
FONT_SEMI = os.path.join(FONT_DIR, "NotoSansArabic-SemiBold.ttf")

AR = "٠١٢٣٤٥٦٧٨٩"
GREEN = (24, 96, 68)
CREAM = (233, 238, 228)
INK = (20, 28, 24)
MUTED = (76, 90, 82)


def ar_digits(s):
    return "".join(AR[int(c)] if c.isdigit() else c for c in str(s))


def font(path, size):
    try:
        return ImageFont.truetype(path, size, layout_engine=ImageFont.Layout.RAQM)
    except Exception:
        return ImageFont.truetype(FONT_REG, size, layout_engine=ImageFont.Layout.RAQM)


def draw_rtl(d, xy, text, f, fill, anchor="ra"):
    d.text(xy, text, font=f, fill=fill, anchor=anchor, direction="rtl", language="ar")


CARDS = [
    {
        "id": "c1",
        "layout": "real",
        "front": {
            "number": "29805151203457",
            "name": "محمود عبد الرحمن سيد",
            "address": "٧ شارع الجمهورية، المنصورة",
            "address2": "الدقهلية",
            "gender": "ذكر",
            "religion": "مسلم",
            "marital": "أعزب",
            "job": "مهندس",
        },
        "back": {
            "number": "29805151203457",
            "job": "مهندس برمجيات",
            "employer": "شركة النيل للتقنية",
            "marital": "أعزب",
            "religion": "مسلم",
            "spouse": "لا يوجد",
            "issue": "سجل مدني المنصورة",
            "issueDate": "٢٠٢٢/٠٤/١٩",
            "expiry": "٢٠٢٩/٠٤/١٨",
        },
    },
    {
        "id": "c2",
        "layout": "real",
        "front": {
            "number": "30111150204466",
            "name": "هدى إبراهيم فتحي",
            "address": "١٥ شارع الهرم، الجيزة",
            "address2": "الجيزة",
            "gender": "أنثى",
            "religion": "مسلمة",
            "marital": "متزوجة",
            "job": "مدرسة",
        },
        "back": {
            "number": "30111150204466",
            "job": "مدرسة لغة عربية",
            "employer": "وزارة التربية والتعليم",
            "marital": "متزوجة",
            "religion": "مسلمة",
            "spouse": "أحمد سامي حسن",
            "issue": "سجل مدني الجيزة",
            "issueDate": "٢٠٢٣/٠١/٠٧",
            "expiry": "٢٠٣٠/٠١/٠٦",
        },
    },
    {
        "id": "c3",
        "layout": "specimen",
        "front": {
            "number": "29503082904221",
            "name": "فاطمة أحمد علي",
            "address": "١٢ شارع النموذج، الأقصر",
            "gender": "أنثى",
            "religion": "مسلمة",
            "marital": "عزباء",
            "job": "طالبة",
        },
        "back": {
            "number": "29503082904221",
            "job": "طالبة",
            "employer": "معهد الدراسات العليا",
            "marital": "عزباء",
            "religion": "مسلمة",
            "spouse": "لا يوجد",
            "issue": "سجل مدني الأقصر",
            "issueDate": "٢٠٢١/٠٥/١٢",
            "expiry": "٢٠٢٨/٠٥/١١",
        },
    },
    {
        "id": "c4",
        "layout": "specimen",
        "front": {
            "number": "30007221400991",
            "name": "كريم مصطفى زكي",
            "address": "٣ شارع النصر، الإسكندرية",
            "gender": "ذكر",
            "religion": "مسيحي",
            "marital": "أعزب",
            "job": "محاسب",
        },
        "back": {
            "number": "30007221400991",
            "job": "محاسب",
            "employer": "بنك الإسكندرية",
            "marital": "أعزب",
            "religion": "مسيحي",
            "spouse": "لا يوجد",
            "issue": "سجل مدني الإسكندرية",
            "issueDate": "٢٠٢٤/٠٧/٢١",
            "expiry": "٢٠٣١/٠٧/٢٠",
        },
    },
]


# ---------------------------------------------------------------- features

def emblem(d, w, h):
    """Green panel with the state emblem, top-left. The orientation template
    looks for green here, so a synthetic card has to carry it."""
    x0, y0, x1, y1 = int(w * 0.02), int(h * 0.02), int(w * 0.30), int(h * 0.42)
    d.rectangle([x0, y0, x1, y1], fill=GREEN)
    draw_rtl(d, ((x0 + x1) // 2, y0 + int(h * 0.03)), "جمهورية مصر العربية",
            font(FONT_SEMI, 30), (255, 255, 255), anchor="ma")
    cx, cy = (x0 + x1) // 2, y0 + int(h * 0.20)
    d.polygon([(cx, cy - 42), (cx + 40, cy + 34), (cx - 40, cy + 34)], fill=(212, 180, 92))
    draw_rtl(d, ((x0 + x1) // 2, y1 - int(h * 0.10)), "بطاقة تحقيق الشخصية",
            font(FONT_REG, 22), (255, 255, 255), anchor="ma")


def crest(d, w, h):
    """Dark crest, top-right."""
    x0, y0, x1, y1 = int(w * 0.78), int(h * 0.05), int(w * 0.97), int(h * 0.30)
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    d.ellipse([cx - 52, cy - 62, cx + 52, cy + 62], fill=(46, 54, 48))
    d.polygon([(cx, cy - 26), (cx + 26, cy + 22), (cx - 26, cy + 22)], fill=(198, 168, 88))


def portrait(d, w, h):
    """The photograph, lower-left, dark enough for the template to see it."""
    x0, y0 = int(w * 0.04), int(h * 0.50)
    x1, y1 = int(w * 0.33), int(h * 0.96)
    d.rectangle([x0, y0, x1, y1], fill=(62, 68, 64))
    pw, ph = x1 - x0, y1 - y0
    d.ellipse([x0 + pw * 0.28, y0 + ph * 0.10, x0 + pw * 0.72, y0 + ph * 0.48], fill=(120, 112, 100))
    d.ellipse([x0 + pw * 0.10, y0 + ph * 0.52, x0 + pw * 0.90, y0 + ph * 1.10], fill=(88, 84, 78))


def mask(d, w, h):
    """The pharaoh mask on the back, left side."""
    x0, y0, x1, y1 = int(w * 0.02), int(h * 0.08), int(w * 0.24), int(h * 0.58)
    d.rounded_rectangle([x0, y0, x1, y1], radius=28, fill=(58, 66, 60))
    cx = (x0 + x1) // 2
    d.polygon([(cx, y0 + 30), (x1 - 22, y0 + 90), (cx, y1 - 30), (x0 + 22, y0 + 90)], fill=(176, 148, 78))


def barcode(d, w, h):
    """The 2D barcode band along the bottom of the back."""
    x0, y0, x1, y1 = int(w * 0.08), int(h * 0.80), int(w * 0.92), int(h * 0.96)
    d.rectangle([x0, y0, x1, y1], fill=(250, 250, 248))
    rnd = random.Random(7)
    x = x0 + 10
    while x < x1 - 14:
        bw = rnd.choice([3, 3, 4, 6, 9])
        if rnd.random() < 0.62:
            d.rectangle([x, y0 + 8, x + bw, y1 - 8], fill=(18, 22, 20))
        x += bw + rnd.choice([3, 4, 5])


def number_band(d, w, h, number):
    draw_rtl(d, (int(w * 0.72), int(h * 0.13)), ar_digits(number),
            font(FONT_BOLD, 52), INK)


def draw_front_real(d, w, h, data):
    d.rectangle([0, 0, w, h], fill=CREAM)
    emblem(d, w, h)
    crest(d, w, h)
    portrait(d, w, h)
    number_band(d, w, h, data["number"])

    right = int(w * 0.96)
    draw_rtl(d, (right, int(h * 0.24)), data["name"], font(FONT_SEMI, 46), INK)
    draw_rtl(d, (right, int(h * 0.40)), data["address"], font(FONT_REG, 34), INK)
    draw_rtl(d, (right, int(h * 0.47)), data["address2"], font(FONT_REG, 34), INK)
    draw_rtl(d, (right, int(h * 0.62)), data["job"], font(FONT_REG, 32), INK)
    line = "%s   %s   %s" % (data["gender"], data["religion"], data["marital"])
    draw_rtl(d, (right, int(h * 0.70)), line, font(FONT_SEMI, 34), INK)


def draw_front_specimen(d, w, h, data):
    d.rectangle([0, 0, w, h], fill=CREAM)
    emblem(d, w, h)
    crest(d, w, h)
    portrait(d, w, h)
    rows = [
        ("الاسم", data["name"]),
        ("العنوان", data["address"]),
        ("الجنس", data["gender"]),
        ("الديانة", data["religion"]),
        ("الحالة الاجتماعية", data["marital"]),
        ("المهنة", data["job"]),
    ]
    label_right = int(w * 0.96)
    y = int(h * 0.22)
    for label, value in rows:
        draw_rtl(d, (label_right, y), label + " :", font(FONT_REG, 28), MUTED)
        draw_rtl(d, (label_right - int(w * 0.26), y), value, font(FONT_SEMI, 32), INK)
        y += int(h * 0.080)
    number_band(d, w, h, data["number"])


def draw_back(d, w, h, data, layout):
    d.rectangle([0, 0, w, h], fill=CREAM)
    mask(d, w, h)
    barcode(d, w, h)
    rows = [
        ("الرقم القومي", ar_digits(data["number"])),
        ("المهنة", data["job"]),
        ("جهة العمل", data["employer"]),
        ("الحالة الاجتماعية", data["marital"]),
        ("الديانة", data["religion"]),
        ("اسم الزوجة", data["spouse"]),
        ("جهة الإصدار", data["issue"]),
        ("تاريخ الإصدار", data["issueDate"]),
        ("تاريخ الانتهاء", data["expiry"]),
    ]
    label_right = int(w * 0.96)
    y = int(h * 0.14)
    for label, value in rows:
        if layout == "specimen":
            draw_rtl(d, (label_right, y), label + " :", font(FONT_REG, 24), MUTED)
            draw_rtl(d, (label_right - int(w * 0.27), y), value, font(FONT_SEMI, 28), INK)
        else:
            draw_rtl(d, (label_right, y), value, font(FONT_SEMI, 30), INK)
        y += int(h * 0.073)


# ---------------------------------------------------------------- photographing

def homography(src, dst):
    n = 8
    A, b = [], []
    for (x, y), (u, v) in zip(src, dst):
        A.append([x, y, 1, 0, 0, 0, -x * u, -y * u]); b.append(u)
        A.append([0, 0, 0, x, y, 1, -x * v, -y * v]); b.append(v)
    m = [row[:] + [b[i]] for i, row in enumerate(A)]
    for col in range(n):
        p = max(range(col, n), key=lambda r: abs(m[r][col]))
        m[col], m[p] = m[p], m[col]
        pv = m[col][col]
        m[col] = [v / pv for v in m[col]]
        for r in range(n):
            if r == col:
                continue
            f = m[r][col]
            if f:
                m[r] = [v - f * wv for v, wv in zip(m[r], m[col])]
    return [m[i][n] for i in range(n)]


def photo_of(card, angle, jitter, seed):
    rnd = random.Random(seed)
    sw, sh = int(CARD_W * 0.86), int(CARD_H * 0.86)
    cx, cy = PHOTO_W / 2, PHOTO_H / 2
    ca, sa = math.cos(angle), math.sin(angle)
    pts = [(-sw / 2, -sh / 2), (sw / 2, -sh / 2), (sw / 2, sh / 2), (-sw / 2, sh / 2)]
    quad = []
    for i, (x, y) in enumerate(pts):
        dx = jitter * rnd.uniform(0.4, 1.0) * (1 if i in (0, 3) else -1)
        dy = jitter * rnd.uniform(0.4, 1.0) * (1 if i in (0, 1) else -1)
        x, y = x + dx, y + dy
        quad.append((cx + x * ca - y * sa, cy + x * sa + y * ca))
    coeffs = homography(quad, [(0, 0), (CARD_W, 0), (CARD_W, CARD_H), (0, CARD_H)])
    warped = card.transform((PHOTO_W, PHOTO_H), Image.PERSPECTIVE, coeffs, Image.BICUBIC,
                            fillcolor=(38, 42, 47))
    scene = Image.composite(warped, Image.new("RGB", (PHOTO_W, PHOTO_H), (38, 42, 47)),
                            warped.convert("L").point(lambda v: 255 if v > 12 else 0))
    shade = Image.new("L", (PHOTO_W, PHOTO_H), 0)
    ImageDraw.Draw(shade).ellipse([-PHOTO_W * 0.3, -PHOTO_H * 0.4, PHOTO_W * 1.1, PHOTO_H * 1.2],
                                  fill=255)
    shade = shade.filter(ImageFilter.GaussianBlur(180))
    return Image.composite(scene, ImageEnhance.Brightness(scene).enhance(0.55), shade)


def degrade(img, blur=0.0, quality=88, brightness=1.0, noise=0.0, seed=0):
    out = img
    if blur:
        out = out.filter(ImageFilter.GaussianBlur(blur))
    if brightness != 1.0:
        out = ImageEnhance.Brightness(out).enhance(brightness)
    if noise:
        rnd = random.Random(seed)
        px = out.load()
        for _ in range(int(PHOTO_W * PHOTO_H * 0.01)):
            x, y = rnd.randrange(PHOTO_W), rnd.randrange(PHOTO_H)
            r, g, b = px[x, y]
            d = rnd.randint(-int(noise), int(noise))
            px[x, y] = (max(0, min(255, r + d)), max(0, min(255, g + d)), max(0, min(255, b + d)))
    if quality < 100:
        buf = io.BytesIO()
        out.save(buf, "JPEG", quality=quality)
        buf.seek(0)
        out = Image.open(buf).convert("RGB")
    return out


VARIANTS = {
    "c1": dict(angle=0.012, jitter=14, blur=0.8, quality=82, brightness=0.94, noise=8),
    "c2": dict(angle=-0.030, jitter=26, blur=1.2, quality=70, brightness=0.82, noise=14),
    "c3": dict(angle=0.045, jitter=10, blur=0.6, quality=88, brightness=1.0, noise=6),
    "c4": dict(angle=-0.015, jitter=20, blur=1.0, quality=76, brightness=0.88, noise=10),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/tmp/id-samples")
    ap.add_argument("--save-cards", action="store_true", help="also save the flat card renders")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    truth = {}
    for i, card in enumerate(CARDS):
        for side in ("front", "back"):
            data = card[side]
            img = Image.new("RGB", (CARD_W, CARD_H), CREAM)
            d = ImageDraw.Draw(img)
            if side == "front":
                if card["layout"] == "specimen":
                    draw_front_specimen(d, CARD_W, CARD_H, data)
                else:
                    draw_front_real(d, CARD_W, CARD_H, data)
            else:
                draw_back(d, CARD_W, CARD_H, data, card["layout"])
            if args.save_cards:
                img.save(os.path.join(args.out, "%s-%s-card.png" % (card["id"], side)))
            v = VARIANTS[card["id"]]
            seed = i * 10 + (0 if side == "front" else 1)
            photo = photo_of(img, v["angle"], v["jitter"], seed)
            photo = degrade(photo, v["blur"], v["quality"], v["brightness"], v["noise"], seed)
            name = "%s-%s.png" % (card["id"], side)
            photo.save(os.path.join(args.out, name))
            fields = dict(data)
            if side == "front" and fields.get("address2"):
                fields["address"] = "%s %s" % (fields["address"], fields["address2"])
            fields.pop("address2", None)
            truth[name] = {"card": card["id"], "layout": card["layout"], "side": side, "fields": fields}
    with open(os.path.join(args.out, "truth.json"), "w", encoding="utf-8") as f:
        json.dump(truth, f, ensure_ascii=False, indent=2)
    print("wrote %d sides to %s" % (len(truth), args.out))


if __name__ == "__main__":
    main()
