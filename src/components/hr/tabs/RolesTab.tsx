import React, { useState, useEffect, useMemo } from 'react';
import { Users, Plus, Lock, Trash2, Shield, Settings, X, Unlock, ChevronDown, FileText, Building, Factory, Truck, AlertCircle, CheckCircle } from 'lucide-react';
import { Role, EmployeeProfile } from '../hrTypes';
import ProjectPermissionModal, { actionLabelOf } from './ProjectPermissionModal';
import { employeesToCleanAfterGroupDelete } from '../../../lib/roleGroupCleanup';
import { diffProjectPosition, diffRoleGroups, diffApproval, diffTaskMatrix, recordPermissionAudit } from '../../../lib/permissionAudit';
import HelpTip from '../../ui/HelpTip';
import { moduleHelp, APPROVAL_DOC_HELP } from '../../../lib/permissionHelp';
import PermissionAuditLog from './PermissionAuditLog';
import TaskPermissionEditor, { TASK_ACTION_LABELS } from './TaskPermissionEditor';
import { ProjectPermissionMatrix } from '../hrProjectPermissions';
import { Employee, HrmRoleGroup, HrmApprovalConfig } from '../../../types';
import SaveActionBar from '../../ui/SaveActionBar';
import { countRoleGroupChanges, countProjectMatrixChanges, countJsonChanges, countTaskMatrixChanges } from '../../../lib/permissionDraftDiff';
import { loadApprovalConfig, syncApprovalConfigFromDb, saveApprovalConfig, saveDefaultSnapshot, loadDefaultSnapshot, useNotification, hasModulePermission, ApprovalPermission, setRoleGroupsCache, setApprovalConfigCache, encodeApprovalApprovers, getRoleGroupKind, withRoleGroupKind, ROLE_GROUP_KIND_LABELS, RoleGroupKind } from '../../../context';
import { loadProjectPermissions, syncProjectPermissionsFromDb, saveProjectPermissions } from '../hrProjectPermissions';
import { loadTaskPermissionMatrix, syncTaskPermissionsFromCloud, saveTaskPermissionMatrix, DEFAULT_TASK_PERMISSIONS, TaskPermissionMatrix } from '../hrTaskPermissions';
import { dbService } from '../../../lib/dbService';
import SearchableMultiSelect from '../../SearchableMultiSelect';
import { getCustomSectors } from '../../../features/sectors/customSectors';
import { sectorPermissionCode, quotePermissionCode, FORM_TEMPLATE_CODE, CALC_SHEET_CODE } from '../../../features/sectors/access';
import { isDemoEnabled } from '../../../features/sectors/rollout';

// Id các nhóm Admin luôn full quyền, không cho sửa checkbox. 'role_admin' là id quy ước cũ;
// 'role_superadmin' là id THẬT của nhóm "Siêu Admin (Super Admin)" trong dữ liệu đang chạy — trước đây
// chỉ kiểm tra 'role_admin' nên nhóm Siêu Admin thật KHÔNG được coi là admin: checkbox của nó sửa
// được tự do như mọi nhóm khác.
const ADMIN_ROLE_IDS = ['role_admin', 'role_superadmin'];
// Id các nhóm vai trò không cho xóa qua nút "Xóa nhóm" (gồm 2 nhóm admin ở trên, cộng các nhóm hệ
// thống quy ước khác). Trước đây thiếu 'role_superadmin' nên nút "Xóa nhóm" vẫn hiện cho nhóm Siêu
// Admin thật, có thể vô tình xóa mất nhóm quản trị cao nhất của hệ thống.
const PROTECTED_ROLE_IDS = [...ADMIN_ROLE_IDS, 'role_accounting', 'role_office'];

export interface RolesTabProps {
  roles: Role[];
  setRoles: (v: any) => void;
  selectedRoleId: string;
  setSelectedRoleId: (v: any) => void;
  showAddRoleModal: boolean;
  setShowAddRoleModal: (v: any) => void;
  newRoleName: string;
  setNewRoleName: (v: any) => void;
  newRoleDesc: string;
  setNewRoleDesc: (v: any) => void;
  roleSearchQuery: string;
  setRoleSearchQuery: (v: any) => void;
  selectedTempEmpIds: string[];
  setSelectedTempEmpIds: React.Dispatch<React.SetStateAction<string[]>>;
  isRoleDropdownOpen: boolean;
  setIsRoleDropdownOpen: (v: any) => void;
  confirmRemoveMember: { roleId: string; empId: string } | null;
  setConfirmRemoveMember: (v: any) => void;
  employees: EmployeeProfile[];
  syncHrmPermissionsToApp: (v: any) => void;
  onSaveProjectPermissions: (matrix: ProjectPermissionMatrix) => void;
  currentUser: Employee;
  allEmployees: Employee[];
}

export default function RolesTab(props: RolesTabProps) {
  const {
    roles,
    setRoles,
    selectedRoleId,
    setSelectedRoleId,
    showAddRoleModal,
    setShowAddRoleModal,
    newRoleName,
    setNewRoleName,
    newRoleDesc,
    setNewRoleDesc,
    roleSearchQuery,
    setRoleSearchQuery,
    selectedTempEmpIds,
    setSelectedTempEmpIds,
    isRoleDropdownOpen,
    setIsRoleDropdownOpen,
    confirmRemoveMember,
    setConfirmRemoveMember,
    employees,
    syncHrmPermissionsToApp,
    onSaveProjectPermissions,
    currentUser,
    allEmployees,
  } = props;

  // ─── Top-level tab: Phân Quyền Nhóm Vai Trò | Quyền Dự Án | Quyền Phê Duyệt ──────
  const [roleMainTab, setRoleMainTab] = React.useState<'group' | 'task' | 'taskperm' | 'approval' | 'audit'>('group');

  // ─── Internal sub-tab within "Phân Quyền Nhóm Vai Trò" ──────────────
  const [roleGroupTab, setRoleGroupTab] = React.useState<'permissions' | 'members'>('permissions');

  // Danh sách loại hồ sơ cần phê duyệt (nhóm theo hồ sơ dự án và hồ sơ nhân sự)
  const approvalDocumentTypes = React.useMemo(() => ([
    { type: 'quotation', label: 'Báo Giá', group: 'Hồ Sơ Dự Án' },
    { type: 'contract', label: 'Hợp Đồng', group: 'Hồ Sơ Dự Án' },
    { type: 'acceptance', label: 'Nghiệm Thu', group: 'Hồ Sơ Dự Án' },
    { type: 'liquidation', label: 'Thanh Lý', group: 'Hồ Sơ Dự Án' },
    { type: 'material_coordinator', label: 'Người Điều Phối Vật Tư', group: 'Hồ Sơ Dự Án' },
    { type: 'material_approver', label: 'Người Xét Duyệt Vật Tư', group: 'Hồ Sơ Dự Án' },
    { type: 'leave', label: 'Đơn Xin Nghỉ Phép', group: 'Hồ Sơ Nhân Sự' },
    { type: 'salary_advance', label: 'Tạm Ứng Lương Nhanh', group: 'Hồ Sơ Nhân Sự' },
    { type: 'travel_expense', label: 'Công Tác Phí', group: 'Hồ Sơ Nhân Sự' },
    { type: 'payroll', label: 'Phiếu Lương', group: 'Hồ Sơ Nhân Sự' },
    { type: 'finance_expense_proposal', label: 'Đề Xuất Chi Phí', group: 'Tài Chính - Kế Toán' },
    { type: 'finance_advance_proposal', label: 'Tạm Ứng Thầu Phụ', group: 'Tài Chính - Kế Toán' },
  ]), []);

  // ─── Draft states cho cơ chế Manual Save (Mỗi tab ≠ nhau) ──────────────
  const [draftRoles, setDraftRoles] = React.useState(() => [...roles]);
  const [draftMatrix, setDraftMatrix] = React.useState(() => loadProjectPermissions());
  const [savedMatrix, setSavedMatrix] = React.useState(() => loadProjectPermissions());
  const [draftApprovalConfig, setDraftApprovalConfig] = React.useState<ApprovalPermission[]>(() => loadApprovalConfig());
  const [savedApprovalConfig, setSavedApprovalConfig] = React.useState<ApprovalPermission[]>(() => loadApprovalConfig());

  // Đồng bộ draftRoles khi roles thay đổi từ parent (thêm/xóa ở modal ngoài)
  React.useEffect(() => {
    setDraftRoles([...roles]);
  }, [roles]);

  // Cờ hiển thị chưa lưu (để hiện badge)
  const groupChanged = React.useMemo(() => JSON.stringify(draftRoles) !== JSON.stringify(roles), [draftRoles, roles]);
  const projectChanged = React.useMemo(() => JSON.stringify(draftMatrix) !== JSON.stringify(savedMatrix), [draftMatrix, savedMatrix]);
  const approvalChanged = React.useMemo(() => JSON.stringify(draftApprovalConfig) !== JSON.stringify(savedApprovalConfig), [draftApprovalConfig, savedApprovalConfig]);
  // Số thay đổi CHƯA LƯU của từng tab chính (hiện nhãn đỏ trên tên tab + trong thanh Lưu) — để người dùng biết còn bao nhiêu ô phải bấm Lưu mới có hiệu lực.
  // Tab Quyền Dự Án gồm 2 phần: "Theo vị trí" (draftMatrix, do component này giữ) và "Vai trò nhóm HRM" (nháp nằm trong ProjectPermissionModal → báo lên qua rgUnsaved).
  const [rgUnsaved, setRgUnsaved] = React.useState(0);
  const groupCount = React.useMemo(() => countRoleGroupChanges(draftRoles as any, roles as any), [draftRoles, roles]);
  const projectCount = React.useMemo(() => countProjectMatrixChanges(draftMatrix as any, savedMatrix as any) + rgUnsaved, [draftMatrix, savedMatrix, rgUnsaved]);
  const approvalCount = React.useMemo(() => countJsonChanges(draftApprovalConfig, savedApprovalConfig), [draftApprovalConfig, savedApprovalConfig]);
  // Quyền Công việc (ma trận hrTaskPermissions): bản nháp + bản đã lưu. Trước đây KHÔNG có màn hình chỉnh — cả 2 công ty dùng mặc định trong code.
  const [draftTask, setDraftTask] = React.useState<TaskPermissionMatrix>(() => JSON.parse(JSON.stringify(loadTaskPermissionMatrix())));
  const [savedTask, setSavedTask] = React.useState<TaskPermissionMatrix>(() => JSON.parse(JSON.stringify(loadTaskPermissionMatrix())));
  const taskCount = React.useMemo(() => countTaskMatrixChanges(draftTask, savedTask), [draftTask, savedTask]);
  const taskChangedRef = React.useRef(false);
  taskChangedRef.current = taskCount > 0;
  React.useEffect(() => {
    // Nạp từ cloud khi mở; sự kiện cập nhật chỉ tải lại khi KHÔNG có thay đổi chưa lưu (cùng cách với Quyền Dự Án / Phê Duyệt)
    const nap = () => { const m = JSON.parse(JSON.stringify(loadTaskPermissionMatrix())); setDraftTask(m); setSavedTask(JSON.parse(JSON.stringify(m))); };
    syncTaskPermissionsFromCloud().then(nap);
    const onUpdated = () => { if (!taskChangedRef.current) nap(); };
    window.addEventListener('hl-task-permissions-updated', onUpdated);
    return () => window.removeEventListener('hl-task-permissions-updated', onUpdated);
  }, []);
  // Đổi tab chính: nháp "Vai trò nhóm HRM" nằm trong màn hình con nên rời tab Quyền Dự Án là MẤT nháp đó → hỏi lại nếu còn thay đổi chưa lưu.
  // (Nháp "Theo vị trí"/nhóm vai trò/phê duyệt nằm ở component này nên giữ nguyên khi đổi tab.) Trả về true nếu được phép đổi.
  const requestMainTab = (next: 'group' | 'task' | 'taskperm' | 'approval' | 'audit'): boolean => {
    if (roleMainTab === 'task' && next !== 'task') {
      if (rgUnsaved > 0 && !window.confirm(`Bạn còn ${rgUnsaved} thay đổi CHƯA LƯU ở "Vai trò nhóm HRM". Rời tab này sẽ MẤT các thay đổi đó.\n\nVẫn rời đi?`)) return false;
      setRgUnsaved(0);
    }
    setRoleMainTab(next);
    return true;
  };
  const unsavedBadge = (n: number) => n > 0
    ? <span style={{ color: '#ffffff' }} className="ml-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black" title={`${n} thay đổi chưa lưu`}>{n}</span>
    : null;

  // Ref theo dõi cờ "chưa lưu" để đọc được giá trị MỚI NHẤT bên trong listener
  // sự kiện (đăng ký 1 lần lúc mount, dep []) mà không phải re-subscribe mỗi
  // lần draft đổi.
  const approvalChangedRef = React.useRef(approvalChanged);
  React.useEffect(() => { approvalChangedRef.current = approvalChanged; }, [approvalChanged]);
  const projectChangedRef = React.useRef(projectChanged);
  React.useEffect(() => { projectChangedRef.current = projectChanged; }, [projectChanged]);

  // Sync Quyền Phê Duyệt từ Supabase khi mount (localStorage có thể trống trên browser mới)
  React.useEffect(() => {
    const loadApproval = () => syncApprovalConfigFromDb().then((dbConfigs) => {
      if (dbConfigs.length > 0) {
        setDraftApprovalConfig(dbConfigs);
        setSavedApprovalConfig(JSON.parse(JSON.stringify(dbConfigs)));
      }
    });
    loadApproval();
    // Trước đây chỉ tải 1 lần lúc mount, không nghe sự kiện nào — cấu hình
    // Quyền Phê Duyệt do người khác sửa ở tab/máy khác không tự cập nhật ở
    // đây. CHỈ tự tải lại khi form KHÔNG có thay đổi chưa lưu (approvalChangedRef)
    // — tránh ghi đè mất chỉnh sửa đang dang dở của người đang thao tác.
    const handleApprovalUpdated = () => {
      if (approvalChangedRef.current) return;
      loadApproval();
    };
    window.addEventListener('hl-hrm-approval-config-updated', handleApprovalUpdated);
    return () => window.removeEventListener('hl-hrm-approval-config-updated', handleApprovalUpdated);
  }, []);

  // Sync Quyền Dự Án từ Supabase khi mount
  React.useEffect(() => {
    const loadProject = () => syncProjectPermissionsFromDb().then((cloudMatrix) => {
      setDraftMatrix(cloudMatrix);
      setSavedMatrix(JSON.parse(JSON.stringify(cloudMatrix)));
    });
    loadProject();
    // Cùng lý do như Quyền Phê Duyệt ở trên — chỉ tự tải lại khi KHÔNG có thay
    // đổi chưa lưu (projectChangedRef).
    const handleProjectUpdated = () => {
      if (projectChangedRef.current) return;
      loadProject();
    };
    window.addEventListener('hl-project-permissions-updated', handleProjectUpdated);
    return () => window.removeEventListener('hl-project-permissions-updated', handleProjectUpdated);
  }, []);

  // Save handlers
  const { addToast } = useNotification();
  // QUYỀN TRUY CẬP TRANG PHÂN QUYỀN: trước đây không kiểm tra gì — chỉ cần thấy menu là mở và SỬA được (xem legacyRoleTabs.ts).
  // Xem trang cần quyền Xem phân hệ "Phân Quyền Và Vai Trò" (settings_roles); lưu/xóa/tạo cần quyền Sửa. Quản trị viên / Siêu Admin luôn có.
  const coQuyenXem = hasModulePermission(currentUser?.id, 'settings_roles', 'view');
  const coQuyenSua = hasModulePermission(currentUser?.id, 'settings_roles', 'edit');
  // Số thành viên THẬT của nhóm: bỏ các mã không còn nhân viên nào (VD nhóm ảo "Siêu Admin" luôn chứa 3 mã cố định emp_admin/NV_ADMIN/admin dù chỉ có 1 người thật).
  const soThanhVienThat = (r: { memberIds?: string[] }) => {
    const ids = r.memberIds || [];
    return (employees || []).length === 0 ? ids.length : ids.filter(id => (employees as any[]).some(e => e.id === id)).length;
  };
  const chanNeuKhongCoQuyenSua = (): boolean => {
    if (coQuyenSua) return false;
    addToast({ title: '⛔ Không đủ quyền', message: 'Bạn không có quyền "Sửa" ở phân hệ Phân Quyền Và Vai Trò.', type: 'warning' });
    return true;
  };
  // Người đang thao tác — ghi vào nhật ký thay đổi phân quyền
  const auditActor = React.useMemo(() => ({ id: currentUser?.id, name: currentUser?.name }), [currentUser?.id, currentUser?.name]);

  const handleSaveGroup = React.useCallback(async () => {
    if (chanNeuKhongCoQuyenSua()) return;
    const updated = [...draftRoles];
    setRoleGroupsCache(updated); // sync in-memory cache
    setRoles(updated);
    syncHrmPermissionsToApp(updated);
    // Đồng bộ lên Supabase (chờ tất cả hoàn tất)
    let supabaseFailed = false;
    try {
      await Promise.all(updated.map((role: any) =>
        dbService.hrmRoleGroups.save({
          id: role.id,
          name: role.name,
          description: role.description || '',
          permissions: role.permissions || {},
          memberIds: role.memberIds || [],
        }).catch((e) => { supabaseFailed = true; console.error('Supabase hrmRoleGroups save error:', e); })
      ));
    } catch (e) {
      supabaseFailed = true;
      console.error('Supabase hrmRoleGroups save unexpected error:', e);
    }

    // --- ĐỒNG BỘ role_group_ids CỦA EMPLOYEE VÀO SUPABASE (chỉ thêm, KHÔNG xóa) ---
    try {
      // B1: Lấy danh sách ID nhân sự đã CÓ TRƯỚC đó từ Supabase
      const currentEmployeesFromSupabase = await dbService.employees.list();
      // B2: Lấy danh sách ID nhân sự trong draftRoles (sau khi thay đổi)
      const newMemberIds = updated.flatMap((r: any) => r.memberIds || []);

      // B3: Chỉ cập nhật các nhân viên mới (không có sẵn -> có mới)
      const employeeIdsToAdd = newMemberIds.filter(id =>
        !currentEmployeesFromSupabase.some(emp => (emp.roleGroupIds || []).includes(id))
      );

      // B4: Cập nhật role_group_ids cho từng nhân viên mới
      await Promise.all(
        employeeIdsToAdd.map(async (empId: string) => {
          // Tìm thông tin nhân viên từ draftRoles để tính toán roleGroupIds
          const roleIds: string[] = [];
          updated.forEach((role: any) => {
            if (role.memberIds?.includes(empId)) {
              roleIds.push(role.id);
            }
          });

          // Lấy thông tin nhân viên đầy đủ từ danh sách nhân viên hiện tại
          const emp = currentEmployeesFromSupabase.find(e => e.id === empId);
          if (emp) {
            await dbService.employees.save({
              ...emp,
              roleGroupIds: roleIds,
            });
          }
        })
      );
    } catch (e) {
      console.error('Lỗi đồng bộ role_group_ids cho nhân viên mới:', e);
    }

    // --- ĐỒNG BỘ role_group_ids CHO CÁC NHÂN SỰ ĐÃ XÓA KHỎI NHÓM ---
    try {
      // 1. Lấy danh sách nhân sự đã gán trong draftRoles (sau khi thay đổi)
      const currentMemberIds = new Set(updated.flatMap((r: any) => r.memberIds || []));

      // 2. Lấy danh sách nhân sự từ Supabase
      const currentEmployeesFromSupabase = await dbService.employees.list();

      const employeesToUpdate: { empId: string; roleGroupIds: string[] }[] = [];
      for (const emp of currentEmployeesFromSupabase) {
        if (!emp.id) continue;
        const previousRoleGroupIds = emp.roleGroupIds || [];

        // Tìm các role mà nhân viên đã từng thuộc về nhưng giờ không còn
        const rolesToRemove = previousRoleGroupIds.filter((roleId: string) => {
          const role = updated.find((r: any) => r.id === roleId);
          return role && !currentMemberIds.has(emp.id);
        });

        if (rolesToRemove.length > 0) {
          // Giữ lại các role chưa xóa
          const remainingRoleGroupIds = previousRoleGroupIds.filter((rId: string) => !rolesToRemove.includes(rId));
          employeesToUpdate.push({ empId: emp.id, roleGroupIds: remainingRoleGroupIds });
        }
      }

      // 3. Cập nhật Supabase
      await Promise.all(
        employeesToUpdate.map(({ empId, roleGroupIds }) =>
          dbService.employees.save({
            id: empId,
            roleGroupIds,
          })
        )
      );
    } catch (e) {
      console.error('Lỗi đồng bộ role_group_ids khi xóa nhân sự khỏi nhóm:', e);
    }

    window.dispatchEvent(new Event('storage'));
    window.dispatchEvent(new CustomEvent('hl-task-permissions-updated'));
    // Nhật ký thay đổi phân quyền (so bản đã lưu `roles` với bản vừa lưu) — không bao giờ làm hỏng việc lưu
    const tenNV = (eid: string) => (allEmployees || []).find(e => e.id === eid)?.name || eid;
    diffRoleGroups(roles as any[], updated as any[], m => m, tenNV).forEach(d => { void recordPermissionAudit('role_group', d, auditActor); });
    if (supabaseFailed) {
      addToast({ title: '⚠️ Lưu cục bộ thành công', message: 'Không thể đồng bộ lên Supabase. Dữ liệu đã lưu localStorage.', type: 'warning' });
    } else {
      addToast({ title: '✅ Thành công', message: 'Phân quyền nhóm vai trò đã được lưu.', type: 'success' });
    }
  }, [draftRoles, roles, allEmployees, auditActor, setRoles, syncHrmPermissionsToApp, addToast, coQuyenSua]);

  const handleSaveProject = React.useCallback(async () => {
    if (chanNeuKhongCoQuyenSua()) return;
    try {
      await saveProjectPermissions(draftMatrix);
      void recordPermissionAudit('project_position', diffProjectPosition(savedMatrix, draftMatrix, actionLabelOf), auditActor);
      setSavedMatrix(JSON.parse(JSON.stringify(draftMatrix)));
      addToast({ title: '✅ Thành công', message: 'Quyền dự án đã được lưu.', type: 'success' });
    } catch (e) {
      console.error('Supabase projectPermissions save error:', e);
      addToast({ title: '⚠️ Lưu cục bộ thành công', message: 'Không thể đồng bộ lên Supabase. Dữ liệu đã lưu localStorage.', type: 'warning' });
    }
  }, [draftMatrix, savedMatrix, auditActor, addToast, coQuyenSua]);

  const handleSaveTask = React.useCallback(() => {
    if (chanNeuKhongCoQuyenSua()) return;
    // saveTaskPermissionMatrix: cập nhật bộ nhớ + lưu lên Supabase (không chờ) + phát sự kiện để các màn hình đang mở tính lại
    saveTaskPermissionMatrix(draftTask);
    void recordPermissionAudit('task_permission', diffTaskMatrix(savedTask, draftTask, a => (TASK_ACTION_LABELS as any)[a] || a), auditActor);
    setSavedTask(JSON.parse(JSON.stringify(draftTask)));
    addToast({ title: '✅ Thành công', message: 'Quyền công việc đã được lưu.', type: 'success' });
  }, [draftTask, savedTask, auditActor, addToast, coQuyenSua]);

  const handleSaveApproval = React.useCallback(async () => {
    if (chanNeuKhongCoQuyenSua()) return;
    let supabaseFailed = false;
    try {
      await saveApprovalConfig(draftApprovalConfig).catch((e) => {
        supabaseFailed = true;
        console.error('Supabase hrmApprovalConfig save error:', e);
      });
    } catch (e) {
      supabaseFailed = true;
      console.error('Supabase hrmApprovalConfig save unexpected error:', e);
    }
    if (supabaseFailed) {
      addToast({ title: '⚠️ Lưu cục bộ thành công', message: 'Không thể đồng bộ lên Supabase. Dữ liệu đã lưu localStorage.', type: 'warning' });
    } else {
      // Nhật ký: người duyệt được lưu dạng chuỗi JSON của mảng tên → hiển thị gọn "A, B"
      const tenNguoiDuyet = (raw: any) => { try { const v = JSON.parse(raw); return Array.isArray(v) ? v.join(', ') : String(v ?? ''); } catch { return String(raw ?? ''); } };
      void recordPermissionAudit('approval', diffApproval(savedApprovalConfig as any[], draftApprovalConfig as any[], tenNguoiDuyet), auditActor);
      setSavedApprovalConfig(JSON.parse(JSON.stringify(draftApprovalConfig)));
      // Nạp ngay vào in-memory cache để các form (nghỉ phép, báo cáo chấm công) hiển thị đúng người duyệt
      setApprovalConfigCache(draftApprovalConfig);
      addToast({ title: '✅ Thành công', message: 'Quyền phê duyệt đã được lưu.', type: 'success' });
    }
  }, [draftApprovalConfig, savedApprovalConfig, auditActor, addToast, coQuyenSua]);

  // Default snapshot helpers (per-tab)
  const getCurrentTabDefault = React.useCallback((): any => {
    if (roleMainTab === 'group') return loadDefaultSnapshot('group');
    if (roleMainTab === 'task') return loadDefaultSnapshot('project');
    return loadDefaultSnapshot('approval');
  }, [roleMainTab]);

  const handleSetDefault = React.useCallback(async () => {
    let supabaseFailed = false;
    try {
      if (roleMainTab === 'group') await saveDefaultSnapshot('group', draftRoles);
      else if (roleMainTab === 'task') await saveDefaultSnapshot('project', draftMatrix);
      else await saveDefaultSnapshot('approval', draftApprovalConfig);
    } catch (e) {
      supabaseFailed = true;
      console.error('Supabase default snapshot save error:', e);
    }
    if (supabaseFailed) {
      addToast({ title: '⚠️ Lưu cục bộ thành công', message: 'Không thể đồng bộ cấu hình mặc định lên Supabase.', type: 'warning' });
    } else {
      addToast({ title: '📌 Đã đặt mặc định', message: 'Cấu hình hiện tại đã được lưu làm mặc định cho tab này.', type: 'info' });
    }
  }, [roleMainTab, draftRoles, draftMatrix, draftApprovalConfig, addToast]);

  const handleRestoreDefault = React.useCallback(() => {
    const snap = getCurrentTabDefault();
    if (!snap) {
      addToast({ title: '⚠️ Chưa có mặc định', message: 'Tab này chưa được đặt cấu hình mặc định.', type: 'warning' });
      return;
    }
    if (!window.confirm('Khôi phục cấu hình về mặc định đã lưu? Các thay đổi chưa lưu sẽ bị mất.')) return;
    if (roleMainTab === 'group') setDraftRoles([...snap]);
    else if (roleMainTab === 'task') { setDraftMatrix(snap); setSavedMatrix(JSON.parse(JSON.stringify(snap))); }
    else { setDraftApprovalConfig([...snap]); setSavedApprovalConfig(JSON.parse(JSON.stringify(snap))); }
    addToast({ title: '↩️ Đã khôi phục', message: 'Đã khôi phục cấu hình mặc định.', type: 'info' });
  }, [roleMainTab, getCurrentTabDefault, addToast]);

  // ─── State handlers cho tab Quyền Phê Duyệt ─────────────────────────
  const handleToggleApproval = React.useCallback((docType: ApprovalPermission['documentType'], docLabel: string, checked: boolean) => {
    const existing = [...draftApprovalConfig];
    const idx = existing.findIndex(p => p.documentType === docType);
    if (checked) {
      // Bật lại một mục đã từng cấu hình (đang canApprove=false) → GIỮ NGUYÊN người duyệt/người quyết
      // toán đã chọn trước đó, chỉ bật canApprove lại. Trước đây luôn tạo mới newPerm với người duyệt
      // mặc định (nhân sự đầu tiên có tài khoản hệ thống), khiến chỉ cần tắt/bật lại checkbox là mất
      // người duyệt đã chọn — rất dễ xảy ra ngoài ý muốn và không có cảnh báo nào.
      if (idx >= 0) {
        existing[idx] = { ...existing[idx], documentTypeLabel: docLabel, canApprove: true };
      } else {
        const defaultApprover = employees.find(emp => emp.hasSystemAccount);
        if (!defaultApprover) return;
        const encoded = encodeApprovalApprovers([{ id: defaultApprover.id, name: defaultApprover.name, position: defaultApprover.position }]);
        existing.push({
          id: `ap_${docType}`,
          documentType: docType,
          documentTypeLabel: docLabel,
          approverId: encoded.id,
          approverName: encoded.name,
          approverPosition: encoded.position,
          canApprove: true
        });
      }
    } else {
      if (idx >= 0) {
        existing[idx] = { ...existing[idx], canApprove: false };
      }
    }
    setDraftApprovalConfig(existing);
  }, [draftApprovalConfig, employees]);

  /** Đổi TOÀN BỘ danh sách người duyệt của 1 loại hồ sơ — bất kỳ ai trong danh sách đều duyệt được. */
  const handleChangeApprovers = React.useCallback((docType: ApprovalPermission['documentType'], docLabel: string, ids: string[]) => {
    const list = ids.map(id => employees.find(e => e.id === id)).filter((e): e is EmployeeProfile => !!e)
      .map(e => ({ id: e.id, name: e.name, position: e.position }));
    const encoded = encodeApprovalApprovers(list);
    const existing = [...draftApprovalConfig];
    const idx = existing.findIndex(p => p.documentType === docType);
    if (idx >= 0) {
      existing[idx] = { ...existing[idx], approverId: encoded.id, approverName: encoded.name, approverPosition: encoded.position };
    } else {
      existing.push({
        id: `ap_${docType}`,
        documentType: docType,
        documentTypeLabel: docLabel,
        approverId: encoded.id,
        approverName: encoded.name,
        approverPosition: encoded.position,
        canApprove: true
      });
    }
    setDraftApprovalConfig(existing);
  }, [draftApprovalConfig, employees]);

  const getCurrentApprovalPerm = React.useCallback((docType: string): ApprovalPermission | undefined => {
    return draftApprovalConfig.find(p => p.documentType === docType);
  }, [draftApprovalConfig]);

  /** Danh sách id người duyệt hiện tại của 1 loại hồ sơ (giải mã từ approverId đã JSON-encode). */
  const getCurrentApproverIds = React.useCallback((docType: string): string[] => {
    const perm = draftApprovalConfig.find(p => p.documentType === docType);
    if (!perm?.approverId) return [];
    try { const p = JSON.parse(perm.approverId); return Array.isArray(p) ? p : [perm.approverId]; } catch { return [perm.approverId]; }
  }, [draftApprovalConfig]);

  /** Danh sách id người quyết toán hiện tại của 1 loại hồ sơ (giải mã từ settlerId đã JSON-encode). */
  const getCurrentSettlerIds = React.useCallback((docType: string): string[] => {
    const perm = draftApprovalConfig.find(p => p.documentType === docType);
    if (!perm?.settlerId) return [];
    try { const p = JSON.parse(perm.settlerId); return Array.isArray(p) ? p : [perm.settlerId]; } catch { return [perm.settlerId]; }
  }, [draftApprovalConfig]);

  /** Đổi TOÀN BỘ danh sách người quyết toán của 1 loại hồ sơ — bất kỳ ai trong danh sách đều duyệt được. */
  const handleChangeSettlers = React.useCallback((docType: ApprovalPermission['documentType'], docLabel: string, ids: string[]) => {
    const list = ids.map(id => employees.find(e => e.id === id)).filter((e): e is EmployeeProfile => !!e)
      .map(e => ({ id: e.id, name: e.name, position: e.position }));
    const encoded = encodeApprovalApprovers(list);
    const existing = [...draftApprovalConfig];
    const idx = existing.findIndex(p => p.documentType === docType);
    if (idx >= 0) {
      existing[idx] = { ...existing[idx], settlerId: encoded.id, settlerName: encoded.name, settlerPosition: encoded.position };
    } else {
      existing.push({
        id: `ap_${docType}`,
        documentType: docType,
        documentTypeLabel: docLabel,
        approverId: '',
        approverName: '',
        approverPosition: '',
        settlerId: encoded.id,
        settlerName: encoded.name,
        settlerPosition: encoded.position,
        canApprove: true
      });
    }
    setDraftApprovalConfig(existing);
  }, [draftApprovalConfig, employees]);

  if (!coQuyenXem) {
    return (
      <div role="alert" className="bg-slate-900 border border-rose-500/30 rounded-2xl p-6 text-sm text-rose-300 text-left">
        ⛔ Bạn không có quyền truy cập phân hệ <b>Phân Quyền Và Vai Trò</b>. Liên hệ quản trị viên để được cấp quyền.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 animate-fadeIn text-slate-200">
      {!coQuyenSua && (
        <div role="note" className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-left">
          Bạn chỉ có quyền XEM phân hệ này — mọi thay đổi (tick, lưu, thêm, xóa) đều bị từ chối.
        </div>
      )}

      {/* TOP TAB SELECTOR: Phân Quyền Nhóm Vai Trò | Quyền Dự Án | Quyền Phê Duyệt */}
      <div className="flex gap-2 bg-slate-950 p-1.5 rounded-xl border border-slate-800 w-fit">
        <button
          type="button"
          onClick={() => requestMainTab('group')}
          style={{ color: '#ffffff' }} className={`px-4 py-2 text-xs font-bold rounded-xl cursor-pointer transition-all flex items-center gap-1.5 ${roleMainTab === 'group' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-400 hover:text-white bg-transparent'}`}
        >
          <Shield className="w-3.5 h-3.5" /> Phân Quyền Nhóm Vai Trò{unsavedBadge(groupCount)}
        </button>
        <button
          type="button"
          onClick={() => requestMainTab('task')}
          style={{ color: '#ffffff' }} className={`px-4 py-2 text-xs font-bold rounded-xl cursor-pointer transition-all flex items-center gap-1.5 ${roleMainTab === 'task' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-400 hover:text-white bg-transparent'}`}
        >
          <Shield className="w-3.5 h-3.5" /> Quyền Dự Án{unsavedBadge(projectCount)}
        </button>
        <button
          type="button"
          onClick={() => requestMainTab('taskperm')}
          style={{ color: '#ffffff' }} className={`px-4 py-2 text-xs font-bold rounded-xl cursor-pointer transition-all flex items-center gap-1.5 ${roleMainTab === 'taskperm' ? 'bg-[#0d47c9] text-white shadow-sm' : 'text-slate-400 hover:text-white bg-transparent'}`}
        >
          <Shield className="w-3.5 h-3.5" /> Quyền Công việc{unsavedBadge(taskCount)}
        </button>
        <button
          type="button"
          onClick={() => {
            if (!requestMainTab('approval')) return;
            // Auto-select first role (or admin role) when entering approval tab
            if (!selectedRoleId && roles.length > 0) {
              const adminRole = roles.find(r => ADMIN_ROLE_IDS.includes(r.id));
              setSelectedRoleId(adminRole ? adminRole.id : roles[0].id);
            }
          }}
          style={{ color: '#ffffff' }} className={`px-4 py-2 text-xs font-bold rounded-xl cursor-pointer transition-all flex items-center gap-1.5 ${roleMainTab === 'approval' ? 'bg-[#0d47c9] text-white shadow-sm' : 'text-slate-400 hover:text-white bg-transparent'}`}
        >
          <Shield className="w-3.5 h-3.5" /> Quyền Phê Duyệt{unsavedBadge(approvalCount)}
        </button>
        <button
          type="button"
          onClick={() => requestMainTab('audit')}
          style={{ color: '#ffffff' }} className={`px-4 py-2 text-xs font-bold rounded-xl cursor-pointer transition-all flex items-center gap-1.5 ${roleMainTab === 'audit' ? 'bg-[#0d47c9] text-white shadow-sm' : 'text-slate-400 hover:text-white bg-transparent'}`}
        >
          <Shield className="w-3.5 h-3.5" /> Nhật ký
        </button>
      </div>

      {/* TAB QUYỀN CÔNG VIỆC: ma trận thao tác trong chi tiết công việc + thanh Lưu ghim đáy riêng */}
      {roleMainTab === 'taskperm' && (
        <>
          <TaskPermissionEditor value={draftTask} onChange={setDraftTask} savedValue={savedTask} />
          <SaveActionBar
            changed={taskCount > 0}
            changeCount={taskCount}
            onSave={handleSaveTask}
            onCancel={() => setDraftTask(JSON.parse(JSON.stringify(savedTask)))}
            onRestoreDefault={() => {
              // "Khôi phục mặc định" ở tab này = quay về cấu hình mặc định của HỆ THỐNG (vẫn chỉ là bản nháp, bấm Lưu mới có hiệu lực)
              if (taskCount > 0 && !window.confirm('Đưa ma trận về mặc định của hệ thống? Các thay đổi chưa lưu sẽ bị thay thế.')) return;
              setDraftTask(JSON.parse(JSON.stringify(DEFAULT_TASK_PERMISSIONS)));
            }}
            hasDefault
            accent="sky"
          />
        </>
      )}

      {/* TAB NHẬT KÝ THAY ĐỔI PHÂN QUYỀN (chỉ xem, không có thanh Lưu) */}
      {roleMainTab === 'audit' && <PermissionAuditLog />}

      {/* TOP PANEL: Master - List of Roles (chỉ hiển thị ở tab Phân Quyền Nhóm Vai Trò để tránh nhầm lẫn) */}
      {roleMainTab === 'group' && (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 w-full">
        <div className="flex justify-between items-center pb-2 border-b border-slate-800">
          <h4 className="font-extrabold text-xs text-white uppercase tracking-wider flex items-center gap-2">
            <Users className="w-4 h-4 text-amber-500" />
            <span>Nhóm vai trò ({roles.length})</span>
          </h4>
          <button
            type="button"
            onClick={() => {
              setNewRoleName('');
              setNewRoleDesc('');
              setShowAddRoleModal(true);
            }}
            className="bg-amber-600 hover:bg-amber-550 text-slate-950 font-extrabold text-[10px] px-2.5 py-1 rounded-xl flex items-center gap-1 cursor-pointer transition-all uppercase tracking-wider"
          >
            <Plus className="w-3 h-3" /> Thêm nhóm
          </button>
        </div>

        <p className="text-[10px] text-slate-400">
          Chọn một nhóm vai trò bên dưới để kiểm tra phân quyền hoặc gán danh sách thành viên trực thuộc.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 gap-3 overflow-y-auto pr-1">
          {roles.map(r => {
            const isSelected = selectedRoleId === r.id;
            // "Loại nhóm" đã gán (xem dropdown "Loại nhóm hệ thống" trong phần "Đang cấu hình" bên
            // dưới) — hiển thị ngay trên thẻ để biết nhóm nào đã/chưa gán mà không cần bấm vào từng
            // nhóm. Nhóm Admin/Siêu Admin (ADMIN_ROLE_IDS) luôn ngầm định là "admin", không cần gán.
            const kind = ADMIN_ROLE_IDS.includes(r.id) ? 'admin' : getRoleGroupKind(r.permissions);
            return (
              <div
                key={r.id}
                onClick={() => {
                  setSelectedRoleId(r.id);
                }}
                className={`p-3 rounded-xl border transition-all cursor-pointer text-left ${isSelected ? 'bg-amber-50 border-amber-300 shadow-lg' : 'bg-slate-950/40 border-slate-850 hover:bg-slate-850/30'}`}
              >
                <div className="flex justify-between items-start gap-2">
                  <h5 className="font-bold text-xs text-white flex items-center gap-1.5">
                    <Lock className={`w-3 h-3 ${isSelected ? 'text-amber-500' : 'text-slate-400'}`} />
                    {r.name}
                  </h5>
                  <span className="bg-slate-800 text-slate-300 font-mono text-[9px] font-extrabold px-1.5 py-0.5 rounded-md shrink-0">
                    {soThanhVienThat(r)} nhân sự
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 mt-1.5 line-clamp-2 leading-relaxed">
                  {r.description || 'Chưa cấu hình mô tả ngắn cho nhóm phân quyền này.'}
                </p>
                {kind ? (
                  <span className="inline-flex items-center gap-1 mt-2 bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold px-1.5 py-0.5 rounded-md text-[9px]">
                    🛡️ Loại nhóm: {ROLE_GROUP_KIND_LABELS[kind]}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 mt-2 bg-slate-800/60 text-slate-500 border border-slate-700 font-bold px-1.5 py-0.5 rounded-md text-[9px]" title="Nhóm này chưa được gán tương đương vai trò hệ thống nào — một số đặc quyền riêng (duyệt tạm ứng, xem hồ sơ lưu trữ...) sẽ không áp dụng cho thành viên nhóm.">
                    ⚠️ Chưa gán loại nhóm
                  </span>
                )}

                {/* Quick delete/edit controls for custom roles */}
                {!PROTECTED_ROLE_IDS.includes(r.id) && (
                  <div className="flex justify-end gap-2 mt-3 pt-2 border-t border-slate-800/40 text-[9.5px]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (chanNeuKhongCoQuyenSua()) return;
                        if (window.confirm(`⚠️ Bạn có chắc chắn muốn xóa nhóm vai trò "${r.name}" không?`)) {
                          const updated = draftRoles.filter(item => item.id !== r.id);
                          setDraftRoles(updated);
                          setRoles(updated);
                          setRoleGroupsCache(updated);
                          dbService.hrmRoleGroups.delete(r.id).catch(err => {
                            console.error('Supabase hrmRoleGroups delete error:', err);
                          });
                          // Nhật ký: ghi lại việc xóa nhóm (trước đây xóa nhóm không để lại dấu vết)
                          void recordPermissionAudit('role_group', diffRoleGroups([r as any], [], m => m, id => (allEmployees || []).find(e => e.id === id)?.name || id)[0], auditActor);
                          // Dọn mã nhóm đã xóa khỏi hồ sơ các thành viên (trước đây để lại mã "ma" trong employees.role_group_ids)
                          (async () => {
                            try {
                              const dsNV = await dbService.employees.list();
                              await Promise.all(employeesToCleanAfterGroupDelete(dsNV as any[], r.id).map(({ empId, roleGroupIds }) =>
                                dbService.employees.save({ id: empId, roleGroupIds })));
                            } catch (e) {
                              console.error('Lỗi dọn role_group_ids sau khi xóa nhóm:', e);
                            }
                          })();
                          syncHrmPermissionsToApp(updated);
                          if (selectedRoleId === r.id) {
                            // Chuyển về nhóm admin thật (nếu có) thay vì id 'role_admin' cố định
                            // (nhóm Siêu Admin thật dùng id 'role_superadmin' — xem ADMIN_ROLE_IDS).
                            const fallback = updated.find(x => ADMIN_ROLE_IDS.includes(x.id)) || updated[0];
                            setSelectedRoleId(fallback ? fallback.id : '');
                          }
                        }
                      }}
                      className="text-rose-450 hover:text-rose-400 font-bold flex items-center gap-0.5 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3 text-rose-500" /> Xóa nhóm
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>


      </div>
      )}

      {/* BOTTOM PANEL: Detail - Permission Matrix or Members */}
      {roleMainTab === 'group' && (() => {
        const activeRole = draftRoles.find(r => r.id === selectedRoleId);
        if (!activeRole) {
          return (
            <div className="w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-500 italic">
              Vui lòng chọn một nhóm vai trò để cấu hình.
            </div>
          );
        }

        // Admin (role_admin / role_superadmin) luôn full quyền, không cho sửa
        const isAdmin = ADMIN_ROLE_IDS.includes(activeRole.id);

        // "Loại nhóm" (xem ghi chú tại isRoleAdmin/isRoleAccounting/... trong SettingsContext.tsx):
        // đánh dấu nhóm này tương đương 1 trong 4 vai trò hệ thống mặc định, để các đặc quyền viết
        // cứng trong nhiều màn khác (Tài Chính, Kho Vật Tư, Lưu Trữ Hồ Sơ...) nhận diện đúng thành
        // viên của nhóm này, dù id/tên nhóm do bạn tự đặt là gì.
        const currentKind = getRoleGroupKind(activeRole.permissions);
        const setRoleKind = (kind: RoleGroupKind | null) => {
          const updated = draftRoles.map(r => r.id === activeRole.id ? { ...r, permissions: withRoleGroupKind(r.permissions, kind) } : r);
          setDraftRoles(updated);
        };

        // Ánh xạ cha-con cho logic "chọn cha tự động chọn hết con"
        const parentChildrenMap: Record<string, string[]> = {
          director_office: ['director_dashboard', 'director_projects', 'director_hr', 'director_finance', 'director_warehouse', 'director_subcontractor'],
          project_office: ['projects_construction', 'projects_furniture', 'projects_mechanical'],
          hr_office: ['employees', 'hr_data'],
          accounting_office: ['finance', 'finance_data'],
          warehouse_office: ['material_coordination', 'warehouse_suppliers', 'warehouse_management'],
          subcontractor_office: ['subcontractor_management'],
          library_office: ['quotes_construction', 'quotes', 'quotes_mechanical', 'quotes_subcontractor'],
          system_office: ['settings_accounts', 'settings_roles', 'settings'],
        };

        const groupedModules = [
          {
            department: 'PHÒNG TỔNG HỢP',
            color: 'border-[#bcd0ff] text-[#0d47c9] bg-[#e8efff]',
            modules: [
              { code: 'director_office', name: 'Menu Cha: Phòng Tổng Hợp', desc: 'Bảng điều hành tổng hợp — tick cha để xem tất cả các tab bên dưới' },
              { code: 'director_dashboard', name: '↳ Tổng Hợp', desc: 'Bảng điều hành tổng hợp các chỉ số doanh nghiệp' },
              { code: 'director_projects', name: '↳ Tổng hợp Phòng Dự Án', desc: 'Tổng hợp công trình, tiến độ, doanh thu theo dự án' },
              { code: 'director_hr', name: '↳ Tổng hợp Phòng Nhân Sự', desc: 'Tổng hợp nhân sự, chấm công' },
              { code: 'director_finance', name: '↳ Tổng hợp Phòng Kế Toán', desc: 'Tổng hợp thu chi, công nợ' },
              { code: 'director_warehouse', name: '↳ Tổng hợp Kho & Vật Tư', desc: 'Tổng hợp tồn kho, vật tư' },
              { code: 'director_subcontractor', name: '↳ Tổng hợp Nhà Thầu Phụ', desc: 'Tổng hợp công nợ, hợp đồng thầu phụ' }
            ]
          },
          {
            department: 'PHÒNG DỰ ÁN',
            color: 'border-emerald-200 text-emerald-700 bg-emerald-50',
            modules: [
              { code: 'project_office', name: 'Menu Cha: Phòng Dự Án', desc: 'Quản lý & giám sát các dự án Xây dựng, Nội thất, Cơ khí' },
              { code: 'projects_construction', name: '↳ Xây dựng', desc: 'Quản lý các công trình xây dựng dân dụng & công nghiệp' },
              { code: 'projects_furniture', name: '↳ Nội thất', desc: 'Quản lý các dự án nội thất mộc & cabinet' },
              { code: 'projects_mechanical', name: '↳ Cơ khí', desc: 'Quản lý dự án cơ khí & gia công sắt mỹ thuật' }
            ]
          },
          {
            department: 'PHÒNG NHÂN SỰ',
            color: 'border-orange-200 text-orange-700 bg-orange-50',
            modules: [
              { code: 'hr_office', name: 'Menu Cha: Phòng Nhân Sự', desc: 'Quản lý nhân sự toàn công ty' },
              { code: 'employees', name: '↳ Hệ thống Nhân sự', desc: 'Hồ sơ nhân viên, chấm công, bảng lương' },
              { code: 'hr_data', name: '↳ Dữ liệu nhân sự', desc: 'Lưu trữ hồ sơ số, hợp đồng, quyết định nhân sự' }
            ]
          },
          {
            department: 'PHÒNG KẾ TOÁN',
            color: 'border-[#bcd0ff] text-[#0d47c9] bg-[#e8efff]',
            modules: [
              { code: 'accounting_office', name: 'Menu Cha: Phòng Kế Toán', desc: 'Nghiệp vụ tài chính kế toán doanh nghiệp' },
              { code: 'finance', name: '↳ Tài Chính - Kế Toán', desc: 'Đề xuất thu chi, quản lý dòng tiền' },
              { code: 'finance_data', name: '↳ Dữ Liệu Kế Toán', desc: 'Dữ liệu kế toán, sao kê, hóa đơn chứng từ' }
            ]
          },
          {
            department: 'KHO & VẬT TƯ',
            color: 'border-[#bcd0ff] text-[#0d47c9] bg-[#e8efff]',
            modules: [
              { code: 'warehouse_office', name: 'Menu Cha: Kho & Vật Tư', desc: 'Quản lý chuỗi cung ứng & vật tư' },
              { code: 'material_coordination', name: '↳ Điều phối vật tư', desc: 'Điều phối & yêu cầu cấp phát vật tư' },
              { code: 'warehouse_suppliers', name: '↳ Nhà cung cấp vật tư', desc: 'Danh sách & đánh giá nhà cung cấp' },
              { code: 'warehouse_management', name: '↳ Quản lý tồn kho', desc: 'Nhập xuất tồn kho, kiểm kho' }
            ]
          },
          {
            department: 'PHÂN HỆ THẦU PHỤ',
            color: 'border-amber-200 text-amber-700 bg-amber-50',
            modules: [
              { code: 'subcontractor_office', name: 'Menu Cha: Thầu Phụ', desc: 'Điều hành các tổ thợ & nhà thầu phụ' },
              { code: 'subcontractor_management', name: '↳ Quản Lý Thầu Phụ', desc: 'Hồ sơ thầu phụ, nghiệm thu khối lượng' }
            ]
          },
          {
            department: 'THƯ VIỆN & BÁO GIÁ',
            color: 'border-[#bcd0ff] text-[#0d47c9] bg-[#e8efff]',
            modules: [
              { code: 'library_office', name: 'Menu Cha: Thư Viện', desc: 'Thư viện báo giá & định mức dự toán' },
              { code: 'quotes_construction', name: '↳ Hồ Sơ Xây Dựng', desc: 'Thư viện báo giá mẫu xây dựng' },
              { code: 'quotes', name: '↳ Hồ Sơ Nội Thất', desc: 'Thư viện báo giá mẫu nội thất' },
              { code: 'quotes_mechanical', name: '↳ Hồ Sơ Cơ Khí', desc: 'Thư viện báo giá mẫu cơ khí' },
              { code: 'quotes_subcontractor', name: '↳ Hồ Sơ Thầu Phụ', desc: 'Thư viện báo giá mẫu thầu phụ' }
            ]
          },
          {
            department: 'CÀI ĐẶT HỆ THỐNG',
            color: 'border-slate-800 text-slate-300 bg-slate-900/40',
            modules: [
              { code: 'system_office', name: 'Menu Cha: Cài Đặt Hệ Thống', desc: 'Quản trị hệ thống ERP & phân quyền' },
              { code: 'settings_accounts', name: '↳ Tài Khoản Hệ Thống', desc: 'Quản lý tài khoản người dùng' },
              { code: 'settings_roles', name: '↳ Phân Quyền Và Vai Trò', desc: 'Thiết lập phân quyền & vai trò' },
              { code: 'settings', name: '↳ Cài Đặt Hệ Thống', desc: 'Cấu hình chung doanh nghiệp' }
            ]
          }
        ];

        // Lĩnh vực công ty tự tạo (nếu có): mỗi lĩnh vực một dòng, đặt ngay sau Phòng Dự Án, không có menu cha
        const customSectors = getCustomSectors();
        if (customSectors.length > 0) {
          groupedModules.splice(groupedModules.findIndex(g => g.department === 'PHÒNG DỰ ÁN') + 1, 0, {
            department: 'PHÒNG DỰ ÁN DEMO',
            color: 'border-[#bcd0ff] text-[#0d47c9] bg-[#e8efff]',
            modules: customSectors.flatMap(s => [
              {
                code: sectorPermissionCode(s.key),
                name: `Phòng Dự Án Demo: ${s.name}`,
                desc: 'Tick "Xem" để nhóm này mở bảng dự án của lĩnh vực. Thao tác trên thẻ theo Quyền Dự Án.',
              },
              {
                code: quotePermissionCode(s.key),
                name: `Hồ sơ Demo: ${s.name}`,
                desc: 'Tick "Xem" để nhóm này lập báo giá, xem hợp đồng, tải hồ sơ pháp lý và biểu mẫu của lĩnh vực.',
              },
            ]),
          });
        }

        // Biểu Mẫu Hồ Sơ đứng cuối Thư Viện, chỉ ở công ty đã mở lĩnh vực tự tạo. Cố ý KHÔNG nằm trong parentChildrenMap:
        // tick menu cha "Thư Viện" không được tự cấp quyền đăng/xóa biểu mẫu.
        if (isDemoEnabled()) {
          groupedModules.find(g => g.department === 'THƯ VIỆN & BÁO GIÁ')?.modules.push({
            code: FORM_TEMPLATE_CODE,
            name: '↳ Biểu Mẫu Hồ Sơ',
            desc: 'Ai cũng xem và tải được. Tick Thêm / Sửa / Xóa để nhóm này quản lý biểu mẫu.',
          });
          groupedModules.find(g => g.department === 'THƯ VIỆN & BÁO GIÁ')?.modules.push({
            code: CALC_SHEET_CODE,
            name: '↳ Bảng tính báo giá',
            desc: 'Tick Thêm / Sửa để nhóm này khai báo cột và công thức báo giá của lĩnh vực mới.',
          });
        }

        const modulesList = groupedModules.flatMap(g => g.modules);

        return (
          <div className="w-full bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5 text-left">

            {/* Active role header */}
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-850 flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
              <div>
                <span className="text-[9px] bg-amber-50 text-amber-700 font-extrabold px-2 py-0.5 rounded border border-amber-200 uppercase tracking-wider">
                  Đang cấu hình
                </span>
                <h4 className="font-extrabold text-sm text-white mt-1 flex items-center gap-2">
                  {activeRole.name}
                </h4>
                <p className="text-[10.5px] text-slate-400 mt-1">
                  {activeRole.description || 'Chưa có mô tả cho nhóm vai trò này.'}
                </p>
                {!isAdmin && (
                  <div className="flex items-center gap-2 mt-2.5">
                    <span className="text-[9.5px] text-slate-500 font-bold uppercase tracking-wider">Loại nhóm hệ thống:</span>
                    <select
                      value={currentKind || ''}
                      onChange={(e) => setRoleKind((e.target.value || null) as RoleGroupKind | null)}
                      className="bg-slate-900 border border-slate-800 rounded-xl px-2 py-1 text-[10.5px] text-white outline-none focus:border-amber-500 cursor-pointer"
                      title="Đánh dấu nhóm này tương đương vai trò hệ thống nào, để các đặc quyền riêng (VD: duyệt tạm ứng, xem toàn bộ hồ sơ lưu trữ...) nhận diện đúng thành viên nhóm — không phụ thuộc tên/id nhóm."
                    >
                      <option value="">— Không gán (mặc định) —</option>
                      {(Object.keys(ROLE_GROUP_KIND_LABELS) as RoleGroupKind[]).map(k => (
                        <option key={k} value={k}>{ROLE_GROUP_KIND_LABELS[k]}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Tab Selector inside Detail */}
              <div className="flex gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={() => setRoleGroupTab('permissions')}
                  style={{ color: '#ffffff' }} className={`px-3 py-1.5 text-xs font-bold rounded-xl cursor-pointer transition-all ${roleGroupTab === 'permissions' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-400 hover:text-white bg-transparent'}`}
                >
                  1. Chi tiết phân quyền
                </button>
                <button
                  type="button"
                  onClick={() => setRoleGroupTab('members')}
                  style={{ color: '#ffffff' }} className={`px-3 py-1.5 text-xs font-bold rounded-xl cursor-pointer transition-all ${roleGroupTab === 'members' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-400 hover:text-white bg-transparent'}`}
                >
                  2. Thành viên nhóm ({activeRole.memberIds.length})
                </button>
              </div>
            </div>

            {/* TAB 1: PERMISSION MATRIX */}
            {roleGroupTab === 'permissions' && (
              <div className="space-y-4 animate-fadeIn">
                <div className="flex justify-between items-center text-[10.5px]">
                  <span className="text-slate-400 italic">
                    * Tích chọn để cấp quyền Xem / Thêm / Sửa / Xóa cho nhóm đang chọn trên từng phân hệ. Nhóm Quản trị luôn có toàn quyền (ô bị khóa). Chỉ có hiệu lực sau khi bấm "Lưu thay đổi" ở thanh dưới; người đang đăng nhập nhận quyền mới trong khoảng 1 phút.
                  </span>

                  <div className="flex gap-2">
                    {!isAdmin && <>
                      <button
                        type="button"
                        onClick={() => {
                          const updatedRoles = draftRoles.map(r => {
                            if (r.id === activeRole.id) {
                              const newPerms = { ...r.permissions };
                              modulesList.forEach(m => {
                                newPerms[m.code] = { view: true, create: true, edit: true, delete: true };
                              });
                              return { ...r, permissions: newPerms };
                            }
                            return r;
                          });
                          setDraftRoles(updatedRoles);
                        }}
                        className="text-amber-500 hover:text-amber-400 font-bold cursor-pointer"
                      >
                        Chọn tất cả
                      </button>
                      <span className="text-slate-700">|</span>
                      <button
                        type="button"
                        onClick={() => {
                          const updatedRoles = draftRoles.map(r => {
                            if (r.id === activeRole.id) {
                              const newPerms = { ...r.permissions };
                              modulesList.forEach(m => {
                                newPerms[m.code] = { view: false, create: false, edit: false, delete: false };
                              });
                              return { ...r, permissions: newPerms };
                            }
                            return r;
                          });
                          setDraftRoles(updatedRoles);
                        }}
                        className="text-slate-400 hover:text-slate-300 font-bold cursor-pointer"
                      >
                        Bỏ chọn hết
                      </button>
                    </>}
                  </div>
                </div>

                <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-950">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                      <thead>
                        <tr className="bg-slate-900 border-b border-slate-800 text-slate-400">
                          <th className="p-3 font-bold font-sans">Tên phân hệ hệ thống</th>
                          <th className="p-3 font-bold font-sans text-center w-24">Xem (View)</th>
                          <th className="p-3 font-bold font-sans text-center w-24">Thêm (Create)</th>
                          <th className="p-3 font-bold font-sans text-center w-24">Sửa (Edit)</th>
                          <th className="p-3 font-bold font-sans text-center w-24">Xóa (Delete)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-850">
                        {modulesList.map(m => {
                          const perm = activeRole.permissions[m.code] || { view: false, create: false, edit: false, delete: false };

                          const togglePerm = (action: 'view' | 'create' | 'edit' | 'delete') => {
                            // Admin luôn full quyền — không cho toggle
                            if (isAdmin) return;
                            const updatedRoles = draftRoles.map(r => {
                              if (r.id === activeRole.id) {
                                const newPerms = { ...r.permissions };
                                const currentPerms = newPerms[m.code] || { view: false, create: false, edit: false, delete: false };
                                const newVal = !currentPerms[action];

                                // 1. Cập nhật quyền cho module hiện tại
                                newPerms[m.code] = { ...currentPerms, [action]: newVal };

                                // 2. Auto-select/con: khi tick cha → tick hết tất cả con cùng action
                                const children = parentChildrenMap[m.code];
                                if (children) {
                                  children.forEach(childCode => {
                                    const childPerms = newPerms[childCode] || { view: false, create: false, edit: false, delete: false };
                                    newPerms[childCode] = { ...childPerms, [action]: newVal };
                                  });
                                }

                                // 3. Auto-uncheck cha: nếu untick 1 quyền ở con → untick quyền đó ở cha (nếu tất cả con đều false)
                                if (!newVal) {
                                  const parentCode = Object.keys(parentChildrenMap).find(p => parentChildrenMap[p].includes(m.code));
                                  if (parentCode) {
                                    const siblings = parentChildrenMap[parentCode];
                                    const allFalse = siblings.every(sibCode => {
                                      const sibPerms = newPerms[sibCode] || { view: false, create: false, edit: false, delete: false };
                                      return !sibPerms[action];
                                    });
                                    if (allFalse) {
                                      const parentPerms = newPerms[parentCode] || { view: false, create: false, edit: false, delete: false };
                                      newPerms[parentCode] = { ...parentPerms, [action]: false };
                                    }
                                  }
                                }

                                return { ...r, permissions: newPerms };
                              }
                              return r;
                            });
                            setDraftRoles(updatedRoles);
                          };

                          const isSub = m.name.trim().startsWith('↳');
                          // Dòng lĩnh vực tự tạo đứng riêng: không thụt vào, nhưng cũng không phải "menu cha"
                          const isParentRow = !isSub && !m.code.includes('_lv_');
                          return (
                            <tr key={m.code} className="hover:bg-slate-900/40 transition-colors">
                              <td className={`p-3 ${isSub ? 'pl-10' : ''}`}>
                                <div className={`font-bold ${isSub ? 'text-slate-300 font-medium' : 'text-white'} text-[12px]`}>{m.name}<HelpTip text={moduleHelp(m.desc, isParentRow)} label={m.name.replace('↳','').trim()} /></div>
                                <div className="text-[10px] text-slate-450 mt-0.5 leading-tight">{m.desc}</div>
                              </td>
                              <td className="p-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={isAdmin || perm.view || m.code === FORM_TEMPLATE_CODE}
                                  disabled={isAdmin || m.code === FORM_TEMPLATE_CODE}
                                  onChange={() => togglePerm('view')}
                                  className="w-4 h-4 rounded border-slate-800 bg-slate-950 text-amber-500 focus:ring-amber-500 accent-amber-500 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="p-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={isAdmin || perm.create}
                                  disabled={isAdmin}
                                  onChange={() => togglePerm('create')}
                                  className="w-4 h-4 rounded border-slate-800 bg-slate-950 text-amber-500 focus:ring-amber-500 accent-amber-500 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="p-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={isAdmin || perm.edit}
                                  disabled={isAdmin}
                                  onChange={() => togglePerm('edit')}
                                  className="w-4 h-4 rounded border-slate-800 bg-slate-950 text-amber-500 focus:ring-amber-500 accent-amber-500 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="p-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={isAdmin || perm.delete}
                                  disabled={isAdmin}
                                  onChange={() => togglePerm('delete')}
                                  className="w-4 h-4 rounded border-slate-800 bg-slate-950 text-amber-500 focus:ring-amber-500 accent-amber-500 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: MEMBERS IN THE ROLE */}
            {roleGroupTab === 'members' && (
              <div className="space-y-4 animate-fadeIn">

                <div className="bg-slate-950 p-4 border border-slate-850 rounded-xl space-y-3 relative">
                  <h5 className="font-extrabold text-[10px] text-amber-500 uppercase tracking-wider">
                    Thêm nhân viên mới vào nhóm vai trò
                  </h5>

                  <div className="relative w-full" id="role-member-multiselect">
                    {/* Control bar / Dropdown header */}
                    <div
                      onClick={() => setIsRoleDropdownOpen(!isRoleDropdownOpen)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-xs text-white outline-none font-sans font-bold cursor-pointer flex justify-between items-center hover:border-slate-700 transition-all select-none min-h-[38px] flex-wrap gap-1.5"
                    >
                      {selectedTempEmpIds.length === 0 ? (
                        <span className="text-slate-400">
                          -- Nhấn vào để tìm kiếm và chọn nhân viên gán vào nhóm này --
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1 items-center max-w-[90%]">
                          {selectedTempEmpIds.map(empId => {
                            const emp = employees.find(e => e.id === empId);
                            return (
                              <span
                                key={empId}
                                className="bg-amber-50 text-amber-700 font-bold px-2 py-0.5 rounded-md border border-amber-200 text-[10px] flex items-center gap-1 shrink-0"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedTempEmpIds(prev => prev.filter(id => id !== empId));
                                }}
                              >
                                {emp ? emp.name : empId}
                                <span className="text-[9px] hover:text-red-400 font-extrabold cursor-pointer ml-1">×</span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        {selectedTempEmpIds.length > 0 && (
                          <span className="text-[10px] bg-amber-500 text-slate-950 font-bold px-1.5 py-0.5 rounded-full">
                            {selectedTempEmpIds.length}
                          </span>
                        )}
                        <span className="text-slate-400 text-[10px]">▼</span>
                      </div>
                    </div>

                    {/* Dropdown list popover */}
                    {isRoleDropdownOpen && (
                      <div className="absolute left-0 right-0 mt-1.5 bg-slate-900 border border-slate-800 rounded-xl shadow-2xl z-50 p-3 space-y-2.5 max-h-80 overflow-y-auto flex flex-col">
                        {/* Inline Search Input */}
                        <div className="relative sticky top-0 bg-slate-900 pb-1 shrink-0 z-10">
                          <input
                            type="text"
                            placeholder="Tìm kiếm theo Mã NV, Tên, Phòng ban, Chức vụ..."
                            value={roleSearchQuery}
                            onChange={(e) => setRoleSearchQuery(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-800 rounded-md p-2 pl-8 text-xs text-white outline-none placeholder-slate-500 focus:border-slate-700 transition-all font-sans font-bold"
                            autoFocus
                          />
                          <span className="absolute left-2.5 top-2.5 text-slate-550">🔍</span>
                          {roleSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setRoleSearchQuery('')}
                              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-white text-xs bg-transparent border-none cursor-pointer font-bold"
                            >
                              Xóa
                            </button>
                          )}
                        </div>

                        {/* Dropdown Options List */}
                        <div className="space-y-1 overflow-y-auto max-h-48 pr-1 flex-1">
                          {(() => {
                            const availableEmployees = employees.filter(emp => emp.hasSystemAccount && !activeRole.memberIds.includes(emp.id));
                            const filtered = availableEmployees.filter(emp => {
                              const query = roleSearchQuery.toLowerCase();
                              return (
                                emp.id.toLowerCase().includes(query) ||
                                emp.name.toLowerCase().includes(query) ||
                                (emp.department || '').toLowerCase().includes(query) ||
                                (emp.position || '').toLowerCase().includes(query)
                              );
                            });

                            if (filtered.length === 0) {
                              return (
                                <div className="text-center py-4 text-xs text-slate-500 italic">
                                  Không tìm thấy nhân viên nào phù hợp
                                </div>
                              );
                            }

                            return filtered.map(emp => {
                              const isChecked = selectedTempEmpIds.includes(emp.id);
                              const existingRole = roles.find(r => r.memberIds.includes(emp.id));

                              return (
                                <div
                                  key={emp.id}
                                  onClick={() => {
                                    if (isChecked) {
                                      setSelectedTempEmpIds(prev => prev.filter(id => id !== emp.id));
                                    } else {
                                      setSelectedTempEmpIds(prev => [...prev, emp.id]);
                                    }
                                  }}
                                  className={`flex items-start gap-3 p-2 rounded-md cursor-pointer transition-all ${
                                    isChecked ? 'bg-amber-50 border-amber-200' : 'hover:bg-slate-800/60'
                                  } border border-transparent`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => {}}
                                    className="mt-0.5 rounded accent-amber-500 cursor-pointer h-3.5 w-3.5 shrink-0"
                                  />
                                  <div className="flex-1 min-w-0 text-left">
                                    <div className="flex justify-between items-center flex-wrap gap-1.5">
                                      <span className="text-xs font-bold text-white font-sans">
                                        {emp.name} <span className="text-slate-550 font-mono text-[10px]">({emp.id})</span>
                                      </span>
                                      {existingRole && (
                                        <span className="text-[9px] bg-slate-850 border border-slate-800 text-slate-400 font-extrabold px-1.5 py-0.5 rounded">
                                          Thuộc: {existingRole.name}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-slate-400 mt-0.5">
                                      {emp.position} — {emp.department}
                                    </p>
                                  </div>
                                </div>
                              );
                            });
                          })()}
                        </div>

                        {/* Actions inside list */}
                        <div className="flex items-center justify-between pt-2 border-t border-slate-800 sticky bottom-0 bg-slate-900 shrink-0">
                          <div className="text-[10px] text-slate-400 font-bold">
                            Đã chọn: <span className="text-amber-500">{selectedTempEmpIds.length}</span> nhân sự
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedTempEmpIds([])}
                              className="px-2.5 py-1 text-[10.5px] bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-md cursor-pointer transition-all"
                            >
                              Bỏ chọn tất cả
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsRoleDropdownOpen(false)}
                              className="px-2.5 py-1 text-[10.5px] bg-slate-950 hover:bg-slate-850 text-slate-400 font-bold rounded-md cursor-pointer transition-all border border-slate-800"
                            >
                              Đóng
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Multi-add confirmation bar */}
                  {selectedTempEmpIds.length > 0 && (
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center p-3 bg-amber-50 border border-amber-200 rounded-xl gap-2 animate-fadeIn">
                      <div className="text-[10.5px] text-amber-700 font-bold">
                        👉 Sẵn sàng gán <span className="underline">{selectedTempEmpIds.length}</span> nhân sự mới vào nhóm <span className="text-white">"{activeRole.name}"</span>
                      </div>
                      <div className="flex gap-2 w-full sm:w-auto shrink-0 justify-end">
                        <button
                          type="button"
                          onClick={() => setSelectedTempEmpIds([])}
                          className="px-3 py-1.5 text-xs bg-slate-900 hover:bg-slate-800 text-slate-400 font-bold rounded-xl cursor-pointer transition-all"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const cleanedRoles = draftRoles.map(r => ({
                              ...r,
                              memberIds: r.memberIds.filter(id => !selectedTempEmpIds.includes(id))
                            }));

                            const updatedRoles = cleanedRoles.map(r => {
                              if (r.id === activeRole.id) {
                                return { ...r, memberIds: [...r.memberIds, ...selectedTempEmpIds] };
                              }
                              return r;
                            });

                            setDraftRoles(updatedRoles);
                            setSelectedTempEmpIds([]);
                            setIsRoleDropdownOpen(false);
                          }}
                          className="px-4 py-1.5 text-xs bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold rounded-xl cursor-pointer transition-all shadow-md"
                        >
                          Gán ngay
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="text-[9.5px] text-slate-500 italic">
                    * Nhân viên chỉ có thể thuộc tối đa một nhóm vai trò phân quyền. Gán vào nhóm mới sẽ tự động hủy gán ở nhóm cũ.
                  </p>
                </div>

                <div className="border border-slate-800 rounded-xl overflow-x-auto bg-slate-950">
                  <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                    <thead>
                      <tr className="bg-slate-900 border-b border-slate-800 text-slate-400">
                        <th className="p-3 font-bold font-sans w-20">Mã NV</th>
                        <th className="p-3 font-bold font-sans">Họ và tên</th>
                        <th className="p-3 font-bold font-sans">Phòng ban</th>
                        <th className="p-3 font-bold font-sans">Chức vụ</th>
                        <th className="p-3 font-bold font-sans text-center w-24">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-850">
                      {activeRole.memberIds.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-500 italic">
                            Nhóm vai trò này hiện chưa có nhân sự nào trực thuộc. Hãy gán thành viên ở trên.
                          </td>
                        </tr>
                      ) : (
                        activeRole.memberIds.map(empId => {
                          const emp = employees.find(e => e.id === empId);
                          if (!emp) {
                            return (
                              <tr key={empId} className="hover:bg-slate-900/40 transition-colors">
                                <td className="p-3 font-mono text-slate-500">{empId}</td>
                                <td colSpan={3} className="p-3 text-slate-500 italic">Hồ sơ đã bị xóa hoặc không tồn tại</td>
                                <td className="p-3 text-center">
                                  {confirmRemoveMember && confirmRemoveMember.roleId === activeRole.id && confirmRemoveMember.empId === empId ? (
                                    <div className="flex items-center justify-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const updated = draftRoles.map(r => {
                                            if (r.id === activeRole.id) {
                                              return { ...r, memberIds: r.memberIds.filter(id => id !== empId) };
                                            }
                                            return r;
                                          });
                                          setDraftRoles(updated);
                                          setConfirmRemoveMember(null);
                                        }}
                                        style={{ color: '#ffffff' }} className="px-2 py-0.5 bg-red-600 hover:bg-red-500 text-white font-bold text-[10px] rounded cursor-pointer transition-all"
                                      >
                                        Xác nhận
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmRemoveMember(null)}
                                        className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-[10px] rounded cursor-pointer transition-all"
                                      >
                                        Hủy
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRemoveMember({ roleId: activeRole.id, empId: empId })}
                                      className="text-red-400 hover:text-red-300 font-bold cursor-pointer bg-transparent border-none"
                                    >
                                      Gỡ bỏ
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          }

                          return (
                            <tr key={emp.id} className="hover:bg-slate-900/40 transition-colors">
                              <td className="p-3 font-mono font-bold text-amber-500">{emp.id}</td>
                              <td className="p-3 font-bold text-white">{emp.name}</td>
                              <td className="p-3 text-slate-400">{emp.department}</td>
                              <td className="p-3 text-slate-300 font-medium">{emp.position}</td>
                              <td className="p-3 text-center">
                                {confirmRemoveMember && confirmRemoveMember.roleId === activeRole.id && confirmRemoveMember.empId === emp.id ? (
                                  <div className="flex items-center justify-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const updated = draftRoles.map(r => {
                                          if (r.id === activeRole.id) {
                                            return { ...r, memberIds: r.memberIds.filter(id => id !== emp.id) };
                                          }
                                          return r;
                                        });
                                        setDraftRoles(updated);
                                        setConfirmRemoveMember(null);
                                      }}
                                      style={{ color: '#ffffff' }} className="px-2 py-0.5 bg-red-600 hover:bg-red-500 text-white font-bold text-[10px] rounded cursor-pointer transition-all"
                                    >
                                      Xác nhận
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRemoveMember(null)}
                                      className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-[10px] rounded cursor-pointer transition-all"
                                    >
                                      Hủy
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRemoveMember({ roleId: activeRole.id, empId: emp.id })}
                                    className="text-rose-450 hover:text-rose-400 font-bold hover:underline cursor-pointer bg-transparent border-none"
                                  >
                                    Gỡ bỏ
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          </div>
        );
      })()}

      {/* TOP TAB: QUYỀN DỰ ÁN (độc lập, không phụ thuộc Nhóm Vai Trò) */}
      {roleMainTab === 'task' && (
        <div className="w-full bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5 text-left">
          <div className="bg-slate-950 p-4 rounded-xl border border-slate-850">
            <h4 className="font-extrabold text-sm text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-500" /> Cấu hình Quyền Dự Án
            </h4>
            <p className="text-[10.5px] text-slate-400 mt-1">
              Quyền ở cấp dự án và bảng Kanban, gồm 2 phần: <b>Theo vị trí trong dự án</b> (7 vai trò: Giám Đốc, Trưởng Dự Án, Người Giao Việc, Phụ Trách CV, Phụ Trách NV, Kế Toán, Thành Viên — áp dụng cho toàn doanh nghiệp) và <b>Vai trò nhóm HRM</b> (quyền cấp thêm cho từng nhóm vai trò, hiệu lực ở mọi dự án). Mỗi ô = vai trò/nhóm đó có được làm thao tác đó không. Tích ô rồi bấm Lưu thay đổi.
            </p>
          </div>
          <ProjectPermissionModal
            isOpen={true}
            onClose={() => setRoleMainTab('group')}
            onSave={handleSaveProject}
            mode="inline"
            value={draftMatrix}
            onChange={setDraftMatrix}
            hasChanges={projectChanged}
            savedValue={savedMatrix}
            onUnsavedCountChange={setRgUnsaved}
            auditActor={auditActor}
            // Trước đây các nút Hủy/Đặt mặc định/Khôi phục mặc định của thanh Lưu cục bộ (ngay dưới
            // bảng "Theo vị trí") là no-op — không có tác dụng gì. Nối vào state draftMatrix/savedMatrix
            // thật ở đây để chúng hoạt động đúng, đồng thời KHÔNG hiển thị thêm thanh Lưu ở cuối trang
            // (xem SaveActionBar bên dưới) để tránh 2 thanh trùng lặp gây nhầm lẫn.
            onCancelContext={() => setDraftMatrix(JSON.parse(JSON.stringify(savedMatrix)))}
            onSetDefaultContext={() => { saveDefaultSnapshot('project', draftMatrix).catch(() => {}); addToast({ title: '📌 Đã đặt mặc định', message: 'Cấu hình quyền dự án hiện tại đã được lưu làm mặc định.', type: 'info' }); }}
            onRestoreDefaultContext={() => {
              const snap = loadDefaultSnapshot('project');
              if (!snap) { addToast({ title: '⚠️ Chưa có mặc định', message: 'Tab này chưa được đặt cấu hình mặc định.', type: 'warning' }); return; }
              if (!window.confirm('Khôi phục cấu hình về mặc định đã lưu? Các thay đổi chưa lưu sẽ bị mất.')) return;
              setDraftMatrix(snap);
              addToast({ title: '↩️ Đã khôi phục', message: 'Đã khôi phục cấu hình mặc định.', type: 'info' });
            }}
            hasDefaultContext={!!loadDefaultSnapshot('project')}
          />
        </div>
      )}

      {/* TOP TAB: QUYỀN PHÊ DUYỆT (độc lập, không phụ thuộc Nhóm Vai Trò) */}
      {roleMainTab === 'approval' && (
        <div className="w-full bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5 text-left">
          <div className="bg-slate-950 p-4 rounded-xl border border-slate-850">
            <h4 className="font-extrabold text-sm text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#0d47c9]" /> Cấu hình Quyền Phê Duyệt
            </h4>
            <p className="text-[10.5px] text-slate-400 mt-1">
              Đây là cấu hình TOÀN CỤC (không phụ thuộc Nhóm Vai Trò). Chỉ định người duyệt/điều phối cho: hồ sơ dự án (Báo Giá, Hợp Đồng, Nghiệm Thu, Thanh Lý, điều phối và xét duyệt vật tư), hồ sơ nhân sự (Đơn Xin Nghỉ Phép, Tạm Ứng Lương Nhanh, Công Tác Phí, Phiếu Lương) và tài chính (Đề Xuất Chi Phí, Tạm Ứng Thầu Phụ). Người được chỉ định hiển thị tự động trong biểu mẫu tương ứng. Giám đốc (nhóm quản trị) luôn duyệt được mọi loại, không phụ thuộc danh sách. Loại đã bật mà chưa chọn người sẽ hiện cảnh báo.
            </p>
          </div>

          <div className="space-y-6">
              {/* HỒ SƠ DỰ ÁN */}
              <div className="border border-slate-800 rounded-xl overflow-hidden">
                <div className="bg-[#e8efff] px-4 py-2.5 border-b border-slate-800">
                  <h5 className="font-extrabold text-[11px] text-[#0d47c9] uppercase tracking-wider">Hồ Sơ Dự Án</h5>
                </div>
                <div className="divide-y divide-slate-850">
                  {approvalDocumentTypes.filter(t => t.group === 'Hồ Sơ Dự Án').map(t => {
                    const perm = getCurrentApprovalPerm(t.type);
                    const enabled = !!perm?.canApprove;
                    return (
                      <div key={t.type} className="p-4 bg-slate-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => handleToggleApproval(t.type as ApprovalPermission['documentType'], t.label, e.target.checked)}
                            className="w-4 h-4 rounded border-slate-800 bg-slate-950 text-[#0d47c9] focus:ring-[#0d47c9] accent-[#0d47c9] cursor-pointer"
                          />
                          <span className="font-bold text-xs text-white">{t.label}</span><HelpTip text={APPROVAL_DOC_HELP[t.type] || t.label} label={t.label} />{enabled && getCurrentApproverIds(t.type).length === 0 && (
                            <span data-testid="approval-empty-warning" className="ml-2 text-[10px] font-bold text-amber-600" title="Đã bật nhưng chưa chọn ai: chỉ Giám đốc duyệt được (một số hồ sơ không hạn chế người duyệt khi để trống).">⚠ Chưa chọn người duyệt</span>
                          )}
                        </div>
                        {enabled && (
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-slate-400 shrink-0">Người duyệt (bất kỳ ai trong danh sách đều duyệt được):</span>
                            <SearchableMultiSelect
                              options={employees.filter(emp => emp.hasSystemAccount).map(emp => ({ id: emp.id, label: `${emp.name} (${emp.position})` }))}
                              value={getCurrentApproverIds(t.type)}
                              onChange={(ids) => handleChangeApprovers(t.type as ApprovalPermission['documentType'], t.label, ids)}
                              className="min-w-[220px] max-w-[360px]"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* HỒ SƠ NHÂN SỰ */}
              <div className="border border-slate-800 rounded-xl overflow-hidden">
                <div className="bg-orange-50 px-4 py-2.5 border-b border-slate-800">
                  <h5 className="font-extrabold text-[11px] text-orange-700 uppercase tracking-wider">Hồ Sơ Nhân Sự</h5>
                </div>
                <div className="divide-y divide-slate-850">
                  {approvalDocumentTypes.filter(t => t.group === 'Hồ Sơ Nhân Sự').map(t => {
                    const perm = getCurrentApprovalPerm(t.type);
                    const enabled = !!perm?.canApprove;
                    return (
                      <div key={t.type} className="p-4 bg-slate-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => handleToggleApproval(t.type as ApprovalPermission['documentType'], t.label, e.target.checked)}
                            className="w-4 h-4 rounded border-slate-800 bg-slate-950 text-[#0d47c9] focus:ring-[#0d47c9] accent-[#0d47c9] cursor-pointer"
                          />
                          <span className="font-bold text-xs text-white">{t.label}</span><HelpTip text={APPROVAL_DOC_HELP[t.type] || t.label} label={t.label} />{enabled && getCurrentApproverIds(t.type).length === 0 && (
                            <span data-testid="approval-empty-warning" className="ml-2 text-[10px] font-bold text-amber-600" title="Đã bật nhưng chưa chọn ai: chỉ Giám đốc duyệt được (một số hồ sơ không hạn chế người duyệt khi để trống).">⚠ Chưa chọn người duyệt</span>
                          )}
                        </div>
                        {enabled && (
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-2">
                              {/* "Phiếu Lương" cấu hình 2 người (giống nhóm Tài Chính - Kế Toán):
                                  approver = "Người phát lương", settler = "Kế toán" — thay cho
                                  việc phải nhập lại 2 trường này mỗi lần in phiếu lương. */}
                              <span className="text-[10px] text-slate-400 shrink-0">{t.type === 'payroll' ? 'Người phát lương:' : 'Người xét duyệt (nhiều người):'}</span>
                              <SearchableMultiSelect
                                options={employees.filter(emp => emp.hasSystemAccount).map(emp => ({ id: emp.id, label: `${emp.name} (${emp.position})` }))}
                                value={getCurrentApproverIds(t.type)}
                                onChange={(ids) => handleChangeApprovers(t.type as ApprovalPermission['documentType'], t.label, ids)}
                                className="min-w-[220px] max-w-[360px]"
                              />
                            </div>
                            {t.type === 'payroll' && (
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] text-slate-400 shrink-0">Kế toán (nhiều người):</span>
                                <SearchableMultiSelect
                                  options={employees.filter(emp => emp.hasSystemAccount).map(emp => ({ id: emp.id, label: `${emp.name} (${emp.position})` }))}
                                  value={getCurrentSettlerIds(t.type)}
                                  onChange={(ids) => handleChangeSettlers(t.type as ApprovalPermission['documentType'], t.label, ids)}
                                  className="min-w-[220px] max-w-[360px]"
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* TÀI CHÍNH - KẾ TOÁN */}
              <div className="border border-slate-800 rounded-xl overflow-hidden">
                <div className="bg-emerald-50 px-4 py-2.5 border-b border-slate-800">
                  <h5 className="font-extrabold text-[11px] text-emerald-700 uppercase tracking-wider">Tài Chính - Kế Toán</h5>
                </div>
                <div className="divide-y divide-slate-850">
                  {approvalDocumentTypes.filter(t => t.group === 'Tài Chính - Kế Toán').map(t => {
                    const perm = getCurrentApprovalPerm(t.type);
                    const enabled = !!perm?.canApprove;
                    return (
                      <div key={t.type} className="p-4 bg-slate-950/40 flex flex-col gap-3">
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => handleToggleApproval(t.type as ApprovalPermission['documentType'], t.label, e.target.checked)}
                            className="w-4 h-4 rounded border-slate-800 bg-slate-950 text-[#0d47c9] focus:ring-[#0d47c9] accent-[#0d47c9] cursor-pointer"
                          />
                          <span className="font-bold text-xs text-white">{t.label}</span><HelpTip text={APPROVAL_DOC_HELP[t.type] || t.label} label={t.label} />{enabled && getCurrentApproverIds(t.type).length === 0 && (
                            <span data-testid="approval-empty-warning" className="ml-2 text-[10px] font-bold text-amber-600" title="Đã bật nhưng chưa chọn ai: chỉ Giám đốc duyệt được (một số hồ sơ không hạn chế người duyệt khi để trống).">⚠ Chưa chọn người duyệt</span>
                          )}
                        </div>
                        {enabled && (
                          <div className="flex flex-col sm:flex-row gap-3 pl-7">
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] text-slate-400 shrink-0">Người xét duyệt (nhiều người):</span>
                              <SearchableMultiSelect
                                options={employees.filter(emp => emp.hasSystemAccount).map(emp => ({ id: emp.id, label: `${emp.name} (${emp.position})` }))}
                                value={getCurrentApproverIds(t.type)}
                                onChange={(ids) => handleChangeApprovers(t.type as ApprovalPermission['documentType'], t.label, ids)}
                                className="min-w-[220px] max-w-[320px]"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] text-slate-400 shrink-0">Người quyết toán (nhiều người):</span>
                              <SearchableMultiSelect
                                options={employees.filter(emp => emp.hasSystemAccount).map(emp => ({ id: emp.id, label: `${emp.name} (${emp.position})` }))}
                                value={getCurrentSettlerIds(t.type)}
                                onChange={(ids) => handleChangeSettlers(t.type as ApprovalPermission['documentType'], t.label, ids)}
                                className="min-w-[220px] max-w-[320px]"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="text-[9.5px] text-slate-500 italic">
                * Trường "Người Xét Duyệt" trong Lập Đơn Nghỉ Phép & Chi Tiết Nhân Sự và "Người Duyệt" trong Đề Xuất Tạm Ứng Lương Nhân Sự sẽ hiển thị tên người được chỉ định ở đây và không cho phép sửa. Tại "Trung tâm Lập chi & Đề xuất" (Tài Chính - Kế Toán), "Người xét duyệt" & "Người quyết toán" được đọc từ đây, hiển thị ở dạng chỉ đọc.
              </p>
          </div>
        </div>
      )}

      {/* ─── Save Action Bar ───────────────────────────────────────────────────────
          Tab "Quyền Dự Án" (task) KHÔNG dùng thanh này: nó có 2 sub-tab ("Theo vị trí" và
          "Vai trò nhóm HRM"), mỗi sub-tab đã tự vẽ thanh Lưu/Hủy riêng đúng với state của nó
          (xem <ProjectPermissionModal mode="inline">). Trước đây thanh chung này CŨNG hiện ở
          tab "task", tạo ra 2 thanh trùng lặp cho "Theo vị trí" (1 cái là no-op) và hiển thị SAI
          trạng thái "chưa lưu"/nút Lưu cho "Vai trò nhóm HRM" (chỉ theo dõi draftMatrix, không
          theo dõi rgMatrix nội bộ của ProjectPermissionModal) — dễ khiến tưởng đã lưu nhưng chưa. */}
      {(roleMainTab === 'group' || roleMainTab === 'approval') && (
        <SaveActionBar
          changed={roleMainTab === 'group' ? groupChanged : approvalChanged}
          changeCount={roleMainTab === 'group' ? groupCount : approvalCount}
          onSave={roleMainTab === 'group' ? handleSaveGroup : handleSaveApproval}
          onCancel={() => {
            if (roleMainTab === 'group') setDraftRoles([...roles]);
            else setDraftApprovalConfig(JSON.parse(JSON.stringify(savedApprovalConfig)));
          }}
          onSetDefault={handleSetDefault}
          onRestoreDefault={handleRestoreDefault}
          hasDefault={!!getCurrentTabDefault()}
          accent={roleMainTab === 'approval' ? 'sky' : 'amber'}
        />
      )}
    </div>
  );
}
