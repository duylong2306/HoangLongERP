// C2: cách tính Cấu thành (vật tư + hao hụt + tỷ lệ chi phí)
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import type { QuoteStore } from '../quoteStore';
import { compositionUnitPrice, type CompPart } from '../engines/composition';
import { buildQuoteRecord, draftFromQuote, emptyQuote, reprice, validateQuote } from '../quoteModel';
import { buildQuoteHtml } from '../quoteTemplate';
import { groupMoney, ungroupMoney } from '../engines/money';
import { emptyDraft, type CustomSector } from '../model';
import type { Project } from '../../../types';

const { columns: _c, ...base } = emptyDraft();
const sector: CustomSector = { ...base, key: 'lv_a', name: 'Cơ khí mới', abbr: 'CM', methods: ['composition'], rates: { wastage: 5, labor: 12, general: 8, profit: 15, discount: 0, vat: 0 } };
const project = { id: 'p1', name: 'Cửa nhà anh Ba', type: 'lv_a' } as Project;
const part = (name: string, qty: string, price: string, wastage: string): CompPart => ({ id: name, name, unit: '', qty, price, wastage });
const PARTS = [part('Thép hộp', '0,12', '18000000', '5'), part('Que hàn', '1', '150000', '5'), part('Công thợ', '1', '600000', '0')];

const draft = () => {
  const d = emptyQuote(sector);
  return reprice({ ...d, lines: [{ ...d.lines[0], name: 'Cửa sắt', unit: 'bộ', qty: '2', parts: PARTS }] });
};

describe('cách tính Cấu thành', () => {
  it('đúng ví dụ đã chốt: giá gốc 3.025.500 → đơn giá 4.084.425', () => {
    expect(compositionUnitPrice(PARTS, { labor: '12', general: '8', profit: '15' })).toBe(4_084_425);
  });

  it('khớp công thức màn Nội thất cũ: ván hao hụt 5%, phụ kiện phụ trội 15%', () => {
    const parts = [part('Ván', '10', '500000', '5'), part('Phụ kiện', '1', '1000000', '15')];
    const prime = 10 * 500000 * 1.05 + 1000000 * 1.15;
    expect(compositionUnitPrice(parts, { labor: '12', general: '8', profit: '15' })).toBeCloseTo(prime * 1.35, 6);
  });

  it('lưu rồi mở lại giữ cấu thành và tỷ lệ; bản in không lộ giá vốn', () => {
    const saved = buildQuoteRecord(draft(), { sector, project });
    expect(saved.totalAmount).toBe(8_168_850);
    expect(saved.items[0]).toMatchObject({ pricingMethod: 'detail', unitPrice: 4_084_425, totalPrice: 8_168_850 });
    expect(saved.config).toMatchObject({ laborPercent: 12, generalPercent: 8, profitPercent: 15 });
    const again = draftFromQuote(saved);
    expect(again.lines[0].parts).toHaveLength(3);
    expect(reprice(again).lines[0].unitPrice).toBe('4084425');
    const html = buildQuoteHtml(saved, null, sector.name);
    expect(html).toContain('4.084.425');
    expect(html).not.toContain('Thép hộp');
    expect(html).not.toContain('Lợi nhuận');
  });

  it('chặn cấu thành thiếu tên, số lượng 0 và tỷ lệ quá 100', () => {
    const d = draft();
    const bad = { ...d, rates: { labor: '101', general: '0', profit: '0' }, lines: [{ ...d.lines[0], parts: [part(' ', '0', '1', '0')] }] };
    expect(validateQuote(bad)).toHaveLength(3);
  });

  it('nhập trên màn hình: đơn giá tự tính, nhân bản hạng mục chép cả cấu thành', async () => {
    const store: QuoteStore = { list: vi.fn(async () => []), save: vi.fn(async () => {}), getBusiness: vi.fn(), ensureReceivable: vi.fn() };
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[]} preselectedProjectId="p1" store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Lập báo giá/ }));
    expect(screen.queryByRole('button', { name: /^Thêm dòng/ })).toBeNull();   // lĩnh vực chỉ chọn Cấu thành
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type('Hạng mục dòng 1', 'Cửa sắt');
    type('Cấu thành 1.1', 'Thép');
    type('Đơn giá 1.1', '1000000');
    expect(screen.getByTestId('unit-price-1').textContent).toContain('1.417.500');   // 1.050.000 × 1,35
    type('Lợi nhuận %', '0');
    expect(screen.getByTestId('unit-price-1').textContent).toContain('1.260.000');
    fireEvent.click(screen.getByRole('button', { name: 'Nhân bản dòng 1' }));
    expect(screen.getByTestId('quote-total').textContent).toContain('2.520.000');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo giá' }));
    await waitFor(() => expect(store.save).toHaveBeenCalled());
  });
});

describe('số tiền để nguyên, không làm tròn', () => {
  it('gõ 18.000.000 hiểu đúng mười tám triệu; phẩy là thập phân', () => {
    expect(ungroupMoney('18.000.000')).toBe('18000000');
    expect(ungroupMoney('18,000,000')).toBe('18000000');
    expect(ungroupMoney('1.234,56')).toBe('1234.56');
    expect(groupMoney('18000000')).toBe('18.000.000');
    expect(groupMoney('1234.')).toBe('1.234,');
  });

  it('bản in giữ phần lẻ ở bảng và phần đọc bằng chữ', () => {
    const d = emptyQuote({ ...sector, methods: ['unit'] });
    const saved = buildQuoteRecord({ ...d, lines: [{ ...d.lines[0], name: 'A', qty: '0,3335', unitPrice: '1000' }] }, { sector, project });
    expect(saved.totalAmount).toBe(333.5);
    const html = buildQuoteHtml(saved, null, sector.name);
    expect(html).toContain('0,3335');
    expect(html).toContain('333,5');
    expect(html).toContain('Ba trăm ba mươi ba phẩy năm đồng');
  });

  it('ô đơn giá tự thêm dấu chấm khi gõ', async () => {
    const store: QuoteStore = { list: vi.fn(async () => []), save: vi.fn(), getBusiness: vi.fn(), ensureReceivable: vi.fn() };
    render(<QuoteOffice projects={[project]} sectors={[{ ...sector, methods: ['unit'] }]} customers={[]} preselectedProjectId="p1" store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Lập báo giá/ }));
    const price = screen.getByLabelText('Đơn giá dòng 1') as HTMLInputElement;
    fireEvent.change(price, { target: { value: '18000000' } });
    expect(price.value).toBe('18.000.000');
    expect(screen.getByTestId('quote-total').textContent).toContain('18.000.000');
  });
});
