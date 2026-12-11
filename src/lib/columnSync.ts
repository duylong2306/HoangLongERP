// ĐỒNG BỘ THẺ CÓ SẴN theo cấu hình tự động của cột (cấu hình bật sau khi thẻ đã nằm trong cột).
// CHỈ đồng bộ phần an toàn: trạng thái, kiểu chữ, ngày hoàn thành. KHÔNG tạo công việc con, KHÔNG xóa công việc,
// KHÔNG đổi trưởng dự án, KHÔNG gửi phê duyệt — những việc đó chỉ chạy khi thật sự kéo thẻ.
import type { Project, ProjectStatus } from '../types';
import type { KanbanColumn } from './kanbanLogic';

/** Thời điểm gần nhất thẻ được kéo vào 1 cột có bật "Ghi ngày hoàn thành", lấy từ nhật ký chuyển cột của dự án. */
export function completionFromHistory(project: Pick<Project, 'documents'>, columns: KanbanColumn[]): string | null {
  const names = new Set(columns.filter(c => c.automation?.setCompletedDate).map(c => `Di chuyển sang cột : ${c.name}`));
  // Mã nhật ký là "log_<mili giây>" nên suy ra được cả giờ, không chỉ ngày
  const times = (project.documents || []).flatMap(d => {
    const ms = /^log_(\d+)$/.exec(d.id)?.[1];
    return ms && names.has(d.name) ? [Number(ms)] : [];
  });
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

export interface ColumnSyncPlan {
  changes: { id: string; updates: Partial<Project> }[];
  status: number;
  style: number;
  completed: number;
  /** Thẻ cần ngày hoàn thành nhưng không có nhật ký để lấy — để trống, không tự bịa */
  noHistory: number;
}

export function planColumnSync(cards: Project[], columns: KanbanColumn[], columnId: string): ColumnSyncPlan {
  const plan: ColumnSyncPlan = { changes: [], status: 0, style: 0, completed: 0, noHistory: 0 };
  const idx = columns.findIndex(c => c.id === columnId);
  if (idx < 0) return plan;
  const rule = columns[idx].automation;
  const statusSet: ProjectStatus = rule?.statusSet || 'processing';
  const first = columns.findIndex(c => c.automation?.setCompletedDate);

  for (const p of cards) {
    const updates: Partial<Project> = {};
    if (p.status !== statusSet) { updates.status = statusSet; plan.status++; }
    if (statusSet === 'completed' && p.progress !== 100) updates.progress = 100;

    const bold = rule?.textStyleStyleBold ?? true;
    const italic = !!rule?.textStyleStyleItalic;
    const strike = !!rule?.textStyleStyleStrike;
    const color = rule?.textStyleStyleColor || '';
    if (!!p.styleBold !== bold || !!p.styleItalic !== italic || !!p.styleStrike !== strike || (p.styleColor || '') !== color) {
      Object.assign(updates, { styleBold: bold, styleItalic: italic, styleStrike: strike, styleColor: color });
      plan.style++;
    }

    // Cột đang bật ghi ngày, hoặc cột đứng sau nó (VD Bảo hành): thẻ phải có ngày hoàn thành
    if (first >= 0 && idx >= first && !p.completedAt) {
      const at = completionFromHistory(p, columns);
      if (at) { updates.completedAt = at; plan.completed++; } else plan.noHistory++;
    }

    // Kèm cột hiện tại để việc đổi trạng thái không đẩy thẻ sang cột khác
    if (Object.keys(updates).length) plan.changes.push({ id: p.id, updates: { ...updates, kanbanColumnId: columnId } });
  }
  return plan;
}
