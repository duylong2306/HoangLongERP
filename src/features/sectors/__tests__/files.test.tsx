import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import { templateRights } from '../access';
import type { QuoteStore } from '../quoteStore';
import type { FileStore } from '../files/fileStore';
import { groupVersions, matches, previewKind, MAX_FILE_BYTES, type SectorFile } from '../files/model';
import { emptyDraft, type CustomSector } from '../model';
import type { Project } from '../../../types';

const { columns: _c, ...base } = emptyDraft();
const sector: CustomSector = { ...base, key: 'lv_a', name: 'Rèm cửa', abbr: 'RC' };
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
  it('tải tệp lên dự án, tìm lại được', async () => {
    const { rows, store } = memory();
    show(store);
    pick(await section('Tệp hồ sơ'), 'Tải tệp lên', 'ban ve.pdf');
    await screen.findByText('ban ve.pdf');
    expect(screen.getByText('Tệp hồ sơ (1)')).toBeTruthy();
    expect(rows[0]).toMatchObject({ scope: 'project', projectId: 'p1', title: '', uploadedById: 'u1' });
    fireEvent.change(screen.getByLabelText('Tìm hồ sơ'), { target: { value: 'khong co' } });
    expect(screen.getByText('Không tìm thấy tệp phù hợp.')).toBeTruthy();
  });

  it('xem nhanh mở đường dẫn tạm; tệp Word thì không có nút Xem', async () => {
    const { store } = memory([row({}), row({ id: 'w', title: '', fileName: 'ghi chu.docx' })]);
    show(store);
    await section('Tệp hồ sơ');
    expect(screen.getAllByRole('button', { name: /^Xem/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^Xem/ }));
    expect((await screen.findByTitle('hd.pdf')).getAttribute('src')).toBe('https://tam/c/p/f.pdf');
  });

  it('tệp quá 20 MB không được gửi đi', async () => {
    const { store } = memory();
    show(store);
    pick(await section('Tệp hồ sơ'), 'Tải tệp lên', 'to.zip', MAX_FILE_BYTES + 1);
    expect((await screen.findByRole('alert')).textContent).toContain('20 MB');
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('chỉ xóa được tệp của mình; quản trị xóa được mọi tệp', async () => {
    const files = [row({ uploadedById: 'khac' })];
    const first = show(memory(files).store);
    await screen.findByText('hd.pdf');
    expect(screen.queryByRole('button', { name: 'Xóa hd.pdf' })).toBeNull();
    first.unmount();
    show(memory(files).store, { canManageFiles: true });
    expect(await screen.findByRole('button', { name: 'Xóa hd.pdf' })).toBeTruthy();
  });

  it('lỗi tải thì báo lỗi, không hiện nút tải lên', async () => {
    show({ ...memory().store, list: async () => { throw new Error('chưa chạy SQL'); } });
    expect((await screen.findByRole('alert')).textContent).toBe('chưa chạy SQL');
    expect(screen.queryByLabelText('Tải tệp lên')).toBeNull();
  });
});

describe('mở thẳng tab Hồ sơ pháp lý từ dự án', () => {
  it('App không xóa loại hồ sơ đã chọn khi đang ở màn hồ sơ lĩnh vực mới', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    const reset = app.slice(app.indexOf('Reset sub-tab/preselect khi rời khỏi module báo giá'));
    expect(reset.slice(0, reset.indexOf('setPreselectedDocType(null)'))).toContain('CUSTOM_QUOTE_TAB');
  });
});

describe('quyền Biểu Mẫu Hồ Sơ', () => {
  it('quyền quản lý theo từng ô Thêm / Sửa / Xóa; quản trị đủ cả ba', () => {
    expect(templateRights(true)).toEqual({ add: true, update: true, remove: true });
    expect(templateRights(false)).toEqual({ add: false, update: false, remove: false });
    expect(templateRights(false, a => a === 'create')).toEqual({ add: true, update: false, remove: false });
  });
});
