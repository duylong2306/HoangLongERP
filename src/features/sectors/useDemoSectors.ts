/** Danh sách lĩnh vực tự tạo để hiện trên menu. Chỉ tải khi người dùng được vào Phòng Dự Án Demo. */
import { useEffect, useState } from 'react';
import { defaultStore, type SectorStore } from './store';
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
  return [sectors, setSectors] as const;
}
