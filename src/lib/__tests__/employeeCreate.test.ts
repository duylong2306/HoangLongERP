import { describe, it, expect, vi } from 'vitest';

// Thêm hồ sơ mới chỉ được CHÈN: trùng mã thì báo false, không ghi đè hồ sơ đang có.
const db = vi.hoisted(() => {
  const select = vi.fn();
  const insert = vi.fn(() => ({ select }));
  const upsert = vi.fn();
  return { select, insert, upsert, client: { from: () => ({ insert, upsert }) } };
});
vi.mock('../supabase', async (orig) => ({ ...(await orig() as object), getSupabase: () => db.client }));

import { dbService } from '../dbService';

describe('dbService.employees.create', () => {
  it('chèn mới, chỉ đòi trả về cột id', async () => {
    db.select.mockResolvedValueOnce({ data: [{ id: 'NV027' }], error: null });
    expect(await dbService.employees.create({ id: 'NV027', name: 'A' })).toBe(true);
    expect(db.select).toHaveBeenCalledWith('id');
    expect(db.upsert).not.toHaveBeenCalled();
  });

  it('mã đã tồn tại thì trả false, không upsert', async () => {
    db.select.mockResolvedValueOnce({ data: null, error: { code: '23505', message: 'duplicate key' } });
    expect(await dbService.employees.create({ id: 'NV025', name: 'B' })).toBe(false);
    expect(db.upsert).not.toHaveBeenCalled();
  });
});
