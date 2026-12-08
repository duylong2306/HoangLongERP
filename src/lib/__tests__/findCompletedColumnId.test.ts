import { describe, it, expect } from 'vitest';
import { findCompletedColumnId, getDefaultColumns, type KanbanColumn } from '../kanbanLogic';

const col = (id: string, name: string, automation?: KanbanColumn['automation']): KanbanColumn =>
  ({ id, name, color: '', iconColor: '', automation });

describe('findCompletedColumnId', () => {
  it('bộ cột mặc định → col_done', () => {
    expect(findCompletedColumnId(getDefaultColumns())).toBe('col_done');
  });

  it('col_done bị đặt tên NGHIỆM THU (còn quy tắc cũ) → vẫn chọn cột tên HOÀN THÀNH', () => {
    const cols = [
      col('col_done', 'NGHIỆM THU', { type: 'auto_complete', statusSet: 'completed' }),
      col('col_x', '07. HOÀN THÀNH'),
      col('col_y', 'KHÔNG HOÀN THÀNH'),
    ];
    expect(findCompletedColumnId(cols)).toBe('col_x');
  });

  it('không nhận nhầm "KHÔNG HOÀN THÀNH" dù đứng trước', () => {
    expect(findCompletedColumnId([col('a', 'KHÔNG HOÀN THÀNH'), col('b', 'Hoàn tất')])).toBe('b');
  });

  it('không có cột tên hoàn thành → theo quy tắc của cột', () => {
    expect(findCompletedColumnId([col('a', 'MỚI'), col('b', 'BÀN GIAO', { type: 'none', statusSet: 'completed' })])).toBe('b');
  });

  it('không xác định được / chưa tải cột → undefined để giữ nguyên vị trí thẻ', () => {
    expect(findCompletedColumnId([col('a', 'MỚI'), col('b', 'ĐANG LÀM')])).toBeUndefined();
    expect(findCompletedColumnId([])).toBeUndefined();
    expect(findCompletedColumnId(undefined)).toBeUndefined();
  });
});
