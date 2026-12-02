import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ProjectActivityModal from '../ProjectActivityModal';

const row = (id: string, daysAgo: number, extra: any = {}) => {
  const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(10, 0, 0, 0);
  return { id, projectId: 'P1', type: 'tt', text: `sự kiện ${id}`, actorName: 'Long', createdAt: d.toISOString(), ...extra };
};

describe('Nhật ký dự án — khung dòng thời gian', () => {
  it('hiện sự kiện theo ngày (Hôm nay / Hôm qua), người làm in đậm, cũ → mới và chi tiết bấm xem', async () => {
    const loader = vi.fn().mockResolvedValue({ ok: true, rows: [row('a', 0, { from: 'Chờ duyệt', to: 'Hoàn thành', detail: 'dòng 1\ndòng 2', objName: 'Lắp khung' }), row('b', 1)], hasMore: false });
    render(<ProjectActivityModal projectId="P1" projectName="Cổng sắt" onClose={() => {}} loader={loader} />);
    expect(await screen.findAllByTestId('activity-event')).toHaveLength(2);
    expect(screen.getByText('Hôm nay')).toBeTruthy(); expect(screen.getByText('Hôm qua')).toBeTruthy();
    expect(screen.getByText('Chờ duyệt')).toBeTruthy(); expect(screen.getByText('Hoàn thành')).toBeTruthy();
    expect(screen.queryByText(/dòng 2/)).toBeNull();
    fireEvent.click(screen.getByText(/Xem chi tiết/)); expect(screen.getByText(/dòng 2/)).toBeTruthy();
    expect(screen.getByText('— Đã hiện toàn bộ lịch sử —')).toBeTruthy();
  });

  describe('báo cáo nhiệm vụ kèm ảnh/tệp + lối tắt', () => {
    const withAtt = () => row('a', 0, { taskId: 'T7', missionId: 'M3', objKind: 'mission', objName: 'Lắp đặt tại công trình', attachments: [
      { id: 'i1', type: 'image', name: 'a.jpg', url: 'https://kho/a.jpg' }, { id: 'f1', type: 'file', name: 'bao-cao.pdf', url: 'https://kho/bao-cao.pdf' },
    ] });
    const mk = () => vi.fn().mockResolvedValue({ ok: true, rows: [withAtt(), row('b', 0)], hasMore: false });

    it('hiện ảnh thu nhỏ + tệp kèm', async () => {
      render(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={mk()} />);
      await screen.findAllByTestId('activity-event');
      const box = screen.getByTestId('activity-attachments');
      expect(box.querySelector('img')?.getAttribute('src')).toBe('https://kho/a.jpg');
      expect(box.textContent).toContain('bao-cao.pdf');
    });

    it('lối tắt mở thẳng nhiệm vụ rồi ĐÓNG khung Nhật ký (để mục cần xem hiện đầy đủ); dòng không có công việc thì không có lối tắt', async () => {
      const onOpenTask = vi.fn(); const onClose = vi.fn();
      render(<ProjectActivityModal projectId="P1" onClose={onClose} loader={mk()} onOpenTask={onOpenTask} />);
      await screen.findAllByTestId('activity-event');
      expect(screen.getAllByTestId('activity-open-task')).toHaveLength(1);
      expect(screen.getByTestId('activity-open-task').textContent).toContain('Mở nhiệm vụ');
      fireEvent.click(screen.getByTestId('activity-open-task'));
      expect(onOpenTask).toHaveBeenCalledWith('T7', 'M3');   // mở thẳng nhiệm vụ M3 trong công việc T7
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('không truyền onOpenTask → phát sự kiện toàn ứng dụng kèm mã nhiệm vụ, và cũng đóng khung', async () => {
      const seen: any[] = []; const h = (e: Event) => seen.push((e as CustomEvent).detail); window.addEventListener('hl-open-task', h);
      const onClose = vi.fn();
      render(<ProjectActivityModal projectId="P1" onClose={onClose} loader={mk()} />);
      await screen.findAllByTestId('activity-event');
      fireEvent.click(screen.getByTestId('activity-open-task'));
      window.removeEventListener('hl-open-task', h);
      expect(seen).toEqual([{ taskId: 'T7', missionId: 'M3' }]);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('xem lịch sử RIÊNG của 1 công việc (có taskId): không cần lối tắt', async () => {
      render(<ProjectActivityModal projectId="P1" taskId="T7" onClose={() => {}} loader={mk()} />);
      await screen.findAllByTestId('activity-event');
      expect(screen.queryByTestId('activity-open-task')).toBeNull();
    });
  });

  it('tải thêm 3 ngày khi cuộn gần cuối và khi bấm nút; hết thì thôi', async () => {
    const loader = vi.fn()
      .mockResolvedValueOnce({ ok: true, rows: [row('a', 0)], hasMore: true, nextBefore: 'M1' })
      .mockResolvedValueOnce({ ok: true, rows: [row('b', 5)], hasMore: false });
    render(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={loader} />);
    await screen.findAllByTestId('activity-event');
    // jsdom không có bố cục thật: giả lập khung cao 100, nội dung cao 1000, đã cuộn tới cuối
    const box = screen.getByTestId('activity-scroll');
    Object.defineProperty(box, 'clientHeight', { value: 100, configurable: true });
    Object.defineProperty(box, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(box, 'scrollTop', { value: 900, configurable: true });
    fireEvent.scroll(box);
    await waitFor(() => expect(screen.getAllByTestId('activity-event')).toHaveLength(2));
    expect(loader).toHaveBeenLastCalledWith('P1', expect.objectContaining({ before: 'M1' }));
    expect(loader).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('activity-more')).toBeNull();
  });

  it('có nút "Tải 3 ngày trước đó" để bấm tay khi còn lịch sử cũ', async () => {
    const loader = vi.fn()
      .mockResolvedValueOnce({ ok: true, rows: [row('a', 0)], hasMore: true, nextBefore: 'M1' })
      .mockResolvedValueOnce({ ok: true, rows: [row('b', 5)], hasMore: false });
    render(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={loader} />);
    fireEvent.click(await screen.findByTestId('activity-more'));
    await waitFor(() => expect(screen.getAllByTestId('activity-event')).toHaveLength(2));
  });

  it('đổi bộ lọc → tải lại từ đầu với bộ lọc mới (lọc ở máy chủ, tìm trong toàn bộ lịch sử)', async () => {
    const loader = vi.fn().mockResolvedValue({ ok: true, rows: [row('a', 0, { actorName: 'Ny' })], hasMore: false });
    render(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={loader} />);
    await screen.findAllByTestId('activity-event');
    // Loại sự kiện chọn trong dropdown (không còn hàng nút)
    expect(screen.queryByRole('button', { name: /Duyệt/ })).toBeNull();
    const sel = screen.getByLabelText('Lọc theo loại') as HTMLSelectElement;
    expect(Array.from(sel.options).map(o => o.textContent)).toEqual(expect.arrayContaining(['Tất cả loại', '➕ Tạo mới', '📌 Giao việc', '✅ Duyệt']));
    fireEvent.change(sel, { target: { value: 'duyet' } });
    await waitFor(() => expect(loader).toHaveBeenLastCalledWith('P1', expect.objectContaining({ filters: expect.objectContaining({ type: 'duyet' }) })));
    fireEvent.click(screen.getByRole('button', { name: 'Nhiệm vụ' }));
    await waitFor(() => expect(loader).toHaveBeenLastCalledWith('P1', expect.objectContaining({ filters: expect.objectContaining({ type: 'duyet', objKind: 'mission' }) })));
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(loader).toHaveBeenLastCalledWith('P1', expect.objectContaining({ filters: expect.objectContaining({ from: '2026-10-01' }) })));
    fireEvent.click(screen.getByTestId('activity-clear'));
    await waitFor(() => expect(loader).toHaveBeenLastCalledWith('P1', expect.objectContaining({ filters: expect.not.objectContaining({ type: 'duyet' }) })));
  });

  it('chưa chạy migration → báo rõ; có onExport mới hiện nút Xuất Excel', async () => {
    const loader = vi.fn().mockResolvedValue({ ok: false, rows: [], notEnabled: true, hasMore: false });
    const onExport = vi.fn();
    const { rerender } = render(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={loader} />);
    expect(await screen.findByTestId('activity-not-enabled')).toBeTruthy();
    expect(screen.queryByTestId('activity-export')).toBeNull();
    rerender(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={loader} onExport={onExport} />);
    fireEvent.click(screen.getByTestId('activity-export')); expect(onExport).toHaveBeenCalled();
  });

  it('chế độ Lịch sử công việc: truyền taskId xuống bộ tải, tiêu đề đổi', async () => {
    const loader = vi.fn().mockResolvedValue({ ok: true, rows: [], hasMore: false });
    render(<ProjectActivityModal projectId="P1" taskId="T9" taskName="Hàn khung" onClose={() => {}} loader={loader} />);
    expect(await screen.findByText('Lịch sử công việc')).toBeTruthy();
    expect(loader).toHaveBeenCalledWith('P1', expect.objectContaining({ taskId: 'T9' }));
    expect(await screen.findByTestId('activity-empty')).toBeTruthy();
  });
});

describe('Nhật ký dự án — gom theo đơn hàng, đề xuất', () => {
  const rows = [
    row('3', 0, { objKind: 'material', objName: 'PO-1', text: 'đã nhận hàng' }),
    row('x', 0, { objKind: 'task', objName: 'Lắp khung' }),
    row('2', 1, { objKind: 'material', objName: 'PO-1', text: 'đã đặt hàng' }),
    row('1', 2, { objKind: 'material', objName: 'PO-1', text: 'tạo đơn mua' }),
    row('d', 2, { objKind: 'proposal', objName: 'DX-9', text: 'gửi đề xuất' }),
  ];
  it('các hoạt động cùng 1 đơn gộp vào một thẻ ở vị trí mới nhất, bấm mở xem lại diễn biến; mục khác giữ nguyên', async () => {
    render(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={vi.fn().mockResolvedValue({ ok: true, rows, hasMore: false })} />);
    const group = await screen.findByTestId('activity-group');
    expect(screen.getAllByTestId('activity-group')).toHaveLength(1);           // đề xuất chỉ 1 hoạt động → không cần gom
    expect(group.textContent).toContain('Đơn hàng'); expect(group.textContent).toContain('PO-1'); expect(group.textContent).toContain('3 cập nhật');
    expect(group.textContent).toContain('đã nhận hàng');
    expect(screen.queryByText(/tạo đơn mua/)).toBeNull();
    expect(screen.getAllByTestId('activity-event')).toHaveLength(3);
    fireEvent.click(screen.getByTestId('activity-group-toggle'));
    expect(screen.getByText(/tạo đơn mua/)).toBeTruthy(); expect(screen.getByText(/đã đặt hàng/)).toBeTruthy();
    expect(screen.getAllByTestId('activity-event')).toHaveLength(5);
  });
  it('có nút lọc "Đơn hàng, vật tư"', async () => {
    const loader = vi.fn().mockResolvedValue({ ok: true, rows, hasMore: false });
    render(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={loader} />);
    await screen.findByTestId('activity-group');
    fireEvent.click(screen.getByRole('button', { name: 'Đơn hàng, vật tư' }));
    await waitFor(() => expect(loader).toHaveBeenLastCalledWith('P1', expect.objectContaining({ filters: expect.objectContaining({ objKind: 'material' }) })));
  });
});

describe('Nhật ký dự án — theo dõi đề xuất đang đến bước nào', () => {
  const code = 'DX-DA_57-20261130';
  const p = (x: any = {}) => ({ key: 'mat:m1', kind: 'material' as const, code, groupKey: `mat:${code}`, title: 'Đề xuất vật tư', summary: 'Xi măng × 10', steps: ['Chờ đặt hàng', 'Đã đặt hàng', 'Đã nhận hàng'], current: 1, state: 'open' as const, stageLabel: 'Đã đặt hàng', waiting: 'Chờ giao và nhận hàng', orders: [{ id: 'PO-1', supplierName: 'Nhà A', received: 'none' as const, doneLines: 0, totalLines: 1 }], ...x });
  const loader = () => vi.fn().mockResolvedValue({ ok: true, rows: [row('e1', 0, { objKind: 'material', objName: code, text: 'Đề xuất vật tư' })], hasMore: false });
  const done = p({ key: 'mat:m2', code: 'DX-CU', groupKey: 'mat:DX-CU', state: 'done', stageLabel: 'Đã nhận hàng', current: 2, orders: [] });

  it('thẻ trên dòng thời gian ghi đang ở bước nào, dù mới có 1 hoạt động', async () => {
    render(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={loader()} proposalLoader={vi.fn().mockResolvedValue([p()])} />);
    const stage = await screen.findByTestId('activity-group-stage');
    expect(stage.textContent).toContain('Chờ giao và nhận hàng'); expect(stage.querySelector('[aria-current="step"]')?.textContent).toBe('Đã đặt hàng');
    expect(screen.queryByTestId('activity-group-toggle')).toBeNull();
  });

  it('mục "Theo đề xuất": mặc định đề xuất đang xử lý, đơn hàng, xem diễn biến; tìm theo mã thấy cả đề xuất đã xong', async () => {
    const historyLoader = vi.fn().mockResolvedValue([row('h1', 5, { text: 'đã đặt hàng từ tuần trước' })]);
    render(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={loader()} proposalLoader={vi.fn().mockResolvedValue([p(), done])} historyLoader={historyLoader} />);
    await screen.findByTestId('activity-open-count');
    fireEvent.click(screen.getByTestId('activity-view-proposals'));
    expect(screen.getAllByTestId('proposal-card')).toHaveLength(1);
    expect(screen.getByTestId('proposal-orders').textContent).toContain('PO-1');
    fireEvent.click(screen.getByTestId('proposal-history-toggle'));
    expect(await screen.findByText(/đã đặt hàng từ tuần trước/)).toBeTruthy();
    expect(historyLoader).toHaveBeenCalledWith('P1', expect.objectContaining({ key: 'mat:m1' }));
    fireEvent.change(screen.getByTestId('proposal-search'), { target: { value: 'DX-CU' } });
    expect(screen.getByTestId('proposal-card').textContent).toContain('DX-CU');
    fireEvent.click(screen.getByTestId('activity-view-timeline'));
    expect(screen.getByTestId('activity-scroll')).toBeTruthy();
  });

  it('tải đề xuất lỗi: dòng thời gian vẫn dùng được, mục đề xuất báo lỗi và cho thử lại', async () => {
    const proposalLoader = vi.fn().mockRejectedValue(new Error('mạng'));
    render(<ProjectActivityModal projectId="P1" onClose={() => {}} loader={loader()} proposalLoader={proposalLoader} />);
    expect(await screen.findByTestId('activity-event')).toBeTruthy();
    fireEvent.click(screen.getByTestId('activity-view-proposals'));
    expect(await screen.findByText(/Không tải được danh sách đề xuất/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => expect(proposalLoader).toHaveBeenCalledTimes(2));
  });
});

// iPhone: vùng an toàn phía trên (tai thỏ) chỉ được đệm MỘT lần. Quy tắc chung của lớp phủ toàn màn hình (shell.css) đã đệm cho mọi `.fixed.inset-0`
// trừ lớp phủ chứa tiêu đề `lx-drawer-head` (tự đệm). Khung từng tự đệm thêm env(safe-area-inset-top) → cộng đôi, hở dải trắng trên tiêu đề (ảnh lỗi iOS 27.2).
describe('Nhật ký dự án — vùng an toàn không bị đệm đôi', () => {
  it('tiêu đề dùng lx-drawer-head và khung KHÔNG tự đệm env(safe-area-inset-top)', async () => {
    render(<ProjectActivityModal projectId="P1" projectName="Cổng sắt" onClose={() => {}} loader={vi.fn().mockResolvedValue({ ok: true, rows: [], hasMore: false })} />);
    const overlay = await screen.findByTestId('activity-modal');
    expect(overlay.querySelector('.lx-drawer-head')).not.toBeNull();
    expect(overlay.innerHTML).not.toMatch(/padding-top:\s*env\(safe-area-inset-top\)/);
  });
});
