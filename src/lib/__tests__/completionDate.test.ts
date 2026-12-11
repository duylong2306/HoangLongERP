import { describe, it, expect } from 'vitest';
import { completionUpdate, formatDateTime } from '../kanbanLogic';
import { toTimelineItem } from '../projectTimeline';

const cols = [
  { id: 'lam', name: 'Thi công' },
  { id: 'xong', name: 'Nghiệm thu', automation: { type: 'none', setCompletedDate: true } },
  { id: 'bh', name: 'Bảo hành' },
] as any;
const now = new Date(2026, 11, 11, 14, 5);
const had = { completedAt: '2026-12-01T00:00:00.000Z' };

describe('ngày hoàn thành dự án', () => {
  it('kéo vào cột có bật thì ghi ngày giờ lúc kéo', () => {
    expect(completionUpdate({}, cols, 'lam', 'xong', now)).toEqual({ completedAt: now.toISOString() });
    expect(formatDateTime(now.toISOString())).toBe('11/12/2026 14:05');
  });
  it('kéo lùi thì xóa; đi tiếp sang cột sau hoặc không đổi cột thì giữ', () => {
    expect(completionUpdate(had, cols, 'xong', 'lam', now)).toEqual({ completedAt: null });
    expect(completionUpdate(had, cols, 'xong', 'bh', now)).toEqual({});
    expect(completionUpdate(had, cols, 'xong', 'xong', now)).toEqual({});
  });
  it('không cột nào bật thì không đụng gì', () => {
    const plain = cols.map((c: any) => ({ id: c.id, name: c.name }));
    expect(completionUpdate(had, plain, 'bh', 'lam', now)).toEqual({});
  });
  it('lịch tiến độ kết thúc thanh tại ngày hoàn thành và tính số ngày trễ', () => {
    const item = toTimelineItem({ id: '1', kanbanColumnId: 'xong', startDate: '2026-12-01', endDate: '2026-12-05', status: 'processing', completedAt: now.toISOString() } as any, [], cols, now);
    expect(item.state).toBe('done');
    expect(item.end).toEqual(new Date(2026, 11, 11));
    expect(item.lateBy).toBe(6);
  });
});
