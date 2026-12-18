/**
 * Lỗi đã gặp (điện thoại, bấm vào đoạn chat ở nút tin nhắn): "cannot add postgres_changes callbacks … after subscribe()".
 * Giả lập đúng cách supabase-js làm: channel() trả lại kênh CŨ nếu trùng tên; on() sau subscribe() thì ném lỗi.
 */
import { describe, it, expect, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const channels = new Map<string, any>();
  return {
    channels,
    client: {
      channel(topic: string) {
        if (!channels.has(topic)) {
          const c: any = { topic, joined: false, on() { if (c.joined) throw new Error('cannot add `postgres_changes` callbacks after `subscribe()`'); return c; }, subscribe() { c.joined = true; return c; } };
          channels.set(topic, c);
        }
        return channels.get(topic);
      },
      removeChannel() { /* gỡ kênh là việc bất đồng bộ: kênh cũ vẫn còn trong danh sách một lúc */ },
    },
  };
});
vi.mock('../supabase', async (orig) => ({ ...(await orig<any>()), getSupabase: () => fake.client, getCurrentCompanyId: () => null }));

import { subscribeMessages, subscribeConversations } from '../chatStore';

describe('đăng ký realtime của tin nhắn', () => {
  it('cùng một hội thoại mở ở 2 nơi, hoặc đóng rồi mở lại ngay, không ném lỗi', () => {
    const a = subscribeMessages('conv_x', () => {});
    expect(() => subscribeMessages('conv_x', () => {})).not.toThrow();
    a();
    expect(() => subscribeMessages('conv_x', () => {})).not.toThrow();
  });
  it('kênh danh sách hội thoại: hủy hết rồi đăng ký lại ngay cũng không lỗi', () => {
    subscribeConversations('u1', () => {})();
    expect(() => subscribeConversations('u1', () => {})).not.toThrow();
  });
});
