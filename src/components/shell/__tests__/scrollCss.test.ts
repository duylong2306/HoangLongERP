/**
 * Lỗi đã gặp: điện thoại không lướt được Tổng quan / Việc của tôi vì overscroll-behavior đặt ở body
 * (body có overflow auto nhưng không tự cuộn → Chrome mới chặn luôn việc cuộn trang). Chặn tái diễn.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const css = ['../shell.css', '../../../index.css']
  .map(f => fs.readFileSync(path.resolve(__dirname, f), 'utf8'))
  .join('\n').replace(/\/\*[\s\S]*?\*\//g, '');

describe('cuộn trang trên điện thoại', () => {
  it('không quy tắc nào đặt overscroll-behavior cho body', () => {
    const bad = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, sel, body]) => /overscroll-behavior/.test(body) && sel.split(',').some(s => /(^|\s)body(:[^\s]*)?\s*$/.test(s.trim())))
      .map(([, sel]) => sel.trim());
    expect(bad).toEqual([]);
  });
});
