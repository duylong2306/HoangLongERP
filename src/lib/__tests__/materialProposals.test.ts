import { describe, it, expect, vi, beforeEach } from 'vitest';

const M = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), orders: vi.fn(), logged: vi.fn() }));
vi.mock('../dbService', () => ({ dbService: { materialProposals: { list: M.list, create: M.create }, purchaseOrders: { list: M.orders } } }));
vi.mock('../projectEvents', () => ({ loadObjNamesWithPrefix: M.logged }));

import { createMaterialProposalsFromItems, nextMaterialCode } from '../materialProposals';

const P = 'DX-DA_57-20261201';
const item = (maSanPham = '') => ({ id: maSanPham || 'x', name: 'Xi măng', qty: 1, unit: 'bao', maSanPham });
const run = (items = [item()]) => createMaterialProposalsFromItems({ items, code: P, projectId: 'P1', projectName: 'A', createdBy: 'u', createdByName: 'U' });

beforeEach(() => { M.list.mockResolvedValue([]); M.create.mockResolvedValue(undefined); M.orders.mockResolvedValue([]); M.logged.mockResolvedValue([]); });

describe('cấp mã đề xuất vật tư không trùng', () => {
  it('đánh số từ 01; lấy số lớn nhất + 1; mã cũ không số, mã đầu khác không tính', () => {
    expect(nextMaterialCode(P, [])).toBe(`${P}-01`);
    expect(nextMaterialCode(P, [P, `${P}-MUA`, 'DX-DA_5-20261201-09', undefined])).toBe(`${P}-01`);
    expect(nextMaterialCode(P, [`${P}-01`, `${P}-07-TNCC`, `${P}-03-MUA`])).toBe(`${P}-08`);
    expect(nextMaterialCode('VATTU-A-2026', ['VATTU-A-2026-99'])).toBe('VATTU-A-2026-100');
  });
  it('2 lần tạo trong cùng ngày ra 2 mã khác nhau; mã trả về dùng cho nhật ký', async () => {
    const first = await run();
    expect(first.code).toBe(`${P}-01`); expect(first.created[0].code).toBe(`${P}-01`);
    M.list.mockResolvedValue(first.created);
    expect((await run()).code).toBe(`${P}-02`);
    expect(M.list).toHaveBeenLastCalledWith(true);
  });
  it('tách 2 nhóm: cùng số thứ tự, khác hậu tố', async () => {
    const r = await run([item('SP1'), item()]);
    expect(r.created.map(p => p.code)).toEqual([`${P}-01-MUA`, `${P}-01-TNCC`]);
  });
  it('không cấp lại số của đề xuất đã xóa còn dấu ở đơn mua hoặc nhật ký', async () => {
    M.orders.mockResolvedValue([{ proposalCode: `${P}-02` }]); M.logged.mockResolvedValue([`${P}-04-MUA`]);
    expect((await run()).code).toBe(`${P}-05`);
  });
});
