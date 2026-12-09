/**
 * KÉO XUỐNG ĐỂ TẢI LẠI (điện thoại). Thanh tiêu đề ĐỨNG YÊN; chỉ phần nội dung (#main_content_scroller) trượt xuống theo ngón tay,
 * kéo đủ xa rồi thả thì tải lại trang. Thay cho cách "kéo nảy" mặc định của iOS vốn kéo lệch cả trang kể cả thanh tiêu đề
 * (đã tắt ở shell.css: overscroll-behavior).
 *
 * Chỉ bắt đầu khi: một ngón; nội dung đang ở ĐỈNH (cả trang lẫn khung cuộn đang chạm); không chạm vào ô nhập, hộp thoại / lớp phủ (fixed)
 * hay vùng gắn data-no-ptr; không đang gõ dở trong ô nhập (tải lại sẽ mất chữ). Kéo ngang hoặc kéo lên thì bỏ.
 */
import React, { useEffect, useRef } from 'react';

const TRIGGER = 88;   // quãng kéo (đã giảm một nửa lực) đủ để tải lại: ngón tay phải kéo khoảng 176px
const MAX = 130;
const HOLD = 52;      // vị trí giữ nội dung khi đang tải lại

/** true = KHÔNG được bắt đầu kéo từ điểm chạm này */
export function blocksPull(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null;
  if (el?.closest('input, textarea, select, [contenteditable="true"], [data-no-ptr]')) return true;
  const typing = document.activeElement;
  if (typing && typing.matches('input, textarea, [contenteditable="true"]')) return true;
  for (; el && el !== document.documentElement; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (style.position === 'fixed') return true;                       // hộp thoại, ngăn kéo, trang toàn màn hình
    if (/(auto|scroll)/.test(style.overflowY) && el.scrollTop > 0) return true;   // khung cuộn đang ở giữa
  }
  return (document.scrollingElement?.scrollTop ?? 0) > 0;
}

const isPhone = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth < 768;

interface Props {
  onRefresh?: () => void;
  enabled?: boolean;   // mặc định: chỉ máy cảm ứng màn hình nhỏ
}

export default function PullToRefresh({ onRefresh = () => window.location.reload(), enabled }: Props) {
  const hint = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  useEffect(() => {
    if (!(enabled ?? isPhone())) return;
    let startX = 0, startY = 0, armed = false, pulling = false, busy = false, dist = 0;

    const content = () => document.getElementById('main_content_scroller');
    const place = (px: number, animate: boolean) => {
      const main = content(), box = hint.current;
      if (main) {
        main.style.transition = animate ? 'transform .2s ease-out' : 'none';
        main.style.transform = px > 0 ? `translateY(${px}px)` : '';   // xong thì gỡ hẳn (transform làm lớp phủ fixed bên trong lệch)
      }
      if (box) {
        // Ô gợi ý nằm ngay dưới thanh tiêu đề, cao đúng bằng quãng đã kéo
        box.style.top = `${document.getElementById('top_header_bar')?.getBoundingClientRect().bottom ?? 0}px`;
        box.style.height = `${px}px`;
        box.style.opacity = px > 0 ? '1' : '0';
      }
      if (label.current) label.current.textContent = busy ? 'Đang tải lại…' : px >= TRIGGER ? 'Thả để tải lại' : 'Kéo xuống để tải lại';
    };

    const onStart = (e: TouchEvent) => {
      armed = pulling = false;
      if (busy || e.touches.length !== 1 || !content()?.contains(e.target as Node) || blocksPull(e.target)) return;
      armed = true; startX = e.touches[0].clientX; startY = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (!armed) return;
      const dy = e.touches[0].clientY - startY, dx = e.touches[0].clientX - startX;
      if (!pulling) {
        if (dy < -6 || Math.abs(dx) > Math.abs(dy) + 6) { armed = false; return; }   // kéo lên hoặc kéo ngang: không phải thao tác này
        if (dy < 10) return;
        pulling = true;
      }
      if (e.cancelable) e.preventDefault();   // chặn cuộn / kéo nảy mặc định trong lúc đang kéo
      dist = Math.min(MAX, dy * 0.5);
      place(dist, false);
    };
    const onEnd = () => {
      if (!pulling) { armed = false; return; }
      armed = pulling = false;
      if (dist >= TRIGGER) {
        busy = true;
        place(HOLD, true);
        setTimeout(() => refresh.current(), 150);
      } else {
        place(0, true);
        setTimeout(() => place(0, false), 220);
      }
    };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
      place(0, false);
    };
  }, [enabled]);

  return (
    <div ref={hint} aria-hidden="true" data-testid="ptr-hint"
      className="pointer-events-none fixed inset-x-0 z-20 flex items-center justify-center overflow-hidden text-[12.5px] font-bold text-[#0d47c9]"
      style={{ top: 0, height: 0, opacity: 0 }}>
      <span ref={label} />
    </div>
  );
}
