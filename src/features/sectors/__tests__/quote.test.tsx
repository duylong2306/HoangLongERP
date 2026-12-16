import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import type { QuoteStore } from '../quoteStore';
import { buildContractHtml, contractBasis } from '../contractTemplate';
import { buildQuoteHtml } from '../quoteTemplate';
import { approvedContractByProject } from '../../../lib/projectContract';
import { lineTotal, quoteTotals, type UnitLine } from '../engines/unitPrice';
import { buildQuoteRecord, draftFromQuote, emptyQuote, validateQuote } from '../quoteModel';
import { emptyDraft, type CustomSector } from '../model';
import { canQuoteSector, canViewSector, hasAnyQuotePermission } from '../access';
import type { ArchivedQuote, Customer, Project } from '../../../types';

const { columns: _c, ...base } = emptyDraft();
const sector: CustomSector = { ...base, key: 'lv_a', name: 'Rèm cửa', abbr: 'RC' };
const project = { id: 'p1', name: 'Rèm nhà anh Ba', type: 'lv_a', customerId: 'c1' } as Project;
const customer = { id: 'c1', name: 'Anh Ba', phone: '090', address: 'HN' } as Customer;

const line = (over: Partial<UnitLine>): UnitLine => ({ id: 'l', name: 'Rèm vải', unit: 'm2', qty: '1', length: '', width: '', unitPrice: '0', ...over });

describe('cách tính Đơn giá', () => {
  it('số lượng × dài × rộng × đơn giá; trống kích thước thì không nhân', () => {
    expect(lineTotal(line({ qty: '2', length: '2,5', width: '1.6', unitPrice: '300000' }))).toBe(2_400_000);
    expect(lineTotal(line({ qty: '3', unitPrice: '450000' }))).toBe(1_350_000);
    expect(lineTotal(line({ length: '1.235', width: '1.235', unitPrice: '1000000' }))).toBe(1_525_225);
    expect(lineTotal(line({ qty: '0.3335', unitPrice: '1000' }))).toBe(333.5);
  });

  it('chiết khấu trước, VAT trên số còn lại, KHÔNG làm tròn', () => {
    const lines = [line({ unitPrice: '1000000' }), line({ unitPrice: '333333' })];
    expect(quoteTotals(lines, 0, 0)).toEqual({ subtotal: 1_333_333, discount: 0, vat: 0, total: 1_333_333 });
    expect(quoteTotals(lines, 5, 8)).toEqual({ subtotal: 1_333_333, discount: 66_666.65, vat: 101_333.308, total: 1_367_999.658 });
  });
});

describe('bản ghi báo giá', () => {
  it('VAT và chiết khấu mặc định 0%', () => {
    expect(emptyQuote(sector)).toMatchObject({ vat: '0', discount: '0' });
  });

  it('chặn dòng thiếu tên, số lượng 0, số âm, tỷ lệ quá 100', () => {
    expect(validateQuote({ lines: [], discount: '0', vat: '0', notes: '' })).toHaveLength(1);
    expect(validateQuote({ lines: [line({ name: ' ', qty: '0', unitPrice: '-1' })], discount: '101', vat: '0', notes: '' })).toHaveLength(4);
  });

  it('lưu rồi mở lại giữ nguyên số liệu; sửa không đổi mã và các trường duyệt', () => {
    const draft = { ...emptyQuote(sector), vat: '8', lines: [line({ qty: '2', length: '2,5', width: '1,6', unitPrice: '300000' })] };
    const saved = buildQuoteRecord(draft, { sector, project, customer, now: new Date('2026-12-08T03:00:00Z') });
    expect(saved).toMatchObject({ sector: 'lv_a', projectId: 'p1', customerName: 'Anh Ba', totalAmount: 2_592_000, date: '2026-12-08' });
    expect(saved.code).toMatch(/^BG-RC-2026-\d{6}$/);
    const again = buildQuoteRecord(draftFromQuote({ ...saved, legalHtml: 'giữ' }), { sector, project, customer });
    expect(again).toMatchObject({ id: saved.id, code: saved.code, createdAt: saved.createdAt, totalAmount: 2_592_000, legalHtml: 'giữ' });
  });
});

describe('quyền báo giá', () => {
  it('cấp riêng với quyền xem bảng dự án; quản trị luôn được', () => {
    expect(canQuoteSector('lv_a', ['projects-lv-a'], false)).toBe(false);
    expect(canQuoteSector('lv_a', ['quotes-lv-a'], false)).toBe(true);
    expect(canViewSector('lv_a', ['quotes-lv-a'], false)).toBe(false);
    expect(canQuoteSector('lv_a', [], true)).toBe(true);
    expect(hasAnyQuotePermission(['quotes', 'quotes-construction'])).toBe(false);
    expect(hasAnyQuotePermission(['quotes-lv-a'])).toBe(true);
  });
});

describe('màn báo giá', () => {
  const memory = () => {
    const rows: ArchivedQuote[] = [];
    const store: QuoteStore = {
      getBusiness: async () => ({ companyName: 'Công ty Thử' }),
      ensureReceivable: vi.fn(async () => {}),
      list: async key => rows.filter(r => r.sector === key),
      save: vi.fn(async q => { const i = rows.findIndex(r => r.id === q.id); if (i < 0) rows.push(q); else rows[i] = q; }),
    };
    return { rows, store };
  };
  const show = (store: QuoteStore) => render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[customer]} preselectedProjectId="p1" store={store} />);
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('tick "Giá đã bao gồm VAT" thì không cộng VAT, lưu và mở lại vẫn giữ', async () => {
    const { rows, store } = memory();
    show(store);
    fireEvent.click(await screen.findByRole('button', { name: /Lập báo giá/ }));
    type('Hạng mục dòng 1', 'Rèm vải');
    type('Đơn giá dòng 1', '1000000');
    type('VAT %', '8');
    expect(screen.getByTestId('quote-total').textContent).toBe('1.080.000 đ');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByTestId('quote-total').textContent).toBe('1.000.000 đ');
    expect((screen.getByLabelText('VAT %') as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo giá' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Mở' }));
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    expect(rows[0]).toMatchObject({ totalAmount: 1_000_000, config: { vatIncluded: true, vatPercent: 0 } });
  });

  it('lập, lưu, mở lại và sửa báo giá', async () => {
    const { rows, store } = memory();
    show(store);
    fireEvent.click(await screen.findByRole('button', { name: /Lập báo giá/ }));
    type('Hạng mục dòng 1', 'Rèm vải');
    type('Số lượng dòng 1', '2');
    type('Đơn giá dòng 1', '300000');
    expect(screen.getByTestId('quote-total').textContent).toBe('600.000 đ');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo giá' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Mở' }));
    type('Số lượng dòng 1', '3');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo giá' }));
    await waitFor(() => expect(rows[0].totalAmount).toBe(900_000));
    expect(rows).toHaveLength(1);
  });

  it('thiếu thông tin thì không lưu', async () => {
    const { store } = memory();
    show(store);
    fireEvent.click(await screen.findByRole('button', { name: /Lập báo giá/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo giá' }));
    expect(screen.getByRole('alert').textContent).toContain('chưa có tên');
    expect(store.save).not.toHaveBeenCalled();
  });

  it('lỗi tải thì báo lỗi, không cho lập đè', async () => {
    show({ ...memory().store, list: async () => { throw new Error('Mất mạng'); } });
    expect((await screen.findByRole('alert')).textContent).toBe('Mất mạng');
    expect(screen.queryByRole('button', { name: /Lập báo giá/ })).toBeNull();
  });
});

describe('duyệt báo giá và hợp đồng', () => {
  const saved = (over: Partial<ArchivedQuote> = {}) => ({
    ...buildQuoteRecord({ ...emptyQuote(sector), vat: '8', lines: [line({ unitPrice: '1000000' })] }, { sector, project, customer }),
    ...over,
  }) as ArchivedQuote;

  const setup = (rows: ArchivedQuote[], perms = { canApproveQuote: true, canApproveContract: true }) => {
    const store: QuoteStore = {
      list: async () => rows.map(r => ({ ...r })),
      save: vi.fn(async q => { rows[rows.findIndex(r => r.id === q.id)] = q; }),
      getBusiness: async () => ({ companyName: 'Công ty Thử' }),
      ensureReceivable: vi.fn(async () => {}),
    };
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[customer]} preselectedProjectId="p1" currentUser={{ id: 'u1', name: 'Sếp' }} store={store} {...perms} />);
    return store;
  };
  const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
  const enabled = async (name: string) => {
    const button = await screen.findByRole('button', { name });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    return button;
  };

  it('duyệt báo giá → duyệt hợp đồng → tính vào giá trị hợp đồng; hủy thì trừ lại', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const rows = [saved()];
    const store = setup(rows);
    expect(approvedContractByProject(rows).size).toBe(0);

    await click('Mở');
    await click('Duyệt báo giá');
    await screen.findByText('Đã duyệt báo giá.');
    expect(rows[0]).toMatchObject({ isApproved: true, approvedBy: 'Sếp' });

    await click('Hợp đồng');   // nút trong trình sửa báo giá
    fireEvent.click(await enabled('Duyệt hợp đồng'));
    await screen.findByRole('button', { name: 'Hủy duyệt hợp đồng' });
    expect(rows[0].contractApproved).toBe(true);
    expect(rows[0].contractHtml).toContain('Công ty Thử');
    expect(store.ensureReceivable).toHaveBeenCalledTimes(1);
    expect(approvedContractByProject(rows).get('p1')).toBe(1_080_000);
    expect(screen.queryByRole('button', { name: 'Sửa nội dung' })).toBeNull();

    fireEvent.click(await enabled('Hủy duyệt hợp đồng'));
    await screen.findByRole('button', { name: 'Duyệt hợp đồng' });
    expect(approvedContractByProject(rows).size).toBe(0);
  });

  it('không có quyền thì không có nút duyệt; chưa duyệt báo giá thì không có hợp đồng', async () => {
    setup([saved()], { canApproveQuote: false, canApproveContract: false });
    expect(screen.queryByRole('button', { name: 'Mở hợp đồng' })).toBeNull();
    await click('Mở');
    expect(screen.queryByRole('button', { name: 'Duyệt báo giá' })).toBeNull();
  });

  it('người khác vừa sửa báo giá thì không duyệt được bản cũ', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const rows = [saved()];
    const store = setup(rows);
    await click('Mở');
    rows[0] = { ...rows[0], totalAmount: 9, updatedAt: 'khác' };
    await click('Duyệt báo giá');
    expect((await screen.findByRole('alert')).textContent).toContain('người khác thay đổi');
    expect(store.save).not.toHaveBeenCalled();
  });

  it('báo giá đổi sau khi soạn hợp đồng thì phải tạo lại, chưa cho duyệt', async () => {
    setup([saved({ isApproved: true, contractHtml: '<p>bản cũ</p>' })]);
    await click('Mở hợp đồng');
    expect((await screen.findByRole('button', { name: 'Duyệt hợp đồng' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Tạo lại từ mẫu' })).toBeTruthy();
  });

  it('hợp đồng ghi đúng tổng tiền, dòng VAT và câu "đã bao gồm VAT"', () => {
    const q = saved();
    const html = buildContractHtml(q, null, 'Rèm cửa');
    expect(html).toContain('Thuế VAT 8%');
    expect(html).toContain('1.080.000');
    const inc = buildQuoteRecord({ ...emptyQuote(sector), vatIncluded: true, lines: [line({ unitPrice: '1000000', name: '<b>x</b>' })] }, { sector, project });
    const html2 = buildContractHtml(inc, null, 'Rèm cửa');
    expect(html2).toContain('đã bao gồm thuế giá trị gia tăng');
    expect(html2).not.toContain('Thuế VAT');
    expect(html2).toContain('&lt;b&gt;x');
    expect(contractBasis(inc)).not.toBe(contractBasis(q));
  });
});

describe('bản in báo giá', () => {
  const make = (over: Record<string, unknown> = {}) => buildQuoteRecord(
    { ...emptyQuote(sector), discount: '10', vat: '8', notes: 'Hiệu lực 15 ngày\n<script>x</script>', lines: [line({ unitPrice: '1000000' })], ...over },
    { sector, project, customer, user: { id: 'u', name: 'Chị Tư' }, now: new Date('2026-12-08T03:00:00Z') },
  );

  it('có công ty, khách, bảng giá, bằng chữ, ghi chú; thông tin trống thì bỏ dòng', () => {
    const html = buildQuoteHtml(make(), { companyName: 'Công ty Thử', phone: '0123' }, 'Rèm cửa');
    ['Công ty Thử', 'BẢNG BÁO GIÁ', 'Ngày 08/12/2026', 'Anh Ba', 'Chiết khấu 10%', 'Thuế VAT 8%', '972.000', 'Bằng chữ', 'Hiệu lực 15 ngày<br />', 'Chị Tư']
      .forEach(text => expect(html).toContain(text));
    expect(html).not.toContain('Mã số thuế');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('đã bao gồm thuế');
  });

  it('kích thước in theo kiểu Việt (dấu phẩy thập phân)', () => {
    expect(buildQuoteHtml(make({ lines: [line({ length: '2,5', width: '1,6', unitPrice: '1000' })] }), null, 'Rèm cửa')).toContain('2,5 × 1,6');
  });

  it('giá đã gồm VAT thì ghi rõ, không có dòng VAT', () => {
    const html = buildQuoteHtml(make({ vatIncluded: true }), null, 'Rèm cửa');
    expect(html).toContain('đã bao gồm thuế giá trị gia tăng');
    expect(html).not.toContain('Thuế VAT');
  });

  it('mở bản in từ danh sách rồi quay lại', async () => {
    const q = make();
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[customer]} preselectedProjectId="p1"
      store={{ list: async () => [q], save: async () => {}, getBusiness: async () => ({ companyName: 'Công ty Thử' }), ensureReceivable: async () => {} }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bản in' }));
    await waitFor(() => expect(screen.getByTestId('quote-body').textContent).toContain('Công ty Thử'));
    expect(screen.getByRole('button', { name: 'In / Lưu PDF' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));
    expect(await screen.findByRole('button', { name: 'Mở' })).toBeTruthy();
  });
});
