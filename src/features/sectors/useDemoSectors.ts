/**
 * Danh sách lĩnh vực tự tạo của công ty đang mở tính năng. Tải cho MỌI người dùng của công ty đó vì các màn khác
 * cần tên lĩnh vực; riêng menu Phòng Dự Án Demo chỉ quản trị thấy.
 */
import { useEffect, useState } from 'react';
import { defaultStore, type SectorStore } from './store';
import { setCustomSectors } from './customSectors';
import type { CustomSector } from './model';

export function useDemoSectors(enabled: boolean, store: SectorStore = defaultStore) {
  const [sectors, setSectors] = useState<CustomSector[]>([]);
  useEffect(() => {
    if (!enabled) { setSectors([]); return; }
    let alive = true;
    // Lỗi tải (vd chưa tạo bảng) thì menu để trống; màn Demo sẽ báo lỗi cụ thể
    store.list().then(list => { if (alive) setSectors(list); }).catch(() => {});
    return () => { alive = false; };
  }, [enabled, store]);
  useEffect(() => { setCustomSectors(sectors); }, [sectors]);
  return [sectors, setSectors] as const;
}
