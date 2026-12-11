import { describe, it, expect } from 'vitest';
import { completionFromHistory, planColumnSync } from '../columnSync';

const cols = [
  { id: 'lam', name: 'Thi công' },
  { id: 'xong', name: 'HOÀN THÀNH', automation: { type: 'none', statusSet: 'completed', setCompletedDate: true } },
] as any;
const log = (ms: number, col: string) => ({ id: `log_${ms}`, name: `Di chuyển sang cột : ${col}` });
const card = (over: any) => ({ id: 'p', status: 'processing', progress: 50, styleBold: true, ...over });

describe('đồng bộ cột theo cấu hình mới', () => {
  it('lấy lần kéo gần nhất vào cột hoàn thành, bỏ qua cột khác', () => {
    const p = { documents: [log(1000, 'HOÀN THÀNH'), log(5000, 'HOÀN THÀNH'), log(9000, 'Thi công')] } as any;
    expect(completionFromHistory(p, cols)).toBe(new Date(5000).toISOString());
  });
  it('đổi trạng thái, tiến độ, ghi ngày; không đụng trưởng dự án hay công việc', () => {
    const plan = planColumnSync([card({ documents: [log(5000, 'HOÀN THÀNH')] })], cols, 'xong');
    expect(plan.changes[0].updates).toEqual({ status: 'completed', progress: 100, completedAt: new Date(5000).toISOString(), kanbanColumnId: 'xong' });
    expect(plan).toMatchObject({ status: 1, completed: 1, style: 0, noHistory: 0 });
  });
  it('không có nhật ký thì để trống ngày; đã đúng rồi thì không ghi gì', () => {
    expect(planColumnSync([card({})], cols, 'xong').noHistory).toBe(1);
    const ok = card({ status: 'completed', progress: 100, completedAt: '2026-12-01T00:00:00Z' });
    expect(planColumnSync([ok], cols, 'xong').changes).toEqual([]);
  });
});
