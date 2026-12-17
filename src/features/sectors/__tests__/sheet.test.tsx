// Bảng tính tự tạo: công thức theo tên cột, lưu kèm báo giá, khai báo cột và thử tính
import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import SheetDesigner from '../SheetDesigner';
import SheetManager from '../SheetManager';
import { LIBRARY, libraryColumns, toSectorSheet } from '../sheetLibrary';
import type { QuoteStore } from '../quoteStore';
import { evaluateSheet, renameColumn, sheetAmounts, sheetDetails, validateSheet, type SectorSheet, type SheetColumn } from '../engines/sheet';
import { buildQuoteRecord, draftFromQuote, emptyQuote, reprice, validateQuote } from '../quoteModel';
import { buildQuoteHtml } from '../quoteTemplate';
import { emptyDraft, type CustomSector } from '../model';
import type { Project } from '../../../types';

const columns: SheetColumn[] = [
  { id: 'w', name: 'Ngang', type: 'number', print: true },
  { id: 'h', name: 'Cao', type: 'number', print: true },
  { id: 'n', name: 'Số lượng', type: 'number', value: '1', print: true },
  { id: 'p', name: 'Đơn giá', type: 'money' },
  { id: 'a', name: 'Diện tích', type: 'formula', formula: 'Ngang × Cao', print: true },
  { id: 'total', name: 'Thành tiền', type: 'formula', formula: 'LÀM_TRÒN(MAX(Diện tích; 1) * Đơn giá * Số lượng)', print: true },
];
const values = { w: '1,8', h: '2,4', n: '4', p: '1950000' };
const { columns: _c, ...base } = emptyDraft();
const sector: CustomSector = { ...base, key: 'lv_cua', name: 'Cửa', abbr: 'CU', methods: ['sheet'], sheets: [{ id: 'sh1', name: 'Cửa', columns }] };
const project = { id: 'p1', name: 'Nhà chị Tư', type: 'lv_cua' } as Project;

describe('bảng tính tự tạo', () => {
  it('tính theo tên cột; tên dài được đọc trước tên ngắn', () => {
    expect(evaluateSheet(columns, values).results).toMatchObject({ a: 4.32, total: 33696000 });
    expect(sheetAmounts({ columns, values })).toMatchObject({ qty: 4, unitPrice: 8424000, total: 33696000 });
    const two: SheetColumn[] = [{ id: 'x', name: 'Cao', type: 'number' }, { id: 'y', name: 'Cao cửa', type: 'number' },
      { id: 'total', name: 'Thành tiền', type: 'formula', formula: 'Cao cửa - Cao' }];
    expect(evaluateSheet(two, { x: '1', y: '3' }).results.total).toBe(2);
  });

  it('báo lỗi: thiếu cột, tham chiếu vòng, ngoặc hở; không chạy mã lạ', () => {
    const bad = (formula: string) => validateSheet(columns.map(c => (c.id === 'total' ? { ...c, formula } : c))).join(' ');
    expect(bad('Rộng * 2')).toContain('Không có cột');
    expect(bad('Thành tiền + 1')).toContain('tham chiếu vòng');
    expect(bad('(Ngang * 2')).toContain('Thiếu dấu ngoặc');
    expect(bad('alert(1)')).toContain('Không có cột');
    expect(validateSheet(columns)).toEqual([]);
  });

  it('đổi tên cột thì công thức đổi theo', () => {
    const next = renameColumn(columns, 'w', 'Bề ngang');
    expect(next.find(c => c.id === 'a')!.formula).toBe('Bề ngang * Cao');
    expect(evaluateSheet(next, values).results.total).toBe(33696000);
  });

  it('báo giá giữ công thức lúc lập; bản in có thông số được chọn', () => {
    const d = emptyQuote(sector);
    const draft = reprice({ ...d, lines: [{ ...d.lines[0], name: 'Cửa đi', sheet: { columns, values } }] });
    const saved = buildQuoteRecord(draft, { sector, project });
    expect(saved.items[0]).toMatchObject({ qty: 4, totalPrice: 33696000 });
    expect(draftFromQuote(saved).lines[0].sheet!.columns).toHaveLength(6);
    expect(sheetDetails({ columns, values })).toBe('Ngang: 1,8 · Cao: 2,4 · Diện tích: 4,32');
    expect(buildQuoteHtml(saved, null, sector.name)).toContain('Diện tích: 4,32');
    const broken = reprice({ ...draft, lines: [{ ...draft.lines[0], sheet: { values, columns: columns.map(c => (c.id === 'total' ? { ...c, formula: 'Sâu' } : c)) } }] });
    expect(validateQuote(broken).join(' ')).toContain('công thức lỗi');
  });

  it('lập báo giá: chỉ nhập số, máy tính thành tiền', async () => {
    const store: QuoteStore = { list: vi.fn(async () => []), save: vi.fn(async () => {}), getBusiness: vi.fn(), ensureReceivable: vi.fn() };
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[]} preselectedProjectId="p1" store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Lập báo giá/ }));
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type('Hạng mục dòng 1', 'Cửa đi');
    type('Ngang dòng 1', '1,8');
    type('Cao dòng 1', '2,4');
    type('Số lượng dòng 1', '4');
    type('Đơn giá dòng 1', '1950000');
    expect(screen.getByTestId('quote-total').textContent).toContain('33.696.000');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo giá' }));
    await waitFor(() => expect(store.save).toHaveBeenCalled());
  });

  it('khai báo: sửa công thức thấy ngay kết quả thử tính', () => {
    function Host() { const [c, setC] = useState(columns); return <SheetDesigner columns={c} onChange={setC} />; }
    render(<Host />);
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type('Thử Ngang', '2');
    type('Thử Cao', '3');
    type('Công thức Diện tích', 'Ngang + Cao');
    expect(screen.getByTestId('trial-a').textContent).toBe('5');
    type('Công thức Diện tích', 'Sâu');
    expect(screen.getByTestId('trial-a').textContent).toBe('Lỗi');
  });
});

describe('công thức gợi ý', () => {
  it('cả thư viện dùng được ngay, tên công thức trong một ngành không trùng', () => {
    expect(LIBRARY).toHaveLength(16);
    for (const ind of LIBRARY) for (const formula of ind.list) {
      const cols = libraryColumns(formula);
      expect([formula.name, validateSheet(cols)]).toEqual([formula.name, []]);
      expect(evaluateSheet(cols, {}).results.total).toBeGreaterThan(0);
    }
  });

  it('đơn vị khớp với số lượng: công thức nhập số bộ thì không ghi đơn vị đo; không in lặp đơn giá', () => {
    for (const formula of LIBRARY.flatMap(i => i.list)) {
      const cols = libraryColumns(formula);
      const qty = cols.find(c => c.name === 'Số lượng');
      if (['m²', 'm³', 'kg', 'kWp', 'bậc', 'điểm'].includes(formula.unit)) expect([formula.name, qty?.type]).toEqual([formula.name, 'formula']);
      expect([formula.name, cols.filter(c => c.name === 'Đơn giá' && c.print)]).toEqual([formula.name, []]);
    }
  });

  it('lưu công thức giữ giá của công ty, bỏ số đo đơn thử', () => {
    const formula = LIBRARY.find(i => i.name === 'Nội thất')!.list[1];
    const sheet = toSectorSheet(formula, libraryColumns(formula), [formula.name]);
    const value = (name: string) => sheet.columns.find(c => c.name === name)!.value;
    expect([sheet.name, value('Ngang'), value('Số lượng'), value('Đơn giá')]).toEqual([`${formula.name} (2)`, undefined, '1', '2900000']);
  });

  it('trợ lý 3 bước: chọn ngành, cách tính, điền giá rồi lưu vào danh sách; hai công thức thì báo giá cho chọn', async () => {
    function Host() { const [sheets, setSheets] = useState<SectorSheet[]>([]); return <SheetManager sheets={sheets} onChange={setSheets} />; }
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: /Biển bảng quảng cáo/ }));
    fireEvent.click(screen.getByRole('button', { name: /Chữ nổi theo chiều cao/ }));
    fireEvent.change(screen.getByLabelText('Giá mỗi cm'), { target: { value: '8000' } });
    expect(screen.getByTestId('wizard-total').textContent).toBe('3.960.000');
    fireEvent.click(screen.getByRole('button', { name: 'Dùng công thức này' }));
    expect((screen.getByLabelText(/Tên công thức/) as HTMLInputElement).value).toBe('Chữ nổi theo chiều cao');

    const two = { ...sector, sheets: [{ id: 'a', name: 'Cửa', columns }, { id: 'b', name: 'Cửa cuốn', unit: 'm²', columns }] };
    const store: QuoteStore = { list: vi.fn(async () => []), save: vi.fn(async () => {}), getBusiness: vi.fn(), ensureReceivable: vi.fn() };
    render(<QuoteOffice projects={[project]} sectors={[two]} customers={[]} preselectedProjectId="p1" store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Lập báo giá/ }));
    fireEvent.change(screen.getByLabelText('Thêm dòng theo công thức'), { target: { value: 'b' } });
    expect((screen.getByLabelText('Đơn vị dòng 2') as HTMLInputElement).value).toBe('m²');
  });
});
