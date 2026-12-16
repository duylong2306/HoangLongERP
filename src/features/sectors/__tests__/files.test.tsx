import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import FormTemplates from '../files/FormTemplates';
import { templateRights } from '../access';
import type { QuoteStore } from '../quoteStore';
import type { FileStore } from '../files/fileStore';
import { groupVersions, matches, previewKind, MAX_FILE_BYTES, type SectorFile } from '../files/model';
import { emptyDraft, type CustomSector } from '../model';
import type { Project } from '../../../types';

const { columns: _c, ...base } = emptyDraft();
const sector: CustomSector = { ...base, key: 'lv_a', name: 'Rèm cửa', abbr: 'RC', docs: ['Hợp đồng đã ký', 'Biên bản bàn giao'] };
const project = { id: 'p1', name: 'Rèm nhà anh Ba', type: 'lv_a', customerId: 'c1' } as Project;
const quoteStore: QuoteStore = { list: async () => [], save: async () => {}, getBusiness: async () => null, ensureReceivable: async () => {} };

const row = (over: Partial<SectorFile>): SectorFile => ({
  id: 'f', scope: 'project', projectId: 'p1', title: 'Hợp đồng đã ký', fileName: 'hd.pdf', path: 'c/p/f.pdf', size: 2048,
  createdAt: '2026-12-01T00:00:00Z', ...over,
});

function memory(initial: SectorFile[] = []) {
  const rows = [...initial];
  let n = 0;
  const store: FileStore = {
    list: async f => rows.filter(r => r.scope === f.scope && (f.scope === 'library' || r.projectId === f.projectId)),
    upload: vi.fn(async (file, info) => { n += 1; rows.push({ ...info, id: `n${n}`, fileName: file.name, path: `c/${file.name}`, size: file.size, createdAt: `2026-12-0${n + 1}T00:00:00Z` }); }),
    url: vi.fn(async path => `https://tam/${path}`),
    remove: vi.fn(async file => { rows.splice(rows.findIndex(r => r.id === file.id), 1); }),
  };
  return { rows, store };
}

const show = (store: FileStore, props: Record<string, unknown> = {}) => render(
  <QuoteOffice projects={[project]} sectors={[sector]} customers={[]} preselectedProjectId="p1" currentUser={{ id: 'u1', name: 'Tư' }}
    store={quoteStore} fileStore={store} initialTab="legal" {...props} />,
);
/** Thư viện mặc định mở ngăn "Mẫu soạn thảo"; các bài này kiểm tra ngăn tệp */
const toFiles = () => fireEvent.click(screen.getByRole('tab', { name: 'Tệp tải lên' }));
const pick = (scope: HTMLElement, label: string, name: string, size = 10) => {
  const file = new File(['x'], name);
  Object.defineProperty(file, 'size', { value: size });
  fireEvent.change(within(scope).getByLabelText(label, { selector: 'input' }), { target: { files: [file] } });
};
const section = (name: string) => screen.findByRole('region', { name });

describe('hàm thuần', () => {
  it('tìm không dấu; xem nhanh chỉ ảnh và PDF; bản mới nhất là bản đang dùng', () => {
    expect(matches(row({}), 'hop dong da')).toBe(true);
    expect([previewKind('a.PDF'), previewKind('a.jpg'), previewKind('a.docx'), previewKind('a.svg')]).toEqual(['pdf', 'image', null, null]);
    const [g] = groupVersions([row({ id: 'cu' }), row({ id: 'moi', createdAt: '2026-12-05T00:00:00Z' })], f => f.title);
    expect([g.current.id, g.older.map(f => f.id)]).toEqual(['moi', ['cu']]);
  });
});

describe('hồ sơ pháp lý', () => {
  it('tải lên theo danh mục, thay bản mới giữ bản cũ, đếm đúng số hồ sơ đã có', async () => {
    const { rows, store } = memory();
    show(store);
    expect((await screen.findByTestId('docs-progress')).textContent).toContain('0/2');
    pick(await section('Hợp đồng đã ký'), 'Tải lên', 'ban1.pdf');
    await waitFor(() => expect(screen.getByTestId('docs-progress').textContent).toContain('1/2'));
    pick(await section('Hợp đồng đã ký'), 'Thay bản mới', 'ban2.pdf');
    await screen.findByText('Bản cũ (1)');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ scope: 'project', projectId: 'p1', title: 'Hợp đồng đã ký', uploadedById: 'u1' });
  });

  it('xem nhanh mở đường dẫn tạm; tệp Word thì không có nút Xem', async () => {
    const { store } = memory([row({}), row({ id: 'w', title: '', fileName: 'ghi chu.docx' })]);
    show(store);
    const doc = await section('Hợp đồng đã ký');
    fireEvent.click(within(doc).getByRole('button', { name: /Xem/ }));
    expect((await screen.findByTitle('hd.pdf')).getAttribute('src')).toBe('https://tam/c/p/f.pdf');
    expect(within(await section('Hồ sơ khác')).queryByRole('button', { name: /^Xem/ })).toBeNull();
  });

  it('tệp quá 20 MB không được gửi đi', async () => {
    const { store } = memory();
    show(store);
    pick(await section('Hồ sơ khác'), 'Thêm hồ sơ khác', 'to.zip', MAX_FILE_BYTES + 1);
    expect((await screen.findByRole('alert')).textContent).toContain('20 MB');
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('chỉ xóa được tệp của mình; quản trị xóa được mọi tệp', async () => {
    const files = [row({ uploadedById: 'khac' })];
    const first = show(memory(files).store);
    await section('Hợp đồng đã ký');
    await screen.findByText('hd.pdf');
    expect(screen.queryByRole('button', { name: 'Xóa hd.pdf' })).toBeNull();
    first.unmount();
    show(memory(files).store, { canManageFiles: true });
    expect(await screen.findByRole('button', { name: 'Xóa hd.pdf' })).toBeTruthy();
  });

  it('lỗi tải thì báo lỗi, không hiện nút tải lên', async () => {
    show({ ...memory().store, list: async () => { throw new Error('chưa chạy SQL'); } });
    expect((await screen.findByRole('alert')).textContent).toBe('chưa chạy SQL');
    expect(screen.queryByLabelText('Tải lên')).toBeNull();
  });
});

/** Tệp đúng chữ ký đầu tệp để qua được bước kiểm tra */
const real = (name: string, head = name.endsWith('.pdf') ? '%PDF-1.4' : 'PK\u0003\u0004') => new File([head], name);
const give = (label: string, ...list: File[]) => fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), { target: { files: list } });
const line = (name: string) => screen.findByRole('row', { name });

describe('thư viện biểu mẫu', () => {
  const template = row({ id: 't', scope: 'library', projectId: undefined, title: 'Hợp đồng đã ký', fileName: 'mau.docx', docType: 'Hợp đồng' });
  const other = row({ id: 't2', scope: 'library', projectId: undefined, title: 'Phiếu bảo hành', fileName: 'bh.docx' });

  it('"Lấy mẫu" mở thư viện đã lọc sẵn; nhân viên chỉ tải, không thêm / xóa', async () => {
    const { store } = memory([template, other]);
    show(store);
    fireEvent.click(within(await section('Hợp đồng đã ký')).getByRole('button', { name: 'Lấy mẫu' }));
    await screen.findByText('mau.docx');
    expect(screen.queryByText('bh.docx')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Thêm hồ sơ' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xóa mau.docx' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tải về/ }));
    await waitFor(() => expect(store.url).toHaveBeenCalledWith('c/p/f.pdf', 'mau.docx'));
  });

  it('thêm nhiều dòng một lần, mỗi dòng đủ tên, loại, file', async () => {
    const { rows, store } = memory();
    show(store, { initialTab: 'library', canManageFiles: true });
    toFiles();
    await screen.findByText('Thư viện chưa có biểu mẫu.');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm hồ sơ' }));
    give('Chọn nhiều tệp', real('uy quyen.docx'), real('ban ve.pdf'));
    await screen.findByRole('button', { name: 'Lưu 2 hồ sơ' });
    const first = screen.getByRole('group', { name: 'Dòng 1' });
    fireEvent.change(within(first).getByLabelText('Tên hồ sơ'), { target: { value: 'Giấy ủy quyền' } });
    fireEvent.change(within(first).getByLabelText('Loại hồ sơ'), { target: { value: 'Pháp lý' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu 2 hồ sơ' }));
    expect((await line('Giấy ủy quyền')).textContent).toContain('Pháp lý');
    await line('ban ve');
    expect(rows.map(r => [r.title, r.docType])).toEqual([['Giấy ủy quyền', 'Pháp lý'], ['ban ve', undefined]]);
  });

  it('từ chối tệp không xem trước được: sai loại, định dạng cũ, đổi đuôi', async () => {
    const { store } = memory();
    show(store, { initialTab: 'library', canManageFiles: true });
    toFiles();
    await screen.findByText('Thư viện chưa có biểu mẫu.');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm hồ sơ' }));
    give('Chọn nhiều tệp', real('a.zip'), real('b.doc'), real('c.pdf', 'khong phai pdf'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('chỉ nhận PDF');
    expect(alert.textContent).toContain('lưu lại thành .docx');
    expect(alert.textContent).toContain('nội dung không đúng định dạng .pdf');
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('chỉ có quyền Thêm thì không được ghi đè hồ sơ trùng tên', async () => {
    const { store } = memory([template]);
    render(<FormTemplates sectors={[sector]} store={store} rights={templateRights(false, a => a === 'create')} />);
    toFiles();
    await line('Hợp đồng đã ký');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm hồ sơ' }));
    give('File hồ sơ', real('x.pdf'));
    await screen.findByText('x.pdf');
    fireEvent.change(screen.getByLabelText('Tên hồ sơ'), { target: { value: 'hop dong da ky' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu 1 hồ sơ' }));
    expect((await screen.findByRole('alert')).textContent).toContain('cần quyền Sửa');
    expect(store.upload).not.toHaveBeenCalled();
  });
});

describe('mở thẳng tab Hồ sơ pháp lý từ dự án', () => {
  it('App không xóa loại hồ sơ đã chọn khi đang ở màn hồ sơ lĩnh vực mới', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    const reset = app.slice(app.indexOf('Reset sub-tab/preselect khi rời khỏi module báo giá'));
    expect(reset.slice(0, reset.indexOf('setPreselectedDocType(null)'))).toContain('CUSTOM_QUOTE_TAB');
  });
});

describe('menu Biểu Mẫu Hồ Sơ', () => {
  const form = row({ id: 'm', scope: 'library', projectId: undefined, sectorKey: 'lv_a', title: 'Mẫu biên bản', fileName: 'bb.docx' });

  it('không có quyền thì chỉ xem và tải', async () => {
    const { store } = memory([form]);
    render(<FormTemplates sectors={[sector]} store={store} />);
    toFiles();
    const doc = await line('Mẫu biên bản');
    expect(within(doc).getByRole('button', { name: /^Xem/ })).toBeTruthy();
    expect(within(doc).getByRole('button', { name: /Tải về/ })).toBeTruthy();
    expect(within(doc).queryByRole('button', { name: /^Xóa/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Thêm hồ sơ' })).toBeNull();
    expect(screen.queryByLabelText('Cập nhật')).toBeNull();
  });

  it('quyền quản lý theo từng ô Thêm / Sửa / Xóa; quản trị đủ cả ba', () => {
    expect(templateRights(true)).toEqual({ add: true, update: true, remove: true });
    expect(templateRights(false)).toEqual({ add: false, update: false, remove: false });
    expect(templateRights(false, a => a === 'create')).toEqual({ add: true, update: false, remove: false });
  });
});
