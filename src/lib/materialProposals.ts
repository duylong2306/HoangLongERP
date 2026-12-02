// Logic tạo Đề Xuất Vật Tư dùng CHUNG giữa 2 nơi tạo đề xuất trong ứng dụng:
//   1) "Tạo Đề Xuất Nhanh" / "Đề Xuất Kho" trên board Điều Phối Vật Tư (MaterialCoordination.tsx)
//   2) "Đề xuất vật tư" mở từ chi tiết Công việc (ConnectedToolsModal.tsx)
// Trước đây 2 nơi tự viết lại y hệt logic tách nhóm theo Mã MUA + tạo bản ghi —
// sửa 1 chỗ (vd thêm field, đổi luật tách nhóm) không tự áp dụng cho chỗ kia.
// Gộp về đây để chỉ có 1 nguồn sự thật duy nhất.
import { dbService } from './dbService';
import { loadObjNamesWithPrefix } from './projectEvents';

export interface MaterialProposalItemInput {
  id: string;
  name: string;
  qty: number;
  unit: string;
  spec?: string;
  note?: string;
  maSanPham?: string;
  price?: number;
}

export interface CreateMaterialProposalsParams {
  /** Danh sách dòng vật tư đã hợp lệ (đã lọc tên rỗng ở phía gọi). */
  items: MaterialProposalItemInput[];
  /** Đầu mã (loại - dự án - ngày/năm) — hàm tự nối SỐ THỨ TỰ để không trùng, rồi thêm hậu tố "-MUA"/"-TNCC" nếu tách 2 nhóm. */
  code: string;
  projectId: string;
  projectName: string;
  taskId?: string;
  taskName?: string;
  createdBy: string;
  createdByName: string;
  notes?: string;
}

export interface CreateMaterialProposalsResult {
  /** Các đề xuất đã tạo (đã lưu DB) — 1 hoặc 2 bản ghi tuỳ có tách nhóm hay không. */
  created: any[];
  /** Mã đầy đủ đã cấp (có số thứ tự, chưa gồm hậu tố) — dùng cho nhật ký / tin nhắn, KHÔNG dùng lại đầu mã truyền vào. */
  code: string;
  withCodeCount: number;
  withoutCodeCount: number;
}

/**
 * Mã kế tiếp: "<đầu mã>-NN", NN = số lớn nhất từng dùng + 1 (không đếm số bản ghi, để xóa giữa chừng không làm trùng).
 * Mã cũ không có số thứ tự (đúng bằng đầu mã) không tính, nên mã mới không bao giờ trùng mã cũ.
 */
export function nextMaterialCode(prefix: string, usedCodes: (string | undefined | null)[]): string {
  const head = `${prefix}-`;
  const max = usedCodes.reduce<number>((m, c) => {
    if (!c || !c.startsWith(head)) return m;
    const found = /^(\d{1,4})(-MUA|-TNCC)?$/i.exec(c.slice(head.length));
    return found ? Math.max(m, Number(found[1])) : m;
  }, 0);
  return `${head}${String(max + 1).padStart(2, '0')}`;
}

/**
 * Mọi mã đã từng dùng: đề xuất đang có, đơn mua còn ghi mã đề xuất nguồn, và nhật ký dự án — đề xuất đã hủy bị xóa sau 30 ngày
 * nhưng đơn mua / nhật ký vẫn giữ mã của nó, nên không cấp lại số đó cho đề xuất mới.
 */
async function loadUsedCodes(prefix: string, projectId: string): Promise<(string | undefined)[]> {
  const [proposals, orders, logged] = await Promise.all([
    dbService.materialProposals.list(true), // bắt buộc đọc được danh sách đề xuất mới nhất
    dbService.purchaseOrders.list().catch(() => [] as any[]),
    loadObjNamesWithPrefix(projectId, prefix),
  ]);
  return [...proposals.map((p: any) => p.code), ...orders.map((o: any) => o.proposalCode), ...logged];
}

/**
 * Tạo 1-2 đề xuất vật tư (material_proposals) từ danh sách dòng vật tư, tự tách
 * theo "Mã MUA" (maSanPham):
 *   - Dòng CÓ mã   → 1 đề xuất trạng thái 'waiting_order' (CHỜ ĐẶT HÀNG, bỏ qua bước duyệt)
 *   - Dòng CHƯA có mã → 1 đề xuất trạng thái 'find_supplier' (TÌM NHÀ CUNG CẤP)
 * Nếu cả 2 nhóm đều có dòng, mỗi đề xuất được gắn hậu tố "-MUA"/"-TNCC" vào mã để
 * phân biệt; nếu chỉ 1 nhóm có dữ liệu thì giữ nguyên mã gốc.
 *
 * Không xử lý thông báo/chat/điều hướng — phần đó khác nhau tuỳ nơi gọi (board hay
 * từ Công việc) nên vẫn để phía gọi tự xử lý sau khi có kết quả trả về.
 */
export async function createMaterialProposalsFromItems(
  params: CreateMaterialProposalsParams
): Promise<CreateMaterialProposalsResult> {
  const { items, projectId, projectName, taskId, taskName, createdBy, createdByName, notes } = params;
  const now = new Date();
  const code = nextMaterialCode(params.code, await loadUsedCodes(params.code, projectId));
  const withCode = items.filter(it => !!it.maSanPham);
  const withoutCode = items.filter(it => !it.maSanPham);
  const bothGroups = withCode.length > 0 && withoutCode.length > 0;

  const buildProposal = (groupItems: MaterialProposalItemInput[], status: string, suffix: string) => ({
    id: `material_prop_${Date.now()}_${suffix || '0'}`,
    code: `${code}${suffix}`,
    projectId,
    projectName,
    taskId: taskId || undefined,
    taskName: taskName || '',
    proposalType: 'material',
    createdBy,
    createdByName,
    status,
    items: groupItems.map(it => ({
      id: it.id,
      name: it.name,
      qty: it.qty,
      unit: it.unit,
      spec: it.spec || '',
      price: it.price || 0,
      totalPrice: (it.price || 0) * (it.qty || 0),
      note: it.note || '',
      maSanPham: it.maSanPham || '',
    })),
    supplierId: null,
    supplierName: null,
    quotes: [],
    chosenQuoteId: null,
    purchaseOrderIds: [],
    notes: notes || '',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  });

  const created: any[] = [];
  if (withCode.length) {
    const p = buildProposal(withCode, 'waiting_order', bothGroups ? '-MUA' : '');
    await dbService.materialProposals.create(p);
    created.push(p);
  }
  if (withoutCode.length) {
    const p = buildProposal(withoutCode, 'find_supplier', bothGroups ? '-TNCC' : '');
    await dbService.materialProposals.create(p);
    created.push(p);
  }

  window.dispatchEvent(new CustomEvent('hl-material-proposals-updated'));

  return { created, code, withCodeCount: withCode.length, withoutCodeCount: withoutCode.length };
}
