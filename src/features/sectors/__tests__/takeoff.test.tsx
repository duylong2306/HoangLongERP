// C3: cách tính Bóc khối lượng (Phần → Hạng mục → Dòng đo)
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import type { QuoteStore } from '../quoteStore';
import { measureKl, takeoffQty, takeoffUnitPrice, type MeasureRow, type TakeoffData } from '../engines/takeoff';
import { computeTakeoff } from '../../../lib/takeoffCalc';
import { buildQuoteRecord, draftFromQuote, emptyQuote, reprice, validateQuote } from '../quoteModel';
import { fromTemplateLines, takeoffTotals, toTemplateLines } from '../engines/takeoffBoard';
import { contractBasis } from '../contractTemplate';
import { buildQuoteHtml } from '../quoteTemplate';
import { emptyDraft, type CustomSector } from '../model';
import type { Project } from '../../../types';

const { columns: _c, ...base } = emptyDraft();
const sector: CustomSector = { ...base, key: 'lv_x', name: 'Xây dựng mới', abbr: 'XM', methods: ['takeoff'], legacyKey: 'construction' };
const project = { id: 'p1', name: 'Nhà anh Ba', type: 'lv_x' } as Project;
const m = (over: Partial<MeasureRow>): MeasureRow => ({ id: 'm' + Math.random(), name: '', soBP: '', dai: '', rong: '', cao: '', phu: '', ...over });
const data: TakeoffData = {
  section: 'PHẦN XÂY', vatTu: '150000', nhanCong: '80000', heSo: '1.1',
  measures: [m({ name: 'tường trục 1', soBP: '2', dai: '5,5', rong: '0,2', cao: '3,3' }), m({ name: 'trừ cửa', soBP: '-1', dai: '1,2', rong: '0,2', cao: '2,2' })],
};

const draft = () => {
  const d = emptyQuote(sector);
  return reprice({ ...d, lines: [{ ...d.lines[0], name: 'Xây tường 20', unit: 'm³', takeoff: data }] });
};

describe('cách tính Bóc khối lượng', () => {
  it('khớp công thức màn Xây dựng (khi số không bị làm tròn); số âm để trừ', () => {
    const old = computeTakeoff([
      { id: 'i', kind: 'item', vatTu: 150000, nhanCong: 80000, heSo: 1.1 },
      { id: 'a', kind: 'line', soBP: 2, dai: 5.5, rong: 0.2, cao: 3.3 },
      { id: 'b', kind: 'line', soBP: -1, dai: 1.2, rong: 0.2, cao: 2.2 },
    ]);
    expect(takeoffQty(data)).toBe(6.732);
    expect(takeoffQty(data)).toBe(old.rows[0].kl);
    expect(takeoffUnitPrice(data)).toBe(old.rows[0].donGia);
    expect(measureKl(m({}))).toBe(0);
  });

  it('không làm tròn khối lượng và đơn giá', () => {
    expect(measureKl(m({ dai: '1,2345', rong: '1,5' }))).toBe(1.85175);
    expect(takeoffUnitPrice({ ...data, vatTu: '100001', nhanCong: '0', heSo: '1.15' })).toBe(115001.15);
  });

  it('lưu rồi mở lại giữ dòng đo; bản in có tên phần, cộng phần, không in dòng đo', () => {
    const saved = buildQuoteRecord(draft(), { sector, project });
    expect(saved.items[0]).toMatchObject({ pricingMethod: 'detail', qty: 6.732, unitPrice: 253000, totalPrice: 1703196 });
    expect(draftFromQuote(saved).lines[0].takeoff!.measures).toHaveLength(2);
    const html = buildQuoteHtml(saved, null, sector.name);
    expect(html).toContain('PHẦN XÂY');
    expect(html).toContain('1.703.196');
    expect(html).not.toContain('trừ cửa');
    const renamed = { ...saved, items: [{ ...saved.items[0], takeoff: { ...saved.items[0].takeoff!, section: 'PHẦN KHÁC' } }] };
    expect(contractBasis(renamed)).not.toBe(contractBasis(saved));
  });

  it('chặn khối lượng không dương', () => {
    const d = draft();
    const empty = reprice({ ...d, lines: [{ ...d.lines[0], takeoff: { ...data, measures: [m({})] } }] });
    expect(validateQuote(empty)).toEqual(['Dòng 1: khối lượng bóc tách phải lớn hơn 0.']);
  });

  it('nhập trên màn hình: khối lượng, đơn giá tự tính; hạng mục mới theo cùng phần', async () => {
    const store: QuoteStore = { list: vi.fn(async () => []), save: vi.fn(async () => {}), getBusiness: vi.fn(), ensureReceivable: vi.fn() };
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[]} preselectedProjectId="p1" store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Lập báo giá/ }));
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type('Hạng mục dòng 1', 'Lát nền');
    type('Phần dòng 1', 'PHẦN HOÀN THIỆN');
    type('Dài 1.1', '5');
    type('Rộng 1.1', '4');
    type('Vật tư dòng 1', '200000');
    expect(screen.getByTestId('qty-1').textContent).toBe('20');
    expect(screen.getByTestId('quote-total').textContent).toContain('4.400.000');   // hệ số 1,1 khi sao chép từ Xây dựng
    fireEvent.click(screen.getByRole('button', { name: /Thêm hạng mục bóc khối lượng/ }));
    // Cùng phần nên chỉ có một dòng tên phần cho cả hai hạng mục
    expect((screen.getByLabelText('Phần dòng 1') as HTMLInputElement).value).toBe('PHẦN HOÀN THIỆN');
    expect(screen.queryByLabelText('Phần dòng 2')).toBeNull();
    type('Hạng mục dòng 2', 'Ốp chân');
    type('Dài 2.1', '18');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo giá' }));
    await waitFor(() => expect(store.save).toHaveBeenCalled());
  });
});

describe('bảng bóc tách: lấy khối lượng hạng mục khác', () => {
  const item = (name: string, takeoff: Partial<TakeoffData>) => ({ ...emptyQuote(sector).lines[0], id: name, name, takeoff: { ...data, ...takeoff } });
  const linked = () => reprice({ ...emptyQuote(sector), lines: [
    item('trat', { from: 'xay', measures: [m({ soBP: '2' })] }),   // trát hai mặt, lấy KL của xây (đứng trước nguồn vẫn đúng)
    item('xay', {}),
  ] });

  it('khối lượng = số đo × khối lượng nguồn; vòng lặp thì bằng 0', () => {
    expect(linked().lines[0].qty).toBe('13.464');
    const loop = reprice({ ...linked(), lines: [item('a', { from: 'b' }), item('b', { from: 'a' })] });
    expect(loop.lines.map(l => l.qty)).toEqual(['0', '0']);
  });

  it('lưu mẫu giữ liên kết, bỏ số đo công trình; áp mẫu cấp mã mới', () => {
    const template = toTemplateLines(linked().lines);
    expect(template[1].takeoff!.measures[0].dai).toBe('');
    expect(template[0].takeoff!.measures[0].soBP).toBe('2');
    const applied = fromTemplateLines(template);
    expect(applied[0].id).not.toBe('trat');
    expect(applied[0].takeoff!.from).toBe(applied[1].id);
    expect(takeoffTotals(linked().lines).total).toBe(linked().lines.reduce((sum, l) => sum + Number(l.qty) * Number(l.unitPrice), 0));
  });
});
