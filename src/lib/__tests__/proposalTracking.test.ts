import { describe, it, expect } from 'vitest';
import { eventGroupKey, trackMaterial, trackAdvance, buildTrackedProposals } from '../proposalTracking';

const mat = (x: any = {}) => ({ id: 'm1', code: 'DX-DA_57-20261130', projectId: 'P1', status: 'find_supplier', items: [{ name: 'Xi măng', qty: 10, unit: 'bao' }], quotes: [], purchaseOrderIds: [], createdAt: '2026-11-30T10:00:00Z', ...x });
const adv = (x: any = {}) => ({ id: 'DX-20261130-4821', projectId: 'P1', taskName: 'Sơn', status: 'pending_approval', amount: 5000000, approverName: 'Long', type: 'subcontractor_advance', date: '2026-11-30', ...x });

describe('nhận ra sự kiện thuộc đề xuất nào', () => {
  it('vật tư: theo mã, bỏ hậu tố -MUA / -TNCC; tin cũ không có tên đối tượng thì đọc mã trong câu', () => {
    expect(eventGroupKey({ objKind: 'material', objName: 'DX-DA_57-20261130-MUA', text: 'x' })).toBe('mat:DX-DA_57-20261130');
    expect(eventGroupKey({ objKind: 'material', objName: undefined, text: 'Đề xuất vật tư VATTU-DA_57-2026 · Nhà A' })).toBe('mat:VATTU-DA_57-2026');
  });
  it('thu chi: theo mã đề xuất kể cả khi cột tên là tên công việc; không có mã thì KHÔNG gom theo tên công việc', () => {
    expect(eventGroupKey({ objKind: 'proposal', objName: 'Sơn nước', text: 'Đề xuất tạm ứng DX-20261130-4821: 5.000đ' })).toBe('adv:DX-20261130-4821');
    expect(eventGroupKey({ objKind: 'proposal', objName: 'DX-EXP-20261130-1234', text: 'Duyệt' })).toBe('adv:DX-EXP-20261130-1234');
    expect(eventGroupKey({ objKind: 'proposal', objName: 'Sơn nước', text: 'Đề xuất chi phí' })).toBe('');
    expect(eventGroupKey({ objKind: 'task', objName: 'Sơn nước', text: 'Nhận việc' })).toBe('');
  });
});

describe('trạng thái đề xuất vật tư', () => {
  it('chờ tìm nhà cung cấp: đủ 5 bước, đứng ở bước đầu', () => {
    const p = trackMaterial(mat(), []);
    expect(p.steps).toHaveLength(5); expect(p.current).toBe(0); expect(p.state).toBe('open'); expect(p.waiting).toContain('tìm nhà cung cấp');
  });
  it('vật tư có mã mua đi thẳng: chỉ 3 bước (không vẽ tìm NCC / duyệt)', () => {
    const p = trackMaterial(mat({ status: 'waiting_order' }), []);
    expect(p.steps).toEqual(['Chờ đặt hàng', 'Đã đặt hàng', 'Đã nhận hàng']); expect(p.current).toBe(0);
  });
  it('đã đặt, nhận một phần: ghi rõ số đơn đã đủ; đơn đã hủy không tính', () => {
    const orders = [
      { id: 'PO-1', proposalId: 'm1', status: 'confirmed', supplierName: 'A', items: [{ qty: 2, receivedQty: 2 }] },
      { id: 'PO-2', proposalId: 'm1', status: 'confirmed', supplierName: 'B', items: [{ qty: 5, receivedQty: 1 }] },
      { id: 'PO-3', proposalId: 'm1', status: 'cancelled', items: [] },
    ];
    const p = trackMaterial(mat({ status: 'ordered', quotes: [{ id: 'q' }] }), orders);
    expect(p.orders.map(o => o.received)).toEqual(['full', 'partial']);
    expect(p.stageLabel).toBe('Đang nhận hàng'); expect(p.waiting).toContain('1/2 đơn'); expect(p.current).toBe(3);
  });
  it('đã nhận = hoàn tất, đã hủy = dừng', () => {
    expect(trackMaterial(mat({ status: 'received' }), []).state).toBe('done');
    const c = trackMaterial(mat({ status: 'cancelled' }), []); expect(c.state).toBe('stopped'); expect(c.current).toBe(-1);
  });
});

describe('trạng thái đề xuất thu chi', () => {
  it('chờ duyệt nêu tên người duyệt; chờ lập phiếu nêu số tiền duyệt; từ chối = dừng', () => {
    expect(trackAdvance(adv()).waiting).toBe('Chờ Long duyệt');
    const p = trackAdvance(adv({ status: 'pending_payment', approvedAmount: 4000000 })); expect(p.current).toBe(1); expect(p.waiting).toContain('4.000.000đ');
    expect(trackAdvance(adv({ status: 'rejected' })).state).toBe('stopped');
  });
  it('chỉ lấy đúng dự án / công việc và KHÔNG lộ đề xuất nội bộ kế toán', () => {
    const data = { materials: [mat({ taskId: 'T1' }), mat({ id: 'm2', projectId: 'P2' })], orders: [], advances: [adv(), adv({ id: 'a2', type: 'supplier_payment_proposal' }), adv({ id: 'a3', type: 'salary_advance' })] };
    expect(buildTrackedProposals('P1', data).map(p => p.key).sort()).toEqual(['adv:DX-20261130-4821', 'mat:m1']);
    expect(buildTrackedProposals('P1', data, 'T1').map(p => p.key)).toEqual(['mat:m1']);
  });
});
