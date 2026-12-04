#!/usr/bin/env python3
"""MỘT LẦN: gộp các màu nhấn lẻ (cam/vàng/hồng/xanh trời/xanh dương Tailwind) về MỘT tông xanh LoLo.
Giữ nguyên xanh lá (thành công) và đỏ (xóa/cảnh báo). Dùng: python3 scripts/gop-mau-nhan-ve-lolo.py <file.tsx> ..."""
import re, sys
B, BH, SOFT, SOFT_H, LINE = '#0d47c9', '#0a3aa8', '#e8efff', '#d6e2ff', '#bcd0ff'
COLS = 'amber|orange|yellow|pink|fuchsia|sky|blue'
TOKEN = re.compile(r'(?<![\w\-\[#/.])((?:hover:|focus:|group-hover:|disabled:|placeholder:|focus-within:)*)'
                   r'(bg|border|text|ring|shadow|from|to|via|divide|outline)-(' + COLS + r')-(\d+)(/\d+)?(?![\w\[\]\-])')
def conv(m):
    pre, kind, col, shade, op = m.group(1), m.group(2), m.group(3), int(m.group(4)), m.group(5)
    hov = 'hover:' in pre
    if kind in ('bg', 'from', 'to', 'via'):
        if op or shade <= 50: c = SOFT_H if hov else SOFT
        elif shade <= 100: c = SOFT_H if hov else SOFT
        elif shade <= 300: c = LINE
        else: c = BH if hov else B
        return f'{pre}{kind}-[{c}]'
    if kind in ('border', 'divide', 'outline'):
        if op or shade <= 300: return f'{pre}{kind}-[{LINE}]'
        return f'{pre}{kind}-[{B}]'
    if kind == 'text':
        return f'{pre}text-[{BH if (hov or shade >= 700) else B}]'
    if kind == 'ring': return f'{pre}ring-[{B}]'
    if kind == 'shadow': return f'{pre}shadow-[{B}]' + ('/10' if op else '/10')
    return m.group(0)
for p in sys.argv[1:]:
    s = open(p, encoding='utf-8').read()
    n = TOKEN.sub(conv, s)
    open(p, 'w', encoding='utf-8').write(n)
    print(p, 'token đổi:', len(TOKEN.findall(s)))
