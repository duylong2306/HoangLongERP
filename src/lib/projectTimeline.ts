// LỊCH TIẾN ĐỘ (kiểu Gantt, chỉ để xem) — các phép tính thuần, tách khỏi giao diện để test được.
import type { Project, SubTaskMission, Task } from '../types';
import { getProjectDaysLeft, getProjectDeadline } from './projectDeadline';
import { computeProjectProgress, isInDoneStage } from './projectProgress';
import { getProjectColumnId, type KanbanColumn } from './kanbanLogic';

/** 'none' = chưa đặt hạn, hoặc thẻ đang ở cột "Không tính thời hạn". */
export type TimelineState = 'done' | 'late' | 'soon' | 'ok' | 'none';

/** Còn từ ngần này ngày trở xuống thì coi là "Sắp đến hạn". */
export const SOON_DAYS = 7;

export interface TimelineItem {
  project: Project;
  start: Date | null;
  end: Date | null;
  state: TimelineState;
  daysLeft: number | null;
  progress: number;
  /** Ngày hoàn thành đã ghi (nếu có); khi đó thanh kết thúc tại ngày này */
  completed: Date | null;
  /** Hoàn thành trễ hạn bao nhiêu ngày (0 = đúng hạn hoặc không có hạn) */
  lateBy: number;
}

/** Số ngày từ a đến b (cả hai đã ở 00:00; làm tròn để không lệch vì đổi giờ). */
export const diffDays = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86400000);
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const startOfDay = (d: Date) => addDays(d, 0);

/** Đọc phần ngày của 'YYYY-MM-DD' (có thể kèm giờ) theo giờ máy. */
export function parseDay(s?: string): Date | null {
  const m = (s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/**
 * Ngày theo giờ máy của 1 mốc thời gian. Chuỗi có múi giờ (…Z, +07:00) phải đổi về giờ máy rồi mới lấy ngày,
 * nếu cắt chuỗi thì mốc tạo lúc sáng sớm ở Việt Nam bị lùi 1 ngày.
 */
export function localDay(s?: string): Date | null {
  if (s && /(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : startOfDay(d);
  }
  return parseDay(s);
}

export type MissionState = 'done' | 'late' | 'doing' | 'todo';

export interface MissionBar {
  /** Ngày giao nhiệm vụ (createdAt); thiếu thì bằng ngày hạn */
  start: Date | null;
  end: Date | null;
  state: MissionState;
  lateDays: number;
}

export function toMissionBar(m: Pick<SubTaskMission, 'createdAt' | 'deadline' | 'status'>, now = new Date()): MissionBar {
  const today = startOfDay(now);
  const end = localDay(m.deadline);
  const created = localDay(m.createdAt);
  // Hạn đặt trước ngày tạo (nhập bù việc cũ) thì không kéo thanh ngược
  const start = created && end && created > end ? end : created || end;
  const lateDays = m.status !== 'completed' && end ? Math.max(0, diffDays(end, today)) : 0;
  const state: MissionState = m.status === 'completed' ? 'done' : lateDays > 0 ? 'late' : m.status === 'doing' ? 'doing' : 'todo';
  return { start, end, state, lateDays };
}

export function toTimelineItem(project: Project, tasks: Pick<Task, 'projectId' | 'status'>[], columns: KanbanColumn[], now = new Date()): TimelineItem {
  const colId = getProjectColumnId(project, columns);
  const noDeadline = !!columns.find(c => c.id === colId)?.automation?.noDeadline;
  const completed = localDay(project.completedAt || undefined);
  const done = !!completed || isInDoneStage(project, columns);
  const deadline = getProjectDeadline(project);
  const daysLeft = done || noDeadline ? null : getProjectDaysLeft(project, now);
  const state: TimelineState = done ? 'done'
    : daysLeft === null ? 'none'
    : daysLeft < 0 ? 'late'
    : daysLeft <= SOON_DAYS ? 'soon' : 'ok';
  return {
    project,
    start: parseDay(project.startDate),
    end: completed || deadline,
    completed,
    lateBy: completed && deadline ? Math.max(0, diffDays(deadline, completed)) : 0,
    state,
    daysLeft,
    progress: computeProjectProgress(project, tasks, columns).value,
  };
}

/**
 * Khoảng ngày vẽ trên lịch: bao hết ngày khởi công và hạn của các dự án, tối thiểu 2 tuần trước và 6 tuần sau hôm nay.
 * Chặn ở ±2 năm để 1 ngày nhập sai (VD năm 2000) không làm lịch dài hàng chục nghìn ô.
 */
export function timelineRange(items: Pick<TimelineItem, 'start' | 'end'>[], now = new Date()): { from: Date; days: number } {
  const today = startOfDay(now);
  let min = -14, max = 42;
  for (const it of items) {
    for (const d of [it.start, it.end]) {
      if (!d) continue;
      const n = diffDays(today, d);
      if (n - 7 < min) min = Math.max(-730, n - 7);
      if (n + 21 > max) max = Math.min(730, n + 21);
    }
  }
  return { from: addDays(today, min), days: max - min + 1 };
}

// ── BỘ LỌC ────────────────────────────────────────────────────────────────

/** Bỏ dấu và chữ hoa để gõ "nha anh ba" vẫn ra "Nhà anh Ba". */
export const foldText = (s?: string) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();

/**
 * Thu hẹp cây Dự án → Công việc → Nhiệm vụ theo 1 điều kiện (tên hoặc người).
 * Trúng ở dự án: giữ nguyên mọi công việc. Trúng ở công việc: giữ công việc đó kèm mọi nhiệm vụ.
 * Chỉ trúng ở nhiệm vụ: giữ công việc nhưng chỉ còn nhiệm vụ trúng. Không trúng đâu cả: null (ẩn dự án).
 */
export function narrowTasks(
  tasks: Task[], projectHit: boolean,
  taskHit: (t: Task) => boolean, missionHit: (m: SubTaskMission) => boolean,
): Task[] | null {
  if (projectHit) return tasks;
  const kept = tasks.flatMap(t => {
    if (taskHit(t)) return [t];
    const missions = (t.missions || []).filter(missionHit);
    return missions.length ? [{ ...t, missions }] : [];
  });
  return kept.length ? kept : null;
}

export type PeriodKey = 'all' | 'week' | 'month' | 'nextMonth' | 'quarter';

/** Ngày đầu và ngày cuối của khoảng thời gian đang lọc; 'all' thì không giới hạn. Tuần bắt đầu từ Thứ Hai. */
export function periodRange(key: PeriodKey, now = new Date()): [Date, Date] | null {
  const t = startOfDay(now);
  const y = t.getFullYear(), m = t.getMonth();
  if (key === 'week') { const mon = addDays(t, -((t.getDay() + 6) % 7)); return [mon, addDays(mon, 6)]; }
  if (key === 'month') return [new Date(y, m, 1), new Date(y, m + 1, 0)];
  if (key === 'nextMonth') return [new Date(y, m + 1, 1), new Date(y, m + 2, 0)];
  if (key === 'quarter') { const q = m - (m % 3); return [new Date(y, q, 1), new Date(y, q + 3, 0)]; }
  return null;
}

/** Dự án có chạm vào khoảng thời gian không. Dự án đang trễ vẫn đang làm dở nên tính tới hôm nay. */
export function inPeriod(item: Pick<TimelineItem, 'start' | 'end' | 'state'>, range: [Date, Date] | null, now = new Date()): boolean {
  if (!range) return true;
  let start = item.start || item.end;
  let end = item.end || item.start;
  if (!start || !end) return false; // không có ngày nào thì không biết thuộc khoảng nào
  if (start > end) start = end;
  if (item.state === 'late') end = startOfDay(now);
  return start <= range[1] && end >= range[0];
}
