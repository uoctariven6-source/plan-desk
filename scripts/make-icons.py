#!/usr/bin/env python3
"""PLAN DESK PWA 아이콘 생성: 짙은 차콜 사각형 + 세 줄 아키텍처 마크."""
from PIL import Image, ImageDraw
import os

OUT = '/workspace/plan-desk/public/icons'
os.makedirs(OUT, exist_ok=True)
BG = (28, 31, 38, 255)     # #1C1F26
FG = (247, 247, 245, 255)  # #F7F7F5

favicon = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="PLAN DESK">
  <rect width="64" height="64" rx="6" fill="#1C1F26"/>
  <path d="M17 17h30M17 32h22.5M17 47h30" stroke="#F7F7F5" stroke-width="4.4" fill="none" stroke-linecap="square"/>
</svg>
'''
open(os.path.join(OUT, 'favicon.svg'), 'w', encoding='utf-8').write(favicon)

def draw(size, maskable=False):
    S = 4
    W = size * S
    img = Image.new('RGBA', (W, W), BG)
    d = ImageDraw.Draw(img)
    # glyph bounds in 0..22 space → normalized
    inset = 0.22 if maskable else 0.0   # maskable: keep glyph in inner safe zone
    scale = 1.0 - inset * 2
    def X(x): return int(((x / 22.0) * scale + inset) * W)
    def Y(y): return int(((y / 22.0) * scale + inset) * W)
    stroke = max(4, int(W * (0.036 * scale)))
    rows = [(5.8, 16.0), (11.0, 13.5), (16.2, 16.0)]
    for y, x2 in rows:
        cy = Y(y)
        d.rectangle([X(6.0), cy - stroke // 2, X(x2), cy + stroke // 2], fill=FG)
    if not maskable:
        # subtle hairline frame like a desk grid edge
        b = max(1, W // 256)
        d.rectangle([b, b, W - b - 1, W - b - 1], outline=(60, 63, 72, 255), width=b)
    return img.resize((size, size), Image.LANCZOS)

for name, size, mask in [('icon-192.png', 192, False), ('icon-512.png', 512, False), ('icon-180.png', 180, False), ('icon-maskable-512.png', 512, True)]:
    draw(size, mask).save(os.path.join(OUT, name))
print('icons written:', sorted(os.listdir(OUT)))
