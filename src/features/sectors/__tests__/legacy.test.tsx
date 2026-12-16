// F1: dự án chuyển từ lĩnh vực cũ sang lĩnh vực tự tạo vẫn phải thấy hồ sơ lập trước đó
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import type { QuoteStore } from '../quoteStore';
import { quoteSectorsOfType, setCustomSectors } from '../customSectors';
import { emptyDraft, type CustomSector } from '../model';
import type { ArchivedQuote, Project } from '../../../types';

const { columns: _c, ...base } = emptyDraft();
const sector: CustomSector = { ...base, key: 'lv_a', name: 'Rèm cửa', abbr: 'RC', legacyKey: 'furniture' };
const project = { id: 'p1', name: 'Nhà anh Ba', type: 'lv_a' } as Project;
const old = { id: 'q_old', code: 'BG-CU-1', projectId: 'p1', sector: 'furniture', totalAmount: 5_000_000, date: '2026-01-02', contractApproved: true, isApproved: true } as ArchivedQuote;
const makeStore = (): QuoteStore => ({
  list: vi.fn(async (key: string) => (key === 'furniture' ? [old, { ...old, id: 'khac', code: 'BG-DA-KHAC', projectId: 'p2' }] : [])),
  save: vi.fn(), getBusiness: vi.fn(), ensureReceivable: vi.fn(),
});

afterEach(() => setCustomSectors([]));

describe('hồ sơ lĩnh vực cũ', () => {
  it('mã lĩnh vực của dự án gồm cả lĩnh vực cũ; 3 lĩnh vực cũ không đổi', () => {
    setCustomSectors([sector]);
    expect(quoteSectorsOfType('lv_a')).toEqual(['lv_a', 'furniture']);
    expect(quoteSectorsOfType('construction')).toEqual(['construction']);
    expect(quoteSectorsOfType('general')).toEqual(['furniture']);
    setCustomSectors([{ ...sector, legacyKey: undefined }]);
    expect(quoteSectorsOfType('lv_a')).toEqual(['lv_a']);
  });

  it('liệt kê hồ sơ cũ của đúng dự án và mở ở màn cũ, không sửa gì', async () => {
    const store = makeStore();
    const switched = vi.fn();
    window.addEventListener('hl-switch-tab', switched);
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[]} preselectedProjectId="p1" store={store} />);
    expect(await screen.findByText('BG-CU-1')).toBeTruthy();
    expect(screen.queryByText('BG-DA-KHAC')).toBeNull();
    expect(screen.queryByText('Dự án chưa có báo giá.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mở ở màn cũ' }));
    expect((switched.mock.calls[0][0] as CustomEvent).detail).toEqual({ tab: 'quotes', quotesSubTab: 'archive', projectId: 'p1', docType: 'contract' });
    expect(store.save).not.toHaveBeenCalled();
    window.removeEventListener('hl-switch-tab', switched);
  });

  it('chưa có quyền màn cũ thì khóa nút', async () => {
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[]} preselectedProjectId="p1" store={makeStore()} canOpenLegacy={() => false} />);
    expect((await screen.findByRole('button', { name: 'Mở ở màn cũ' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('lĩnh vực không sao chép từ lĩnh vực cũ thì không đọc báo giá cũ', async () => {
    const store = makeStore();
    render(<QuoteOffice projects={[project]} sectors={[{ ...sector, legacyKey: undefined }]} customers={[]} preselectedProjectId="p1" store={store} />);
    expect(await screen.findByText('Dự án chưa có báo giá.')).toBeTruthy();
    expect((store.list as any).mock.calls.every((c: any[]) => c[0] === sector.key)).toBe(true);
  });
});
