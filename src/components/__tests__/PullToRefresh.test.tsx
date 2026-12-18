import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import PullToRefresh from '../shell/PullToRefresh';

afterEach(() => { vi.useRealTimers(); });

const setup = (onRefresh = vi.fn()) => {
  const view = render(
    <>
      <header id="top_header_bar" />
      <PullToRefresh enabled onRefresh={onRefresh} />
      <main id="main_content_scroller">
        <div data-testid="list" style={{ overflowY: 'auto' }}><p data-testid="row">dòng</p></div>
        <input data-testid="box" />
        <div style={{ position: 'fixed' }}><p data-testid="modal">hộp thoại</p></div>
      </main>
    </>,
  );
  const main = view.container.querySelector('#main_content_scroller') as HTMLElement;
  return { onRefresh, main, row: view.getByTestId('row'), list: view.getByTestId('list') };
};
const touch = (y: number, x = 100) => ({ touches: [{ clientX: x, clientY: y }] });
/** kéo từ y=100 xuống y=100+dy rồi thả */
const pull = (target: Element, dy: number, dx = 0) => {
  fireEvent.touchStart(target, touch(100));
  fireEvent.touchMove(target, touch(100 + dy, 100 + dx));
  fireEvent.touchEnd(target);
};

describe('kéo xuống để tải lại', () => {
  it('kéo đủ xa rồi thả: nội dung trượt xuống, trang tải lại', () => {
    vi.useFakeTimers();
    const { onRefresh, main, row } = setup();
    fireEvent.touchStart(row, touch(100));
    fireEvent.touchMove(row, touch(300));
    expect(main.style.transform).toBe('translateY(100px)');   // 200px kéo, giảm một nửa
    fireEvent.touchEnd(row);
    act(() => { vi.advanceTimersByTime(200); });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('kéo ngắn: nội dung về chỗ cũ, không tải lại', () => {
    vi.useFakeTimers();
    const { onRefresh, main, row } = setup();
    pull(row, 60);
    act(() => { vi.advanceTimersByTime(500); });
    expect(onRefresh).not.toHaveBeenCalled();
    expect(main.style.transform).toBe('');
  });

  it('không bắt đầu khi khung cuộn không ở đỉnh, khi chạm ô nhập, hộp thoại, hoặc kéo ngang', () => {
    vi.useFakeTimers();
    const { onRefresh, main, row, list } = setup();
    list.scrollTop = 50;
    pull(row, 300);
    list.scrollTop = 0;
    pull(document.querySelector('[data-testid="box"]')!, 300);
    pull(document.querySelector('[data-testid="modal"]')!, 300);
    pull(row, 300, 600);
    act(() => { vi.advanceTimersByTime(500); });
    expect(onRefresh).not.toHaveBeenCalled();
    expect(main.style.transform).toBe('');
  });

  it('đang gõ dở trong ô nhập thì không tải lại (tránh mất chữ)', () => {
    vi.useFakeTimers();
    const { onRefresh, row } = setup();
    (document.querySelector('[data-testid="box"]') as HTMLInputElement).focus();
    pull(row, 300);
    act(() => { vi.advanceTimersByTime(500); });
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('shell.css tắt kéo nảy cả chiều dọc', async () => {
    const css = (await import('node:fs')).readFileSync('src/components/shell/shell.css', 'utf8');
    expect(css).toMatch(/html:root \{[^}]*overscroll-behavior: none/);   // chỉ ở html; đặt ở body làm điện thoại không lướt được
  });
});
