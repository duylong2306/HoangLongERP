/** Phụ lục hợp đồng: giá trị tăng/giảm, chỉ phụ lục ĐÃ DUYỆT mới được cộng vào giá trị hợp đồng (Công Nợ Thu). */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import type { QuoteStore } from '../quoteStore';
import { appendicesOf, buildAppendixHtml, buildAppendixRecord, currentContractValue, mainQuotes, validateAppendix } from '../appendix';
import { buildQuoteRecord, emptyQuote } from '../quoteModel';
import { emptyDraft, type CustomSector } from '../model';
import { approvedContractByProject } from '../../../lib/projectContract';
import type { ArchivedQuote, Customer, Project } from '../../../types';

const { columns: _c, ...base } = emptyDraft();
const sector: CustomSector = { ...base, key: 'lv_a', name: 'Rèm cửa', abbr: 'RC' };
const project = { id: 'p1', name: 'Rèm nhà anh Ba', type: 'lv_a', customerId: 'c1' } as Project;
const customer = { id: 'c1', name: 'Anh Ba', phone: '090', address: 'HN' } as Customer;
const parent = (over: Partial<ArchivedQuote> = {}) => ({
  ...buildQuoteRecord({ ...emptyQuote(sector), lines: [{ id: 'l', name: 'Rèm', unit: 'm2', qty: '1', length: '', width: '', unitPrice: '10000000' }] }, { sector, project, customer, now: new Date('2026-12-08T03:00:00Z') }),
  isApproved: true, contractApproved: true, ...over,
}) as ArchivedQuote;
const input = (over = {}) => ({ direction: 'increase' as const, amount: 2_000_000, content: 'Thêm 1 bộ rèm phòng ngủ', reason: '', ...over });
const approved = (a: ArchivedQuote) => ({ ...a, contractApproved: true }) as ArchivedQuote;

describe('phụ lục: giá trị và công nợ', () => {
  it('phụ lục tăng dương, giảm âm; mã và số thứ tự theo hợp đồng gốc', () => {
    const p = parent();
    const up = buildAppendixRecord(p, input(), { no: 1 });
    const down = buildAppendixRecord(p, input({ direction: 'decrease', amount: 500_000 }), { no: 2 });
    expect(up.totalAmount).toBe(2_000_000);
    expect(down.totalAmount).toBe(-500_000);
    expect(up.code).toBe(`${p.code}-PL01`);
    expect(down.code).toBe(`${p.code}-PL02`);
    expect([up.sector, up.projectId]).toEqual([p.sector, p.projectId]);
  });

  it('giá trị hợp đồng hiện tại chỉ cộng phụ lục ĐÃ DUYỆT; hủy duyệt thì trừ ra', () => {
    const p = parent();
    const up = buildAppendixRecord(p, input(), { no: 1 });
    const down = buildAppendixRecord(p, input({ direction: 'decrease', amount: 500_000 }), { no: 2 });
    expect(currentContractValue(p, [p, up, down])).toBe(10_000_000);                    // chưa duyệt phụ lục nào
    expect(currentContractValue(p, [p, approved(up), down])).toBe(12_000_000);          // duyệt phụ lục tăng
    expect(currentContractValue(p, [p, approved(up), approved(down)])).toBe(11_500_000); // duyệt cả phụ lục giảm
    expect(currentContractValue({ ...p, contractApproved: false }, [p, approved(up)])).toBe(0);   // gốc chưa duyệt
  });

  it('Kế toán cộng theo từng bản ghi đã duyệt cùng dự án → phụ lục tự được cộng/trừ, không phải sửa Kế toán', () => {
    const p = parent();
    const up = buildAppendixRecord(p, input(), { no: 1 });
    const down = buildAppendixRecord(p, input({ direction: 'decrease', amount: 500_000 }), { no: 2 });
    expect(approvedContractByProject([p, up, down]).get('p1')).toBe(10_000_000);
    expect(approvedContractByProject([p, approved(up), approved(down)]).get('p1')).toBe(11_500_000);
  });

  it('tách phụ lục khỏi báo giá chính; sắp theo số thứ tự', () => {
    const p = parent();
    const a1 = buildAppendixRecord(p, input(), { no: 1 });
    const a2 = buildAppendixRecord(p, input(), { no: 2 });
    expect(mainQuotes([a2, p, a1]).map(q => q.id)).toEqual([p.id]);
    expect(appendicesOf([a2, p, a1], p.id).map(q => q.config!.appendix!.no)).toEqual([1, 2]);
  });

  it('kiểm tra: giá trị > 0, có nội dung', () => {
    expect(validateAppendix({ amount: 0, content: 'x' }).join()).toContain('lớn hơn 0');
    expect(validateAppendix({ amount: 1, content: '  ' }).join()).toContain('nội dung');
    expect(validateAppendix({ amount: 1, content: 'x' })).toEqual([]);
  });

  it('bản in phụ lục có số hợp đồng gốc, nội dung, giá trị và giá trị sau điều chỉnh', () => {
    const p = parent();
    const a = buildAppendixRecord(p, input({ reason: 'Khách đổi ý' }), { no: 1 });
    const html = buildAppendixHtml(a, p, 10_000_000, { companyName: 'Công ty Thử' }, 'Rèm cửa');
    ['PHỤ LỤC HỢP ĐỒNG SỐ 01', p.code.replace(/^BG/, 'HĐ'), 'Thêm 1 bộ rèm phòng ngủ', 'Lý do: Khách đổi ý', 'tăng <strong>2.000.000</strong>', '12.000.000', 'Công ty Thử']
      .forEach(t => expect(html).toContain(t));
    expect(html).not.toContain('{{');
    const less = buildAppendixHtml(buildAppendixRecord(p, input({ direction: 'decrease', amount: 500_000 }), { no: 2 }), p, 12_000_000, null, 'Rèm cửa');
    expect(less).toContain('giảm <strong>500.000</strong>');
    expect(less).toContain('11.500.000');
  });
});

describe('tab Hợp đồng: thêm và duyệt phụ lục', () => {
  const setup = (rows: ArchivedQuote[]) => {
    const db = [...rows];
    const store: QuoteStore = {
      getBusiness: async () => ({ companyName: 'Công ty Thử' }), ensureReceivable: async () => {},
      list: async () => db.map(r => ({ ...r })),
      save: async q => { const i = db.findIndex(r => r.id === q.id); if (i >= 0) db[i] = q; else db.push(q); },
    };
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[customer]} preselectedProjectId="p1" store={store} canApproveContract initialTab="contract" />);
    return db;
  };

  it('hợp đồng chưa duyệt thì không có nút Thêm phụ lục', async () => {
    setup([parent({ contractApproved: false })]);
    await screen.findByText(/^Hợp đồng của BG-/);
    expect(screen.queryByRole('button', { name: /Thêm phụ lục/ })).toBeNull();
  });

  it('thêm phụ lục giảm → hiện dòng Chờ duyệt, giá trị hiện tại chưa đổi; duyệt xong mới trừ', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const db = setup([parent()]);
    fireEvent.click(await screen.findByRole('button', { name: /Thêm phụ lục/ }));
    fireEvent.change(screen.getByLabelText('Loại điều chỉnh'), { target: { value: 'decrease' } });
    fireEvent.change(screen.getByLabelText('Giá trị điều chỉnh (đ)'), { target: { value: '500000' } });
    fireEvent.change(screen.getByLabelText('Nội dung điều chỉnh'), { target: { value: 'Bỏ rèm phòng khách' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu phụ lục' }));
    expect(await screen.findByText(/Phụ lục 01/)).toBeTruthy();
    expect(db).toHaveLength(2);
    expect(db[1].totalAmount).toBe(-500_000);
    expect(db[1].contractApproved).toBeFalsy();
    expect(screen.getByText(/gốc \+ phụ lục đã duyệt/).textContent).toContain('10.000.000');

    // Mở phụ lục → duyệt
    fireEvent.click(screen.getByRole('button', { name: 'Mở phụ lục' }));
    expect(await screen.findByTestId('contract-body')).toBeTruthy();
    expect(screen.getByText(/giảm/, { selector: 'p' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt phụ lục' }));
    await waitFor(() => expect(db[1].contractApproved).toBe(true));
    // Hợp đồng gốc còn phụ lục đã duyệt thì không cho hủy duyệt
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));
    expect(await screen.findByText(/gốc \+ phụ lục đã duyệt/)).toBeTruthy();
    expect(screen.getByText(/gốc \+ phụ lục đã duyệt/).textContent).toContain('9.500.000');
    fireEvent.click(screen.getByRole('button', { name: 'Mở hợp đồng' }));
    const cancel = await screen.findByRole('button', { name: 'Hủy duyệt hợp đồng' });
    expect((cancel as HTMLButtonElement).disabled).toBe(true);
  });

  it('báo lỗi khi giá trị bằng 0 hoặc thiếu nội dung', async () => {
    const db = setup([parent()]);
    fireEvent.click(await screen.findByRole('button', { name: /Thêm phụ lục/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu phụ lục' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(db).toHaveLength(1);
  });

  it('phụ lục không lẫn vào danh sách báo giá ở tab Báo giá', async () => {
    const p = parent();
    setup([p, buildAppendixRecord(p, input(), { no: 1 })]);
    fireEvent.click(await screen.findByRole('tab', { name: 'Báo giá' }));
    expect(await screen.findByText(p.code)).toBeTruthy();
    expect(screen.queryByText(new RegExp(`${p.code}-PL01`))).toBeNull();
  });

  it('hợp đồng gốc chưa duyệt thì không duyệt được phụ lục (tránh cộng công nợ thiếu hợp đồng)', async () => {
    const p = parent({ contractApproved: false });
    setup([p, buildAppendixRecord(p, input(), { no: 1 })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở phụ lục' }));
    const button = await screen.findByRole('button', { name: 'Duyệt phụ lục' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/duyệt hợp đồng gốc trước/)).toBeTruthy();
  });

  it('hợp đồng gốc vừa bị người khác hủy duyệt thì bấm duyệt phụ lục bị chặn', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const p = parent();
    const db = setup([p, buildAppendixRecord(p, input(), { no: 1 })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở phụ lục' }));
    const button = await screen.findByRole('button', { name: 'Duyệt phụ lục' }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    db[0] = { ...db[0], contractApproved: false };   // người khác hủy duyệt sau khi màn này đã mở
    fireEvent.click(button);
    expect((await screen.findByRole('alert')).textContent).toContain('duyệt hợp đồng gốc trước');
    expect(db[1].contractApproved).toBeFalsy();
  });
});
