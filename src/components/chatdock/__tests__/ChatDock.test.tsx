import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ChatDock from '../ChatDock';
import { saveConversations } from '../../../lib/chatStore';

// Khung chat dưới đáy: nút ở thanh trên → danh sách → cửa sổ; thu nhỏ thành bong bóng; ẩn ở menu Tin nhắn.
// Tắt kết nối máy chủ: chỉ dùng bộ nhớ đệm của chatStore.
vi.mock('../../../lib/supabase', async (orig) => ({ ...(await orig<any>()), getSupabase: () => null, companyScopedKey: (k: string) => k }));

const me: any = { id: 'e0', name: 'Tôi', role: 'member' };
const emps: any[] = [me, { id: 'e1', name: 'Nguyễn Văn Ba' }, { id: 'e2', name: 'Trần Thị Lan' }];
const conv = (id: string, other: string, name: string, over: any = {}) => ({ id, type: 'personal', name, avatar: '', color: '', participantIds: ['e0', other], createdBy: 'e0', createdAt: '2026-01-01T00:00:00Z', unreadCount: 0, lastMessageAt: '2026-12-17T08:00:00Z', lastMessage: { content: 'Chào bạn', senderId: other, senderName: name, createdAt: '2026-12-17T08:00:00Z' }, ...over });

beforeEach(() => {
  localStorage.clear();
  saveConversations([conv('c1', 'e1', 'Nguyễn Văn Ba', { unreadCount: 2 }), conv('c2', 'e2', 'Trần Thị Lan')] as any);
});

// Nội dung cửa sổ là khung chat của menu Tin nhắn (kiểm riêng ở MessagesZalo.test) — ở đây chỉ cần một khung giả nhận mã hội thoại và các nút
const renderChat = (id: string, actions: React.ReactNode) => <div data-testid="khung-chat">{id}{actions}</div>;
const mount = (props: any = {}) => render(<ChatDock currentUser={me} employees={emps} activeTab="dashboard" badge={2} onOpenMessages={() => {}} renderChat={renderChat} {...props} />);

describe('ChatDock', () => {
  it('nút chat hiện biểu tượng LoLo và số tin chưa đọc', () => {
    mount();
    expect(screen.getByTestId('lolo-chat-icon')).toBeTruthy();
    expect(screen.getByTestId('chat-dock-badge').textContent).toBe('2');
  });
  it('bấm nút → danh sách đoạn chat; chọn một người → mở cửa sổ đúng hội thoại, báo App đang có cửa sổ', async () => {
    const active = vi.fn();
    mount({ onActive: active });
    fireEvent.click(screen.getByTestId('chat-dock-button'));
    const items = screen.getAllByTestId('chat-dock-item');
    expect(items).toHaveLength(2);
    fireEvent.click(items[0]);
    const win = await screen.findByTestId('chat-dock-window');
    expect(within(win).getByTestId('khung-chat').textContent).toContain('c1');
    expect(active).toHaveBeenCalled();
    expect(screen.queryByTestId('chat-dock-menu')).toBeNull();   // chọn xong thì hộp thả đóng
  });
  it('tìm trong danh sách theo tên', () => {
    mount();
    fireEvent.click(screen.getByTestId('chat-dock-button'));
    fireEvent.change(screen.getByLabelText('Tìm đoạn chat'), { target: { value: 'lan' } });
    expect(screen.getAllByTestId('chat-dock-item')).toHaveLength(1);
  });
  it('thu nhỏ → thành bong bóng; bấm bong bóng → bung lại; đóng → mất hẳn', async () => {
    mount();
    fireEvent.click(screen.getByTestId('chat-dock-button'));
    fireEvent.click(screen.getAllByTestId('chat-dock-item')[0]);
    fireEvent.click(await screen.findByLabelText('Thu nhỏ'));
    expect(screen.queryByTestId('chat-dock-window')).toBeNull();
    fireEvent.click(screen.getByTestId('chat-dock-bubble'));
    expect(await screen.findByTestId('chat-dock-window')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Đóng'));
    expect(screen.queryByTestId('chat-dock-window')).toBeNull();
    expect(screen.queryByTestId('chat-dock-bubble')).toBeNull();
  });
  it('ở menu Tin nhắn thì không hiện cửa sổ nổi; "Mở trong Tin nhắn" gọi lại App với mã hội thoại', async () => {
    const open = vi.fn();
    const { rerender } = mount({ onOpenMessages: open });
    fireEvent.click(screen.getByTestId('chat-dock-button'));
    fireEvent.click(screen.getAllByTestId('chat-dock-item')[0]);
    fireEvent.click(await screen.findByLabelText('Mở trong Tin nhắn'));
    expect(open).toHaveBeenCalledWith('c1');
    fireEvent.click(screen.getByTestId('chat-dock-button'));
    fireEvent.click(screen.getAllByTestId('chat-dock-item')[0]);
    rerender(<ChatDock currentUser={me} employees={emps} activeTab="messages" badge={0} onOpenMessages={open} renderChat={renderChat} />);
    expect(screen.queryByTestId('chat-dock-window')).toBeNull();
  });
});
