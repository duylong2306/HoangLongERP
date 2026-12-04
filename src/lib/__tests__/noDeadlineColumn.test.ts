import { describe, it, expect } from 'vitest';
import { isNoDeadlineProject } from '../projectDeadline';
import { buildProjectFinance } from '../executiveDashboard';
import { buildProjectHealth } from '../projectAlerts';

// Cột "Không tính thời hạn" (automation.noDeadline): dự án nằm ở cột đó không bị coi là trễ hạn ở bất cứ đâu.
const cols: any[] = [
  { id: 'c1', name: 'THI CÔNG', color: 'bg-sky-500', iconColor: '', automation: { type: 'none' } },
  { id: 'c2', name: 'HOÀN THÀNH', color: 'bg-emerald-500', iconColor: '', automation: { type: 'none', noDeadline: true } },
];
const bySector = { construction: cols } as any;
const proj = (kanbanColumnId: string, extra: any = {}) => ({ id: 'p1', name: 'DA', type: 'construction', status: 'processing', startDate: '2026-01-01', endDate: '2026-02-01', kanbanColumnId, ...extra }) as any;

describe('cột Không tính thời hạn', () => {
  it('nhận diện đúng theo cột của thẻ', () => {
    expect(isNoDeadlineProject(proj('c2'), bySector)).toBe(true);
    expect(isNoDeadlineProject(proj('c1'), bySector)).toBe(false);
  });
  it('Tổng Hợp: cờ "late" chỉ có khi cột vẫn tính thời hạn', () => {
    const at = (c: string) => buildProjectFinance([proj(c)], [], [], '2026-06-01', undefined, p => isNoDeadlineProject(p, bySector))[0].flags;
    expect(at('c1')).toContain('late');
    expect(at('c2')).not.toContain('late');
  });
  it('cảnh báo "chậm tiến độ" bị bỏ qua ở cột không tính thời hạn', () => {
    const p = (c: string) => proj(c, { startDate: '2026-01-01', endDate: '2026-01-31' });
    const kinds = (c: string) => buildProjectHealth([p(c)], [], bySector, new Map(), '2026-01-25').get('p1')!.alerts.map(a => a.kind);
    expect(kinds('c1')).toContain('behind');
    expect(kinds('c2')).not.toContain('behind');
  });
});
