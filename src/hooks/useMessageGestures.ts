// CỬ CHỈ CHẠM TRÊN TIN NHẮN (học theo Zalo, dùng cho màn hình cảm ứng):
//   • Nhấn giữ  → mở bảng thao tác (trả lời, chuyển tiếp, tạo công việc…)
//   • Vuốt ngang → trả lời tin đó
//   • Chạm 2 lần → thả / bỏ tim ❤️
// Cuộn dọc luôn được ưu tiên: ngón tay đi theo chiều dọc thì hủy hết cử chỉ để khung chat cuộn bình thường.
import { useEffect, useRef } from 'react';
import type React from 'react';

export const LONG_PRESS_MS = 450;     // giữ lâu hơn mức này = nhấn giữ
export const SWIPE_REPLY_PX = 56;     // vuốt quá mức này rồi nhả = trả lời
export const SWIPE_MAX_PX = 80;       // tin chỉ trượt tối đa chừng này
const MOVE_TOL = 10;                  // rung tay trong khoảng này vẫn tính là đứng yên
const EDGE_PX = 24;                   // bắt đầu sát mép màn hình = cử chỉ "quay lại" của điện thoại, không giành

export type GestureDirection = 'pending' | 'swipe' | 'scroll';
/** Đoán ý người dùng theo quãng ngón tay đã đi: chưa rõ / vuốt ngang / cuộn dọc. */
export function gestureDirection(dx: number, dy: number): GestureDirection {
  if (Math.abs(dx) < MOVE_TOL && Math.abs(dy) < MOVE_TOL) return 'pending';
  return Math.abs(dx) > Math.abs(dy) * 1.5 ? 'swipe' : 'scroll';
}
export const swipeOffset = (dx: number) => Math.sign(dx) * Math.min(SWIPE_MAX_PX, Math.abs(dx));

interface Press { x: number; y: number; t: number; mode: GestureDirection | 'long'; dx: number; row: HTMLElement; timer: ReturnType<typeof setTimeout> | null }

export function useMessageGestures<M extends { id: string }>(on: { longPress: (m: M) => void; reply: (m: M) => void; doubleTap: (m: M) => void }) {
  const press = useRef<Press | null>(null);
  const lastTap = useRef<{ id: string; t: number } | null>(null);
  const lastTouchAt = useRef(0);   // để phân biệt "contextmenu" do nhấn giữ (Android) với chuột phải thật

  /** Kéo phần thân tin theo ngón tay + hiện mũi tên "trả lời" ở phía đối diện. dx = 0 → trả về chỗ cũ. */
  const paint = (row: HTMLElement, dx: number) => {
    const body = row.querySelector<HTMLElement>('[data-swipe-body]');
    const hint = row.querySelector<HTMLElement>('[data-swipe-hint]');
    if (body) { body.style.transition = dx ? 'none' : 'transform .18s ease-out'; body.style.transform = dx ? `translateX(${dx}px)` : ''; }
    if (hint) {
      hint.style.opacity = String(Math.min(1, Math.abs(dx) / SWIPE_REPLY_PX));
      hint.style.left = dx > 0 ? '4px' : 'auto'; hint.style.right = dx < 0 ? '4px' : 'auto';
    }
  };
  const clear = () => {
    const p = press.current; if (!p) return;
    if (p.timer) clearTimeout(p.timer);
    paint(p.row, 0); press.current = null;
  };
  useEffect(() => () => { if (press.current?.timer) clearTimeout(press.current.timer); }, []);

  const fireLongPress = (m: M) => {
    const p = press.current; if (!p || p.mode === 'long') return;
    if (p.timer) clearTimeout(p.timer);
    p.mode = 'long'; lastTap.current = null;
    try { navigator.vibrate?.(15); } catch { /* máy không rung được */ }
    on.longPress(m);
  };

  const bind = (m: M) => ({
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
      lastTouchAt.current = Date.now();
      clear();
      const t = e.touches[0];
      // 2 ngón (phóng to…) hoặc chạm vào ô nhập trong thẻ công việc → không phải cử chỉ trên tin
      if (e.touches.length !== 1 || !t || (e.target as HTMLElement).closest('input,textarea,select')) return;
      press.current = { x: t.clientX, y: t.clientY, t: Date.now(), mode: 'pending', dx: 0, row: e.currentTarget, timer: setTimeout(() => fireLongPress(m), LONG_PRESS_MS) };
    },
    onTouchMove: (e: React.TouchEvent<HTMLElement>) => {
      const p = press.current; const t = e.touches[0]; if (!p || !t || p.mode === 'long') return;
      const dx = t.clientX - p.x, dy = t.clientY - p.y;
      if (p.mode === 'pending') {
        const dir = gestureDirection(dx, dy);
        if (dir === 'pending') return;
        if (p.timer) { clearTimeout(p.timer); p.timer = null; }
        const nearEdge = p.x < EDGE_PX || p.x > window.innerWidth - EDGE_PX;
        p.mode = dir === 'swipe' && !nearEdge ? 'swipe' : 'scroll';
      }
      if (p.mode === 'swipe') { p.dx = swipeOffset(dx); paint(p.row, p.dx); }
    },
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => {
      lastTouchAt.current = Date.now();
      const p = press.current; if (!p) return;
      const { mode, dx, x, y, t: began } = p;
      clear();
      if (mode === 'long') { e.preventDefault(); return; }   // chặn "bấm" phát sinh khi nhấc tay (kẻo mở ảnh / đóng ngay bảng vừa hiện)
      if (mode === 'swipe') { if (Math.abs(dx) >= SWIPE_REPLY_PX) on.reply(m); return; }
      // Chạm 2 lần nhanh → thả tim. Chỉ tính cú chạm gần như không di chuyển, không chạm vào nút / liên kết / ảnh bên trong tin.
      if ((e.target as HTMLElement).closest('button,a,img,input,textarea,video')) return;
      const end = e.changedTouches[0]; const now = Date.now();
      if (mode !== 'pending' || !end || Math.abs(end.clientX - x) > MOVE_TOL || Math.abs(end.clientY - y) > MOVE_TOL || now - began > 300) { lastTap.current = null; return; }
      const last = lastTap.current;
      if (last && last.id === m.id && now - last.t < 350) { lastTap.current = null; on.doubleTap(m); } else lastTap.current = { id: m.id, t: now };
    },
    onTouchCancel: clear,
  });

  /** Sự kiện "contextmenu" này có phải do ngón tay nhấn giữ không (nếu có thì mở bảng thao tác, không mở menu chuột phải). */
  const isTouchContext = () => Date.now() - lastTouchAt.current < 1200;

  return { bind, fireLongPress, isTouchContext };
}
