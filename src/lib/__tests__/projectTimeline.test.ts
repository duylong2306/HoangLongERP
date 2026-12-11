import { describe, it, expect } from 'vitest';
import { toTimelineItem, timelineRange, toMissionBar, diffDays, foldText, inPeriod, narrowTasks, periodRange } from '../projectTimeline';

const NOW = new Date(2026, 11, 11);
const cols = [
  { id: 'a', name: 'Thi công' },
  { id: 'w', name: 'Chờ khách', automation: { noDeadline: true } },
  { id: 'z', name: 'Hoàn thành' },
] as any;
const item = (p: object) => toTimelineItem({ id: 'p', kanbanColumnId: 'a', startDate: '2026-11-01', ...p } as any, [], cols, NOW);

describe('lịch tiến độ', () => {
  it('phân loại theo số ngày còn lại', () => {
    expect(item({ endDate: '2026-12-05' }).state).toBe('late');
    expect(item({ endDate: '2026-12-18' }).state).toBe('soon');
    expect(item({ endDate: '2026-12-19' }).state).toBe('ok');
    expect(item({ endDate: '' }).state).toBe('none');
  });

  it('cột Hoàn thành là xong, cột không tính thời hạn thì không báo trễ', () => {
    expect(item({ endDate: '2026-12-05', kanbanColumnId: 'z' }).state).toBe('done');
    expect(item({ endDate: '2026-12-05', kanbanColumnId: 'w' }).state).toBe('none');
  });

  it('hiểu hạn ghi dạng "N ngày"', () => {
    expect(item({ endDate: '30 ngày' }).end).toEqual(new Date(2026, 11, 1));
  });

  it('thanh nhiệm vụ: từ ngày giao đến hạn, trễ khi quá hạn mà chưa xong', () => {
    const m = (p: object) => toMissionBar({ status: 'todo', createdAt: '2026-12-01', deadline: '2026-12-08T18:00', ...p } as any, NOW);
    expect(m({})).toMatchObject({ state: 'late', lateDays: 3, start: new Date(2026, 11, 1), end: new Date(2026, 11, 8) });
    expect(m({ status: 'completed' })).toMatchObject({ state: 'done', lateDays: 0 });
    expect(m({ status: 'doing', deadline: '2026-12-15' }).state).toBe('doing');
    expect(m({ createdAt: '2026-12-20' }).start).toEqual(new Date(2026, 11, 8));
    expect(m({ createdAt: undefined }).start).toEqual(new Date(2026, 11, 8));
    expect(m({ deadline: undefined })).toMatchObject({ state: 'todo', end: null, start: new Date(2026, 11, 1) });
  });

  it('khoảng lịch bao hết dự án nhưng không quá 2 năm mỗi phía', () => {
    const empty = timelineRange([], NOW);
    expect(diffDays(empty.from, NOW)).toBe(14);
    expect(empty.days).toBe(57);
    const wide = timelineRange([{ start: new Date(2000, 0, 1), end: new Date(2027, 1, 1) }], NOW);
    expect(diffDays(wide.from, NOW)).toBe(730);
  });
});

describe('bộ lọc lịch tiến độ', () => {
  const tasks = [
    { id: 't1', name: 'Móng', assigneeId: 'a', missions: [{ id: 'm1', name: 'Đào đất', mainAssigneeId: 'b', memberIds: [] }] },
    { id: 't2', name: 'Mái', assigneeId: 'c', missions: [] },
  ] as any[];

  it('tìm không dấu', () => expect(foldText('Đào Đất')).toBe('dao dat'));

  it('trúng ở nhiệm vụ thì chỉ giữ nhánh đó, không trúng thì ẩn dự án', () => {
    const kept = narrowTasks(tasks, false, () => false, m => m.mainAssigneeId === 'b');
    expect(kept?.map(t => t.id)).toEqual(['t1']);
    expect(narrowTasks(tasks, false, () => false, () => false)).toBeNull();
    expect(narrowTasks(tasks, true, () => false, () => false)).toBe(tasks);
  });

  it('khoảng thời gian: tuần bắt đầu Thứ Hai; dự án trễ vẫn tính vào kỳ này', () => {
    const now = new Date(2026, 11, 11); // Thứ Sáu
    expect(periodRange('week', now)).toEqual([new Date(2026, 11, 7), new Date(2026, 11, 13)]);
    const old = { start: new Date(2026, 8, 1), end: new Date(2026, 9, 1) };
    const month = periodRange('month', now);
    expect(inPeriod({ ...old, state: 'done' }, month, now)).toBe(false);
    expect(inPeriod({ ...old, state: 'late' }, month, now)).toBe(true);
    expect(inPeriod({ start: null, end: null, state: 'none' }, month, now)).toBe(false);
  });
});
