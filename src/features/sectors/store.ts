/**
 * Nguồn dữ liệu của màn Demo — chỉ gom các hàm dbService cần dùng, để giao diện thử được mà không cần Supabase.
 */
import { dbService } from '../../lib/dbService';
import type { KanbanColumn } from '../../lib/kanbanLogic';
import type { BuiltinSectorKey } from './registry';
import { newSectorKey, type CustomSector, type SectorDraft } from './model';

export interface SectorStore {
  list(): Promise<CustomSector[]>;
  save(sector: CustomSector): Promise<void>;
  /** null = chưa lưu cột nào HOẶC không tải được */
  getColumns(key: string): Promise<KanbanColumn[] | null>;
  saveColumns(key: string, columns: KanbanColumn[]): Promise<void>;
}

export const defaultStore: SectorStore = {
  list: () => dbService.sectors.list(),
  save: sector => dbService.sectors.save(sector),
  getColumns: async key => (await dbService.kanbanColumns.get(key))?.columns ?? null,
  saveColumns: (key, columns) => dbService.kanbanColumns.save(key, columns, 280),
};

export const isBuiltinSource = (key: string): key is BuiltinSectorKey =>
  key === 'construction' || key === 'furniture' || key === 'mechanical';

/**
 * Lưu bản nháp: lĩnh vực trước (chưa có bảng thì dừng ngay, không ghi gì), rồi cột Kanban.
 * dbService.kanbanColumns.save không ném lỗi nên phải ĐỌC LẠI để chắc cột đã vào CSDL.
 */
export async function saveDraft(store: SectorStore, draft: SectorDraft): Promise<CustomSector> {
  const { columns, key, ...rest } = draft;
  const sector: CustomSector = { ...rest, name: rest.name.trim(), key: key ?? newSectorKey() };
  const cleanColumns = columns.map(c => ({ ...c, name: c.name.trim() }));

  await store.save(sector);
  await store.saveColumns(sector.key, cleanColumns);

  const saved = await store.getColumns(sector.key);
  const ids = (list: KanbanColumn[]) => list.map(c => `${c.id}:${c.name}`).join('|');
  if (!saved || ids(saved) !== ids(cleanColumns)) {
    // Giữ key lại cho lần bấm lưu sau, tránh tạo trùng lĩnh vực
    draft.key = sector.key;
    throw new Error('Đã lưu lĩnh vực nhưng CHƯA lưu được cột Kanban. Bấm lưu lại.');
  }
  return sector;
}
