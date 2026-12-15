import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DemoOffice from '../DemoOffice';
import { copyColumns, emptyDraft, suggestAbbr, validateDraft, type CustomSector } from '../model';
import { saveDraft, type SectorStore } from '../store';
import type { KanbanColumn } from '../../../lib/kanbanLogic';

/** Kho giả trong bộ nhớ, thay cho Supabase */
function fakeStore(over: Partial<SectorStore> = {}) {
  const sectors: CustomSector[] = [];
  const columns: Record<string, KanbanColumn[]> = {
    furniture: [{ id: 'col_design', name: 'HÌNH THÀNH', color: 'a', iconColor: 'b', automation: { type: 'none', stuckDays: 5 } }],
  };
  const store: SectorStore = {
    list: async () => [...sectors],
    save: async s => { const i = sectors.findIndex(x => x.key === s.key); if (i < 0) sectors.push(s); else sectors[i] = s; },
    getColumns: async k => columns[k] ?? null,
    saveColumns: async (k, c) => { columns[k] = c; },
    ...over,
  };
  return { store, sectors, columns };
}

const valid = () => ({ ...emptyDraft(), name: 'Rèm cửa', abbr: 'RC' });

describe('kiểm tra bản nháp lĩnh vực', () => {
  it('bản hợp lệ không có lỗi', () => expect(validateDraft(valid(), [])).toEqual([]));
  it('chặn trùng tên / ký hiệu với lĩnh vực cũ', () => {
    expect(validateDraft({ ...valid(), name: ' nội thất ', abbr: 'NT' }, [])).toEqual(['Tên lĩnh vực đã có.', 'Ký hiệu đã được dùng.']);
  });
  it('sửa chính nó thì không bị coi là trùng', () => {
    const { columns, ...rest } = valid();
    expect(validateDraft({ ...valid(), key: 'lv_a' }, [{ ...rest, key: 'lv_a' }])).toEqual([]);
    expect(validateDraft(valid(), [{ ...rest, key: 'lv_a' }])).toHaveLength(2);
  });
  it('chặn cột trống, cột trùng tên, thiếu cách tính, tỷ lệ sai', () => {
    const d = valid();
    expect(validateDraft({ ...d, columns: [] }, [])).toContain('Cần ít nhất một cột Kanban.');
    expect(validateDraft({ ...d, columns: [d.columns[0], { ...d.columns[0], id: 'x' }] }, [])).toContain('Có hai cột Kanban trùng tên.');
    expect(validateDraft({ ...d, methods: [], rates: { ...d.rates, vat: 120 } }, [])).toHaveLength(2);
  });
  it('gợi ý ký hiệu bỏ dấu', () => expect(suggestAbbr('Điện lạnh dân dụng')).toBe('DLDD'));
});

describe('lưu lĩnh vực', () => {
  it('mã mới luôn bắt đầu lv_ và cột sao chép giữ nguyên mã + tự động hóa', async () => {
    const { store, columns } = fakeStore();
    const saved = await saveDraft(store, { ...valid(), columns: copyColumns(columns.furniture) });
    expect(saved.key).toMatch(/^lv_/);
    expect(columns[saved.key]).toEqual(columns.furniture);
    expect(columns[saved.key]).not.toBe(columns.furniture);
  });
  it('cột không vào được CSDL → báo lỗi, lần lưu sau không tạo trùng', async () => {
    const { store, sectors } = fakeStore({ saveColumns: async () => {} });
    const draft = valid();
    await expect(saveDraft(store, draft)).rejects.toThrow('CHƯA lưu được cột');
    await expect(saveDraft(store, draft)).rejects.toThrow();
    expect(sectors).toHaveLength(1);
  });
});

describe('màn Phòng Dự Án Demo', () => {
  it('tạo lĩnh vực mới qua 6 bước rồi hiện trong danh sách', async () => {
    const { store, sectors, columns } = fakeStore();
    render(<DemoOffice store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo lĩnh vực/ }));
    fireEvent.change(screen.getByLabelText('Tên lĩnh vực'), { target: { value: 'Rèm cửa' } });
    expect(screen.getByLabelText('Ký hiệu viết tắt')).toHaveValue('RC');
    fireEvent.change(screen.getByLabelText('Bắt đầu từ'), { target: { value: 'furniture' } });
    // Chờ sao chép cột xong (ô chọn mở lại) rồi mới sang bước cuối
    await waitFor(() => expect(screen.getByLabelText('Bắt đầu từ')).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: '6. Xem lại' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lĩnh vực' }));
    expect(await screen.findByText('Đã lưu lĩnh vực.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Rèm cửa' })).toBeInTheDocument();
    expect(sectors[0]).toMatchObject({ abbr: 'RC', legacyKey: 'furniture' });
    expect(columns[sectors[0].key][0].id).toBe('col_design');
  });

  it('bước "Điều khoản & hợp đồng": đặt đợt thanh toán, chèn mẫu hợp đồng riêng và lưu cùng lĩnh vực', async () => {
    const { store, sectors } = fakeStore();
    render(<DemoOffice store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo lĩnh vực/ }));
    fireEvent.change(screen.getByLabelText('Tên lĩnh vực'), { target: { value: 'Rèm cửa' } });
    fireEvent.click(screen.getByRole('button', { name: '5. Điều khoản & hợp đồng' }));
    expect(screen.getByText(/Đang dùng mẫu hợp đồng chung/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tạo sẵn 2 đợt 50% – 50%' }));
    fireEvent.change(screen.getByLabelText('Tỷ lệ đợt thanh toán 1'), { target: { value: '30' } });
    // Chia chưa đủ 100% thì chặn lưu
    fireEvent.click(screen.getByRole('button', { name: '6. Xem lại' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lĩnh vực' }));
    expect((await screen.findByRole('alert')).textContent).toContain('đủ 100%');
    expect(sectors).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: '5. Điều khoản & hợp đồng' }));
    fireEvent.change(screen.getByLabelText('Tỷ lệ đợt thanh toán 2'), { target: { value: '70' } });
    fireEvent.change(screen.getByLabelText('Bảo hành'), { target: { value: '12 tháng' } });
    fireEvent.click(screen.getByRole('button', { name: 'Chèn mẫu có sẵn để sửa' }));
    expect(screen.getByRole('button', { name: '{{TEN_KHACH_HANG}}' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '6. Xem lại' }));
    expect(screen.getByText('Mẫu riêng của lĩnh vực')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lĩnh vực' }));
    expect(await screen.findByText('Đã lưu lĩnh vực.')).toBeInTheDocument();
    expect(sectors[0].terms).toMatchObject({ warranty: '12 tháng', payments: [{ percent: '30' }, { percent: '70' }] });
    expect(sectors[0].contractTemplate).toContain('{{TONG_CONG}}');
    expect(sectors[0].quoteTemplate).toBeUndefined();   // chưa soạn mẫu bản in thì không lưu
  });

  it('bước 5: soạn mẫu bản in báo giá riêng và lưu', async () => {
    const { store, sectors } = fakeStore();
    render(<DemoOffice store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo lĩnh vực/ }));
    fireEvent.change(screen.getByLabelText('Tên lĩnh vực'), { target: { value: 'Rèm cửa' } });
    fireEvent.click(screen.getByRole('button', { name: '5. Điều khoản & hợp đồng' }));
    expect(screen.getByText(/Đang dùng mẫu bản in báo giá chung/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Chèn mẫu bản in có sẵn để sửa' }));
    expect(screen.getByRole('button', { name: '{{KHOI_CONG_TY}}' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '6. Xem lại' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lĩnh vực' }));
    expect(await screen.findByText('Đã lưu lĩnh vực.')).toBeInTheDocument();
    expect(sectors[0].quoteTemplate).toContain('{{BANG_GIA}}');
  });

  it('chưa chạy SQL → hiện lỗi, không cho tạo', async () => {
    const { store } = fakeStore({ list: async () => { throw new Error('đã chạy SQL chưa?'); } });
    render(<DemoOffice store={store} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('đã chạy SQL chưa?');
    expect(screen.queryByRole('button', { name: /Tạo lĩnh vực/ })).not.toBeInTheDocument();
  });

  it('không tải được cột thì không mở màn sửa', async () => {
    const { columns, ...rest } = valid();
    const { store } = fakeStore({ list: async () => [{ ...rest, key: 'lv_a' }], getColumns: async () => null });
    render(<DemoOffice store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Chưa tải được cột');
    expect(screen.queryByRole('button', { name: 'Tiếp tục' })).not.toBeInTheDocument();
  });
});

describe('yêu cầu từ menu', () => {
  const nameInput = () => screen.getByLabelText('Tên lĩnh vực') as HTMLInputElement;
  /** Kho có sẵn 2 lĩnh vực */
  const seeded = async () => {
    const fake = fakeStore();
    await saveDraft(fake.store, { ...valid(), key: 'lv_a' });
    await saveDraft(fake.store, { ...valid(), key: 'lv_b', name: 'Cảnh quan', abbr: 'CQ' });
    return fake.store;
  };

  it('"+" mở thẳng bước tạo lĩnh vực, báo đã xử lý và đưa danh sách lên menu', async () => {
    const onRequestHandled = vi.fn();
    const onSectorsChange = vi.fn();
    render(<DemoOffice store={await seeded()} request={{ kind: 'create' }} onRequestHandled={onRequestHandled} onSectorsChange={onSectorsChange} />);
    expect((await screen.findByLabelText('Tên lĩnh vực') as HTMLInputElement).value).toBe('');
    expect(onRequestHandled).toHaveBeenCalled();
    expect(onSectorsChange.mock.calls[0][0]).toHaveLength(2);
  });

  it('bấm tên lĩnh vực mở đúng lĩnh vực; chưa sửa gì thì chuyển được sang lĩnh vực khác', async () => {
    const store = await seeded();
    const onOpenSector = vi.fn();
    const view = render(<DemoOffice store={store} request={{ kind: 'edit', key: 'lv_a' }} onOpenSector={onOpenSector} />);
    await waitFor(() => expect(nameInput().value).toBe('Rèm cửa'));
    view.rerender(<DemoOffice store={store} request={{ kind: 'edit', key: 'lv_b' }} onOpenSector={onOpenSector} />);
    await waitFor(() => expect(nameInput().value).toBe('Cảnh quan'));
    expect(onOpenSector).toHaveBeenLastCalledWith('lv_b');
  });

  it('đang nhập dở thì không bị xóa trắng', async () => {
    const { store } = fakeStore();
    const view = render(<DemoOffice store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo lĩnh vực/ }));
    fireEvent.change(nameInput(), { target: { value: 'Rèm cửa' } });
    view.rerender(<DemoOffice store={store} request={{ kind: 'create' }} />);
    expect(nameInput().value).toBe('Rèm cửa');
    expect(screen.getByRole('status').textContent).toContain('chưa lưu');
  });
});

describe('bảng dự án của lĩnh vực', () => {
  const board = (s: CustomSector) => <div data-testid="board">{s.key}</div>;
  const seeded = async () => {
    const fake = fakeStore();
    await saveDraft(fake.store, { ...valid(), key: 'lv_a' });
    return fake.store;
  };

  it('bấm tên lĩnh vực mở bảng; "Sửa lĩnh vực" rồi Hủy thì quay lại bảng', async () => {
    render(<DemoOffice store={await seeded()} request={{ kind: 'open', key: 'lv_a' }} renderBoard={board} />);
    expect((await screen.findByTestId('board')).textContent).toBe('lv_a');
    fireEvent.click(screen.getByRole('button', { name: 'Sửa lĩnh vực' }));
    expect(await screen.findByLabelText('Tên lĩnh vực')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(screen.getByTestId('board')).toBeTruthy();
  });

  it('không cho xóa cột đang có dự án', async () => {
    const store = await seeded();
    const [first] = (await store.getColumns('lv_a'))!;
    render(<DemoOffice store={store} request={{ kind: 'edit', key: 'lv_a' }} isColumnInUse={(key, id) => key === 'lv_a' && id === first.id} />);
    fireEvent.click(await screen.findByRole('button', { name: /2\. Cột Kanban/ }));
    expect((screen.getByRole('button', { name: 'Xóa cột 1' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Xóa cột 2' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('nhân viên chỉ được xem', () => {
  it('chỉ thấy lĩnh vực được cấp, mở được bảng, không tạo/sửa được', async () => {
    const { store } = fakeStore();
    await saveDraft(store, { ...valid(), key: 'lv_a' });
    await saveDraft(store, { ...valid(), key: 'lv_b', name: 'Cảnh quan', abbr: 'CQ' });
    render(<DemoOffice store={store} canManage={false} canView={k => k === 'lv_b'} renderBoard={s => <div data-testid="board">{s.key}</div>} />);

    expect(await screen.findByText('Cảnh quan')).toBeTruthy();
    expect(screen.queryByText('Rèm cửa')).toBeNull();
    expect(screen.queryByRole('button', { name: /Tạo lĩnh vực|^Sửa$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mở bảng dự án' }));
    expect(screen.getByTestId('board').textContent).toBe('lv_b');
    expect(screen.queryByRole('button', { name: 'Sửa lĩnh vực' })).toBeNull();
  });

  it('yêu cầu mở lĩnh vực không được cấp thì không hiện bảng; yêu cầu tạo bị bỏ qua', async () => {
    const { store } = fakeStore();
    await saveDraft(store, { ...valid(), key: 'lv_a' });
    const view = render(<DemoOffice store={store} canManage={false} canView={() => false} request={{ kind: 'open', key: 'lv_a' }} renderBoard={() => <div data-testid="board" />} />);
    expect(await screen.findByText('Bạn chưa được cấp quyền xem lĩnh vực nào.')).toBeTruthy();
    view.rerender(<DemoOffice store={store} canManage={false} canView={() => false} request={{ kind: 'create' }} />);
    expect(screen.queryByTestId('board')).toBeNull();
    expect(screen.queryByLabelText('Tên lĩnh vực')).toBeNull();
  });
});
