/**
 * Lĩnh vực tự tạo đã tải, để mọi màn tra được TÊN từ mã `lv_...` mà không phải truyền props qua nhiều tầng.
 * App nạp vào (xem useDemoSectors); công ty chưa mở tính năng thì danh sách luôn rỗng.
 */
import type { CustomSector } from './model';

export const SECTORS_UPDATED_EVENT = 'hl-sectors-updated';

let current: CustomSector[] = [];

export const getCustomSectors = (): CustomSector[] => current;

export function setCustomSectors(list: CustomSector[]): void {
  const next = list.map(s => `${s.key}:${s.name}`).join('|');
  if (next === current.map(s => `${s.key}:${s.name}`).join('|')) { current = list; return; }
  current = list;
  window.dispatchEvent(new CustomEvent(SECTORS_UPDATED_EVENT));
}

export const customSectorName = (type?: string | null): string | undefined => current.find(s => s.key === type)?.name;
