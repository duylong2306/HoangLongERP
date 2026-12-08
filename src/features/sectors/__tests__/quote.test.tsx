import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import QuoteOffice, { type QuoteStore } from '../QuoteOffice';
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
    expect(lineTotal(line({ length: '1.235', width: '1.235', unitPrice: '1000000' }))).toBe(1_525_000);
    expect(lineTotal(line({ qty: '0.3335', unitPrice: '1000' }))).toBe(334);
  });

  it('chiết khấu trước, VAT trên số còn lại, làm tròn đến đồng', () => {
    const lines = [line({ unitPrice: '1000000' }), line({ unitPrice: '333333' })];
    expect(quoteTotals(lines, 0, 0)).toEqual({ subtotal: 1_333_333, discount: 0, vat: 0, total: 1_333_333 });
    expect(quoteTotals(lines, 5, 8)).toEqual({ subtotal: 1_333_333, discount: 66_667, vat: 101_333, total: 1_367_999 });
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
    show({ list: async () => { throw new Error('Mất mạng'); }, save: async () => {} });
    expect((await screen.findByRole('alert')).textContent).toBe('Mất mạng');
    expect(screen.queryByRole('button', { name: /Lập báo giá/ })).toBeNull();
  });
});
