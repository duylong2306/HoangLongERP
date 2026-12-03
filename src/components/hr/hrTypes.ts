// ─── Core HRM types & interfaces ───────────────────────────────────────
// Tách từ HumanResourcesManagement.tsx để dễ bảo trì.

import type { PunchMeta } from '../../lib/attendanceMeta';

export interface Role {
  id: string;
  name: string;
  description: string;
  permissions: {
    [moduleCode: string]: {
      view: boolean;
      create: boolean;
      edit: boolean;
      delete: boolean;
    }
  };
  memberIds: string[];
}

/**
 * Toàn bộ mã phân hệ (module code) hiển thị trong ma trận "Phân Quyền Nhóm Vai Trò" (RolesTab.tsx).
 * Dùng chung ở đây để nơi tạo nhóm vai trò mới (handleAddRole trong HumanResourcesManagement.tsx) gán
 * quyền mặc định đúng khớp với danh sách phân hệ thật — trước đây 2 nơi dùng 2 danh sách mã khác
 * nhau (lệch do đã refactor ma trận phân quyền nhưng quên cập nhật nơi tạo nhóm), khiến nhóm vai trò
 * mới tạo gần như không có quyền Xem ở đa số phân hệ thật (bao gồm cả Dashboard, Dữ liệu nhân sự/kế
 * toán, toàn bộ Kho & Vật Tư, Thầu Phụ, Thư Viện, Cài Đặt Hệ Thống) trong khi lại set quyền cho vài mã
 * không tồn tại (VD: 'tasks', 'reports'). Nếu thêm/bớt phân hệ trong RolesTab.tsx, hãy cập nhật cả ở đây.
 */
export const ERP_MODULE_CODES: string[] = [
  // Phòng Tổng Hợp: director_dashboard = tab "Tổng Hợp"; 5 mã còn lại = các tab phòng ban (cho phép phân quyền xem riêng từng tab)
  'director_office', 'director_dashboard', 'director_projects', 'director_hr', 'director_finance', 'director_warehouse', 'director_subcontractor',
  'project_office', 'projects_construction', 'projects_furniture', 'projects_mechanical',
  'hr_office', 'employees', 'hr_data',
  'accounting_office', 'finance', 'finance_data',
  'warehouse_office', 'material_coordination', 'warehouse_suppliers', 'warehouse_management',
  'subcontractor_office', 'subcontractor_management',
  'library_office', 'quotes_construction', 'quotes', 'quotes_mechanical', 'quotes_subcontractor',
  'system_office', 'settings_accounts', 'settings_roles', 'settings',
];

export interface HRMProps {
  currentUser: any;
  projects?: any[];
  customers?: any[];
  tasks?: any[];
  defaultSubTab?: string;
  hideSidebar?: boolean;
  systemConfig: import('../../types').SystemConfig; // Add SystemConfig here
}

export interface TravelAllowanceNorm {
  id: string;
  code: string; // MÃ CTP
  content: string; // Nội dung
  quantity: number; // Số lượng
  unitPrice: number; // Đơn giá
  notes: string; // Ghi chú
}

export interface EmployeeProfile {
  id: string;
  name: string;
  gender: string;
  dob: string;
  phone: string;
  email: string;
  cccd: string;
  cccdIssuedDate?: string;
  cccdIssuedPlace?: string;
  address: string;
  currentAddress?: string;
  emergencyContact: string;
  department: string;
  position: string;
  startDate: string;
  contractType: string;
  contractDurationMonths?: number; // Thời hạn HĐ (tháng) - chỉ dùng khi HĐ Có thời hạn
  status: 'working' | 'leave' | 'retired' | 'director_board';
  phepNam?: number;
  bankAccount: string;
  bankName: string;
  docsCount: number;
  education?: string;
  salaryCode?: string;
  bhxhBookNo?: string;
  bhxhSalary?: number;
  bhxhRate?: number;
  taxPersonalRelief?: number;
  dependentCount?: number;
  bhxhDate?: string;
  hasSystemAccount?: boolean; // Đã tạo tài khoản hệ thống (hl_erp_employees) chưa
}

export interface Holiday {
  id: string;
  date: string;
  name: string;
}

export interface LeaveCoefficient {
  id: string; // Mã HSCC (Khóa chính)
  type: string;
  isAuto: boolean;
  coefficient: number;
}

export interface PerformanceCriterion {
  id: string;
  category: 'readiness' | 'progress' | 'reporting';
  content: string;
}

export interface DepartmentCriteria {
  id: string;
  departmentCode: string; // A, B, C_KE_TOAN, C_KINH_DOANH, E
  departmentName: string;
  criteria: PerformanceCriterion[];
}

export interface AttendanceLog {
  id: string;
  empId: string;
  empName: string;
  date: string;
  timeInS: string;
  timeOutS: string;
  timeInC: string;
  timeOutC: string;
  timeInOT: string;
  timeOutOT: string;
  method: string;
  status: 'valid' | 'missing' | 'late' | 'excused' | 'unexcused' | 'invalid';
  otHours: number;
  notes: string;
  approvedBy?: string;
  // Ảnh + tọa độ CŨ: chỉ 1 cặp vào/ra cho cả ngày (lượt chấm sau ghi đè lượt trước).
  // Giữ lại cho dữ liệu lịch sử & các màn hình chưa nâng cấp.
  photoIn?: string;
  photoOut?: string;
  locationIn?: string;
  coordsIn?: string;
  locationOut?: string;
  coordsOut?: string;
  /** Ảnh + tọa độ RIÊNG cho từng lượt chấm: Vào/Ra sáng, chiều, tăng ca (cột jsonb punch_meta). */
  punchMeta?: PunchMeta;
  isLocked?: boolean;
  statusMsg?: string;
  leaveSymbol?: string;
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
}

export interface PayrollItem {
  id: string;
  bluCode: string;
  empId: string;
  empName: string;
  month: string;
  baseSalary: number;
  performanceSalary?: number;
  kpiScore: number;
  kpiBonus: number;
  salaryPerDay?: number;
  daySalary?: number;
  workedDays: number;
  otSunday: number;
  otSundaySalary: number;
  otHoliday: number;
  otHolidaySalary: number;
  otHours: number;
  otCount: number;
  otHoursSalary?: number;
  expenses: number;
  bonusHoliday: number;
  bonusCreative: number;
  totalIncome: number;
  insurance: number;
  otherDeductions: number;
  advances: number;
  netSalary: number;
  status: 'unpaid' | 'paid';
  allowance?: number;
  tax?: number;
  kpiMaxAllowed?: number;
  monthlySalary?: number;
  otHourlySalary?: number;
  otAllowance?: number;
  taxableIncome?: number;
  taxableNetIncome?: number;
  // ─── Thuế TNCN & Giảm trừ gia cảnh (theo đúng công thức sheet "LƯƠNG OK" của
  // file BẢNG LƯƠNG, NHÂN SỰ) ─────────────────────────────────────────────
  // Thu nhập miễn thuế = toàn bộ tiền tăng ca (CN/Lễ + ngoài giờ) — theo đúng
  // công thức gốc, không tách riêng phần chênh lệch.
  taxExemptIncome?: number;
  // Giảm trừ bản thân — snapshot từ employee.taxPersonalRelief tại thời điểm tính.
  personalDeduction?: number;
  // Số người phụ thuộc — snapshot từ employee.dependentCount tại thời điểm tính.
  dependentCount?: number;
  // Giảm trừ người phụ thuộc = dependentCount × 6.200.000đ (đúng theo sheet gốc).
  dependentDeduction?: number;
  // Ghi chú theo TỪNG DÒNG hạng mục lương trên phiếu lương (key = tên hạng mục,
  // vd "baseSalary", "otWeekend"...), hiển thị cạnh dòng tương ứng khi in phiếu.
  lineNotes?: Record<string, string>;
  // Đã "Khóa kỳ & Phát phiếu lương" chưa — khi true, cho phép tải toàn bộ phiếu
  // lương (.zip) của kỳ này. lockedAt dùng làm ngày lập mặc định in trên phiếu
  // lương (thay vì ngày cố định "15 tháng sau" trước đây).
  locked?: boolean;
  lockedAt?: string;
}

export interface KpiMetric {
  id: string;
  name: string;
  group: 'office' | 'project' | 'factory' | 'sale';
  weight: number;
  target: string;
  actual: string;
  score: number;
}

export interface BusinessTrip {
  id: string;
  empName: string;
  destination: string;
  purpose: string;
  fromDate: string;
  toDate: string;
  status: 'pending' | 'approved' | 'active' | 'completed';
  estimatedCost: number;
  advanceAmount: number;
  settledCost: number;
  settleStatus: 'draft' | 'pending' | 'settled';
}

export interface SOPDocument {
  id: string;
  title: string;
  category: string;
  author: string;
  date: string;
  excerpt: string;
}

export interface EmployeeErrorLog {
  id: string;
  employeeId: string;
  employeeName: string;
  departmentCode: string;
  departmentName: string;
  criterionId: string;
  criterionContent: string;
  category: 'readiness' | 'progress' | 'reporting';
  date: string; // YYYY-MM-DD
  notes?: string;
  severity?: 'low' | 'medium' | 'high';
  images?: string[];
}
