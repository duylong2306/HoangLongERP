/** Danh sách hồ sơ theo dự án: số hồ sơ trên mỗi dòng, mở rộng, bộ lọc, phân trang. */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import type { QuoteStore } from '../quoteStore';
import type { FileStore } from '../files/fileStore';
import { emptyDraft, type CustomSector } from '../model';
import type { ArchivedQuote, Project } from '../../../types';

const { columns: _c, ...base } = emptyDraft();
const sector: CustomSector = { ...base, key: 'lv_a', name: 'Rèm cửa', abbr: 'RC' };
const projects = Array.from({ length: 12 }, (_, i) => ({ id: `p${i + 1}`, name: `Dự án ${String(i + 1).padStart(2, '0')}`, type: 'lv_a' })) as Project[];
const quote = (id: string, projectId: string, over: Partial<ArchivedQuote> = {}) => ({
  id, code: `BG-${id}`, projectId, sector: 'lv_a', totalAmount: 1000, items: [], config: {}, date: '2026-12-01', createdAt: '2026-12-01', ...over,
}) as unknown as ArchivedQuote;
const show = (rows: ArchivedQuote[]) => {
  const store: QuoteStore = { getBusiness: async () => null, ensureReceivable: async () => {}, list: async () => rows, save: async () => {} };
  const fileStore: FileStore = {
    list: async () => [{ id: 'f1', scope: 'project', projectId: 'p2', title: '', fileName: 'giay-phep.pdf', path: 'x', size: 1, createdAt: '2026-12-02' }],
    upload: async () => {}, url: async () => '', remove: async () => {},
  };
  render(<QuoteOffice projects={projects} sectors={[sector]} customers={[]} store={store} fileStore={fileStore} />);
};
const names = () => screen.queryAllByRole('region').map(r => r.getAttribute('aria-label'));

describe('danh sách hồ sơ theo dự án', () => {
  const rows = [quote('1', 'p1'), quote('2', 'p2', { isApproved: true }), quote('3', 'p3', { isApproved: true, contractApproved: true })];

  it('mỗi dự án một dòng kèm số hồ sơ; mặc định 10 dự án, chọn Tất cả thì hiện hết', async () => {
    show(rows);
    await screen.findByRole('region', { name: 'Dự án 01' });
    expect(names()).toHaveLength(10);
    const second = screen.getByRole('region', { name: 'Dự án 02' });
    ['Báo giá 1', 'Hợp đồng 1', 'Pháp lý 1'].forEach(t => expect(within(second).getByText(t)).toBeTruthy());
    fireEvent.change(screen.getByTestId('dossier-pager-size'), { target: { value: '-1' } });
    expect(names()).toHaveLength(12);
  });

  it('mở rộng thấy 3 nhóm kèm nút thao tác', async () => {
    show(rows);
    const second = await screen.findByRole('region', { name: 'Dự án 02' });
    expect(within(second).queryByText('giay-phep.pdf')).toBeNull();
    fireEvent.click(within(second).getByRole('button', { expanded: false }));
    ['BG-2', 'Hợp đồng của BG-2', 'giay-phep.pdf'].forEach(t => expect(within(second).getByText(t)).toBeTruthy());
    expect(within(second).getByRole('button', { name: 'Mở hợp đồng' })).toBeTruthy();
    expect(within(second).getByRole('button', { name: 'Tải về' })).toBeTruthy();
  });

  it('lọc theo trạng thái, loại hồ sơ, từ khóa; Đặt lại trở về đủ', async () => {
    show(rows);
    await screen.findByRole('region', { name: 'Dự án 01' });
    fireEvent.click(screen.getByRole('button', { name: 'Chờ duyệt báo giá (1)' }));
    expect(names()).toEqual(['Dự án 01']);
    fireEvent.click(screen.getByRole('button', { name: 'Chờ duyệt hợp đồng (1)' }));
    expect(names()).toEqual(['Dự án 02']);
    fireEvent.click(screen.getByRole('button', { name: 'Đã duyệt hợp đồng (1)' }));
    expect(names()).toEqual(['Dự án 03']);
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));
    fireEvent.change(screen.getByLabelText('Lọc theo loại hồ sơ'), { target: { value: 'legal' } });
    expect(names()).toEqual(['Dự án 02']);
    fireEvent.change(screen.getByLabelText('Lọc theo loại hồ sơ'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('Tìm hồ sơ dự án'), { target: { value: 'du an 12' } });
    expect(names()).toEqual(['Dự án 12']);
  });
});
