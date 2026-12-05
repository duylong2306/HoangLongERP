#!/usr/bin/env python3
"""MỘT LẦN: nhãn ô nhập quá nhỏ + VIẾT HOA + giãn chữ (text-[9px]/[10px] uppercase tracking-*) khó đọc →
đổi thành nhãn text-xs đậm vừa, giữ nguyên chữ hoa/thường như người dùng viết. Chỉ đụng class có màu chữ slate-500/600 (nhãn xám).
Bỏ bóng đậm (shadow-md/2xl) ở khung thẻ để nhẹ mắt hơn."""
import re, sys
CLS = re.compile(r'(?<=["`\'{ ])((?:[^"`\'\n]*?\s)?uppercase\s[^"`\'\n]*)')
def fix_class(c):
    if 'uppercase' not in c: return c
    if not re.search(r'text-slate-(500|600)\b', c): return c
    if not re.search(r'text-\[(9|9\.5|10|10\.5)px\]', c): return c
    c = re.sub(r'\buppercase\b\s*', '', c)
    c = re.sub(r'\btracking-(wider|widest|wide)\b\s*', '', c)
    c = re.sub(r'text-\[(9|9\.5|10|10\.5)px\]', 'text-xs', c)
    c = re.sub(r'\bfont-(black|extrabold)\b', 'font-bold', c)
    return re.sub(r'\s{2,}', ' ', c).strip()
for p in sys.argv[1:]:
    s = open(p, encoding='utf-8').read(); n = 0
    def rep(m):
        global n
        new = fix_class(m.group(2))
        if new != m.group(2): n += 1
        return m.group(1) + new + m.group(3)
    s2 = re.sub(r'(className=")([^"]*)(")', rep, s)
    s2 = s2.replace('border-slate-200 shadow-md', 'border-slate-200 shadow-sm').replace('border border-slate-200 shadow-2xl', 'border border-slate-200 shadow-sm')
    open(p, 'w', encoding='utf-8').write(s2); print(p, 'nhãn đổi:', n)
