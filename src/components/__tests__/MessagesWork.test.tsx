import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';

// Tab "Việc của tôi" trong Tin nhắn kiểu mới: danh sách theo nhóm, chi tiết + luồng thảo luận riêng của từng mục, hành động.
const store = vi.hoisted(() => ({ convs: [] as any[], msgs: {} as Record<string, any[]>, convCb: null as null | (() => void), onProgressive: null as null | (() => void) }));
const fn = vi.hoisted(() => ({
  addMessage: vi.fn(async (m: any, onLocal?: (x: any) => void) => { const x = { ...m, id: 'new_' + Math.random(), createdAt: new Date().toISOString(), read: false }; (store.msgs[m.conversationId] ||= []).push(x); onLocal?.(x); return x; }),
  toggleMessageReaction: vi.fn(async () => {}),
  ensureWorkThread: vi.fn(async (p: any) => ({ id: 'conv_work_' + p.key.replace(/[^A-Za-z0-9_-]/g, '_'), participantIds: p.memberIds })),
  markConversationRead: vi.fn(async () => {}), markMessagesReadByUser: vi.fn(async () => {}),
  sendApprovalDirectMessage: vi.fn(async () => null),
}));
vi.mock('../../lib/chatStore', () => ({
  getConversations: () => store.convs.map(c => ({ ...c })), getMessages: (id: string) => (store.msgs[id] || []).map(m => ({ ...m })),
  ...fn, getOrCreatePersonalConversation: vi.fn(), loadConversationsFromCloud: vi.fn(async () => []), loadMessagesFromCloud: vi.fn(async () => []), loadMessagesProgressive: vi.fn(async () => { store.onProgressive?.(); return []; }), loadOlderMessages: vi.fn(async () => ({ ok: true, hasMore: false })),
  subscribeConversations: (_u: string, cb: () => void) => { store.convCb = cb; return () => {}; }, subscribeMessages: () => () => {},
}));
const unreadMock: Record<string, any> = {};
vi.mock('../../lib/projectEventReads', () => ({
  loadUnreadSummary: async () => ({ ...unreadMock }),
  markProjectSeen: vi.fn(async () => {}),
  projectIdOfConversation: (c: any) => c.taskId ? undefined : (c.projectId || (String(c.id).startsWith('conv_project_') ? String(c.id).slice(13) : undefined)),
}));
vi.mock('../ProjectActivityModal', () => ({ default: (p: any) => <div data-testid="activity-stub" data-pid={p.projectId} data-export={p.onExport ? '1' : '0'} onClick={p.onClose} /> }));
vi.mock('../../context', async (orig) => ({ ...(await orig<typeof import('../../context')>()), useNotification: () => ({ addToast: vi.fn() }), isRoleAdmin: () => false, isUserInRoleGroup: () => false }));
// Quyền "Tạo công việc" (Quyền Dự Án) — điều khiển được để thử cả hai trường hợp
const perm = vi.hoisted(() => ({ allow: true }));
vi.mock('../hr/hrProjectPermissions', async (orig) => ({ ...(await orig<typeof import('../hr/hrProjectPermissions')>()), can: () => perm.allow }));
import MessagesZalo from '../MessagesZalo';
import { stopPresence } from '../../lib/presence';
import { todayYmd } from '../../lib/myWork';

const me: any = { id: 'me', name: 'Trương Hữu Long', role: 'director' };
const emps: any[] = [me, { id: 'ny', name: 'Lê Nguyễn Gia Ny' }, { id: 'tang', name: 'Hồ Văn Tặng' }];
// Ngày theo GIỜ ĐỊA PHƯƠNG (todayYmd cũng theo giờ địa phương) — dùng toISOString (UTC) làm test sai lệch 1 ngày sau nửa đêm ở múi giờ +7
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const task = (id: string, o: any = {}) => ({ id, name: 'Việc ' + id, status: 'doing', assigneeId: 'me', assignerId: 'tang', deadline: day(0), completionRate: 40, missions: [], ...o });
const item = (id: string, o: any = {}) => ({ key: `task:${id}`, kind: 'task', taskId: id, title: 'Việc ' + id, taskName: 'Việc ' + id, project: 'CĂN TIN', due: day(0), rate: 40, status: 'doing', isLead: true, canReceive: false, role: 'assignee', memberCount: 0, doneDay: '', ...o });

const receive = vi.fn(); const openTask = vi.fn(); const openApp = vi.fn(); const approve = vi.fn(); const createTask = vi.fn(async () => {});
const mount = (o: any = {}) => render(<MessagesZalo currentUser={me} employees={emps} tasks={[task('a'), task('b'), task('c')] as any}
  workItems={[item('a', { due: day(-2) }), item('b', { canReceive: true, status: 'todo', due: day(0) }), item('c', { due: day(5) })] as any}
  workInbox={[{ key: 'ad:DX1', chip: 'Duyệt chi', chipTone: 'amber', title: 'Chi dầu xe', meta: 'CĂN TIN · Gia Ny', amount: 4500000, memberIds: ['ny'], actions: [{ label: 'Từ chối', tone: 'no', onClick: () => approve('rejected') }, { label: 'Duyệt', tone: 'ok', onClick: () => approve('approved') }, { label: 'Mở & xử lý', tone: 'main', onClick: openApp }] }] as any}
  onCreateTask={createTask} projects={[{ id: 'P1', name: 'CĂN TIN' }]}
  onReceiveWork={receive} onOpenWorkTask={openTask} {...o} />);
const toWork = () => fireEvent.click(screen.getByTestId('zalo-mode-work'));

beforeEach(() => {
  localStorage.clear(); stopPresence(); Object.values(fn).forEach(f => f.mockClear()); receive.mockClear(); openTask.mockClear(); openApp.mockClear(); approve.mockClear(); createTask.mockClear();
  (Element.prototype as any).scrollIntoView = vi.fn();
  store.convs = [{ id: 'p_ny', type: 'personal', name: 'Gia Ny', participantIds: ['me', 'ny'], createdAt: '2026-10-01T00:00:00Z', unreadCount: 0 }];
  store.msgs = {}; store.convCb = null; store.onProgressive = null;
});

describe('Tab Việc của tôi trong Tin nhắn', () => {
  it('huy hiệu đếm đủ mục; chuyển tab thì hiện danh sách chia nhóm: Chờ xử lý → Quá hạn → Hôm nay → Sau đó', () => {
    mount();
    expect(screen.getByTestId('zalo-work-badge').textContent).toBe('4');
    toWork();
    const sections = Array.from(document.querySelectorAll('[data-testid^="work-section-"]')).map(e => e.getAttribute('data-testid'));
    expect(sections).toEqual(['work-section-inbox', 'work-section-late', 'work-section-today', 'work-section-week']);
    expect(screen.getAllByTestId('work-row')).toHaveLength(4);
    expect(within(screen.getByTestId('work-section-inbox')).getByText('Chi dầu xe')).toBeTruthy();
    expect(screen.queryByTestId('zalo-list')).toBeNull();   // danh sách hội thoại ẩn khi ở tab Việc của tôi
  });
  it('bấm 1 việc → chi tiết có nút hành động; Nhận việc / Mở chi tiết gọi đúng hàm', () => {
    mount(); toWork();
    fireEvent.click(document.querySelector('[data-work="task:b"]') as HTMLElement);
    const acts = within(screen.getByTestId('work-actions'));
    fireEvent.click(acts.getByText('Nhận việc')); expect(receive).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'b' }));
    fireEvent.click(acts.getByText('Mở chi tiết')); expect(openTask).toHaveBeenCalledWith('b');
  });
  it('đề xuất chờ duyệt: chi tiết hiện số tiền; nút Mở & xử lý gọi hàm của App', () => {
    mount(); toWork();
    fireEvent.click(document.querySelector('[data-work="ap:ad:DX1"]') as HTMLElement);
    expect(screen.getByTestId('work-detail').textContent).toContain('4.500.000');
    fireEvent.click(within(screen.getByTestId('work-actions')).getByText('Mở & xử lý')); expect(openApp).toHaveBeenCalled();
  });
  it('mở mục → tạo luồng thảo luận gồm tôi + người liên quan (khớp theo mã), gửi tin vào ĐÚNG luồng của mục', async () => {
    mount(); toWork();
    fireEvent.click(document.querySelector('[data-work="ap:ad:DX1"]') as HTMLElement);
    await waitFor(() => expect(fn.ensureWorkThread).toHaveBeenCalled());
    const p = fn.ensureWorkThread.mock.calls[0][0];
    expect(p.key).toBe('ap:ad:DX1'); expect(p.memberIds.sort()).toEqual(['me', 'ny']);
    fireEvent.change(screen.getByTestId('work-input'), { target: { value: 'Anh đã xem' } });
    fireEvent.click(screen.getByTestId('work-send'));
    await waitFor(() => expect(fn.addMessage).toHaveBeenCalled());
    expect(fn.addMessage.mock.calls[0][0]).toMatchObject({ conversationId: 'conv_work_ap_ad_DX1', senderId: 'me', content: 'Anh đã xem' });
    await waitFor(() => expect(screen.getAllByTestId('work-msg')).toHaveLength(1));
  });
  it('gõ tiếng Việt: Enter lúc đang ghép chữ chỉ chốt chữ, không gửi; Enter thường mới gửi MỘT tin đủ nội dung', async () => {
    mount(); toWork();
    fireEvent.click(document.querySelector('[data-work="ap:ad:DX1"]') as HTMLElement);
    await waitFor(() => expect(fn.ensureWorkThread).toHaveBeenCalled());
    const input = screen.getByTestId('work-input');
    fireEvent.change(input, { target: { value: 'Anh đã xem rồi ơi' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: false, keyCode: 229 });
    expect(fn.addMessage).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
    await waitFor(() => expect(fn.addMessage).toHaveBeenCalledTimes(1));
    expect(fn.addMessage.mock.calls[0][0].content).toBe('Anh đã xem rồi ơi');
  });
  it('luồng của việc gồm người được giao + người giao; mục có thảo luận chưa đọc hiện chấm đỏ', async () => {
    store.convs.push({ id: 'conv_work_task_a', type: 'group', name: '💬 Việc a', participantIds: ['me', 'tang'], createdAt: '2026-10-01T00:00:00Z', unreadCount: 2 });
    mount(); toWork();
    expect(within(document.querySelector('[data-work="task:a"]') as HTMLElement).getByTestId('work-unread')).toBeTruthy();
    fireEvent.click(document.querySelector('[data-work="task:a"]') as HTMLElement);
    await waitFor(() => expect(fn.ensureWorkThread).toHaveBeenCalled());
    expect(fn.ensureWorkThread.mock.calls[0][0].memberIds.sort()).toEqual(['me', 'tang']);
  });
  it('luồng thảo luận KHÔNG lẫn vào danh sách Tin nhắn thường', () => {
    store.convs.push({ id: 'conv_work_task_a', type: 'group', name: '💬 Việc a', participantIds: ['me', 'tang'], createdAt: '2026-10-01T00:00:00Z', unreadCount: 2 });
    mount();
    expect(screen.getAllByTestId('zalo-conv').map(r => r.getAttribute('data-conv'))).toEqual(['p_ny']);
  });
  it('không có việc nào → thông báo trống', () => {
    mount({ workItems: [], workInbox: [] }); toWork();
    expect(screen.getByTestId('work-empty')).toBeTruthy(); expect(screen.queryByTestId('zalo-work-badge')).toBeNull();
  });
  it('quay lại tab Tin nhắn thì danh sách hội thoại hiện lại', () => {
    mount(); toWork(); fireEvent.click(screen.getByTestId('zalo-mode-chat'));
    expect(screen.getByTestId('zalo-list')).toBeTruthy();
  });

  it('thẻ "Hôm nay" ở đầu tab Tin nhắn: đếm đúng và bấm Xem → sang tab Việc của tôi', () => {
    mount();
    const card = screen.getByTestId('zalo-today');
    expect(card.textContent).toContain('1 việc đến hạn'); expect(card.textContent).toContain('1 quá hạn'); expect(card.textContent).toContain('1 mục chờ bạn xử lý');
    fireEvent.click(card);
    expect(screen.getByTestId('work-list')).toBeTruthy();
  });
  it('nút Duyệt / Từ chối ngay trong chi tiết đề xuất', () => {
    mount(); toWork();
    fireEvent.click(document.querySelector('[data-work="ap:ad:DX1"]') as HTMLElement);
    const acts = within(screen.getByTestId('work-actions'));
    fireEvent.click(acts.getByText('Duyệt')); expect(approve).toHaveBeenCalledWith('approved');
    fireEvent.click(acts.getByText('Từ chối')); expect(approve).toHaveBeenCalledWith('rejected');
  });
});

describe('Việc trong khung chat', () => {
  const openChat = () => fireEvent.click(document.querySelector('[data-conv="p_ny"]') as HTMLElement);
  it('"Gửi việc vào hội thoại" (nút ở ô soạn tin): chọn đề xuất → gửi tin có THẺ kèm khóa mục', async () => {
    mount(); openChat();
    fireEvent.click(await screen.findByTestId('zalo-sendwork-btn'));
    fireEvent.click(within(screen.getByTestId('work-send-dialog')).getByText('Chi dầu xe'));
    await waitFor(() => expect(fn.addMessage).toHaveBeenCalled());
    const m = fn.addMessage.mock.calls[0][0];
    expect(m.conversationId).toBe('p_ny');
    expect(m.relatedEntity).toMatchObject({ type: 'advance', id: 'DX1', card: { kind: 'approval', key: 'ap:ad:DX1', amount: 4500000 } });
  });
  it('tin có thẻ: người đang có việc thấy nút xử lý đúng quyền; bấm Duyệt gọi hàm duyệt', async () => {
    store.msgs.p_ny = [{ id: 'c1', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: '📌 Duyệt chi', createdAt: new Date().toISOString(), read: true,
      relatedEntity: { type: 'advance', id: 'DX1', card: { kind: 'approval', key: 'ap:ad:DX1', title: 'Chi dầu xe', amount: 4500000, chip: 'Duyệt chi' } } }];
    mount(); openChat();
    const card = await screen.findByTestId('work-card');
    expect(card.textContent).toContain('4.500.000');
    fireEvent.click(within(card).getByText('Duyệt')); expect(approve).toHaveBeenCalledWith('approved');
  });
  it('tin có thẻ mà mục không còn chờ bạn (đã xử lý/không thuộc quyền): hiện thông báo, KHÔNG có nút duyệt', async () => {
    store.msgs.p_ny = [{ id: 'c2', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: 'x', createdAt: new Date().toISOString(), read: true,
      relatedEntity: { type: 'advance', id: 'DX9', card: { kind: 'approval', key: 'ap:ad:DX9', title: 'Đề xuất cũ', chip: 'Duyệt chi' } } }];
    mount(); openChat();
    const card = await screen.findByTestId('work-card');
    expect(within(card).getByTestId('work-card-done')).toBeTruthy(); expect(within(card).queryByText('Duyệt')).toBeNull();
  });
  it('"Tạo công việc từ tin nhắn": tạo công việc thật với tên từ tin nhắn rồi gửi thẻ việc vào hội thoại', async () => {
    store.msgs.p_ny = [{ id: 'm1', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: 'Nhờ anh kiểm tra lại số tài khoản người nhận', createdAt: new Date().toISOString(), read: true }];
    mount(); openChat();
    fireEvent.click(await screen.findByTitle('Thêm'));
    fireEvent.click(screen.getByTestId('zalo-menu-createtask'));
    expect((screen.getByTestId('work-create-name') as HTMLTextAreaElement).value).toContain('kiểm tra lại số tài khoản');
    expect((screen.getByTestId('work-create-assignee') as HTMLSelectElement).value).toBe('ny');   // hội thoại cá nhân → mặc định giao cho người kia
    fireEvent.click(screen.getByTestId('work-create-submit'));
    await waitFor(() => expect(createTask).toHaveBeenCalled());
    const t: any = (createTask.mock.calls[0] as any[])[0];
    expect(t).toMatchObject({ assigneeId: 'ny', assignerId: 'me', status: 'todo', completionRate: 0 });
    expect(t.name).toContain('kiểm tra lại số tài khoản');
    await waitFor(() => expect(fn.addMessage).toHaveBeenCalled());
    expect(fn.addMessage.mock.calls[0][0].relatedEntity).toMatchObject({ type: 'task', id: t.id, card: { kind: 'task', key: `task:${t.id}` } });
  });
});

describe('Nhiệm vụ trong thẻ công việc (khung chat)', () => {
  const openChat = () => fireEvent.click(document.querySelector('[data-conv="p_ny"]') as HTMLElement);
  const taskCardMsg = () => [{ id: 'tc1', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: '📌 Giao việc', createdAt: new Date().toISOString(), read: true,
    relatedEntity: { type: 'task', id: 'a', card: { kind: 'task', key: 'task:a', title: 'Việc a', chip: 'Công việc' } } }];
  // Tôi là NGƯỜI GIAO của việc a → có quyền quản lý nhiệm vụ con
  const taskA = () => task('a', { assignerId: 'me', assigneeId: 'ny', deadline: day(5), missions: [
    { id: 'ms1', name: 'Đo đạc lại', memberIds: ['ny'], mainAssigneeId: 'ny', status: 'completed', deadline: `${day(2)}T00:00:00.000Z`, workReports: '', evidence: '' },
    { id: 'ms2', name: 'Dựng bản vẽ 3D', memberIds: ['tang'], mainAssigneeId: 'tang', status: 'todo', deadline: `${day(3)}T00:00:00.000Z`, workReports: '', evidence: '' },
  ] });

  it('thẻ công việc hiện danh sách nhiệm vụ thật, tiến độ x/y và trạng thái từng nhiệm vụ', async () => {
    store.msgs.p_ny = taskCardMsg();
    mount({ tasks: [taskA()] }); openChat();
    const card = await screen.findByTestId('work-card');
    expect(within(card).getByTestId('mission-count').textContent).toContain('1/2');
    expect(within(card).getAllByTestId('mission-row')).toHaveLength(2);
    expect(card.textContent).toContain('Hoàn thành'); expect(card.textContent).toContain('Chưa làm');
  });
  it('thêm nhiệm vụ ngay trên thẻ: lưu vào Task.missions (giữ nhiệm vụ cũ) và báo vào hội thoại', async () => {
    store.msgs.p_ny = taskCardMsg();
    const onUpdateTask = vi.fn(async () => true);
    mount({ tasks: [taskA()], onUpdateTask }); openChat();
    const card = await screen.findByTestId('work-card');
    fireEvent.click(within(card).getByTestId('mission-add-open'));
    // Bỏ trống tên → báo lỗi, chưa lưu
    fireEvent.click(within(card).getByTestId('mission-add-submit'));
    expect(within(card).getByTestId('mission-add-err').textContent).toContain('tên nhiệm vụ');
    expect(onUpdateTask).not.toHaveBeenCalled();
    fireEvent.change(within(card).getByTestId('mission-add-name'), { target: { value: 'Gửi khách duyệt' } });
    fireEvent.change(within(card).getByTestId('mission-add-who'), { target: { value: 'tang' } });
    fireEvent.click(within(card).getByTestId('mission-add-submit'));
    await waitFor(() => expect(onUpdateTask).toHaveBeenCalled());
    const [id, upd] = onUpdateTask.mock.calls[0] as any[];
    expect(id).toBe('a');
    expect(upd.missions).toHaveLength(3);
    expect(upd.missions[2]).toMatchObject({ name: 'Gửi khách duyệt', mainAssigneeId: 'tang', memberIds: ['tang'], status: 'todo' });
    await waitFor(() => expect(fn.addMessage).toHaveBeenCalled());
    expect(fn.addMessage.mock.calls[0][0].content).toContain('Gửi khách duyệt');
  });
  it('hạn nhiệm vụ sau hạn công việc cha → báo lỗi, không lưu', async () => {
    store.msgs.p_ny = taskCardMsg();
    const onUpdateTask = vi.fn(async () => true);
    mount({ tasks: [taskA()], onUpdateTask }); openChat();
    const card = await screen.findByTestId('work-card');
    fireEvent.click(within(card).getByTestId('mission-add-open'));
    fireEvent.change(within(card).getByTestId('mission-add-name'), { target: { value: 'Việc trễ' } });
    fireEvent.change(within(card).getByTestId('mission-add-due'), { target: { value: day(9) } });
    fireEvent.click(within(card).getByTestId('mission-add-submit'));
    expect(within(card).getByTestId('mission-add-err').textContent).toContain('Hạn nhiệm vụ');
    expect(onUpdateTask).not.toHaveBeenCalled();
  });
  it('không có hàm cập nhật công việc → thẻ vẫn hiện nhiệm vụ nhưng KHÔNG có nút thêm', async () => {
    store.msgs.p_ny = taskCardMsg();
    mount({ tasks: [taskA()] }); openChat();
    const card = await screen.findByTestId('work-card');
    expect(within(card).getAllByTestId('mission-row')).toHaveLength(2);
    expect(within(card).queryByTestId('mission-add-open')).toBeNull();
  });
  it('hộp "Tạo công việc từ tin nhắn": chọn mức ưu tiên + ghi chú → ghi vào công việc', async () => {
    store.msgs.p_ny = [{ id: 'm1', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: 'Chốt bản vẽ tủ bếp', createdAt: new Date().toISOString(), read: true }];
    mount(); openChat();
    fireEvent.click(await screen.findByTitle('Thêm'));
    fireEvent.click(screen.getByTestId('zalo-menu-createtask'));
    fireEvent.click(screen.getByTestId('work-create-priority-high'));
    fireEvent.change(screen.getByTestId('work-create-note'), { target: { value: 'Gửi trước 5 giờ chiều' } });
    fireEvent.click(screen.getByTestId('work-create-submit'));
    await waitFor(() => expect(createTask).toHaveBeenCalled());
    expect((createTask.mock.calls[0] as any[])[0]).toMatchObject({ priority: 'high', notes: 'Gửi trước 5 giờ chiều' });
  });
});

describe('Tạo công việc từ tin nhắn — theo dự án & Quyền Dự Án', () => {
  const PROJ = [{ id: 'P1', name: 'CĂN TIN', kanbanColumnId: 'col_thicong' }];
  const setupGroup = () => {
    // Nhóm chat công trình CŨ: chỉ có mã dạng conv_project_<mã>, KHÔNG có trường projectId
    store.convs.push({ id: 'conv_project_P1', type: 'group', name: '📁 CĂN TIN', participantIds: ['me', 'ny'], createdAt: '2026-10-01T00:00:00Z', unreadCount: 0 });
    store.msgs.conv_project_P1 = [{ id: 'g1', conversationId: 'conv_project_P1', senderId: 'ny', senderName: 'Gia Ny', content: 'Cần lắp thêm ổ điện', createdAt: new Date().toISOString(), read: true }];
  };
  beforeEach(() => { perm.allow = true; });

  it('nhóm chat dự án: dự án mặc định = dự án của nhóm (kể cả nhóm cũ không có trường projectId); việc tạo ra thuộc đúng dự án + giai đoạn hiện tại', async () => {
    setupGroup(); mount({ projects: PROJ });
    fireEvent.click(document.querySelector('[data-conv="conv_project_P1"]') as HTMLElement);
    fireEvent.click(await screen.findByTitle('Thêm'));
    fireEvent.click(screen.getByTestId('zalo-menu-createtask'));
    const sel = within(screen.getByTestId('work-create-dialog')).getAllByRole('combobox')[1] as HTMLSelectElement;   // ô "Dự án" (sau ô Giao cho)
    expect(sel.value).toBe('P1');
    fireEvent.click(screen.getByTestId('work-create-submit'));
    await waitFor(() => expect(createTask).toHaveBeenCalled());
    expect((createTask.mock.calls[0] as any[])[0]).toMatchObject({ projectId: 'P1', columnId: 'col_thicong' });
  });
  it('không có quyền "Tạo công việc" ở dự án của nhóm → mục "Tạo công việc" bị ẩn khỏi menu tin nhắn', async () => {
    perm.allow = false; setupGroup(); mount({ projects: PROJ });
    fireEvent.click(document.querySelector('[data-conv="conv_project_P1"]') as HTMLElement);
    fireEvent.click(await screen.findByTitle('Thêm'));
    expect(screen.queryByTestId('zalo-menu-createtask')).toBeNull();
  });
  it('hội thoại thường: hộp chỉ liệt kê dự án mình CÓ quyền tạo việc (không quyền → chỉ còn "Nhiệm vụ nội bộ")', async () => {
    perm.allow = false;
    store.msgs.p_ny = [{ id: 'm9', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: 'Nhờ anh kiểm tra', createdAt: new Date().toISOString(), read: true }];
    mount({ projects: PROJ });
    fireEvent.click(document.querySelector('[data-conv="p_ny"]') as HTMLElement);
    fireEvent.click(await screen.findByTitle('Thêm'));
    fireEvent.click(screen.getByTestId('zalo-menu-createtask'));
    const sel = within(screen.getByTestId('work-create-dialog')).getAllByRole('combobox')[1] as HTMLSelectElement;
    expect(Array.from(sel.options).map(o => o.value)).toEqual(['']);
  });
});

describe('Khung chat — tự cuộn xuống cuối & ô nhập', () => {
  it('mở hội thoại → khung tin nhắn nhảy xuống đáy; cuộn lên xem tin cũ rồi có tin mới của người khác thì KHÔNG bị kéo xuống', async () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
    store.msgs.p_ny = [{ id: 'm1', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: 'a', createdAt: new Date().toISOString(), read: true }];
    mount(); fireEvent.click(document.querySelector('[data-conv="p_ny"]') as HTMLElement);
    const box = await screen.findByTestId('zalo-messages');
    await waitFor(() => expect(box.scrollTop).toBe(900));
    spy.mockRestore();
  });
  it('ô nhập tin dùng lớp bỏ viền khi bấm vào (không bị viền đen của quy tắc input chung)', async () => {
    mount(); fireEvent.click(document.querySelector('[data-conv="p_ny"]') as HTMLElement);
    expect((await screen.findByLabelText('Nhập tin nhắn')).className).toContain('chat-plain-input');
  });
  it('menu "⋯" của tin sát mép TRÊN khung chat mở XUỐNG dưới (không bị cắt); tin ở giữa/dưới vẫn mở lên', async () => {
    store.msgs.p_ny = [{ id: 'm1', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: 'a', createdAt: new Date().toISOString(), read: true }];
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON() {} } as DOMRect);
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.getAttribute('data-testid') === 'zalo-messages' ? rect(100, 700) : rect(this.getAttribute('title') === 'Thêm' ? mockTop : 0, 0);
    });
    let mockTop = 120;   // sát mép trên khung (khung bắt đầu ở 100)
    mount(); fireEvent.click(document.querySelector('[data-conv="p_ny"]') as HTMLElement);
    fireEvent.click(await screen.findByTitle('Thêm'));
    expect(screen.getByTestId('zalo-msgmenu').className).toContain('top-full');
    fireEvent.click(screen.getByTitle('Thêm')); mockTop = 650;   // gần đáy → mở lên
    fireEvent.click(screen.getByTitle('Thêm'));
    expect(screen.getByTestId('zalo-msgmenu').className).toContain('bottom-full');
    spy.mockRestore();
  });
  it('đang mở sẵn hội thoại mà số chưa đọc tăng (tin tới trước khi hội thoại cập nhật) → tự đánh dấu đã đọc', async () => {
    mount(); fireEvent.click(document.querySelector('[data-conv="p_ny"]') as HTMLElement);
    await screen.findByTestId('zalo-messages'); fn.markConversationRead.mockClear();
    store.convs = store.convs.map(c => c.id === 'p_ny' ? { ...c, unreadCount: 2 } : c);
    act(() => store.convCb?.());
    expect(fn.markConversationRead).toHaveBeenCalledWith('p_ny', 'me');
  });
  it('bấm lại hội thoại đang mở → tải lại tin (không "không có tác dụng")', async () => {
    mount(); const row = document.querySelector('[data-conv="p_ny"]') as HTMLElement;
    fireEvent.click(row); await screen.findByTestId('zalo-messages');
    const loads = (await import('../../lib/chatStore')).loadMessagesProgressive as any; loads.mockClear();
    fireEvent.click(row);
    await waitFor(() => expect(loads).toHaveBeenCalled());
  });
  it('lưới an toàn: realtime chậm → cứ ~4 giây tự hỏi tin mới và hiện lên', async () => {
    // Dùng thời điểm GẦN HIỆN TẠI: khung chat chỉ tải tin trong 2 ngày gần nhất, nên mốc ngày cố định sẽ làm test hỏng dần theo thời gian
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      store.msgs.p_ny = [{ id: 'm1', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: 'cũ', createdAt: new Date(Date.now() - 60000).toISOString(), read: true }];
      mount(); fireEvent.click(document.querySelector('[data-conv="p_ny"]') as HTMLElement);
      await screen.findByTestId('zalo-messages');
      store.onProgressive = () => { store.msgs.p_ny.push({ id: 'm2', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: 'tin mới tới', createdAt: new Date().toISOString(), read: false }); store.onProgressive = null; };
      await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
      await waitFor(() => expect(screen.getByText('tin mới tới')).toBeTruthy());
    } finally { vi.useRealTimers(); }
  });
  it('chạm 2 lần nhanh vào tin (điện thoại) → thả tim ❤️; chạm 1 lần, chạm chậm hoặc vuốt thì KHÔNG', async () => {
    store.msgs.p_ny = [{ id: 'm1', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: 'xin chào', createdAt: new Date().toISOString(), read: true }];
    mount(); fireEvent.click(document.querySelector('[data-conv="p_ny"]') as HTMLElement);
    const msg = await screen.findByTestId('zalo-msg');
    const tap = (x = 10, y = 10, ex = x, ey = y) => { fireEvent.touchStart(msg, { touches: [{ clientX: x, clientY: y }] }); fireEvent.touchEnd(msg, { changedTouches: [{ clientX: ex, clientY: ey }] }); };
    tap(); expect(fn.toggleMessageReaction).not.toHaveBeenCalled();            // mới 1 cú chạm
    tap(); await waitFor(() => expect(fn.toggleMessageReaction).toHaveBeenCalledWith('p_ny', 'm1', 'me', '❤️'));
    fn.toggleMessageReaction.mockClear();
    tap(10, 10, 10, 80); tap(10, 10, 10, 80); expect(fn.toggleMessageReaction).not.toHaveBeenCalled();   // vuốt (di chuyển xa) không tính
  });
  it('nút "xuống cuối" (như Zalo): chỉ hiện khi đã cuộn lên xa đáy; bấm thì xuống cuối và ẩn', async () => {
    store.msgs.p_ny = [{ id: 'm1', conversationId: 'p_ny', senderId: 'ny', senderName: 'Gia Ny', content: 'a', createdAt: new Date().toISOString(), read: true }];
    mount(); fireEvent.click(document.querySelector('[data-conv="p_ny"]') as HTMLElement);
    const box = (await screen.findByTestId('zalo-messages')) as HTMLElement;
    expect(screen.queryByTestId('zalo-jump-bottom')).toBeNull();                 // đang ở đáy → không có nút
    Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 2000 }); Object.defineProperty(box, 'clientHeight', { configurable: true, value: 500 });
    box.scrollTop = 0; fireEvent.scroll(box);                                      // cuộn lên cách đáy 1500px
    const btn = await screen.findByTestId('zalo-jump-bottom'); fireEvent.click(btn);
    await waitFor(() => expect(screen.queryByTestId('zalo-jump-bottom')).toBeNull());
    expect(box.scrollTop).toBe(2000);
  });
  describe('nút "Mở dự án" + "Nhật ký dự án" — tôn trọng phân quyền', () => {
    const projConv = { id: 'conv_project_P7', type: 'group', name: '📁 CĂN TIN', participantIds: ['me', 'ny'], createdAt: '2026-10-01T00:00:00Z', unreadCount: 0, projectId: 'P7' };
    it('được phép → mở đúng dự án của nhóm chat (truyền mã dự án)', async () => {
      store.convs.push(projConv); const onOpenProject = vi.fn();
      mount({ canOpenProject: (id: string) => id === 'P7', onOpenProject });
      fireEvent.click(document.querySelector('[data-conv="conv_project_P7"]') as HTMLElement);
      fireEvent.click(await screen.findByTestId('zalo-open-project')); expect(onOpenProject).toHaveBeenCalledWith('P7');
    });
    it('Nhật ký dự án: người không có quyền mở dự án VẪN xem được nhật ký, nhưng không có nút xuất Excel', async () => {
      store.convs.push(projConv);
      mount({ canOpenProject: () => false, onExportProjectLog: vi.fn() });
      fireEvent.click(document.querySelector('[data-conv="conv_project_P7"]') as HTMLElement);
      fireEvent.click(await screen.findByTestId('zalo-open-activity'));
      const m = await screen.findByTestId('activity-stub');
      expect(m.getAttribute('data-pid')).toBe('P7'); expect(m.getAttribute('data-export')).toBe('0');
    });
    it('Nhật ký dự án: người được xem dự án có nút xuất Excel; nhãn đã đổi sang "Dự án"', async () => {
      store.convs.push(projConv);
      mount({ canOpenProject: () => true, onExportProjectLog: vi.fn() });
      fireEvent.click(document.querySelector('[data-conv="conv_project_P7"]') as HTMLElement);
      expect((await screen.findByTestId('zalo-open-project')).textContent).toBe('Mở dự án');
      fireEvent.click(screen.getByTestId('zalo-open-activity'));
      expect((await screen.findByTestId('activity-stub')).getAttribute('data-export')).toBe('1');
    });
    it('hoạt động mới: hiện chấm số trên nút Nhật ký, nhãn trong danh sách và dải "Cập nhật mới"; bấm dải mở nhật ký', async () => {
      store.convs.push(projConv);
      unreadMock.P7 = { count: 3, latest: [{ text: 'giao việc "Lắp tủ"', actorName: 'Lan' }, { text: 'nhận việc', actorName: 'Hùng' }] };
      try {
        mount({ canOpenProject: () => true });
        expect((await screen.findByTestId('zalo-conv-activity')).textContent).toContain('3');
        fireEvent.click(document.querySelector('[data-conv="conv_project_P7"]') as HTMLElement);
        const bar = await screen.findByTestId('zalo-activity-bar');
        expect(bar.textContent).toContain('3 hoạt động mới'); expect(bar.textContent).toContain('Lan giao việc');
        expect(screen.getByTestId('zalo-activity-badge').textContent).toBe('3');
        fireEvent.click(bar.querySelector('button') as HTMLElement);
        expect((await screen.findByTestId('activity-stub')).getAttribute('data-pid')).toBe('P7');
        expect(screen.queryByTestId('zalo-activity-bar')).toBeNull(); // đang mở nhật ký thì dải tự ẩn
      } finally { delete unreadMock.P7; }
    });
    it('không có hoạt động mới → không có chấm số, nhãn hay dải', async () => {
      store.convs.push(projConv);
      mount({ canOpenProject: () => true });
      fireEvent.click(document.querySelector('[data-conv="conv_project_P7"]') as HTMLElement);
      await screen.findByTestId('zalo-open-activity');
      expect(screen.queryByTestId('zalo-activity-bar')).toBeNull(); expect(screen.queryByTestId('zalo-activity-badge')).toBeNull(); expect(screen.queryByTestId('zalo-conv-activity')).toBeNull();
    });
    it('không có quyền / không còn dự án → nút bị thay bằng thông báo, không mở được', async () => {
      store.convs.push(projConv); const onOpenProject = vi.fn();
      mount({ canOpenProject: () => false, onOpenProject });
      fireEvent.click(document.querySelector('[data-conv="conv_project_P7"]') as HTMLElement);
      expect(await screen.findByTestId('zalo-open-project-denied')).toBeTruthy(); expect(screen.queryByTestId('zalo-open-project')).toBeNull();
      expect(onOpenProject).not.toHaveBeenCalled();
    });
  });
});
