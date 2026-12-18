// LOGIC THUẦN của khung chat dưới đáy (giống Facebook web): danh sách cửa sổ đang mở, cái nào thu nhỏ thành bong bóng.
// Tách khỏi giao diện để kiểm tra được và để giao diện chỉ việc vẽ.

export interface DockItem { id: string; min: boolean }

/** Tối đa bao nhiêu hội thoại được nhớ (kể cả đã thu nhỏ) — quá số này thì bỏ cái cũ nhất */
export const MAX_REMEMBERED = 8;
export const WINDOW_W = 328;   // bề rộng một cửa sổ chat (px)
export const WINDOW_GAP = 12;

/** Màn hình rộng bao nhiêu thì mở được bấy nhiêu cửa sổ cạnh nhau (tối đa 3). Chừa chỗ cho cột bong bóng thu nhỏ bên phải. */
export function maxWindows(viewportWidth: number): number {
  const usable = viewportWidth - 80;   // 80px = cột bong bóng + lề
  return Math.max(1, Math.min(3, Math.floor((usable + WINDOW_GAP) / (WINDOW_W + WINDOW_GAP))));
}

/** Mở một hội thoại: đưa lên đầu (mới nhất) và bung ra */
export function openConv(items: DockItem[], id: string): DockItem[] {
  return [{ id, min: false }, ...items.filter(i => i.id !== id)].slice(0, MAX_REMEMBERED);
}
export const closeConv = (items: DockItem[], id: string): DockItem[] => items.filter(i => i.id !== id);
export const setMin = (items: DockItem[], id: string, min: boolean): DockItem[] => items.map(i => (i.id === id ? { ...i, min } : i));

/** Cửa sổ đang bung (tối đa `max` cái mới nhất) và phần còn lại hiện thành bong bóng tròn */
export function layout(items: DockItem[], max: number): { windows: string[]; bubbles: string[] } {
  const windows = items.filter(i => !i.min).slice(0, max).map(i => i.id);
  const bubbles = items.filter(i => !windows.includes(i.id)).map(i => i.id);
  return { windows, bubbles };
}

/** Thêm bong bóng (đã thu nhỏ) cho hội thoại có tin mới mà người dùng chưa mở: không tự bung ra làm phiền khi đang làm việc */
export function addBubble(items: DockItem[], id: string): DockItem[] {
  if (items.some(i => i.id === id)) return items;
  return [...items, { id, min: true }].slice(0, MAX_REMEMBERED);
}

/** Bỏ các hội thoại không còn tồn tại / người dùng không còn tham gia */
export const keepExisting = (items: DockItem[], exists: (id: string) => boolean): DockItem[] => items.filter(i => exists(i.id));

export function readDock(raw: string | null): DockItem[] {
  try {
    const p = JSON.parse(raw || '[]');
    return Array.isArray(p) ? p.filter(x => x && typeof x.id === 'string').map(x => ({ id: x.id, min: !!x.min })).slice(0, MAX_REMEMBERED) : [];
  } catch { return []; }
}
