import { Project, ProjectStatus } from '../types';

/**
 * Pure, framework-free logic for the Project Kanban board.
 * Extracted from ProjectKanbanBoard.tsx so it can be unit-tested in isolation.
 * Behavior must stay identical to the original closure-based implementation.
 */

export interface KanbanColumnAutomation {
  type: 'auto_pm' | 'auto_progress' | 'auto_comment' | 'auto_approval' | 'auto_complete' | 'none';
  param?: string | number;
  assignId?: string;
  /** Quy trình tự động "Cập nhật trạng thái": giá trị ProjectStatus sẽ được áp
      lên project.status khi thẻ dự án được kéo vào cột này. */
  statusSet?: ProjectStatus;
  statusUpdate?: string;
  approvalRole?: string;
  tagToAdd?: string;
  progressVal?: number;
  /** Khoảng % tiến độ của giai đoạn (cột) này — xem lib/projectProgress.ts. Chưa đặt thì chia đều các cột. */
  progressFrom?: number;
  progressTo?: number;
  /** Cảnh báo "kẹt" khi dự án ở giai đoạn này quá bấy nhiêu ngày (không đặt = 30 ngày; 0 = tắt cảnh báo) — xem lib/projectAlerts.ts */
  stuckDays?: number;
  subtaskTitle?: string;
  subtaskTitles?: string[];
  subtaskAutomations?: any[];
  /** Cấu hình trước NHIỆM VỤ CHI TIẾT cho từng công việc con (SubTaskMissionTemplate[]) */
  subTaskMissions?: any[];
  dueDateDaysOffset?: number;
  checklistText?: string;
  checklistTexts?: string[];
  descriptionToAdd?: string;
  sendEmailTo?: string;
  textStyleStyleItalic?: boolean;
  textStyleStyleBold?: boolean;
  textStyleStyleStrike?: boolean;
  textStyleStyleColor?: string;
  /** Bật = thẻ dự án nằm ở cột này thì KHÔNG tính thời hạn (không hiện "Trễ n ngày"/"Còn n ngày", không đẩy lên đầu cột). VD cột HOÀN THÀNH. */
  noDeadline?: boolean;
  /** Bật = kéo thẻ dự án vào cột này thì ghi ngày giờ đó làm "Ngày hoàn thành dự án". */
  setCompletedDate?: boolean;
}

export interface KanbanColumn {
  id: string;
  name: string;
  color: string; // Tailwind bg- classes
  iconColor: string; // text class
  automation?: KanbanColumnAutomation;
}

const AVAILABLE_CARD_COLORS = [
  { className: 'bg-sky-500', name: 'Xanh dương' },
  { className: 'bg-cyan-400', name: 'Xanh lơ' },
  { className: 'bg-teal-500', name: 'Xanh ngọc' },
  { className: 'bg-emerald-500', name: 'Xanh lá' },
  { className: 'bg-amber-500', name: 'Vàng nghệ' },
  { className: 'bg-orange-500', name: 'Cam đất' },
  { className: 'bg-rose-500', name: 'Đỏ hồng' },
  { className: 'bg-pink-500', name: 'Hồng phấn' },
  { className: 'bg-violet-500', name: 'Tím hoa súng' },
  { className: 'bg-indigo-500', name: 'Xanh chàm' }
];

export { AVAILABLE_CARD_COLORS };

/** Initial column configuration for a fresh sector (no saved custom columns). */
export const getDefaultColumns = (): KanbanColumn[] => {
  return [
    { id: 'col_design', name: 'YÊU CẦU THIẾT KẾ', color: 'bg-indigo-650', iconColor: 'text-indigo-400', automation: { type: 'auto_progress', param: 10, statusSet: 'processing' } },
    { id: 'col_bid', name: 'ĐẤU THẦU', color: 'bg-sky-600', iconColor: 'text-sky-450', automation: { type: 'auto_pm', param: 'emp_3', statusSet: 'processing' } },
    { id: 'col_waiting', name: 'CHỜ KẾT QUẢ', color: 'bg-blue-700', iconColor: 'text-blue-450', automation: { type: 'none', statusSet: 'paused' } },
    { id: 'col_active', name: 'GIỚI ĐOẠN THI CÔNG', color: 'bg-amber-500', iconColor: 'text-amber-400', automation: { type: 'auto_progress', param: 40, statusSet: 'processing' } },
    { id: 'col_accept', name: 'NGHIỆM THU', color: 'bg-emerald-600', iconColor: 'text-emerald-450', automation: { type: 'auto_approval', param: 'director', statusSet: 'processing' } },
    { id: 'col_fix', name: 'XỬ LÝ - KHẮC PHỤC', color: 'bg-purple-600', iconColor: 'text-purple-400', automation: { type: 'auto_progress', param: 90, statusSet: 'processing' } },
    { id: 'col_done', name: 'HOÀN THÀNH', color: 'bg-pink-600', iconColor: 'text-pink-400', automation: { type: 'auto_complete', statusSet: 'completed' } },
  ];
};

/**
 * Bảo đảm mọi cột đều kích hoạt 2 quy trình mặc định LUÔN bật:
 *  - "Cập nhật trạng thái" (statusSet) → mặc định "Đang triển khai" (processing)
 *  - "Kiểu văn bản" (textStyle) → mặc định In đậm (bold), không đổi màu chữ
 * Các cột được lưu từ trước khi các tính năng này ra mắt sẽ thiếu các trường
 * trên — hàm này gán giá trị mặc định để quy trình hoạt động ngay lập tức.
 */
export const ensureColumnsHaveAutomationDefaults = (
  columns: KanbanColumn[],
  defaultStatus: ProjectStatus = 'processing'
): KanbanColumn[] => {
  return columns.map(c => {
    const auto: KanbanColumnAutomation = {
      ...(c.automation || { type: 'none' }),
      statusSet: c.automation?.statusSet || defaultStatus,
    };
    if (auto.textStyleStyleBold === undefined) auto.textStyleStyleBold = true;
    if (auto.textStyleStyleColor === undefined) auto.textStyleStyleColor = '';
    return { ...c, automation: auto };
  });
};

/** Build short uppercase initials from a Vietnamese name. */
export const getAbbrev = (nameStr: string): string => {
  if (!nameStr) return '';
  const norm = nameStr
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
  // Bỏ các "từ" chỉ toàn ký tự đặc biệt (vd: "-") và bỏ dấu ngoặc/ký tự đặc biệt
  // đứng đầu mỗi từ (vd: "(Minh" → lấy "M" thay vì "("), tránh mã sinh ra dính
  // dấu ngoặc/gạch ngang xấu như "AH-PHT(H".
  const words = norm.trim().split(/\s+/).filter(w => /[a-zA-Z0-9]/.test(w));
  return words.map(w => (w.match(/[a-zA-Z0-9]/) as RegExpMatchArray)[0].toUpperCase()).join('');
};

export interface ColumnStyleDetails {
  borderTop: string;
  text: string;
  bg: string;
  borderCol: string;
  badge: string;
}

/** Map a column color class to its derived border/text/badge style classes (light mode). */
export const getColumnStyleDetails = (colorClass: string): ColumnStyleDetails => {
  const c = colorClass || 'bg-slate-500';

  if (c.includes('teal')) {
    return {
      borderTop: 'border-t-teal-500',
      text: 'text-teal-700',
      bg: 'bg-teal-50/30',
      borderCol: 'border-teal-200/80 hover:border-teal-300',
      badge: 'bg-teal-50 text-teal-800 border border-teal-100 text-[10px]'
    };
  }
  if (c.includes('emerald') || c.includes('green')) {
    return {
      borderTop: 'border-t-emerald-500',
      text: 'text-emerald-700',
      bg: 'bg-emerald-50/30',
      borderCol: 'border-emerald-200/80 hover:border-emerald-300',
      badge: 'bg-emerald-50 text-emerald-800 border border-emerald-100 text-[10px]'
    };
  }
  if (c.includes('amber') || c.includes('orange') || c.includes('yellow')) {
    return {
      borderTop: 'border-t-amber-500',
      text: 'text-amber-700',
      bg: 'bg-amber-50/30',
      borderCol: 'border-amber-200/80 hover:border-amber-300',
      badge: 'bg-amber-50 text-amber-800 border border-amber-100 text-[10px]'
    };
  }
  if (c.includes('rose') || c.includes('red')) {
    return {
      borderTop: 'border-t-rose-500',
      text: 'text-rose-700',
      bg: 'bg-rose-50/30',
      borderCol: 'border-rose-200/80 hover:border-rose-300',
      badge: 'bg-rose-50 text-rose-800 border border-rose-100 text-[10px]'
    };
  }
  if (c.includes('pink')) {
    return {
      borderTop: 'border-t-pink-500',
      text: 'text-pink-700',
      bg: 'bg-pink-50/30',
      borderCol: 'border-pink-200/80 hover:border-pink-300',
      badge: 'bg-pink-50 text-pink-800 border border-pink-100 text-[10px]'
    };
  }
  if (c.includes('sky')) {
    return {
      borderTop: 'border-t-sky-500',
      text: 'text-sky-700',
      bg: 'bg-sky-50/30',
      borderCol: 'border-sky-200/80 hover:border-sky-300',
      badge: 'bg-sky-50 text-sky-800 border border-sky-100 text-[10px]'
    };
  }
  if (c.includes('blue')) {
    return {
      borderTop: 'border-t-blue-500',
      text: 'text-blue-700',
      bg: 'bg-blue-50/30',
      borderCol: 'border-blue-200/80 hover:border-blue-300',
      badge: 'bg-blue-50 text-blue-800 border border-blue-100 text-[10px]'
    };
  }
  if (c.includes('indigo') || c.includes('violet') || c.includes('purple')) {
    return {
      borderTop: 'border-t-indigo-500',
      text: 'text-indigo-700',
      bg: 'bg-indigo-50/30',
      borderCol: 'border-indigo-200/80 hover:border-indigo-300',
      badge: 'bg-indigo-50 text-indigo-800 border border-indigo-100 text-[10px]'
    };
  }
  return {
    borderTop: 'border-t-slate-500',
    text: 'text-slate-700',
    bg: 'bg-slate-50/30',
    borderCol: 'border-slate-200/80 hover:border-slate-300',
    badge: 'bg-slate-50 text-slate-800 border border-slate-100 text-[10px]'
  };
};

/**
 * Resolve which column a project belongs to.
 * Vị trí cột của dự án CHỈ do 1 nguồn duy nhất quyết định: `kanbanColumnId` đã
 * lưu — được gán khi người dùng kéo thả thủ công, hoặc khi quy tắc tự động
 * "Chuyển cột khi hoàn thành" của 1 cột kích hoạt (xem `updateProjectWithRule`
 * trong ProjectKanbanBoard.tsx). Đây là quyết định nghiệp vụ của chủ dự án
 * (2026-08-26): KHÔNG được "đoán" lại vị trí cột theo % tiến độ hay trạng thái
 * dự án nữa — logic đoán theo progress/status là cơ chế CŨ, gây hiện tượng
 * "nhảy cột lung tung" (nhiều dự án ở các % tiến độ khác nhau bị dồn nhầm về
 * cùng 1 cột) mỗi khi kanbanColumnId bị mất hiệu lực (cột gốc bị xóa/đổi tên).
 * Khi kanbanColumnId không còn hợp lệ, dự án đơn giản rơi về CỘT ĐẦU TIÊN của
 * board — người phụ trách tự kéo lại đúng cột nếu cần, không tự động đoán.
 */
export const getProjectColumnId = (project: Project, columns: KanbanColumn[]): string => {
  const kanbanColumnId = (project as any).kanbanColumnId as string | undefined;
  if (kanbanColumnId && columns.some(c => c.id === kanbanColumnId)) {
    return kanbanColumnId;
  }
  // kanbanColumnId thiếu hoặc trỏ tới cột đã bị xóa/đổi tên → về cột đầu tiên.
  return columns[0]?.id || 'col_design';
};

/**
 * Cột mà thẻ dự án phải chuyển tới khi TRẠNG THÁI dự án được đặt là "Hoàn thành" từ ngoài bảng Kanban.
 * Mỗi công ty tự đặt cột nên KHÔNG được dùng mã cứng `col_done` (có lĩnh vực đặt col_done là "NGHIỆM THU",
 * có lĩnh vực không có col_done nên thẻ rơi về cột đầu tiên).
 * Thứ tự: cột TÊN "Hoàn thành/Hoàn tất" (bỏ qua số thứ tự đầu tên; không nhận "KHÔNG HOÀN THÀNH")
 * → cột có quy tắc hoàn thành → không tìm được thì trả undefined (giữ nguyên vị trí thẻ, không đoán).
 */
export const findCompletedColumnId = (columns: KanbanColumn[] | undefined): string | undefined => {
  if (!columns?.length) return undefined;
  const byName = columns.find(c => /^HOÀN\s*(THÀNH|TẤT)$/.test(
    (c.name || '').normalize('NFC').toUpperCase().replace(/^[\s\d.\-)]+/, '').trim()
  ));
  if (byName) return byName.id;
  return columns.find(c => c.automation?.statusSet === 'completed' || c.automation?.type === 'auto_complete')?.id;
};

// ─── Column reducers (pure, return new arrays) ──────────────────────────────

/** Append a new custom column. Returns the new column object + updated list. */
export const addColumnReducer = (
  columns: KanbanColumn[],
  newId: string = `col_custom_${typeof Date !== 'undefined' ? Date.now() : Math.floor(Math.random() * 1e9)}`
): { column: KanbanColumn; columns: KanbanColumn[] } => {
  const newCol: KanbanColumn = {
    id: newId,
    name: 'BƯỚC CẢI TIẾN MỚI',
    color: 'bg-slate-700',
    iconColor: 'text-slate-400',
    // 2 quy trình mặc định luôn bật: cập nhật trạng thái + kiểu văn bản (in đậm, không đổi màu)
    automation: { type: 'none', statusSet: 'processing', textStyleStyleBold: true, textStyleStyleColor: '' }
  };
  return { column: newCol, columns: [...columns, newCol] };
};

/** Remove a column. Returns updated list + the id of the first remaining column (for migration). */
export const deleteColumnReducer = (
  columns: KanbanColumn[],
  id: string
): { columns: KanbanColumn[]; firstColId: string | null } => {
  const remaining = columns.filter(c => c.id !== id);
  return { columns: remaining, firstColId: remaining.length > 0 ? remaining[0].id : null };
};

/** Patch a single column's top-level fields. */
export const updateColumnReducer = (
  columns: KanbanColumn[],
  colId: string,
  updates: Partial<KanbanColumn>
): KanbanColumn[] => {
  return columns.map(c => (c.id === colId ? { ...c, ...updates } : c));
};

/** Patch a column's automation object (deletes keys whose value is undefined). */
export const updateColumnAutomationReducer = (
  columns: KanbanColumn[],
  colId: string,
  updates: Partial<NonNullable<KanbanColumn['automation']>>
): KanbanColumn[] => {
  return columns.map(c => {
    if (c.id !== colId) return c;
    const curAuto = { ...(c.automation || { type: 'none' }) } as any;
    Object.entries(updates).forEach(([k, val]) => {
      if (val === undefined) {
        delete curAuto[k];
      } else {
        curAuto[k] = val;
      }
    });
    return { ...c, automation: curAuto };
  });
};

/**
 * Ngày hoàn thành dự án khi thẻ đổi cột. Trả về phần cần cập nhật ({} = giữ nguyên).
 * - Vào cột có bật "Ghi ngày hoàn thành": ghi ngày giờ lúc kéo. Đi giữa 2 cột cùng bật thì giữ ngày đầu tiên.
 * - Kéo LÙI về trước cột đó (mở lại việc): xóa ngày. Đi tiếp sang cột sau (Bảo hành, Lưu trữ...): giữ nguyên.
 */
export function completionUpdate(
  project: Pick<Project, 'completedAt'>, columns: KanbanColumn[], fromId: string | undefined, toId: string, now = new Date(),
): { completedAt?: string | null } {
  const to = columns.findIndex(c => c.id === toId);
  if (to < 0 || fromId === toId) return {};
  if (columns[to].automation?.setCompletedDate) {
    const keep = !!project.completedAt && !!columns.find(c => c.id === fromId)?.automation?.setCompletedDate;
    return keep ? {} : { completedAt: now.toISOString() };
  }
  const first = columns.findIndex(c => c.automation?.setCompletedDate);
  return project.completedAt && first >= 0 && to < first ? { completedAt: null } : {};
}

/** "dd/mm/yyyy HH:mm" theo giờ máy. */
export function formatDateTime(iso?: string | null): string {
  const d = new Date(iso || '');
  if (isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
