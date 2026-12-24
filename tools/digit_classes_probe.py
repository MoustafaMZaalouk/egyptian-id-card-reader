"""Is the Arabic model able to name an Arabic-Indic digit at all?

Renders each digit 0-9 in Arabic-Indic form, large and padded, and asks the
Arabic model (PSM 10, single character) to name it. Then the same for Latin
digits as a control.
"""
import os
import subprocess

from PIL import Image, ImageDraw, ImageFont

ENV = dict(os.environ, TESSDATA_PREFIX=os.environ.get('TESSDATA_PREFIX', '/workspace/tessdata-best'))
AR = '٠١٢٣٤٥٦٧٨٩'
FONT = '/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf'
WL = '0123456789' + AR


def ocr(path, lang='ara', psm=10, wl=WL):
    cmd = ['tesseract', path, 'stdout', '-l', lang, '--psm', str(psm), '--dpi', '400']
    if wl:
        cmd += ['-c', 'tessedit_char_whitelist=' + wl]
    return subprocess.run(cmd, capture_output=True, text=True, env=ENV).stdout.strip()


def glyph(ch, size=140, pad=60):
    img = Image.new('L', (size * 2 + pad * 2, size * 2 + pad * 2), 255)
    f = ImageFont.truetype(FONT, size)
    d = ImageDraw.Draw(img)
    d.text((pad, pad), ch, font=f, fill=0, direction='rtl', language='ar')
    return img


print('Arabic-Indic digits, Arabic model, one glyph per image:')
ok = 0
for i, ch in enumerate(AR):
    img = glyph(ch)
    p = '/tmp/d_ar_%d.png' % i
    img.save(p)
    got = ocr(p, 'ara', 10)
    hit = got == ch or got == str(i)
    ok += hit
    print('  %s -> %r %s' % (ch, got, 'ok' if hit else ''))
print('  correct: %d/10' % ok)

print('Latin digits, Arabic model (control):')
ok = 0
for i in range(10):
    img = glyph(str(i))
    p = '/tmp/d_lat_%d.png' % i
    img.save(p)
    got = ocr(p, 'ara', 10)
    hit = got == str(i)
    ok += hit
    print('  %d -> %r %s' % (i, got, 'ok' if hit else ''))
print('  correct: %d/10' % ok)

print('Latin digits, English model (control):')
ok = 0
for i in range(10):
    got = ocr('/tmp/d_lat_%d.png' % i, 'eng', 10, wl='0123456789')
    hit = got == str(i)
    ok += hit
print('  correct: %d/10' % ok)

print('Arabic-Indic digits, English model:')
got_all = []
for i in range(10):
    got_all.append(ocr('/tmp/d_ar_%d.png' % i, 'eng', 10, wl='0123456789'))
print('  ->', got_all)
