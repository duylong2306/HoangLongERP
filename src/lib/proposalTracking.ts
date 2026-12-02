// THEO DÕI ĐỀ XUẤT TRONG NHẬT KÝ DỰ ÁN: gom mọi thứ của 1 đề xuất (vật tư / thu chi) vào một chỗ và trả lời "đang đi đến bước nào".
//   • TRẠNG THÁI lấy từ chính bản ghi đề xuất + đơn mua hàng (luôn đúng, không phụ thuộc nhật ký đã tải tới đâu);
//   • DIỄN BIẾN lấy từ nhật ký dự án, nhận ra theo MÃ đề xuất (nhật ký không lưu mã bản ghi).
import { dbService } from './dbService';
import { loadProjectEventsByCode, type ProjectEventRow } from './projectEvents';

export type ProposalState = 'open' | 'done' | 'stopped';

export interface TrackedOrder {
  id: string;
  supplierName: string;
  received: 'none' | 'partial' | 'full';
  /** Số dòng hàng đã nhận đủ / tổng số dòng */
  doneLines: number;
  totalLines: number;
}

export interface TrackedProposal {
  key: string;
  kind: 'material' | 'advance';
  /** Mã hiển thị trên thẻ */
  code: string;
  /** Khóa gom diễn biến — trùng với eventGroupKey() của sự kiện nhật ký */
  groupKey: string;
  title: string;
  summary: string;
  amount?: number;
  creatorName?: string;
  createdAt?: string;
  taskId?: string;
  taskName?: string;
  /** Các bước của quy trình, `current` = vị trí đang đứng */
  steps: string[];
  current: number;
  state: ProposalState;
  /** Nhãn trạng thái ngắn (huy hiệu) */
  stageLabel: string;
  /** Đang chờ ai làm gì */
  waiting: string;
  orders: TrackedOrder[];
}

/** Đề xuất vật tư tạo từ công việc bị tách 2 nhóm có hậu tố -MUA / -TNCC → bỏ hậu tố để ra mã gốc */
export const baseCode = (code: string) => (code || '').replace(/-(MUA|TNCC)$/i, '');

const ADVANCE_CODE = /DX-(?:EXP-)?\d{8}-\d+/i;

/**
 * Sự kiện nhật ký thuộc đề xuất nào → "mat:<mã gốc>" | "adv:<mã>" | "po:<mã đơn>" | '' (không thuộc đề xuất nào).
 * KHÔNG lấy thẳng cột "tên đối tượng" cho đề xuất thu chi: sự kiện lập đề xuất từ công việc ghi TÊN CÔNG VIỆC vào cột đó,
 * gom theo tên sẽ trộn nhiều đề xuất của cùng một công việc vào một thẻ.
 */
export function eventGroupKey(ev: Pick<ProjectEventRow, 'objKind' | 'objName' | 'text'>): string {
  const name = ev.objName || ''; const text = ev.text || '';
  if (ev.objKind === 'material' && name) return /^PO[-_]/i.test(name) ? `po:${name}` : `mat:${baseCode(name)}`;
  // Tin cũ chuyển từ nhóm chat không có mã ở cột đối tượng → đọc mã trong câu "… đề xuất vật tư <mã> …"
  const mat = text.match(/đề xuất vật tư\s+((?:DX|VATTU)-[^\s·:,()]+)/i);
  if (mat) return `mat:${baseCode(mat[1])}`;
  const adv = `${name} ${text}`.match(ADVANCE_CODE);
  return adv ? `adv:${adv[0]}` : '';
}

const money = (n: number) => `${Math.round(n).toLocaleString('vi-VN')}đ`;

/** Tình trạng nhận hàng của 1 đơn mua */
export function orderProgress(o: any): TrackedOrder {
  const lines: any[] = Array.isArray(o.items) ? o.items : [];
  const qtyOf = (i: any) => Number(i.qty ?? i.soLuong) || 0;
  const doneLines = o.status === 'completed' ? lines.length : lines.filter(i => qtyOf(i) > 0 && (Number(i.receivedQty) || 0) >= qtyOf(i)).length;
  const any = lines.some(i => Number(i.receivedQty) > 0);
  const received = o.status === 'completed' || (lines.length > 0 && doneLines === lines.length) ? 'full' : any ? 'partial' : 'none';
  return { id: o.id, supplierName: o.fromWarehouse ? 'Xuất từ kho' : (o.supplierName || '—'), received, doneLines, totalLines: lines.length };
}

/** Đề xuất vật tư → thẻ theo dõi. Các bước đúng theo cột của màn Điều phối vật tư. */
export function trackMaterial(p: any, orders: any[]): TrackedProposal {
  const linked = new Set<string>(p.purchaseOrderIds || []);
  const mine = orders.filter(o => o.status !== 'cancelled' && (o.proposalId === p.id || linked.has(o.id))).map(orderProgress);
  // Vật tư có mã mua đi thẳng vào "Chờ đặt hàng" (không qua tìm NCC / duyệt) → không vẽ 2 bước đó
  const direct = !(p.quotes || []).length && ['waiting_order', 'ordered', 'received'].includes(p.status);
  const ids = direct ? ['waiting_order', 'ordered', 'received'] : ['find_supplier', 'waiting_approval', 'waiting_order', 'ordered', 'received'];
  const labels: Record<string, string> = { find_supplier: 'Tìm NCC', waiting_approval: 'Chờ duyệt', waiting_order: 'Chờ đặt hàng', ordered: 'Đã đặt hàng', received: 'Đã nhận hàng' };
  const stopped = p.status === 'cancelled';
  const current = stopped ? -1 : Math.max(0, ids.indexOf(p.status));
  const full = mine.filter(o => o.received === 'full').length;
  const partly = mine.some(o => o.received !== 'none');
  let stageLabel = stopped ? 'Đã hủy' : labels[p.status] || 'Chưa rõ';
  let waiting = '';
  if (p.status === 'find_supplier') waiting = 'Chờ người điều phối tìm nhà cung cấp, nhập báo giá';
  else if (p.status === 'waiting_approval') waiting = 'Chờ người xét duyệt vật tư';
  else if (p.status === 'waiting_order') waiting = mine.length ? `Đã tạo ${mine.length} đơn, chờ người điều phối xác nhận đặt hàng` : 'Chờ người điều phối đặt hàng';
  else if (p.status === 'ordered') {
    waiting = partly ? `Chờ nhận nốt hàng (đã nhận đủ ${full}/${mine.length} đơn)` : 'Chờ giao và nhận hàng';
    if (partly) stageLabel = 'Đang nhận hàng';
  } else if (p.status === 'received') waiting = 'Đã nhận đủ hàng';
  else if (stopped) waiting = 'Đề xuất đã bị hủy';
  const items: any[] = p.items || [];
  const head = items.slice(0, 3).map(i => `${i.name} × ${i.qty} ${i.unit || ''}`.trim()).join(', ');
  return {
    key: `mat:${p.id}`, kind: 'material', code: p.code || p.id, groupKey: `mat:${baseCode(p.code || p.id)}`, title: 'Đề xuất vật tư',
    summary: items.length > 3 ? `${head}, +${items.length - 3} mặt hàng` : head,
    creatorName: p.createdByName, createdAt: p.createdAt, taskId: p.taskId || undefined, taskName: p.taskName || undefined,
    steps: ids.map(i => labels[i]), current, state: stopped ? 'stopped' : p.status === 'received' ? 'done' : 'open', stageLabel, waiting, orders: mine,
  };
}

/**
 * Chỉ theo dõi loại đề xuất lập từ công trường (tạm ứng thầu phụ, chi phí công trình) — vốn đã được ghi vào nhật ký dự án.
 * Chi nhà cung cấp, tạm ứng lương, quỹ… là nội bộ kế toán, KHÔNG đưa vào đây để không lộ số liệu cho người xem nhật ký.
 */
export const TRACKED_ADVANCE_TYPES = ['subcontractor_advance', 'project_expense_proposal'];

export function trackAdvance(a: any): TrackedProposal {
  const stopped = a.status === 'rejected';
  const voucher = a.status === 'awaiting_voucher_update';
  const steps = stopped ? ['Chờ duyệt', 'Từ chối'] : ['Chờ duyệt', 'Chờ lập phiếu', ...(voucher ? ['Cập nhật chứng từ'] : []), 'Hoàn thành'];
  const current = a.status === 'pending_approval' ? 0 : a.status === 'pending_payment' ? 1 : voucher ? 2 : steps.length - 1;
  const approver = a.approverName || 'người xét duyệt';
  const waiting = a.status === 'pending_approval' ? `Chờ ${approver} duyệt`
    : a.status === 'pending_payment' ? `Đã duyệt${a.approvedAmount != null ? ` ${money(a.approvedAmount)}` : ''}, chờ kế toán lập phiếu chi`
    : voucher ? 'Đã chi, chờ cập nhật chứng từ' : stopped ? 'Đề xuất bị từ chối' : 'Đã hoàn tất';
  const title = a.type === 'project_expense_proposal' ? 'Đề xuất chi phí' : 'Đề xuất tạm ứng';
  return {
    key: `adv:${a.id}`, kind: 'advance', code: a.id, groupKey: `adv:${a.id}`, title,
    summary: [a.subcontractorName, a.reason].filter(Boolean).join(' · '), amount: Number(a.amount) || 0,
    creatorName: a.creatorName, createdAt: a.proposalDate || a.date, taskId: a.taskId || undefined, taskName: a.taskName || undefined,
    steps, current, state: stopped ? 'stopped' : a.status === 'completed' ? 'done' : 'open', stageLabel: steps[current], waiting, orders: [],
  };
}

const time = (s?: string) => new Date(s || 0).getTime() || 0;

export function buildTrackedProposals(projectId: string, data: { materials: any[]; orders: any[]; advances: any[] }, taskId?: string): TrackedProposal[] {
  const materials = data.materials.filter(p => p.projectId === projectId).map(p => trackMaterial(p, data.orders));
  const advances = data.advances
    .filter(a => TRACKED_ADVANCE_TYPES.includes(a.type || 'subcontractor_advance'))
    .filter(a => a.projectId === projectId || (a.expenseItems || []).some((i: any) => i.projectId === projectId))
    .map(trackAdvance);
  return [...materials, ...advances].filter(p => !taskId || p.taskId === taskId).sort((x, y) => time(y.createdAt) - time(x.createdAt));
}

export async function loadProjectProposals(projectId: string, taskId?: string): Promise<TrackedProposal[]> {
  const [materials, orders, advances] = await Promise.all([
    dbService.materialProposals.list(true), dbService.purchaseOrders.list(), dbService.subcontractorAdvances.list(),
  ]);
  return buildTrackedProposals(projectId, { materials, orders, advances }, taskId);
}

/**
 * Diễn biến của đúng 1 đề xuất (toàn bộ lịch sử, mới → cũ). Đề xuất tách -MUA / -TNCC chỉ nhận sự kiện của chính nó
 * cùng sự kiện lập chung (mã gốc); sự kiện của nhánh còn lại bị loại.
 */
export async function loadProposalHistory(projectId: string, p: TrackedProposal): Promise<ProjectEventRow[]> {
  const base = p.groupKey.slice(4);
  const codes = p.kind === 'material' ? [base, `${base}-MUA`, `${base}-TNCC`] : [p.code];
  const rows = await loadProjectEventsByCode(projectId, codes);
  const split = p.kind === 'material' && p.code !== base;
  return rows.filter(ev => eventGroupKey(ev) === p.groupKey && (!split || !ev.objName || ev.objName === p.code || ev.objName === base));
}
