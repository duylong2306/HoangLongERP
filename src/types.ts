export interface SystemConfig {
  morningIn: string;
  morningOut: string;
  afternoonIn: string;
  afternoonOut: string;
  overtimeIn: string;
  overtimeOut: string;
  autoAttendanceDays: number;
  autoAttendanceStartDate: string | Date;
  allowedLateMinutes: number;
  allowedLateCount: number;
  allowedLateMorning?: number;    // Dung sai đi muộn ca Sáng (phút)
  allowedLateAfternoon?: number;  // Dung sai đi muộn ca Chiều (phút)
  leaveAdvanceDays?: number;      // Số ngày phải xin nghỉ phép TRƯỚC (thập phân; 0 = không yêu cầu; mặc định 1)
  leaveAdvanceBlock?: boolean;    // true = chặn nộp đơn khi xin muộn; false (mặc định) = vẫn nộp nhưng đánh dấu "Xin muộn"
  otMultiplier: number;
  gpsRadiusAllowed: number;
  weekendDays: number[];
  punchOpenBeforeMinutes?: number;
  punchCloseAfterMinutes?: number;
  punchOutOpenBeforeMinutes?: number;
  punchOutCloseAfterMinutes?: number;
  otPunchOpenBeforeMinutes?: number;
  otPunchCloseAfterMinutes?: number;
  otPunchOutOpenBeforeMinutes?: number;
  otPunchOutCloseAfterMinutes?: number;
  antiFakeCam?: boolean; // Thêm vào SystemConfig
  companyProfile?: CompanyProfile; // Hồ sơ Thông tin doanh nghiệp (header Đơn Mua Hàng)
}

// ─── Company Profile (Hồ sơ Thông tin doanh nghiệp) ──────────────────────────
export interface CompanyProfile {
  companyName: string;   // Tên doanh nghiệp
  taxCode: string;       // Mã số thuế (MST)
  address: string;       // Địa chỉ trụ sở
  phone: string;         // Điện thoại
  email: string;         // Email
  representative: string;// Người đại diện
  website?: string;      // Website (tùy chọn)
  bankName?: string;     // Tên ngân hàng (tùy chọn)
  bankAccount?: string;  // Số tài khoản (tùy chọn)
}

export interface Employee {
  id: string;
  name: string;
  email: string;
  phone: string;
  department: string;
  username?: string;
  password?: string;
  avatar?: string;
  address?: string;
  role?: string; // Legacy field — dùng Role Groups thay thế (hl_hrm_roles_v2)
  roleGroupIds?: string[]; // Danh sách ID của HRM Role Groups mà nhân viên thuộc về (vd: ['role_office', 'role_technical'])
  bankAccount?: string; // Số tài khoản ngân hàng
  bankName?: string; // Tên ngân hàng
  // ── HRM Profile fields (đồng bộ Supabase via migration 004) ──
  gender?: string;
  dob?: string;
  cccd?: string;
  cccdIssuedDate?: string;
  cccdIssuedPlace?: string;
  currentAddress?: string;
  emergencyContact?: string;
  position?: string;
  startDate?: string;
  contractType?: string;
  contractDurationMonths?: number;
  status?: 'working' | 'leave' | 'retired' | 'director_board';
  phepNam?: number;
  docsCount?: number;
  education?: string;
  salaryCode?: string;
  bhxhBookNo?: string;
  bhxhSalary?: number;
  bhxhRate?: number;
  bhxhDate?: string;
  taxPersonalRelief?: number;
  dependentCount?: number;
  hasSystemAccount?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  company?: string;
  type?: 'individual' | 'organization'; // Loại khách hàng: Cá nhân / Tổ chức
  representative?: string; // Người đại diện (Nếu là Tổ chức)
  taxOrIdNumber?: string; // MST/CMND (kiểu số)
  notes?: string; // Ghi chú
  openingDebt?: number; // Công nợ đầu kỳ
  balanceBasis?: 'opening' | 'contract'; // Căn cứ tính Còn phải thu ở mức Chủ đầu tư: 'opening' = Công Nợ Đầu Kỳ, 'contract' = Giá Trị HĐ
}

// `lv_...` = lĩnh vực công ty tự tạo (src/features/sectors)
export type ProjectType = 'construction' | 'furniture' | 'mechanical' | 'general' | `lv_${string}`;
export type ProjectStatus = 'new' | 'processing' | 'paused' | 'maintenance' | 'completed' | 'cancelled';

export interface ProjectDocCustomField {
  label: string; // Nhãn tùy chỉnh (vd: "Chất liệu chính", "Điều khoản tạm ứng")
  value: string; // Giá trị (vd: "MDF chống ẩm An Cường", "Tạm ứng 30% khi chuyển hàng")
}

export interface ProjectDoc {
  id: string;
  type: 'quotation' | 'contract' | 'acceptance' | 'liquidation';
  name: string;
  code: string;
  createdAt: string;
  status: 'draft' | 'active' | 'approved' | 'archived' | 'rejected';
  value?: number;
  templateName: string; // Tên mẫu văn bản áp dụng
  customFields?: ProjectDocCustomField[];
  content?: string; // Nội dung văn bản tùy chỉnh đầy đủ
  materials?: {
    id: string;
    name: string;
    qty: number;
    unit: string;
    spec: string;
    note?: string; // Ghi chú
    supplierId?: string; // Nhà cung cấp ID
    supplierName?: string; // Nhà cung cấp Tên
    price?: number; // Đơn giá
    totalPrice?: number; // Thành tiền
  }[];
  coordinationType?: 'self' | 'assign';
  coordinatorId?: string;
  coordinatorName?: string;
  creatorId?: string;
  creatorName?: string;
  projectId?: string;
  projectName?: string;
  taskId?: string;
  taskName?: string;
  description?: string; // Diễn giải
  proposalType?: 'warehouse' | 'supplier';
  supplierId?: string;
  supplierName?: string;
}

export interface Project {
  id: string;
  code: string;
  name: string;
  customerId: string;
  address: string;
  type: ProjectType;
  contractValue: number;
  startDate: string;
  endDate: string;
  pmId: string; // Employee ID
  status: ProjectStatus;
  progress: number;
  /** PM/Giám đốc ghi đè tiến độ (0–100). null/không có = tiến độ TỰ TÍNH theo cột + việc con (lib/projectProgress.ts). */
  progressManual?: number | null;
  /** Ngày giờ hoàn thành dự án (ISO). Tự ghi khi thẻ được kéo vào cột có bật "Ghi ngày hoàn thành"; null = chưa hoàn thành. */
  completedAt?: string | null;
  notes?: string;
  image?: string;
  documents?: ProjectDoc[]; // Bộ tài liệu hồ sơ dự án gồm: Báo giá, Hợp đồng, Nghiệm thu, Thanh lý
  kanbanColumnId?: string;
  styleItalic?: boolean;
  styleBold?: boolean;
  styleStrike?: boolean;
  styleColor?: string;
  cardColor?: string;
  baoGiaFile?: {
    name: string;
    size: string;
    createdAt: string;
    totalAmount: number;
    discountPercent?: number;
    items?: any[];
    content?: string;
    isApproved?: boolean;
    approvedAt?: string;
    approvedBy?: string;
  };
}

export type TaskPriority = 'high' | 'medium' | 'low';
export type TaskStatus = 'todo' | 'doing' | 'reviewing' | 'completed' | 'overdue';

export interface ApprovalStep {
  id: string;
  levelName: string; // Tên cấp duyệt (ví dụ: "Cấp 1: Giám sát kỹ thuật", "Cấp 2: Quản lý dự án", "Cấp 3: Giám đốc")
  approverId: string; // Employee ID/approver
  status: 'pending' | 'approved' | 'rejected';
  notes?: string;
  updatedAt?: string;
}

// ─── HRM Role Groups & Approval ────────────────────────────────────────────────

export interface HrmRoleGroup {
  id: string;
  name: string;
  description?: string;
  /** { moduleCode: { view, create, edit, delete } } */
  permissions?: Record<string, { view: boolean; create: boolean; edit: boolean; delete: boolean }>;
  memberIds: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface HrmApprovalConfig {
  id: string;
  documentType: 'quotation' | 'contract' | 'acceptance' | 'liquidation' | 'legal' | 'leave' | 'salary_advance' | 'travel_expense' | 'material_coordinator' | 'material_approver' | 'finance_expense_proposal' | 'finance_advance_proposal' | 'payroll';
  documentTypeLabel: string;
  // Người có quyền duyệt (BẤT KỲ AI trong danh sách đều duyệt được — không phải tuần tự nhiều cấp).
  // Bảng Supabase hrm_approval_config chỉ có 3 cột text (approver_id/name/position), không có cột
  // mảng/jsonb, nên để hỗ trợ nhiều người mà KHÔNG cần đổi schema DB, các trường này lưu một chuỗi
  // JSON-encode của string[] (VD: '["NV001","NV004"]'), khớp theo index giữa 3 trường. Dữ liệu cũ
  // (trước khi hỗ trợ nhiều người) là một chuỗi ID/tên đơn — không phải JSON hợp lệ — nên khi đọc,
  // dùng decodeApprovalList() (context/SettingsContext.tsx) để tự nhận diện và coi như mảng 1 phần
  // tử. Không đọc/ghi trực tiếp các trường này ở nơi khác — luôn qua getConfiguredApprovers() /
  // encodeApprovalApprovers() để tránh JSON.parse rải rác nhiều nơi.
  approverId: string;
  approverName: string;
  approverPosition?: string;
  // Người quyết toán (kế toán thực hiện lập phiếu chi / quyết toán) — cấu hình trong Quyền Phê Duyệt.
  // Cùng quy ước JSON-encode string[] như approverId/approverName/approverPosition ở trên.
  settlerId?: string;
  settlerName?: string;
  settlerPosition?: string;
  canApprove: boolean;
}

export interface TaskComment {
  id: string;
  senderId: string; // Employee ID
  senderName: string;
  senderRole: string;
  content: string;
  createdAt: string;
  attachmentName?: string;
  attachmentSize?: string;
  attachmentUrl?: string;
}

export interface TaskWorkLog {
  id: string;
  actorId: string; // Employee ID
  actorName: string;
  action: string; // e.g., "Nhận nhiệm vụ", "Thay đổi tiến độ lên 50%", "Gửi phê duyệt", etc.
  timestamp: string;
  notes?: string;
}

export interface TaskTimeLog {
  id: string;
  workerId: string;
  workerName: string;
  hoursSpent: number; // Số giờ làm việc thực tế
  date: string;
  description: string;
}

export interface Task {
  id: string;
  code: string;
  projectId?: string;
  columnId?: string;
  name: string;
  description: string;
  assignerId: string; // Employee ID
  assigneeId: string; // Employee ID
  department: string;
  deadline: string;
  priority: TaskPriority;
  status: TaskStatus;
  completionRate: number;
  notes?: string;
  attachmentName?: string;
  approvals?: ApprovalStep[]; // Quy trình duyệt nhiều cấp
  workLogs?: TaskWorkLog[]; // Lịch trình/Quá trình thao tác
  comments?: TaskComment[]; // Bình luận trực tiếp
  timeLogs?: TaskTimeLog[]; // Nhật ký ghi nhận thời gian thực tế
  advanceRequests?: {
    id: string;
    title: string;
    amount: number;
    status: 'pending' | 'approved' | 'rejected';
    reason: string;
    proposerName: string;
    date: string;
    type: 'advance' | 'reimbursement'; // advance = cấp / tạm ứng, reimbursement = hoàn / thanh quyết toán
  }[];
  checklistTexts?: string[]; // Danh sách checklist tự động
  completedChecklistTexts?: string[]; // Danh sách các mục checklist đã tích hoàn thành
  styleItalic?: boolean;
  styleBold?: boolean;
  styleStrike?: boolean;
  styleColor?: string;
  isApprovalEnabled?: boolean;
  isApprovalRequired?: boolean;
  isDocGenerationEnabled?: boolean;
  isCostEnabled?: boolean;
  isMaterialEnabled?: boolean;
  isSubcontractorEnabled?: boolean;
  subcontractorId?: string;
  subcontractorName?: string;
  defaultApproverId?: string;
  costApproverId?: string;
  costSettlerId?: string;
  isMaterialSelfCoordinated?: boolean;
  materialCoordinatorId?: string;
  subcontractorApproverId?: string;
  subcontractorSettlerId?: string;
  missions?: SubTaskMission[];
}

// Payload cho onUpdateTask khi cập nhật có liên quan tới missions. `missions` (nếu có)
// chỉ cần chứa các mission THAY ĐỔI/THÊM MỚI — không cần đủ toàn bộ mảng — vì
// syncMissionsDiff() ở App.tsx chỉ UPSERT những gì có mặt trong đây, KHÔNG còn suy luận
// "vắng mặt = đã xóa" (lỗi cũ: mảng UI cầm bị cũ hơn server do Realtime rớt ngầm một lúc
// sẽ xóa nhầm mission người khác vừa hoàn thành — xem sự cố "Thi công sắt tại công trình"
// 2026-08-31). Muốn xóa hẳn 1 mission phải khai báo rõ id trong deletedMissionIds.
export type TaskUpdatePayload = Partial<Task> & { deletedMissionIds?: string[] };

/**
 * Bản mẫu (template) của một NHIỆM VỤ CHI TIẾT — dùng để cấu hình trước các
 * nhiệm vụ trong 3 cửa sổ (Tạo thẻ việc con, Sửa công việc con, Cấu hình Quy
 * trình tự động công việc con). Khi công việc con được tạo/auto-tạo, các template
 * này được chuyển thành `SubTaskMission` thật trong `Task.missions`.
 */
export interface SubTaskMissionTemplate {
  id: string;
  name: string;
  deadline?: string;      // tùy chọn, rỗng = thừa hưởng hạn của công việc con
  mainAssigneeId?: string;
  memberIds?: string[];
}

export interface SubTaskMission {
  id: string;
  name: string;
  memberIds: string[]; // Danh sách thành viên tham gia nhiệm vụ (avatar)
  mainAssigneeId?: string; // Người phụ trách chính nhiệm vụ
  // 'todo' = Chưa làm (mới khởi tạo), 'doing' = Đang làm (Phụ trách đã Nhận NV),
  // 'completed' = Hoàn thành (đã Xác nhận hoàn thành)
  status: 'todo' | 'doing' | 'completed';
  workReports: string; // Báo cáo công việc đã làm (bắt buộc)
  evidence: string; // Bằng chứng công việc hoàn thành (bắt buộc)
  reportImages?: string[]; // Hình ảnh báo cáo (bắt buộc) — URL từ Supabase Storage hoặc data URL dự phòng
  completedAt?: string;
  createdAt?: string;
  deadline?: string;
  // Đầu mục kiểm soát kỹ thuật (Checklist) — chuyển từ cấp Công Việc (Task.checklistTexts/
  // completedChecklistTexts, vốn không có nơi nào cho người dùng tự thêm) xuống cấp Nhiệm Vụ,
  // cho phép thêm ngay khi khởi tạo nhiệm vụ (xem form "Tạo nhiệm vụ", TaskDetailModal.tsx).
  checklistTexts?: string[];
  completedChecklistTexts?: string[];
  travelAllowances?: {
    id: string;
    memberId: string;
    normId?: string;
    code?: string;
    content: string;
    quantity: number;
    unitPrice: number;
    amount: number;
    notes?: string;
    rowId?: string; // UUID khóa chính trong bảng hrm_travel_expenses (upsert idempotent)
  }[];
}

export interface Receipt {
  id: string;
  code: string;
  date: string;
  customerId: string;
  projectId?: string;
  amount: number;
  paymentMethod: 'cash' | 'transfer';
  notes: string;
  collector: string;          // Tên người thu (hiển thị)
  collectorId?: string;       // Mã nhân viên người thu (FK → Employee, lưu id chuẩn hóa)
  attachmentName?: string;
  salesOrderId?: string;   // Liên kết với đơn hàng bán
  loaiThu?: 'du_an' | 'ban_hang' | 'de_xuat'; // Phân loại phiếu thu
  receiptAt?: string;       // Thời gian lập phiếu thu (ISO string)
  source?: 'manual' | 'import' | 'auto'; // 'manual' = tạo thủ công từ "Lập phiếu thu mới", 'import' = nhập từ Excel
}

export interface Payment {
  id: string;
  code: string;
  date: string;
  paymentAt?: string;      // Thời gian lập phiếu chi tùy chỉnh (ISO string)
  recipient: string; // Nhà cung cấp / nhân viên / thầu phụ
  projectId?: string;
  // 'cash_fund' = phiếu chi NẠP tiền vào Quỹ tiền mặt (không phát sinh công nợ, không gắn purchaseOrderId)
  category: 'material' | 'labor' | 'shipping' | 'machinery' | 'general' | 'other' | 'subcontractor_advance' | 'site_expense' | 'salary' | 'supplier_payment' | 'salary_advance' | 'cash_fund';
  amount: number;
  // 'cash_fund' = khoản chi này được RÚT/lấy từ Quỹ tiền mặt (áp dụng cho mọi category, không riêng category='cash_fund')
  paymentMethod: 'cash' | 'transfer' | 'cash_fund';
  notes: string;
  proposer: string;
  approver: string;
  status: 'pending' | 'approved' | 'rejected';
  attachmentName?: string;
  // Base64 data URLs của sao kê / biên lai đính kèm phiếu chi — dbService.payments.list()
  // (đường tải chính, kể cả RPC load_all_core_data) KHÔNG còn trả field này mặc định
  // (quá nặng — hàng trăm KB/phiếu × hàng nghìn phiếu). Chỉ có giá trị thật khi tải qua
  // dbService.payments.getFull(id)/getImages(id), hoặc khi 1 record được Realtime patch
  // (postgres_changes gửi nguyên row, không qua select() nên vẫn có images). Ở mọi nơi
  // khác, dùng `imageCount` để biết SỐ LƯỢNG ảnh mà không cần tải ảnh thật.
  images?: string[];
  imageCount?: number; // Số lượng ảnh đính kèm — luôn có giá trị đúng từ payments.list(), kể cả khi `images` chưa tải.
  approvals?: ApprovalStep[]; // Chuỗi duyệt nhiều cấp từ matrix config
  purchaseOrderId?: string;  // FK → PurchaseOrder (liên kết phiếu chi thanh toán đơn hàng)
  subcontractorId?: string;  // FK → Thầu Phụ (liên kết thanh toán với Công nợ Trả thầu phụ)
  relatedAdvanceId?: string; // FK → SubcontractorAdvanceProposal (phiếu chi tất toán đề xuất tạm ứng)
  employeeId?: string;       // Mã nhân viên (cho ứng lương salary_advance — đồng bộ Tạm ứng vào bảng lương CHÍNH XÁC theo mã, không ghép theo tên)
  supplierId?: string;       // Mã nhà cung cấp (FK → Supplier/NCC, thay cho recipient tên khi category = supplier_payment)
  proposerId?: string;       // Mã nhân viên người lập/đề xuất (FK → Employee, thay cho proposer tên)
  approverId?: string;       // Mã nhân viên người duyệt (FK → Employee, thay cho approver tên)
  source?: 'manual' | 'import' | 'auto'; // 'manual' = tạo thủ công từ "Tạo đề xuất chi mới", 'import' = nhập từ Excel
}

export interface ProjectContract {
  id: string;
  code: string;
  projectId: string;
  title: string;
  value: number;
  signedDate: string;
  status: 'draft' | 'active' | 'completed' | 'cancelled';
}

export interface MaterialDemand {
  id: string;
  projectId: string;
  name: string;
  unit: string;
  qty: number;
  estimatedPrice: number;
  supplier?: string;
  status: 'pending' | 'ordered' | 'received';
}

// Báo giá nội thất cấu hình & sản phẩm
export type ProductGroup =
  | 'kitchen_cabinet'
  | 'wardrobe'
  | 'tv_shelf'
  | 'bed'
  | 'shoe_cabinet'
  | 'desk'
  | 'document_cabinet'
  | 'reception_desk'
  | 'wall_decor'
  | 'custom';

export interface QuoteConfig {
  discountPercent: number;
  accessoryPercent: number; // Phụ kiện % cộng thêm hoặc tính tỷ lệ
  laborPercent: number;     // Nhân công %
  generalPercent: number;   // Chi phí chung %
  profitPercent: number;    // Lợi nhuận %
  wastagePercent: number;   // Hao hụt %
  vatPercent: number;       // % Thuế VAT
  vatIncluded?: boolean;    // đơn giá đã gồm VAT, không cộng thêm
  // Hợp đồng của lĩnh vực tự tạo (xem features/sectors/contractTemplate.ts)
  // Điều khoản & tiến độ thanh toán của báo giá lĩnh vực tự tạo (xem features/sectors/terms.ts)
  terms?: {
    duration: string;     // thời gian thực hiện (chữ)
    warranty: string;     // bảo hành (chữ)
    validDays: string;    // báo giá có hiệu lực bao nhiêu ngày
    startDate: string;    // ngày khởi công dự kiến (YYYY-MM-DD, có thể trống)
    endDate: string;      // ngày hoàn thành dự kiến
    payments: { id: string; label: string; percent: string }[];   // các đợt thanh toán, tổng 100%
  };
  contractBasis?: string;       // dấu vân tay báo giá lúc soạn hợp đồng
  contractApprovedBy?: string;
  contractApprovedAt?: string;
  // Người đại diện khách hàng (Bên A) trong Hợp đồng/Nghiệm thu/Thanh lý — đọc bởi
  // ContractDocument.tsx/AcceptanceDocument.tsx/LiquidationDocument.tsx cho cả placeholder
  // {{DAI_DIEN_KHACH_HANG}} lẫn khối chữ ký; mặc định lấy theo Tên khách hàng nếu bỏ trống.
  customerRepresentative?: string;
  // Thông tin Bên A chụp từ hồ sơ khách hàng lúc lập báo giá (lĩnh vực tự tạo), để hợp đồng kế thừa
  customerTaxCode?: string;
  /** Có = bản ghi này là PHỤ LỤC của một hợp đồng (lĩnh vực tự tạo). Giá trị phụ lục nằm ở totalAmount (âm khi giảm). */
  appendix?: {
    parentId: string;          // báo giá/hợp đồng gốc
    parentCode: string;
    no: number;                // số thứ tự phụ lục trong hợp đồng gốc
    direction: 'increase' | 'decrease';
    content: string;           // nội dung điều chỉnh
    reason?: string;
  };
  customerEmail?: string;
}

export interface QuoteItem {
  id: string;
  productGroup: ProductGroup;
  productName: string;
  qty: number;
  notes?: string;
  material?: string; // Chất liệu sản phẩm gốc từ Catalog
  unit?: string; // Đơn vị tính của sản phẩm
  unitPrice?: number; // Đơn giá được áp dụng cho sản phẩm
  ratioPercent?: string; // Tỷ lệ % đặc thù xây dựng hoặc khái toán

  // Các thông số kích thước, chung
  width?: number; // mét hoặc mm tùy chế độ, ta chuẩn hóa theo mét (m) dải bếp hay tủ quần áo
  height?: number;
  depth?: number;

  // Tủ bếp
  lowerCabinetLength?: number; // mét dài tủ dưới
  upperCabinetLength?: number; // mét dài tủ trên
  lowerCabinetMaterial?: string; // loại thùng: MDF/Plywood/Nhựa
  upperCabinetMaterial?: string;
  wingMaterial?: string; // Melamine, Acrylic, Laminate, Sơn
  stoneBrand?: string; // mặt đá
  glassType?: string; // kính bếp
  accessories?: string; // các phụ kiện kèm theo

  // Chế độ báo giá: 'quick' (mét dài) hoặc 'detail' (theo vật tư)
  pricingMethod: 'quick' | 'detail';

  // Chi tiết tính giá
  lowerCabinetUnitPrice?: number;
  upperCabinetUnitPrice?: number;
  stoneUnitPrice?: number;
  glassUnitPrice?: number;
  accessoryCost?: number;

  // Tính toán chi tiết (cho pricingMethod = 'detail')
  boardPanelsQty?: number; // số tấm ván
  boardPanelUnitPrice?: number;
  laborCost?: number;
  generalCost?: number;
  profitAmount?: number;
  wastageCost?: number;

  totalPrice: number;
  // Hình ảnh minh họa sản phẩm - thêm vào theo yêu cầu
  images?: string[];   // Mảng URL hình ảnh minh họa cho sản phẩm này
  // Lĩnh vực tự tạo, cách tính Cấu thành (pricingMethod 'detail'): vật tư / công thợ của một đơn vị hạng mục
  parts?: { id: string; name: string; unit: string; qty: string; price: string; wastage: string }[];
  // Cách tính Bóc khối lượng: phần, đơn giá vật tư / nhân công / hệ số và các dòng đo (số giữ dạng chữ đã gõ)
  takeoff?: { section: string; vatTu: string; nhanCong: string; heSo: string; measures: { id: string; name: string; soBP: string; dai: string; rong: string; cao: string; phu: string }[]; from?: string };
  // Cách tính Bảng tính tự tạo: bản sao các cột + công thức lúc lập và giá trị đã nhập
  sheet?: import('./features/sectors/engines/sheet').SheetData;
}

export interface Quote {
  id: string;
  code: string;
  customerId: string;
  projectId?: string;
  projectName?: string; // Tên dự án độc lập/vãng lai (nhập tay)
  chieuDai?: number;
  chieuRong?: number;
  soTang?: number;
  selectedHouseType?: string;
  donGiaKhaiToan?: number;
  nganSachNoiThat?: number;
  features?: string;
  minPrice?: number;
  maxPrice?: number;
  dienTichSan?: number;
  tongDienTichXayDung?: number;
  date: string;
  items: QuoteItem[];
  config: QuoteConfig;
  status: 'draft' | 'sent' | 'approved' | 'rejected';
  notes?: string;
  paymentTerms?: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  takeoffRows?: any[];
  companyLogoImg?: string;
  companyLogoText?: string;
  companySlogan?: string;
  companyAddressInfo?: string;
  companyContactInfo?: string;
  contractHtml?: string;
  acceptanceHtml?: string;
  liquidationHtml?: string;
  legalHtml?: string; // Hồ sơ pháp lý dự án (bản in đã lưu)
  finalQuoteHtml?: string;
  contractTemplate?: string;
  acceptanceTemplate?: string;
  liquidationTemplate?: string;
  // Hình ảnh minh họa cho báo giá - thêm vào theo yêu cầu
  images?: string[];   // Mảng URL hình ảnh minh họa cho báo giá (kích thước chung)
  thumbnail?: string;  // URL ảnh thu nhỏ
  // Optional subcontractor-contract fields (used by SubcontractorEstimator)
  subcontractorId?: string;
  subcontractorName?: string;
  taskId?: string;
  workName?: string;
  contractValue?: number;
  createdDate?: string;
  signedDate?: string;
  startDate?: string;
  endDate?: string;
  createdAt?: string;
  // Bên B fields
  hoTenB?: string;
  gioiTinhB?: string;
  ngaySinhB?: string;
  cccdB?: string;
  ngayCapB?: string;
  noiCapB?: string;
  diaChiB?: string;
  sdtB?: string;
  emailB?: string;
  mstCnB?: string;
  stkB?: string;
  nganHangB?: string;
  // Điều khoản fields
  moTaKqBanGiao?: string;
  diaDiemThucHien?: string;
  tyLeKhauTruTncn?: number;
  tienTamUng?: number;
  soNgayTamUng?: number;
  soNgayThanhToan?: number;
  dieuKhoanNghiemThu?: string;
  thoiGianBaoHanh?: string;
  tyLePhatCham?: number;
  mucPhatToiDa?: number;
}

export interface ChatAttachment {
  id: string;
  type: 'image' | 'file' | 'camera';
  name: string;
  url: string;
  size?: number;
  mimeType?: string;
}

export interface SalaryScale {
  id: string;             // Mã chi trả (Primary Key), vd: QLDHB1, KTTCB1, HCKTB1
  groupCode: string;      // Mã ngạch, vd: QLDH, KTTC, HCKT
  groupName: string;      // Tên ngạch, vd: QUẢN LÝ - ĐIỀU HÀNH
  groupDesc?: string;     // Mô tả/Mô tả ngạch, vd: Dành cho thành viên HĐQT...
  level: string;          // Bậc lương, vd: B1, B2...
  levelName: string;      // Tên bậc, vd: Bậc lương QLDHB1
  baseSalary: number;     // Lương cơ bản
  allocationRate: number; // Tỉ lệ phân bổ Lương HS theo LCB % (ví dụ: 80, 85, 90...)
  performanceSalary: number; // Lương Hiệu suất (ví dụ: baseSalary * allocationRate / 100)
  totalSalary: number;    // Tổng lương nếu đạt Hiệu suất 100% (ví dụ: baseSalary + performanceSalary)
  notes?: string;         // Ghi chú
}

export interface ProductCatalogItem {
  id: string; // Mã SP (Khóa chính tự sinh) e.g. "SP001"
  linhVuc: string; // Lĩnh vực
  danhMuc: string; // Danh mục
  tenSanPham: string; // Tên sản phẩm
  chatLieu?: string; // Chất liệu (optional for backward compatibility or default fallback)
  donVi: string; // Đơn vị
  donGiaThaiLan?: number | null; // Đơn giá Thái Lan (đ)
  donGiaAnCuong?: number | null; // Đơn giá An Cường (đ)
  donGiaPlywood?: number | null; // Đơn giá gỗ Plywood (đ)
  // Hình ảnh sản phẩm - thêm vào theo yêu cầu
  imageUrl?: string; // URL ảnh chính của sản phẩm
  galleryImages?: string[]; // Mảng URL ảnh thư viện của sản phẩm
}

export interface ProductPriceItem {
  id: string; // Mã đơn giá (Primary Key)
  productId: string; // Liên kết với ProductCatalogItem.id (Foreign Key)
  tenGia: string; // Tên phân loại giá, ví dụ: "Thái Lan", "An Cường", "Plywood", hoặc bất kì mức giá mới nào
  donGia: number; // Đơn giá tính theo đồng (đ)
  ghiChu?: string; // Ghi chú phân bổ
}

export interface ProductMaterialItem {
  id: string; // Mã chất liệu (Primary Key)
  productId: string; // Liên kết với ProductCatalogItem.id (Foreign Key)
  tenChatLieu: string; // Tên chất liệu
  ghiChu?: string; // Ghi chú chi tiết thêm
}

// ─── Accounting Product Catalog (Danh mục sản phẩm kế toán) ──────────────────
export interface AccountingProductItem {
  id: string;           // Mã SP — khóa chính tự sinh, vd: "SP001"
  tenSanPham: string;   // Tên sản phẩm
  donGia: number;       // Đơn giá (đ)
  donViTinh?: string;   // Đơn vị tính (vd: Cái, Mét, KG, Bộ...)
}

// ─── Sales Order (Đơn hàng bán) ──────────────────────────────────────────────
export interface SalesOrderItem {
  stt: number;          // Số thứ tự
  productId: string;    // FK → AccountingProductItem.id
  tenSanPham: string;   // Snapshot tên SP
  donViTinh: string;    // Đơn vị tính
  soLuong: number;      // Số lượng
  donGia: number;       // Đơn giá
  thanhTien: number;    // = soLuong × donGia
}

export interface SalesOrder {
  id: string;              // Mã đơn — DH-YYYYMMDD-XXXX
  customerId: string;      // FK → Customer.id
  customerName: string;    // Snapshot tên KH
  customerPhone: string;   // Snapshot SĐT
  customerAddress: string; // Snapshot địa chỉ
  items: SalesOrderItem[]; // Chi tiết sản phẩm
  tongTien: number;        // Tổng tiền đơn hàng
  thanhToanThucTe: number; // Số tiền đã thanh toán
  congNo: number;          // Công nợ = tongTien - thanhToanThucTe
  status: 'draft' | 'confirmed' | 'completed' | 'cancelled';
  receiptId?: string;      // FK → Receipt (liên kết phiếu thu)
  receiptAt?: string;      // Thời gian lập phiếu thu (ISO string)
  notes?: string;
  createdAt: string;
  createdBy: string;
}

// ─── Purchase Order (Đơn mua hàng) ─────────────────────────────────────────────
export interface PurchaseOrderItem {
  stt: number;          // Số thứ tự
  productId: string;    // FK → AccountingProductItem.id
  tenSanPham: string;   // Snapshot tên SP
  donViTinh: string;    // Đơn vị tính
  soLuong: number;      // Số lượng
  donGia: number;       // Đơn giá
  thanhTien: number;    // = soLuong × donGia
}

export interface PurchaseOrder {
  id: string;               // Mã đơn — PO-YYYYMMDD-XXXX
  supplierId: string;       // FK → Supplier.id
  supplierName: string;     // Snapshot tên NCC
  supplierPhone: string;    // Snapshot SĐT
  supplierAddress: string;  // Snapshot địa chỉ
  projectId?: string;        // FK → Project (để tổng hợp chi phí dự án)
  projectName?: string;      // Snapshot tên dự án / công trình
  items: PurchaseOrderItem[]; // Chi tiết sản phẩm
  tongTien: number;         // Tổng tiền đơn hàng
  thanhToanThucTe: number;  // Số tiền đã thanh toán
  congNo: number;           // Công nợ = tongTien - thanhToanThucTe
  status: 'draft' | 'confirmed' | 'completed' | 'cancelled';
  paymentId?: string;       // FK → Payment (liên kết phiếu chi)
  proposalId?: string;      // FK → material_proposals.id (nếu đơn tạo từ Đề Xuất Vật Tư)
  proposalCode?: string;    // Mã đề xuất nguồn (hiển thị trong Chi tiết đơn hàng)
  // Đơn nội bộ: vật tư lấy từ Kho có sẵn cho công trình (supplierId = WAREHOUSE_SOURCE_ID),
  // không phát sinh công nợ NCC — chỉ ghi nhận để tổng hợp chi phí công trình.
  fromWarehouse?: boolean;
  notes?: string;
  createdAt: string;
  createdBy: string;
}

// Sentinel supplierId đại diện nguồn "Kho có sẵn" (thay vì Nhà cung cấp thật) khi gán
// nguồn vật tư cho 1 dòng đề xuất, hoặc đánh dấu 1 PurchaseOrder là đơn nội bộ xuất từ
// kho cho công trình (không có công nợ). Dùng chung giữa MaterialCoordination và
// FinanceManagement — định nghĩa 1 nơi duy nhất để tránh lệch giá trị.
export const WAREHOUSE_SOURCE_ID = '__warehouse__';

// Sentinel projectId đại diện đề xuất "Đề Xuất Kho" (mua hàng từ NCC để nhập kho,
// không thuộc công trình nào — xem MaterialCoordination.tsx). Dùng chung với
// FinanceManagement để nhận diện đơn hàng thuộc luồng nhập kho khi cần đồng bộ
// ngược đơn giá vào Kho lúc sửa đơn giá ở tab Đơn Hàng.
export const WAREHOUSE_PROJECT_ID = '__warehouse_restock__';

// Số dư đầu kỳ Quỹ tiền mặt — bản ghi đơn (singleton). Số dư hiện tại được TÍNH từ
// openingBalance + tổng các Payment (category='cash_fund' cộng, paymentMethod='cash_fund'
// trừ) đã duyệt — không lưu số dư trực tiếp để tránh lệch dữ liệu.
export interface CashFundConfig {
  id: string;
  openingBalance: number;
  openingDate: string;
  updatedAt?: string;
  updatedBy?: string;
}

// ─── Archived Quote Types ─────────────────────────────────────────────────────
export interface ArchivedQuote {
  id: string;
  code: string;
  customerId: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  projectId?: string;
  projectName?: string;
  sector: 'furniture' | 'construction' | 'mechanical' | 'subcontractor' | `lv_${string}`;
  totalAmount: number;
  date: string;
  items: QuoteItem[];
  config: QuoteConfig;
  status: 'draft' | 'sent' | 'approved' | 'rejected';
  notes?: string;
  contractHtml?: string;
  acceptanceHtml?: string;
  liquidationHtml?: string;
  legalHtml?: string; // Hồ sơ pháp lý dự án (bản in đã lưu)
  finalQuoteHtml?: string;
  isApproved?: boolean;
  approvedAt?: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt?: string;
  // Subcontractor-specific fields (used across archive/supplier modules)
  subcontractorId?: string;
  subcontractorName?: string;
  workName?: string;
  contractValue?: number;
  creatorId?: string;
  creatorName?: string;
  proposalDate?: string;
  // Additional metadata from estimators
  discountPercent?: number;
  companyLogoImg?: string;
  companyLogoText?: string;
  companySlogan?: string;
  companyAddressInfo?: string;
  companyContactInfo?: string;
  // Hình ảnh minh họa cho báo giá - thêm vào theo yêu cầu
  images?: string[];   // Mảng URL hình ảnh minh họa cho báo giá (kích thước chung)
  thumbnail?: string;  // URL ảnh thu nhỏ
  // Optional metadata used by Kanban/archive views
  totalPrice?: number;
  _sectorType?: string;
  contractApproved?: boolean;
  acceptanceApproved?: boolean;
  liquidationApproved?: boolean;
  legalApproved?: boolean; // Hồ sơ pháp lý dự án đã duyệt
  taskId?: string;
  content?: string;
  name?: string;
  // Additional dynamic fields used by various views (e.g. day, month, year,
  // representative, phone, address, taxCode, startDate, endDate, signedLabel, signedDate)
  [key: string]: any;
}

// ─── Inventory Types ──────────────────────────────────────────────────────────
export interface InventoryItem {
  id: string;
  code: string;
  name: string;
  unit: string;
  qty: number;
  unitPrice: number;
  minAlert: number;
  location: string;
}

export interface WarehouseLog {
  id: string;
  time: string;
  type: 'in' | 'out';
  matName: string;
  qty: number;
  target: string;
  note: string;
}

export interface Supplier {
  id: string;
  name: string;
  representative: string;
  phone: string;
  email: string;
  address: string;
  company?: string;
  field: string;
  bankAccount: string;
  bankName: string;
  note: string;
  debt: number;
  region?: string;
  bankNo?: string;
  // Optional individual/contractor fields (used for subcontractor contracts)
  gender?: string;
  birthDate?: string;
  cccd?: string;
  cccdDate?: string;
  cccdPlace?: string;
  taxCode?: string;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  date: string;
  morningIn?: string;
  morningOut?: string;
  afternoonIn?: string;
  afternoonOut?: string;
  status: 'present' | 'absent' | 'late' | 'leave';
  notes?: string;
}

export interface LeaveRequest {
  id: string;
  empId: string;
  empName: string;
  type: string;
  fromDate: string;
  toDate: string;
  daysCount: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  submittedAt?: string;
  approverName?: string;
  approverId?: string;
  approverPosition?: string;
  isAttendanceCorrection?: boolean;
  shift?: 'morning' | 'afternoon';
  approvals?: ApprovalStep[]; // Chuỗi duyệt nhiều cấp từ matrix config
}

export interface SupplierPartner {
  id: string; // Mã Thầu Phụ
  name: string; // Tên Thầu Phụ
  representative: string; // Người Đại Diện (Họ tên Bên B)
  gender: string; // Giới tính Bên B ("Nam" | "Nữ")
  birthDate: string; // Ngày sinh Bên B
  cccd: string; // Số CCCD Bên B
  cccdDate: string; // Ngày cấp CCCD
  cccdPlace: string; // Nơi cấp CCCD
  address: string; // Địa Chỉ thường trú
  phone: string; // Điện Thoại Bên B
  email: string; // Email Bên B
  taxCode: string; // Mã số thuế cá nhân Bên B
  bankAccount: string; // Số tài khoản Bên B
  bankName: string; // Mở tại Ngân hàng
  field: string; // Lĩnh Vực
  note: string; // Ghi chú
  debt?: number; // Công nợ
  openingDebt?: number; // Công nợ đầu kỳ
  region?: string; // Legacy field
  bankNo?: string; // Interoperability with SubcontractorEstimator
}

export interface SubcontractorAdvanceProposal {
  id: string; // Mã Đề Xuất (DX-YYYYMMDD-XXXX)
  subcontractorId: string;
  subcontractorName: string;
  // Optional: Chi Nhà Cung Cấp / Thanh Toán Công Nợ không gắn dự án cụ thể — để
  // undefined (NULL), không phải '' (xem comment tại FinanceManagement.tsx nơi tạo proposal).
  projectId?: string;
  projectName: string;
  // Tùy chọn: Đề Xuất Nhanh (không gắn với 1 công việc cụ thể) để trống — cột
  // task_id có khóa ngoại tới tasks(id), '' không hợp lệ (chỉ NULL/undefined
  // mới được FK bỏ qua). Xem FinanceManagement.tsx handleQuickProposalSubmit.
  taskId?: string;
  taskName: string;
  amount: number; // Số Tiền Đề Xuất Tạm Ứng (VNĐ)
  reason: string; // Diễn Giải
  approver: string; // Người Xét Duyệt (Default: "Ban Giám Đốc")
  creator: string; // Người Lập Phiếu (Default: "Kế Toán")
  status: 'pending_approval' | 'pending_payment' | 'awaiting_voucher_update' | 'rejected' | 'completed'; // Chờ Duyệt, Chờ Lập Phiếu, Cập Nhật Chứng Từ, Từ Chối, Hoàn Thành
  date: string; // YYYY-MM-DD
  proposalDate?: string; // Ngày đề xuất
  type?: 'subcontractor_advance' | 'project_expense_proposal' | 'salary_advance' | 'supplier_payment_proposal' | 'cash_fund_deposit' | 'other_expense_proposal';
  creatorName?: string;
  approverName?: string;
  settlerId?: string;
  settlerName?: string;
  paymentId?: string; // Mã phiếu chi đã lập (sinh khi Người quyết toán lập phiếu thành công)
  approvedAmount?: number; // Số tiền duyệt chi (người xét duyệt nhập; Người lập phiếu dựa vào đây). Giữ amount làm Số tiền đề xuất tham chiếu lịch sử.
  rejectedAt?: string; // ISO timestamp lúc bị Từ Chối (dùng để tự động xóa sau 30 ngày trong Thùng rác)
  payCreatorId?: string;   // Người lập phiếu chi (Kế toán thực hiện "Lập Phiếu") — ghi nhận riêng
  payCreatorName?: string; // Tên người lập phiếu chi
  // projectId/projectName: công trình mà DÒNG chi tiêu này thuộc về — cho phép
  // 1 đề xuất "Chi phí Công trình" gom nhiều khoản chi của CÙNG 1 người nhận
  // (nhân viên) nhưng thuộc các công trình khác nhau, thay vì gán cứng đối
  // tượng nhận = tên công trình (không hợp lý vì công trình không "nhận tiền").
  expenseItems?: { id: string; item: string; amount: number; note: string; projectId?: string; projectName?: string }[];
  approvals?: ApprovalStep[]; // Chuỗi duyệt nhiều cấp từ matrix config
  // CHỈ dùng cho đề xuất "Chi Nhà Cung Cấp" (supplier_payment_proposal): các Đơn Mua Hàng (PO)
  // mà khoản chi này thanh toán. Kế toán chọn khi lập đề xuất (số tiền dự kiến trả cho từng
  // đơn); khi "Lập phiếu" hệ thống trừ vào thanhToanThucTe/congNo của từng PO rồi ghi lại
  // SỐ TIỀN THỰC ÁP DỤNG vào chính mảng này — để xóa phiếu chi thì hoàn lại đúng từng đơn.
  // Không chọn đơn nào = trả công nợ chung (đầu kỳ/không theo đơn) như trước đây.
  purchaseOrderAllocations?: { purchaseOrderId: string; amount: number }[];
}
export interface Liability {
  id: string;
  name: string;
  category: 'Thầu Phụ' | 'Nhà Cung Cấp' | 'Khác';
  value: number;
  paid: number;
  date?: string;           // Ngày phát sinh / ghi nhận công nợ (YYYY-MM-DD) — dùng cho lọc theo ngày
  paidAt?: string;         // Thời gian thanh toán gần nhất (ISO string)
  remaining?: number;
  notes?: string;
  salesOrderId?: string;   // Liên kết với đơn hàng bán
  relatedAdvanceId?: string; // Liên kết với Đề xuất tạm ứng thầu phụ
  subcontractorId?: string;  // Liên kết với thầu phụ
  recordedPurchaseOrderIds?: string[]; // Các mã Đơn mua hàng (PO) đã ghi nhận vào công nợ này
  isAuto?: boolean;          // Tạo tự động từ phiếu chi tạm ứng thầu phụ
  isOpeningDebt?: boolean;   // Số dư đầu kỳ từ Công Nợ đầu kỳ (Khách Hàng / Thầu Phụ / NCC)
  openingDebt?: number;      // Công nợ đầu kỳ (cột "Công Nợ Đầu Kỳ"; căn cứ tính Còn lại khi balanceBasis = 'opening')
  balanceBasis?: 'opening' | 'contract'; // Căn cứ tính Còn lại: 'opening' = Công Nợ Đầu Kỳ, 'contract' = Giá Trị (VNĐ)
}

// ─── Chat Group Types ────────────────────────────────────────────────────────
export interface ChatGroup {
  id: string;
  name: string;
  avatar: string;
  color: string;
  memberIds: string[];
  createdBy: string;
  createdAt: string;
  isAuto?: boolean;   // true = phòng ban tự động, false = user tạo
  department?: string; // chỉ cho auto rooms
  pinned?: boolean;
  taskId?: string; // Liên kết với công việc con
  projectId?: string;
}

// ─── Conversation & Chat Message Types ────────────────────────────────────────
export interface Conversation {
  id: string;
  type: 'personal' | 'group' | 'task';  // personal = 1-1, group = tự tạo, task = từ công việc con
  name: string;
  avatar: string;
  color: string;
  participantIds: string[];
  createdBy: string;
  createdAt: string;
  lastMessageAt?: string;
  unreadCount: number; // Số tin chưa đọc của NGƯỜI DÙNG HIỆN TẠI (đã resolve từ unreadCounts theo currentUser)
  unreadCounts?: Record<string, number>; // Map đầy đủ theo TỪNG userId — dùng nội bộ (chatStore.ts) khi ghi lên Supabase
  lastMessage?: { content: string; senderId: string; senderName: string; createdAt: string; deleted?: boolean } | null;
  taskId?: string;
  projectId?: string;
  pinned?: boolean;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderRole?: string;
  content: string;
  createdAt: string;
  read: boolean;
  attachments?: ChatAttachment[];
  system?: boolean;
  edited?: boolean;       // Đã chỉnh sửa
  editedAt?: string;      // Thời gian chỉnh sửa
  deleted?: boolean;      // Đã xóa (soft delete)
  deletedAt?: string;     // Thời gian xóa
  pinned?: boolean;       // Đã ghim
  readBy?: string[];      // Danh sách userId đã xem tin nhắn (chỉ ghi cho tin người khác gửi)
  replyTo?: {             // Trả lời tin nhắn nào
    id: string;
    senderName: string;
    content: string;
  };
  mentions?: string[];    // Danh sách tên người được @tag
  reactions?: {           // Phản ứng cảm xúc: mỗi emoji nhóm các user đã thả
    emoji: string;
    users: string[];      // Danh sách userId đã thả emoji này
  }[];
  relatedEntity?: {       // Thực thể liên quan để điều hướng (task, project, mission, leave, payment, advance, travel_expense)
    type: 'task' | 'project' | 'mission' | 'leave' | 'payment' | 'advance' | 'travel_expense' | 'material';
    id: string;
    // THẺ VIỆC/ĐỀ XUẤT hiện trong khung chat (gửi từ tab Việc của tôi): có nút Nhận việc / Duyệt / Từ chối / Mở ngay trong tin nhắn.
    // key = khóa mục của "Việc của tôi" (vd task:<id>, ap:ad:<id>) để tra trạng thái và hành động HIỆN TẠI của người xem.
    card?: { kind: 'task' | 'approval'; key: string; title: string; sub?: string; amount?: number; chip?: string };
  };
}

export interface Toast {
  id: string;
  title: string;
  message: string;
  type?: 'success' | 'info' | 'warning' | 'error';
  duration?: number;
}

export interface AppContentProps {
  toasts: Toast[];
  setToasts: React.Dispatch<React.SetStateAction<Toast[]>>;
  addToast: (toast: Omit<Toast, 'id' | 'duration'>) => void;
  removeToast: (id: string) => void;
  employees: Employee[];
  setEmployees: React.Dispatch<React.SetStateAction<Employee[]>>;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  company?: string;
  type?: 'individual' | 'organization'; // Loại khách hàng: Cá nhân / Tổ chức
  representative?: string; // Người đại diện (Nếu là Tổ chức)
  taxOrIdNumber?: string; // MST/CMND (kiểu số)
  notes?: string; // Ghi chú
  openingDebt?: number; // Công nợ đầu kỳ
  balanceBasis?: 'opening' | 'contract'; // Căn cứ tính Còn phải thu ở mức Chủ đầu tư: 'opening' = Công Nợ Đầu Kỳ, 'contract' = Giá Trị HĐ
}
