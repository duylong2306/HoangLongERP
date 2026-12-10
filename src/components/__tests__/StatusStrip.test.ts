import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

const html = fs.readFileSync('index.html', 'utf8');

/** iOS 26: dải mờ ở thanh trạng thái khi thêm vào Màn hình chính — cấu hình đã chốt, đừng đổi mà không thử lại trên iPhone thật. */
describe('thanh trạng thái iOS 26 (index.html)', () => {
  it('giữ viewport-fit=cover, không còn thẻ status-bar-style / black-translucent', () => {
    expect(html).toMatch(/<meta name="viewport"[^>]*viewport-fit=cover/);
    expect(html).not.toMatch(/<meta[^>]*apple-mobile-web-app-status-bar-style/);
    expect(html).not.toMatch(/<meta[^>]*black-translucent/);
  });

  it('#status-strip viết sẵn ngay đầu body, trước #root', () => {
    expect(html).toMatch(/<body>\s*(<!--[\s\S]*?-->\s*)?<div id="status-strip" aria-hidden="true"><\/div>\s*<div id="root">/);
  });

  it('dải cao hơn 10px, nền đặc, đè trên cùng, không backdrop-filter', () => {
    const rule = html.slice(html.indexOf('#status-strip{'), html.indexOf('</style>', html.indexOf('#status-strip{')));
    expect(Number(/height:(\d+)px/.exec(rule)?.[1])).toBeGreaterThan(10);
    expect(rule).toContain('z-index:2147483647');
    expect(rule).toMatch(/background-color:#[0-9a-f]{6}/i);
    expect(rule).toMatch(/background-clip:text/);
    expect(rule).toContain('color:transparent');
    expect(rule).toContain('left:0'); expect(rule).toContain('right:0');
    expect(rule).not.toContain('backdrop-filter');
  });

  it('chỉ hiện khi cài ở Màn hình chính trên máy cảm ứng (không phủ lên bản máy tính)', () => {
    expect(html).toMatch(/#status-strip\{display:none\}/);
    expect(html).toMatch(/@media \(display-mode: standalone\) and \(hover: none\) and \(pointer: coarse\)/);
  });

  it('thanh tiêu đề cố định không dùng backdrop-filter', () => {
    const css = fs.readFileSync('src/components/shell/shell.css', 'utf8');
    expect(css.slice(css.indexOf('.lx-header {'), css.indexOf('.lx-title'))).not.toContain('backdrop');
  });

  it('thanh tiêu đề trên điện thoại cùng MỘT màu với dải (không gradient)', () => {
    const css = fs.readFileSync('src/components/shell/shell.css', 'utf8');
    const strip = /background-color:(#[0-9a-f]{6})/i.exec(html.slice(html.indexOf('@media (display-mode: standalone)')))![1].toLowerCase();
    expect(/--lx-2: (#[0-9a-f]{6})/i.exec(css)![1].toLowerCase()).toBe(strip);
    for (const selector of ['.lx-header {', '.lx-sh {', '.lx-drawer-head {']) {
      const rule = css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));
      expect(rule, selector).toContain('background: var(--lx-2)');
      expect(rule, selector).not.toContain('gradient');
    }
  });
});

// Lỗi thật: tiêu đề ngăn kéo thành trắng (mất tên dự án và nút Đóng) vì index.css ép background-color trắng cho .bg-slate-950
describe('tiêu đề ngăn kéo', () => {
  it('màu xanh đủ độ ưu tiên để quy tắc nền trắng của index.css không đè được', async () => {
    const css = (await import('node:fs')).readFileSync('src/components/shell/shell.css', 'utf8');
    expect(css).toContain('.lx-drawer-head:not(#_) { background-color: var(--lx-2) !important; }');
  });
});
