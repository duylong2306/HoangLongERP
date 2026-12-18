import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';

// Tin nhắn: thao tác vuốt chạm (điện thoại), chuột phải (máy tính), tải tin cũ ở nhóm thưa tin, thêm nhiệm vụ, luồng trao đổi gửi đến tôi.
const store = vi.hoisted(() => ({ convs: [] as any[], msgs: {} as Record<string, any[]> }));
const fn = vi.hoisted(() => ({
  addMessage: vi.fn(async (m: any) => m), toggleMessageReaction: vi.fn(async () => {}), softDeleteMessage: vi.fn(async () => true), togglePinMessage: vi.fn(async () => null),
  markConversationRead: vi.fn(async () => {}), markMessagesReadByUser: vi.fn(async () => {}), ensureWorkThread: vi.fn(async () => null), sendApprovalDirectMessage: vi.fn(async () => null),
  loadOlderMessages: vi.fn(async (_c: string, _before: string): Promise<{ ok: boolean; oldest?: string; hasMore: boolean }> => ({ ok: true, hasMore: false })),
}));
vi.mock('../../lib/chatStore', () => ({
  getConversations: () => store.convs.map(c => ({ ...c })), getMessages: (id: string) => (store.msgs[id] || []).map(m => ({ ...m })),
  ...fn, getOrCreatePersonalConversation: vi.fn(), loadConversationsFromCloud: vi.fn(async () => []), loadMessagesFromCloud: vi.fn(async () => []), loadMessagesProgressive: vi.fn(async () => []),
  subscribeConversations: () => () => {}, subscribeMessages: () => () => {},
}));
vi.mock('../../lib/projectEventReads', () => ({ loadUnreadSummary: async () => ({}), markProjectSeen: vi.fn(async () => {}), projectIdOfConversation: (c: any) => c.projectId }));
vi.mock('../../lib/projectEvents', async (orig) => ({ ...(await orig<typeof import('../../lib/projectEvents')>()), loadTodayProjectEvents: vi.fn(async () => []) }));
vi.mock('../../context', async (orig) => ({ ...(await orig<typeof import('../../context')>()), useNotification: () => ({ addToast: vi.fn() }), isRoleAdmin: () => false, isUserInRoleGroup: () => false }));
vi.mock('../hr/hrProjectPermissions', async (orig) => ({ ...(await orig<typeof import('../hr/hrProjectPermissions')>()), can: () => true }));
vi.mock('../hr/hrTaskPermissions', async (orig) => ({ ...(await orig<typeof import('../hr/hrTaskPermissions')>()), canDoTaskAction: () => true }));
import MessagesZalo from '../MessagesZalo';
import { stopPresence } from '../../lib/presence';

const me: any = { id: 'me', name: 'Trương Hữu Long', role: 'director' };
const emps: any[] = [me, { id: 'ny', name: 'Lê Nguyễn Gia Ny' }];
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString();
const msg = (id: string, conv: string, o: any = {}) => ({ id, conversationId: conv, senderId: 'ny', senderName: 'Gia Ny', content: 'xin chào ' + id, createdAt: iso(0), read: true, ...o });
const mount = (o: any = {}) => render(<MessagesZalo currentUser={me} employees={emps} onCreateTask={vi.fn()} {...o} />);
const open = (id: string) => fireEvent.click(document.querySelector(`[data-conv="${id}"]`) as HTMLElement);
const touch = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }], changedTouches: [{ clientX: x, clientY: y }] });

beforeEach(() => {
  localStorage.clear(); stopPresence(); Object.values(fn).forEach(f => f.mockClear());
  (Element.prototype as any).scrollIntoView = vi.fn();
  store.convs = [
    { id: 'p_ny', type: 'personal', name: 'Gia Ny', participantIds: ['me', 'ny'], createdAt: iso(30), unreadCount: 0 },
    { id: 'conv_project_A', type: 'group', name: '📁 A', participantIds: ['me', 'ny'], createdAt: iso(60), lastMessageAt: iso(0), unreadCount: 0, projectId: 'A' },
  ];
  store.msgs = { p_ny: [msg('m1', 'p_ny')] };
});
afterEach(() => { vi.useRealTimers(); });

describe('Điện thoại: cử chỉ trên tin nhắn', () => {
  const openMsg = async () => { mount(); open('p_ny'); return screen.findByTestId('zalo-msg'); };

  it('nhấn giữ → bảng thao tác có "Tạo công việc"; bấm vào mở hộp tạo công việc', async () => {
    const m = await openMsg();
    vi.useFakeTimers();
    fireEvent.touchStart(m, touch(100, 200));
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.touchEnd(m, touch(100, 200));
    const sheet = screen.getByTestId('zalo-msgsheet');
    expect(within(sheet).getByTestId('zalo-sheet-reply')).toBeTruthy();
    fireEvent.click(within(sheet).getByTestId('zalo-sheet-createtask'));
    expect(screen.getByTestId('work-create-dialog')).toBeTruthy();
    expect(screen.queryByTestId('zalo-msgsheet')).toBeNull();
  });
  it('vuốt ngang đủ xa → trả lời tin đó; vuốt ngắn thì không', async () => {
    const m = await openMsg();
    const swipe = (dx: number) => { fireEvent.touchStart(m, touch(200, 300)); fireEvent.touchMove(m, touch(200 + dx, 302)); fireEvent.touchEnd(m, touch(200 + dx, 302)); };
    swipe(-30); expect(screen.queryByText('Trả lời Gia Ny')).toBeNull();
    swipe(-90); expect(screen.getByText('Trả lời Gia Ny')).toBeTruthy();
  });
  it('cuộn dọc không mở bảng thao tác và không trả lời', async () => {
    const m = await openMsg();
    vi.useFakeTimers();
    fireEvent.touchStart(m, touch(100, 200)); fireEvent.touchMove(m, touch(104, 260));
    act(() => { vi.advanceTimersByTime(600); });
    fireEvent.touchEnd(m, touch(104, 260));
    expect(screen.queryByTestId('zalo-msgsheet')).toBeNull();
    expect(screen.queryByText('Trả lời Gia Ny')).toBeNull();
  });
});

describe('Máy tính: chuột phải', () => {
  it('chuột phải vào tin → menu đủ thao tác; Esc đóng', async () => {
    mount(); open('p_ny');
    fireEvent.contextMenu(await screen.findByTestId('zalo-msg'), { clientX: 50, clientY: 60 });
    const menu = screen.getByTestId('zalo-ctxmenu');
    ['Trả lời', 'Chuyển tiếp', 'Ghim tin nhắn', 'Tạo công việc từ tin nhắn', 'Sao chép'].forEach(t => expect(within(menu).getByText(t)).toBeTruthy());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('zalo-ctxmenu')).toBeNull();
  });
});

describe('Tải tin cũ', () => {
  it('nhóm dự án không có tin trong 2 ngày gần đây vẫn xem được tin cũ bằng nút "Xem tin nhắn cũ hơn"', async () => {
    fn.loadOlderMessages.mockImplementationOnce(async (c: string) => { store.msgs[c] = [msg('old1', c, { createdAt: iso(20) })]; return { ok: true, oldest: iso(20), hasMore: false }; });
    mount(); open('conv_project_A');
    fireEvent.click(await screen.findByTestId('zalo-load-older'));
    expect(await screen.findByText('xin chào old1')).toBeTruthy();
    expect(screen.queryByTestId('zalo-load-older')).toBeNull();   // hết tin cũ
  });
  it('khung chưa đủ cao để cuộn → tự lấy tiếp, mốc sau luôn là tin cũ nhất vừa tải', async () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.dataset?.testid === 'zalo-messages' ? 500 : 0; });
    try {
      fn.loadOlderMessages
        .mockImplementationOnce(async (c: string) => { store.msgs[c] = [msg('o1', c, { createdAt: iso(10) })]; return { ok: true, oldest: iso(10), hasMore: true }; })
        .mockImplementationOnce(async () => ({ ok: true, hasMore: false }));
      mount(); open('conv_project_A');
      await waitFor(() => expect(fn.loadOlderMessages).toHaveBeenCalledTimes(2));
      expect(new Date(fn.loadOlderMessages.mock.calls[1][1]).getTime()).toBeLessThan(new Date(fn.loadOlderMessages.mock.calls[0][1]).getTime());
    } finally { spy.mockRestore(); }
  });
});

describe('Tải tin cũ khi mất mạng', () => {
  it('lỗi thì KHÔNG tự gọi lại liên tục; bấm nút mới thử lại', async () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.dataset?.testid === 'zalo-messages' ? 500 : 0; });
    try {
      fn.loadOlderMessages.mockImplementation(async () => ({ ok: false, hasMore: true }));
      mount(); open('conv_project_A');
      await waitFor(() => expect(fn.loadOlderMessages).toHaveBeenCalledTimes(1));
      await act(async () => { await new Promise(r => setTimeout(r, 80)); });
      expect(fn.loadOlderMessages).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByTestId('zalo-load-older'));
      await waitFor(() => expect(fn.loadOlderMessages).toHaveBeenCalledTimes(2));
    } finally { spy.mockRestore(); fn.loadOlderMessages.mockImplementation(async () => ({ ok: true, hasMore: false })); }
  });
});

describe('Thêm nhiệm vụ trên thẻ công việc trong chat', () => {
  const task: any = { id: 'T1', name: 'Lắp tủ', status: 'doing', assigneeId: 'me', assignerId: 'me', deadline: iso(-5), completionRate: 0, missions: [] };
  beforeEach(() => { store.msgs.p_ny = [msg('c1', 'p_ny', { relatedEntity: { type: 'task', id: 'T1', card: { kind: 'task', key: 'task:T1', title: 'Lắp tủ' } } })]; });
  it('có hàm lưu công việc → thêm được nhiệm vụ', async () => {
    const onUpdateTask = vi.fn(async () => true);
    mount({ tasks: [task], onUpdateTask }); open('p_ny');
    fireEvent.click(await screen.findByTestId('mission-add-open'));
    fireEvent.change(screen.getByTestId('mission-add-name'), { target: { value: 'Đo đạc' } });
    fireEvent.click(screen.getByTestId('mission-add-submit'));
    await waitFor(() => expect(onUpdateTask).toHaveBeenCalledWith('T1', expect.objectContaining({ missions: [expect.objectContaining({ name: 'Đo đạc' })] })));
  });
  it('App nối đúng hàm lưu công việc vào màn Tin nhắn (thiếu dòng này thì nút "Thêm nhiệm vụ" biến mất)', async () => {
    const { readFileSync } = await import('node:fs');
    const app = readFileSync('src/App.tsx', 'utf8');
    // Thuộc tính gom vào messagesProps, dùng chung cho menu Tin nhắn và cửa sổ chat dưới đáy
    const block = app.slice(app.indexOf('const messagesProps'), app.indexOf('} : null;', app.indexOf('const messagesProps')));
    expect(block).toMatch(/onUpdateTask: handleUpdateTask/);
    expect(app.match(/<MessagesZalo [^\n]*\{\.\.\.messagesProps!\}/g)).toHaveLength(2);
  });
});

describe('Trao đổi gửi đến tôi (tab Việc của tôi)', () => {
  const thread = { id: 'conv_work_task_T9', type: 'group', name: '💬 Đổ sàn tầng 2', participantIds: ['me', 'ny'], createdAt: iso(2), lastMessageAt: iso(0), unreadCount: 1, lastMessage: { content: 'Em gửi anh ảnh', senderId: 'ny', senderName: 'Gia Ny', createdAt: iso(0) } };
  it('luồng của mục KHÔNG nằm trong việc của tôi vẫn hiện, có chấm đỏ, mở ra thấy người nhận và gửi trả lời vào đúng luồng', async () => {
    store.convs.push(thread); store.msgs[thread.id] = [msg('w1', thread.id, { content: 'Em gửi anh ảnh' })];
    mount();
    expect(screen.getByTestId('zalo-work-dot')).toBeTruthy();
    fireEvent.click(screen.getByTestId('zalo-mode-work'));
    const section = screen.getByTestId('work-section-talk');
    expect(section.textContent).toContain('Đổ sàn tầng 2');
    fireEvent.click(within(section).getByTestId('work-row'));
    expect(screen.getByTestId('work-receivers').textContent).toContain('Người nhận tin: Lê Nguyễn Gia Ny');
    await waitFor(() => expect(fn.ensureWorkThread).toHaveBeenCalledWith(expect.objectContaining({ key: 'task_T9' })));
  });
  it('mở từ thông báo (mã hội thoại của luồng) → vào thẳng tab Việc của tôi', async () => {
    store.convs.push(thread);
    mount({ initialConversationId: thread.id });
    expect((await screen.findByTestId('work-title')).textContent).toBe('Đổ sàn tầng 2');
  });
});
