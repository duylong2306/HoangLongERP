/** Mẫu soạn thảo: nhiều mẫu mỗi loại, mẫu mặc định, dùng cho hợp đồng, và hồ sơ pháp lý soạn từ mẫu. */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import type { QuoteStore } from '../quoteStore';
import type { FileStore } from '../files/fileStore';
import { saveDocument, type DocStore } from '../templates/docStore';
import { defaultTemplate, fillForProject, searchVariables, templatesFor, variableGroups, type SectorDocument } from '../templates/model';
import { emptyDraft, type CustomSector } from '../model';
import type { ArchivedQuote, Customer, Project } from '../../../types';

const { columns: _c, ...base } = emptyDraft();
const sector: CustomSector = { ...base, key: 'lv_a', name: 'Rèm cửa', abbr: 'RC' };
const project = { id: 'p1', name: 'Nhà anh Ba', type: 'lv_a', customerId: 'c1' } as Project;
const customer = { id: 'c1', name: 'Anh Ba', phone: '090', address: 'HN' } as Customer;
const doc = (id: string, over: Partial<SectorDocument> = {}): SectorDocument => ({ id, kind: 'template', docType: 'contract', name: id, html: `<p>${id} {{TEN_KHACH_HANG}}</p>`, createdAt: '2026-12-01', updatedAt: '2026-12-01', ...over });
const approved = { id: 'q1', code: 'BG-1', projectId: 'p1', sector: 'lv_a', totalAmount: 5_000_000, items: [], config: {}, isApproved: true, customerName: 'Anh Ba', createdAt: '2026-12-01' } as unknown as ArchivedQuote;

const memory = (rows: SectorDocument[]) => {
  const db = [...rows];
  const store: DocStore = {
    list: async () => db.map(d => ({ ...d })),
    save: async d => { const i = db.findIndex(x => x.id === d.id); if (i >= 0) db[i] = d; else db.push(d); },
    remove: async d => { db.splice(db.findIndex(x => x.id === d.id), 1); },
  };
  return { db, store };
};
const quoteStore: QuoteStore = { getBusiness: async () => ({ companyName: 'Công ty Thử' }), ensureReceivable: async () => {}, list: async () => [approved], save: async () => {} };
const fileStore: FileStore = { list: async () => [], upload: async () => {}, url: async () => '', remove: async () => {} };
const show = (docStore: DocStore, props: Record<string, unknown> = {}) => render(
  <QuoteOffice projects={[project]} sectors={[sector]} customers={[customer]} preselectedProjectId="p1" currentUser={{ id: 'u1', name: 'Tư' }}
    store={quoteStore} fileStore={fileStore} docStore={docStore} canManageFiles canApproveContract {...props} />,
);

describe('chọn mẫu', () => {
  const docs = [doc('b'), doc('a', { isDefault: true }), doc('khac', { sectorKey: 'lv_z' }), doc('rieng', { sectorKey: 'lv_a' }), doc('pl', { docType: 'legal' })];
  it('mẫu mặc định đứng đầu; bỏ mẫu của lĩnh vực khác và loại khác', () => {
    expect(templatesFor(docs, 'contract', 'lv_a').map(d => d.id)).toEqual(['a', 'rieng', 'b']);
    expect(defaultTemplate(docs, 'contract', 'lv_a')?.id).toBe('a');
  });
  it('đặt mặc định thì bỏ mặc định ở mẫu cùng loại, cùng lĩnh vực', async () => {
    const { db, store } = memory([doc('a', { isDefault: true }), doc('b'), doc('r', { sectorKey: 'lv_a', isDefault: true })]);
    await saveDocument(store, { ...db[1], isDefault: true }, db);
    expect(db.filter(d => d.isDefault).map(d => d.id).sort()).toEqual(['b', 'r']);
  });
  it('cột biến gom nhóm, biến khối chỉ có ở báo giá', () => {
    expect(variableGroups('quote').map(g => g.title)).toContain('Khối báo giá');
    expect(variableGroups('contract').map(g => g.title)).not.toContain('Khối báo giá');
  });
  it('tìm biến gần đúng: không dấu, thiếu chữ, viết tắt, đảo thứ tự', () => {
    const find = (q: string) => searchVariables(variableGroups('contract'), q).flatMap(g => g.items.map(v => v.name));
    expect(find('dien thoai khach')).toEqual(['DIEN_THOAI_KHACH_HANG']);
    expect(find('khch email')).toEqual(['EMAIL_KHACH_HANG']);
    expect(find('mst')).toEqual(expect.arrayContaining(['MST_CONG_TY', 'MST_KHACH_HANG']));
    expect(find('ung tam')).toContain('SO_TIEN_TAM_UNG');
    expect(find('zzz')).toEqual([]);
  });
  it('điền hồ sơ theo dự án; chưa có báo giá thì ô tiền để trống', () => {
    const ctx = { project, customer, sectorName: 'Rèm cửa', business: null };
    expect(fillForProject('{{TEN_KHACH_HANG}} {{TONG_CONG}}', { ...ctx, quotes: [approved] })).toBe('Anh Ba 5.000.000');
    expect(fillForProject('{{TEN_KHACH_HANG}} {{TONG_CONG}}', { ...ctx, quotes: [] })).toBe('Anh Ba ……………………');
  });
});

describe('thư viện biểu mẫu: 2 ngăn và trình soạn thảo', () => {
  it('soạn mẫu mới có cột biến; biến sai thì không lưu; lưu xong hiện trong danh sách', async () => {
    const { db, store } = memory([]);
    show(store, { initialTab: 'library' });
    fireEvent.click(await screen.findByRole('button', { name: 'Soạn mẫu pháp lý cho Rèm cửa' }));
    expect(screen.getByRole('complementary', { name: 'Biến chèn vào mẫu' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mẫu' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Nhập tên');
    fireEvent.change(screen.getByLabelText('Tên mẫu pháp lý'), { target: { value: 'Biên bản bàn giao' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mẫu' }));
    expect(await screen.findByText('Biên bản bàn giao')).toBeTruthy();
    expect(db[0]).toMatchObject({ kind: 'template', docType: 'legal', sectorKey: 'lv_a' });
    expect(within(screen.getByRole('region', { name: 'Rèm cửa' })).getByText('Biên bản bàn giao')).toBeTruthy();
  });

  it('nhiều mẫu mỗi loại; đặt mặc định; xóa', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { db, store } = memory([doc('Mẫu A', { isDefault: true }), doc('Mẫu B')]);
    show(store, { initialTab: 'library' });
    fireEvent.click(await screen.findByRole('button', { name: 'Đặt mặc định' }));
    await waitFor(() => expect(db.find(d => d.id === 'Mẫu B')?.isDefault).toBe(true));
    expect(db.find(d => d.id === 'Mẫu A')?.isDefault).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Xóa mẫu Mẫu A' }));
    await waitFor(() => expect(db).toHaveLength(1));
  });

  it('chưa chạy SQL thì báo rõ, ngăn tệp vẫn dùng được', async () => {
    const store: DocStore = { list: async () => { throw new Error('chưa chạy SQL 20261217'); }, save: async () => {}, remove: async () => {} };
    show(store, { initialTab: 'library' });
    expect((await screen.findByRole('alert')).textContent).toContain('20261217');
    expect(screen.getByRole('tab', { name: 'Tệp tải lên' })).toBeTruthy();
  });
});

describe('dùng mẫu với dự án', () => {
  it('hợp đồng lấy mẫu mặc định, đổi được sang mẫu khác', async () => {
    const { store } = memory([doc('Mẫu A', { isDefault: true }), doc('Mẫu B')]);
    show(store);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở hợp đồng' }));
    await waitFor(() => expect(screen.getByTestId('contract-body').textContent).toContain('Mẫu A Anh Ba'));
    fireEvent.change(screen.getByLabelText('Mẫu'), { target: { value: 'Mẫu B' } });
    await waitFor(() => expect(screen.getByTestId('contract-body').textContent).toContain('Mẫu B Anh Ba'));
  });

  it('hồ sơ pháp lý: tạo từ mẫu, đã điền sẵn, lưu vào dự án rồi hiện trong danh sách', async () => {
    const { db, store } = memory([doc('Biên bản', { docType: 'legal' })]);
    show(store);
    const select = await screen.findByLabelText('Tạo hồ sơ từ mẫu cho Nhà anh Ba');
    fireEvent.change(select, { target: { value: 'Biên bản' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu hồ sơ' }));
    const region = await screen.findByRole('region', { name: 'Nhà anh Ba' });
    expect(within(region).getByText('Soạn từ mẫu · Tư')).toBeTruthy();
    const saved = db.find(d => d.kind === 'project')!;
    expect(saved).toMatchObject({ projectId: 'p1', docType: 'legal' });
    expect(saved.html).toContain('Biên bản Anh Ba');
    expect(within(region).getByText('Pháp lý 1')).toBeTruthy();
  });
});
