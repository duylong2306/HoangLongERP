#!/usr/bin/env python3
"""MỘT LẦN: đổi class kiểu giao diện TỐI (bg-slate-950, text-slate-400, text-white…) sang class SÁNG chuẩn LoLo
trong 1 file .tsx. Bảng quy đổi bám đúng màu mà lớp luật cũ trong index.css đang ép → hình hiện tại gần như giữ nguyên,
nhưng không còn phụ thuộc lớp ép cũ. Dùng: python3 scripts/doi-lop-toi-sang-lolo.py <file.tsx> ..."""
import re, sys

BLUE, BLUE_HOVER, BLUE_SOFT, BLUE_LINE = '[#0d47c9]', '[#0a3aa8]', '[#e8efff]', '[#bcd0ff]'

# --- slate (tối → sáng) ---
def slate(kind, shade, op):
    s = int(shade)
    if kind == 'bg':
        if s in (900, 950): return 'bg-slate-50' if op else 'bg-white'
        if s in (750, 800, 850): return 'bg-slate-50' if op else 'bg-slate-100'
    if kind == 'border':
        if s in (800, 850, 900): return 'border-slate-200'
        if s == 700: return 'border-slate-300'
    if kind == 'divide' and s in (800, 850): return 'divide-slate-100'
    if kind == 'text':
        if s in (100, 200): return 'text-slate-800'
        if s == 300: return 'text-slate-600'
        if s == 400: return 'text-slate-500'
    if kind == 'placeholder' and s == 500: return 'placeholder-slate-400'
    return None

HOVER_SLATE = {('bg', 900): 'bg-slate-50', ('bg', 950): 'bg-slate-50', ('bg', 800): 'bg-slate-100', ('bg', 750): 'bg-slate-100',
               ('border', 700): 'border-slate-300', ('text', 200): 'text-slate-900', ('text', 100): 'text-slate-900', ('text', 300): 'text-slate-800'}

# --- màu nhấn: chữ nhạt (300/400) trên nền tối → đậm hơn (600) để đọc được trên nền sáng ---
ACCENTS = 'sky|emerald|amber|rose|pink|purple|violet|teal|cyan|orange|red|green|blue|yellow'
TOKEN = re.compile(r'(?<![\w\-\[#/.])((?:hover:|focus:|group-hover:|focus-within:|placeholder:)*)'
                   r'(bg|border|text|divide|placeholder|shadow|ring)-([a-z]+)-(\d+)(/\d+)?(?![\w\[\]\-])')

def conv(m):
    pre, kind, col, shade, op = m.group(1), m.group(2), m.group(3), m.group(4), m.group(5)
    s = int(shade); full = m.group(0)
    hov = 'hover:' in pre or 'group-hover:' in pre
    if col == 'slate':
        if hov:
            r = HOVER_SLATE.get((kind, s)); return pre + r if r else full
        r = slate(kind, shade, op); return r if r and not pre else (pre + r if r else full)
    if col == 'indigo':
        if kind == 'bg' and s in (500, 600) and not op: return pre + ('bg-' + (BLUE_HOVER if hov else BLUE))
        if kind == 'bg' and s == 500 and hov: return pre + 'bg-' + BLUE_HOVER
        if kind == 'bg' and (s in (50, 100) or op): return pre + 'bg-' + BLUE_SOFT
        if kind == 'border': return pre + 'border-' + (BLUE if 'focus:' in pre else BLUE_LINE)
        if kind == 'ring': return pre + 'ring-' + BLUE
        if kind == 'text' and s in (300, 350, 400, 700, 800): return pre + 'text-' + (BLUE_HOVER if hov else BLUE)
        if kind == 'shadow': return pre + 'shadow-[#0d47c9]/10'
        return full
    if col in ACCENTS.split('|'):
        if kind == 'text' and s in (300, 350, 400): return pre + f'text-{col}-600' if not hov else pre + f'text-{col}-700'
        if kind == 'bg' and (s == 950 or (op and s in (500, 600))): return pre + f'bg-{col}-50'
        if kind == 'border' and (s == 950 or (op and s in (500,))): return pre + f'border-{col}-200'
        if kind == 'shadow' and s == 950: return pre + f'shadow-{col}-600/10'
    return full

SOLID_BG = re.compile(r'\bbg-(?:(?:blue|indigo|emerald|green|red|orange|amber|rose|violet|purple|sky|teal|cyan|pink)-[5-9]00(?!/)|\[#)')

def fix_line(line):
    # overlay (nền mờ phủ toàn màn hình) giữ nguyên để không đổi cách nhìn
    if 'fixed inset-0' in line: return line
    # text-white chỉ giữ khi nút có nền màu đặc ở CÙNG dòng; nếu không → chữ đậm
    if re.search(r'(?<![\w\-])(?:hover:)?text-white\b', line) and not SOLID_BG.search(line) and '#0d47c9' not in line:
        line = re.sub(r'(?<![\w\-])hover:text-white\b', 'hover:text-slate-900', line)
        line = re.sub(r'(?<![\w\-])text-white\b', 'text-slate-900', line)
    return TOKEN.sub(conv, line)

for p in sys.argv[1:]:
    src = open(p, encoding='utf-8').read().split('\n')
    out = [fix_line(l) for l in src]
    open(p, 'w', encoding='utf-8').write('\n'.join(out))
    print(p, 'dòng đổi:', sum(a != b for a, b in zip(src, out)))
