import React, { useState, useEffect, useCallback, useRef } from 'react';
import { isImeComposing } from '../lib/ime';   // Enter lúc đang ghép chữ tiếng Việt chỉ chốt chữ, không kích hoạt hành động
import * as MT from '../lib/messageTemplates';
import { createPortal } from 'react-dom';
import { postProjectNotice } from '../lib/projectNotice';
import { exportProjectLogExcel } from '../lib/projectEventsExport';
import ProjectActivityModal from './ProjectActivityModal';
import { Project, ProjectStatus, Customer, Employee, Task, TaskUpdatePayload, TaskPriority, TaskStatus, ProjectDoc, Receipt, Payment, Quote, SubcontractorAdvanceProposal, ArchivedQuote, SubTaskMission, SubTaskMissionTemplate, Supplier, ChatMessage, ProjectType } from '../types';
import ProjectProgressCard from './kanban/ProjectProgressCard';
import ProjectTimeline from './kanban/ProjectTimeline';
import { getProjectDaysLeft, compareByDaysLeft } from '../lib/projectDeadline';
import { computeProjectProgress } from '../lib/projectProgress';
import { quoteTabOfType, builtinSectorKey, isCustomSector } from '../features/sectors/registry';
import { quoteSectorsOfType } from '../features/sectors/customSectors';
import { getDefaultColumns, getColumnStyleDetails, getProjectColumnId, getAbbrev, addColumnReducer, deleteColumnReducer, updateColumnReducer, updateColumnAutomationReducer, ensureColumnsHaveAutomationDefaults, KanbanColumn, AVAILABLE_CARD_COLORS, completionUpdate, formatDateTime } from '../lib/kanbanLogic';
import { planColumnSync } from '../lib/columnSync';
import { useNotification } from '../context';
import {
  Plus, Search, Edit2, Check, Settings, Play, ArrowRight, CheckSquare,
  User, Calendar, DollarSign, Image as ImageIcon, MessageSquare,
  Paperclip, Tag, Trash2, X, Send, AlertCircle, FileUp, Shield,
  HelpCircle, ChevronLeft, ChevronRight, CheckCircle2, Award, Zap, Briefcase, FileText, Save, Link,
  Users, Mail, Percent, ListTodo, RotateCcw, Calculator, Sliders, Type, MoreVertical,
  ZoomIn, ZoomOut, Lock
, Scale, Clock, RefreshCw } from 'lucide-react';
// MODULE NHẬP (Imports)
// -----------------------
// ./TaskDetailModal         → Modal chi tiết công việc (Task)
// ./QuotationTableSheet     → Sheet bảng báo giá (Quote)
// ./ConnectedToolsModal     → Modal công cụ kết nối (Duyệt, Chi phí, Vật tư, ...)
// ../lib/dbService           → Service IndexedDB (thao tác với archivedQuotes, constructionQuotes, ...)
// ./SearchableEmployeeSelect → Component chọn nhân viên có ô tìm kiếm
// ./kanban/ColumnSettingsModal → Modal cài đặt cột Kanban
// lucide-react               → Icon UI (Plus, Search, Edit2, Check, Settings, Play, ...)
// ../context                  → useNotification() hiển thị toast thông báo
// ../types                    → Các định nghĩa TypeScript: Project, Customer, Employee, Task, TaskPriority, TaskStatus, ProjectDoc, Receipt, Payment, Quote, SubcontractorAdvanceProposal, ArchivedQuote
// ../lib/kanbanLogic          → getDefaultColumns, getColumnStyleDetails, getProjectColumnId, getAbbrev, addColumnReducer, deleteColumnReducer, updateColumnReducer, updateColumnAutomationReducer, KanbanColumn, AVAILABLE_CARD_COLORS
import TaskDetailModal from './TaskDetailModal';
import { can as canProjectAction, loadProjectPermissions, syncProjectPermissionsFromDb } from './hr/hrProjectPermissions';
import { canViewTask, loadTaskPermissionMatrix, isTaskReadOnlyFor } from './hr/hrTaskPermissions';
import QuotationTableSheet from './QuotationTableSheet';
import ConnectedToolsModal from './ConnectedToolsModal';
import { dbService } from '../lib/dbService';
import { generateProjectId } from '../lib/projectId';
import UserAvatar from './UserAvatar';
import { sendGroupChatMessage, sendApprovalDirectMessage, ensureProjectChatGroup, addMemberToConversation } from '../lib/chatStore';
import SearchableEmployeeSelect from './SearchableEmployeeSelect';
import ColumnSettingsModal from './kanban/ColumnSettingsModal';
import MissionConfigEditor from './MissionConfigEditor';
import MiniLoader from './MiniLoader';

export type { KanbanColumn } from '../lib/kanbanLogic';

// Ánh xạ loại dự án (lĩnh vực) → tab Lưu Trữ Hồ Sơ tương ứng
// (quy tắc nằm ở danh sách lĩnh vực dùng chung; general / trống mở Hồ Sơ Nội Thất)
const sectorArchiveTab = quoteTabOfType;

// Quy trình tự động "Cập nhật trạng thái" — các trạng thái dự án mà quản trị
// có thể chọn áp cho thẻ khi dự án được kéo vào một cột Kanban.
const STATUS_SET_OPTIONS: { value: ProjectStatus; label: string }[] = [
  { value: 'processing', label: 'Đang triển khai' },
  { value: 'paused', label: 'Tạm ngưng' },
  { value: 'completed', label: 'Hoàn thành' },
  { value: 'maintenance', label: 'Đang Bảo Trì' },
  { value: 'cancelled', label: 'Đã Hủy' },
];
const STATUS_SET_DEFAULT: ProjectStatus = 'processing';

// PROPS (Interface) - Định nghĩa các props component nhận từ parent (App.tsx / SectorKanbanWrapper)
// =================================================================================================
// sector: 'construction' | 'furniture' | 'mechanical' → Phân hệ (Xây dựng/Nội thất/Cơ khí); `lv_...` → lĩnh vực tự tạo (kèm sectorName)
// projects, customers, employees, tasks → Mảng dữ liệu chính từ App.tsx
// receipts, payments → Dữ liệu tài chính
// onAddProject, onUpdateProject, onDeleteProject → Callbacks thao tác Project
// onAddTask, onUpdateTask, onDeleteTask, onDeleteMultipleTasks → Callbacks thao tác Task
// onAddCustomer → Callback thêm khách hàng
// theme → light only (dark mode removed)
// currentUser → Employee hiện tại (dùng phân quyền)
// quotes → Danh sách báo giá
// onRedirectToQuote, onRedirectToSubcontractor → Callbacks điều hướng
interface ProjectKanbanBoardProps {
  sector: string;
  /** Tên hiển thị của lĩnh vực tự tạo */
  sectorName?: string;
  projects: Project[];
  customers: Customer[];
  employees: Employee[];
  tasks: Task[];
  receipts: Receipt[];
  payments: Payment[];
  onAddProject: (newProject: Project) => void;
  onUpdateProject: (id: string, updates: Partial<Project>) => void;
  onDeleteProject?: (id: string) => void;
  onAddTask: (newTask: Task) => void;
  onUpdateTask: (id: string, updates: TaskUpdatePayload) => Promise<boolean> | void;
  onDeleteTask?: (id: string) => void;
  onDeleteMultipleTasks?: (ids: string[]) => void;
  onAddCustomer?: (newCust: Customer) => void;
  currentUser?: Employee;
  quotes?: Quote[];
  onRedirectToQuote?: (projectId: string) => void;
  onRedirectToSubcontractor?: (projectId: string, subcontractorId: string, workName: string) => void;
  /** Mở sẵn chi tiết dự án này khi vào bảng (vd từ nút "Mở công trình" ở Tin nhắn) */
  initialProjectId?: string;
  onInitialProjectOpened?: () => void;
}

export default function ProjectKanbanBoard({
  sector,
  sectorName,
  projects,
  customers,
  employees,
  tasks,
  receipts,
  payments,
  onAddProject,
  onUpdateProject,
  onDeleteProject,
  onAddTask,
  onUpdateTask,
  onAddCustomer,
  onDeleteTask,
  onDeleteMultipleTasks,
  currentUser,
  quotes,
  onRedirectToQuote,
  onRedirectToSubcontractor,
  initialProjectId,
  onInitialProjectOpened
}: ProjectKanbanBoardProps) {
  const { addToast } = useNotification(); // Toast thông báo từ context

  // ─── GỬI THÔNG BÁO VÀO NHÓM CHAT DỰ ÁN ───────────────────────────────────
  // Hàm bọc quanh sendGroupChatMessage (lib/chatStore). Truyền sẵn MÃ NHÓM CHAT
  // = `conv_project_<projectId>` để tin nhắn đến ĐÚNG nhóm chat dự án (nhóm này
  // được tự động tạo khi khởi tạo dự án qua ensureProjectChatGroup).
  // CÁCH DÙNG: notifyProjectChat('📌 nội dung tùy biến') — người gửi lấy từ currentUser.
  // 🔧 FIX: Đảm bảo NHÓM CHAT DỰ ÁN tồn tại (cache + Supabase) VÀ user hiện tại là
  // thành viên TRƯỚC KHI gửi. sendGroupChatMessage chỉ gửi khi conversation
  // conv_project_<id> đã nằm trong cache, và MessagesView chỉ hiển thị nhóm có
  // user là participant. Với dự án mà user KHÔNG phải PM (hoặc chưa bấm "Đồng bộ
  // nhân sự"), conversation không được nạp vào cache → sendGroupChatMessage trả
  // về null → tin nhắn bị bỏ qua SILENT. Gửi BÊN TRONG .then(ensureProjectChatGroup)
  // để conversation đã upsert lên Supabase trước khi push message (tránh vi phạm FK).
  // NAY: ghi vào NHẬT KÝ DỰ ÁN (nút "Nhật ký dự án" ở chi tiết dự án / khung thông tin hội thoại) thay vì nhắn vào nhóm chat —
  // nhóm chat chỉ còn thảo luận. Vẫn đảm bảo nhóm tồn tại + người liên quan là thành viên (xem lib/projectNotice.ts).
  // Chưa chạy migration nhật ký → tự gửi vào nhóm chat như cũ.
  const notifyProjectChat = (content: string, relatedEntity?: ChatMessage['relatedEntity'], extraMemberIds?: string[], extra?: { from?: string; to?: string; objName?: string }) => {
    const pid = selectedProject?.id;
    if (!pid || !currentUser) return;
    postProjectNotice({
      project: { id: pid, name: selectedProject?.name || '', pmId: selectedProject?.pmId },
      actor: { id: currentUser.id, name: currentUser.name, role: currentUser.role },
      content, relatedEntity, memberIds: extraMemberIds, ...extra,
    });
  };

  // ─── GỬI THÔNG BÁO VÀO NHÓM CHAT DỰ ÁN SAU KHI SAVE THÀNH CÔNG ───────────
  // Wrapper: await onUpdateProject, nếu save thành công thì mới gửi tin nhắn.
  const notifyProjectChatAfterSave = async (
    savePromise: void | Promise<void>,
    content: string,
    relatedEntity?: ChatMessage['relatedEntity'],
    extraMemberIds?: string[],
    extra?: { from?: string; to?: string; objName?: string }
  ): Promise<void> => {
    try {
      await savePromise;
      if (selectedProject?.id) {
        notifyProjectChat(content, relatedEntity, extraMemberIds, extra);
      }
    } catch (err) {
      console.error('Save failed, not sending chat message:', err);
      throw err;
    }
  };

  // ─── THÔNG BÁO CÔNG VIỆC TỰ ĐỘNG (automation Kanban) ────────────────────
  // Automation không có "người giao chủ động" — người giao là PM dự án (assignerId).
  // Khi rule sinh công việc con, gửi tin cá nhân cho người được giao (assigneeId)
  // + thêm assigner & assignee vào nhóm chat dự án (membership = phân quyền mở nhóm).
  const notifyAutoAssignedTask = (autoTask: Task, proj: { id: string; name: string; pmId?: string }) => {
    const assigneeEmp = employees.find(e => e.id === autoTask.assigneeId);
    // Người giao hệ thống = PM dự án (hoặc fallback). Tin gửi từ PM để người nhận biết ai giao.
    const assignerId = autoTask.assignerId || proj.pmId || 'emp_3';
    const assignerEmp = employees.find(e => e.id === assignerId);
    // 📒 NHẬT KÝ: công việc do quy trình Kanban tự tạo (trước đây chỉ nhắn riêng người nhận, dự án không có dấu vết)
    postProjectNotice({
      project: { id: proj.id, name: proj.name, pmId: proj.pmId },
      actor: { id: assignerId, name: assignerEmp?.name || 'Hệ thống', role: assignerEmp?.role },
      content: MT.nk.taoCongViecTuDong({ task: autoTask.name, assignee: assigneeEmp?.name, deadline: autoTask.deadline }),
      memberIds: [autoTask.assigneeId], taskId: autoTask.id, objKind: 'task', objName: autoTask.name,
    });
    if (assignerEmp && assigneeEmp && assignerEmp.id !== assigneeEmp.id) {
      sendApprovalDirectMessage({
        senderId: assignerEmp.id,
        senderName: assignerEmp.name,
        senderRole: assignerEmp.role,
        recipientId: assigneeEmp.id,
        recipientName: assigneeEmp.name,
        content: MT.giaoViecTuDong({ task: autoTask.name, deadline: autoTask.deadline, project: proj.name }),
        relatedEntity: { type: 'task', id: autoTask.id },
      });
    }
    // 🧩 Nhắn thêm cho NGƯỜI PHỤ TRÁCH CHÍNH của từng nhiệm vụ con trong công việc.
    // Bỏ qua nếu trùng với task assignee (người đó đã nhận tin giao công việc chứa mission)
    // hoặc trùng với PM (người giao) — tránh spam trùng tin.
    (autoTask.missions || []).forEach(mission => {
      const mAssigneeId = mission.mainAssigneeId;
      if (!mAssigneeId || mAssigneeId === assignerId || mAssigneeId === autoTask.assigneeId) return;
      const mAssigneeEmp = employees.find(e => e.id === mAssigneeId);
      if (!mAssigneeEmp) return;
      sendApprovalDirectMessage({
        senderId: assignerId,
        senderName: assignerEmp?.name || 'Hệ thống',
        senderRole: assignerEmp?.role,
        recipientId: mAssigneeId,
        recipientName: mAssigneeEmp.name,
        content: MT.giaoNhiemVuTuDong({ mission: mission.name, task: autoTask.name, deadline: mission.deadline }),
        relatedEntity: { type: 'task', id: autoTask.id },
      });
    });
    // Thêm assigner, task assignee & mọi người phụ trách mission vào nhóm chat dự án
    ensureProjectChatGroup({ id: proj.id, name: proj.name, pmId: proj.pmId })
      .then(conv => {
        if (!conv) return;
        const members = Array.from(new Set([
          assignerId,
          autoTask.assigneeId,
          ...(autoTask.missions || []).map(m => m.mainAssigneeId),
        ].filter(Boolean) as string[]));
        members.forEach(mid => addMemberToConversation(conv.id, mid));
      })
      .catch(() => {});
  };

  // ─── ĐỒNG BỘ NHÂN SỰ DỰ ÁN VÀO NHÓM CHAT ─────────────────────────────────
  // Gom toàn bộ nhân sự đang tham gia dự án: Trưởng dự án (pmId), nhân sự trong
  // từng Công Việc (người giao + phụ trách chính) và trong từng Nhiệm Vụ
  // (phụ trách chính + thành viên). Mỗi user chỉ thêm 1 lần (Set khử trùng),
  // rồi thêm vào nhóm chat dự án (conv_project_<id>). Hiển thị Toast kết quả.
  const [isSyncingChatMembers, setIsSyncingChatMembers] = useState(false);
  const handleSyncProjectMembersToChat = async () => {
    if (!selectedProject?.id || isSyncingChatMembers) return;
    // Đồng bộ nhân sự vào nhóm chat thay đổi thành viên nhóm chat dự án → cần quyền "Sửa thông tin dự án" (trước đây không kiểm soát).
    if (!canOn('editProjectInfo', selectedProject)) {
      addToast({ title: '⛔ Không có quyền', message: 'Bạn không có quyền đồng bộ nhân sự vào nhóm chat (cần quyền "Sửa thông tin dự án").', type: 'error' });
      return;
    }
    setIsSyncingChatMembers(true);
    try {
      const memberIds = new Set<string>();
      // 1. Trưởng dự án
      if (selectedProject.pmId) memberIds.add(selectedProject.pmId);
      // 2. Nhân sự trong toàn bộ Công Việc & Nhiệm Vụ của dự án
      tasks
        .filter(t => t.projectId === selectedProject.id)
        .forEach(t => {
          if (t.assigneeId) memberIds.add(t.assigneeId);
          if (t.assignerId) memberIds.add(t.assignerId);
          (t.missions || []).forEach(m => {
            if (m.mainAssigneeId) memberIds.add(m.mainAssigneeId);
            (m.memberIds || []).forEach(id => id && memberIds.add(id));
          });
        });

      // Chỉ giữ lại các id là nhân viên hợp lệ
      const validIds = Array.from(memberIds).filter(id => employees.some(e => e.id === id));

      if (validIds.length === 0) {
        addToast({
          title: 'ℹ️ Chưa có nhân sự',
          message: 'Dự án chưa có nhân sự nào trong công việc hoặc nhiệm vụ để đồng bộ.',
          type: 'warning',
        });
        return;
      }

      // Đảm bảo nhóm chat dự án tồn tại, sau đó thêm từng thành viên (không trùng)
      const convId = `conv_project_${selectedProject.id}`;
      await ensureProjectChatGroup({ id: selectedProject.id, name: selectedProject.name, pmId: selectedProject.pmId });
      for (const id of validIds) {
        // addMemberToConversation tự bỏ qua nếu id đã có trong nhóm (không trùng)
        await addMemberToConversation(convId, id);
      }
      // Đảm bảo người đang bấm nút cũng là thành viên để có thể mở/xem nhóm chat
      if (currentUser?.id) {
        await addMemberToConversation(convId, currentUser.id);
      }

      addToast({
        title: '✅ Đồng bộ thành công',
        message: `Đã đồng bộ ${validIds.length} nhân sự dự án vào nhóm chat.`,
        type: 'success',
      });
      notifyProjectChat(MT.nk.dongBoNhanSu(validIds.length), { type: 'project', id: selectedProject.id });

      // Điều hướng về chi tiết tin nhắn của nhóm chat dự án vừa đồng bộ
      window.dispatchEvent(new CustomEvent('hl-open-conversation', { detail: { conversationId: convId } }));
    } catch (e: any) {
      addToast({
        title: '⚠️ Lỗi đồng bộ',
        message: `Không thể đồng bộ nhân sự vào nhóm chat: ${e?.message || e}`,
        type: 'error',
      });
    } finally {
      setIsSyncingChatMembers(false);
    }
  };

  // ===========================================================================
  // SECTION: PHÂN QUYỀN NGƯỜI DÙNG (RBAC) — Quyền Dự Án
  // ===========================================================================
  // Dùng ma trận Quyền Dự Án (hrProjectPermissions) thay thế quyền module sector cũ.
  // Mọi thao tác (Cột / Thẻ / Công việc / Nhiệm vụ / Hồ sơ / Thầu phụ) đều qua can().
  // boardProject = dự án đại diện của phân hệ (dùng tính quyền cấp bảng)
  // Ưu tiên dự án mà CHÍNH người dùng làm Trưởng DA — nếu không, vai trò "Trưởng DA" ở thao tác cấp bảng (tạo cột/dự án...) chỉ có
  // người quản lý đúng dự án đầu tiên của phân hệ, còn Trưởng DA các dự án khác bị từ chối dù cùng vai trò.
  const boardProject = projects.find(p => (p.type === sector || (p as any).sector === sector) && p.pmId === currentUser?.id)
    || projects.find(p => p.type === sector || (p as any).sector === sector);
  const matrix = loadProjectPermissions();
  // Kiểm tra quyền theo ĐÚNG dự án/công việc đang thao tác (không dùng dự án đại diện của bảng):
  // nhờ đó vai trò theo vị trí (Trưởng DA của dự án đó, Người giao/Phụ trách công việc đó...) mới có tác dụng.
  const canOn = (action: Parameters<typeof canProjectAction>[0], project?: Project, task?: Task) =>
    canProjectAction(action, currentUser, project ?? boardProject, task, matrix);

  // ===========================================================================
  // BIẾN QUYỀN (Permission flags) - Derived từ can() / Quyền Dự Án
  // ===========================================================================
  // Cột Kanban
  const canCreateColumn = canProjectAction('createColumn', currentUser, boardProject, undefined, matrix);
  const canEditColumn = canProjectAction('editColumn', currentUser, boardProject, undefined, matrix);
  const canDeleteColumn = canProjectAction('deleteColumn', currentUser, boardProject, undefined, matrix);
  const canConfigureColumnAutomation = canProjectAction('configureColumnAutomation', currentUser, boardProject, undefined, matrix);

  // Thẻ Dự Án — 'Sửa thẻ' / 'Xóa thẻ' / 'Gán thành viên thẻ' / 'Xem tài chính dự án' đã nối vào khối tài chính chi tiết dự án (xem bên dưới); các ô khác KHÔNG nối vào nút nào ở Kanban
  // (trước đây có khai báo biến nhưng không dùng); xem projectActionEnforcement.ts — giao diện gắn nhãn "Chưa áp dụng".
  // Nút "Tạo Dự án" trên Kanban = quyền "Tạo dự án mới" (createProject) trong Quyền Dự Án.
  // TRƯỚC ĐÂY dùng 'createCard' ("Tạo thẻ dự án") nên ô tick "Tạo dự án mới" không điều khiển nút này
  // (VD Kế toán được tick Tạo dự án vẫn không bấm được; còn nhân viên có tick "Thành viên nhóm → Tạo thẻ" lại tạo được).
  const canCreate = canProjectAction('createProject', currentUser, boardProject, undefined, matrix);
  // RÀ SOÁT 2026-09: nút "Xóa dự án" (xóa vĩnh viễn CẢ dự án — công việc, chat, công nợ,
  // báo giá, hợp đồng, phiếu thu/chi liên quan — xem dbService.projects.deleteCascade())
  // trước đây chỉ kiểm tra prop onDeleteProject có tồn tại hay không (luôn true), không hề
  // kiểm tra quyền 'deleteProject' trong ma trận Quyền Dự Án — ai mở được thẻ dự án cũng
  // xóa được toàn bộ. ProjectManagement.tsx đã gate đúng action này (can('deleteProject')).

  // Công việc (Task)
  // (createTask/editTask/deleteTask/deleteProject/editProjectInfo/settlePayment/moveCard: kiểm tra TẠI CHỖ bằng canOn(...) theo đúng dự án/công việc)

  // RÀ SOÁT 2026-09: 3 action này đã có sẵn trong ma trận Quyền Dự Án (hrProjectPermissions.ts)
  // nhưng chưa từng được canProjectAction() gọi ở component này — lập phiếu thu/sửa thông tin
  // dự án/thêm khách hàng nhanh trước đây KHÔNG kiểm tra quyền gì cả.
  const canQuickAddCustomer = canProjectAction('quickAddCustomer', currentUser, boardProject, undefined, matrix);

  // 1. Column configuration initialized in LocalStorage or defaults
  const [columns, setColumns] = useState<KanbanColumn[]>([]);
  // Force re-render khi phân quyền dự án đổi từ thiết bị khác (realtime)
  const [forcePermVersion, setForcePermVersion] = useState(0);
  const [archivedQuotesList, setArchivedQuotesList] = useState<ArchivedQuote[]>([]);
  const [subcontractorContracts, setSubcontractorContracts] = useState<ArchivedQuote[]>([]);

  // Sector-based Supabase key for Kanban columns persistence

  // ===========================================================================
  // SECTION: KHAI BÁO DỮ LIỆU CHO COLUMNS & CACHED QUOTEs
  // ===========================================================================
  // columns → Mảng các cột Kanban (tên/các automation/rules)
  // archivedQuotesList → Cached list các ArchivedQuote từ nhiều collection để tham chiếu
  // subcontractorContracts → Cached nhà thầu gốc (sub contractor quote) cho subtask
  useEffect(() => {
    let active = true; // Trang thái useEffect riêng

    // ===========================================================================
    // fetchArchivedQuotes() → Load archived quotes from IndexedDB theo sector
    // Để tham chiếu: các Quote đã có trong archivedProjects/constructionQuotes/etc.
    // Đảm bảo có dữ liệu trước khi lọc theo project, tránh lỗi khi không có
    // ===========================================================================
    const fetchArchivedQuotes = async () => {
      try {
        // LƯU Ý: dbService.archivedQuotes.list() KHÔNG truyền sector sẽ tải TOÀN
        // BỘ bảng archived_quotes không lọc (mọi sector cộng dồn, gồm cả các cột
        // HTML nặng contract_html/acceptance_html/...) — trước đây gọi thiếu
        // tham số 'general' khiến mỗi lần tải hồ sơ tải trùng lặp gần như gấp đôi
        // dữ liệu (đã tải theo sector ở 4 lệnh dưới, rồi tải lại y hệt không lọc
        // ở đây), là nguyên nhân chính khiến "Trạng thái hồ sơ" trong Dự Án load
        // rất chậm. Chỉ tải đúng nhóm sector='general' (hồ sơ không rõ lĩnh vực).
        const [generalList, constructionList, cabinetList, mechanicalList, subList] = await Promise.all([
          dbService.archivedQuotes.list('general').catch(() => []),
          dbService.archivedConstructionQuotes.list().catch(() => []),
          dbService.archivedCabinetQuotes.list().catch(() => []),
          dbService.archivedMechanicalQuotes.list().catch(() => []),
          dbService.archivedSubcontractorQuotes.list().catch(() => [])
        ]);

        const combinedList = [
          ...generalList.map((item: any) => ({ ...item, _sectorType: 'general' })),
          ...constructionList.map((item: any) => ({ ...item, _sectorType: 'construction' })),
          ...cabinetList.map((item: any) => ({ ...item, _sectorType: 'furniture' })),
          ...mechanicalList.map((item: any) => ({ ...item, _sectorType: 'mechanical' }))
        ];
        // Bảng của lĩnh vực tự tạo: tải thêm báo giá của đúng lĩnh vực đó để thẻ dự án hiện trạng thái hồ sơ
        if (isCustomSector(sector)) {
          const own = await dbService.archivedQuotes.list(sector).catch(() => []);
          combinedList.push(...own.map((item: any) => ({ ...item, _sectorType: sector })));
        }

        // Deduplicate by ID just in case
        const uniqueList: any[] = [];
        const seenIds = new Set();
        for (const item of combinedList) {
          if (item && item.id && !seenIds.has(item.id)) {
            seenIds.add(item.id);
            uniqueList.push(item);
          }
        }

        if (active) {
          setArchivedQuotesList(uniqueList);
          setSubcontractorContracts(subList);
        }
      } catch (err) {
        console.error("Lỗi khi tải hồ sơ lưu trữ:", err);
      }
    };
    fetchArchivedQuotes();
    const handleArchivedUpdated = () => fetchArchivedQuotes();
    window.addEventListener('hl-archived-quotes-updated', handleArchivedUpdated);
    window.addEventListener('hl-archived-cabinet-quotes-updated', handleArchivedUpdated);
    window.addEventListener('hl-archived-mechanical-quotes-updated', handleArchivedUpdated);
    window.addEventListener('hl-archived-subcontractor-quotes-updated', handleArchivedUpdated);
    return () => {
      active = false;
      window.removeEventListener('hl-archived-quotes-updated', handleArchivedUpdated);
      window.removeEventListener('hl-archived-cabinet-quotes-updated', handleArchivedUpdated);
      window.removeEventListener('hl-archived-mechanical-quotes-updated', handleArchivedUpdated);
      window.removeEventListener('hl-archived-subcontractor-quotes-updated', handleArchivedUpdated);
    };
    // KHÔNG phụ thuộc `projects` — fetchArchivedQuotes() không hề đọc biến này,
    // nhưng vì `projects` đổi tham chiếu rất thường xuyên (mọi thao tác kéo thả
    // Kanban, đổi trạng thái task, realtime patch...) nên trước đây effect này
    // bị chạy lại (tải lại toàn bộ 5 danh sách hồ sơ) không cần thiết mỗi lần
    // như vậy — đây là nguyên nhân chính khiến "Trạng thái hồ sơ" trong Dự Án
    // load rất chậm/giật. Chỉ tải khi mount và khi có sự kiện cập nhật hồ sơ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load columns từ Supabase khi sector thay đổi + lắng nghe realtime
  useEffect(() => {
    let active = true;
    // Component được tái sử dụng khi đổi lĩnh vực (Xây dựng ↔ Nội thất ↔ Cơ khí): nếu không
    // xóa state, thẻ dự án của lĩnh vực mới bị xếp theo bộ cột của lĩnh vực CŨ cho tới khi tải
    // xong rồi mới "nhảy" về đúng cột. Đặt về [] để không dựng bảng sai trong lúc chờ.
    setColumns([]);
    // Khi không tải được (lỗi mạng / hàng rỗng) chỉ dùng bộ cột mặc định NẾU chưa có cột nào;
    // nếu đã có cấu hình thật từ lần tải trước (vd realtime refetch gặp lỗi tạm) thì giữ nguyên,
    // tránh đang yên đang lành đổi sang bộ mặc định làm mọi thẻ rơi về cột đầu.
    const fallbackToDefault = () => setColumns(prev => (prev.length > 0 ? prev : getDefaultColumns()));
    const fetchColumns = () => {
      dbService.kanbanColumns.get(sector).then(data => {
        if (!active) return;
        if (data && data.columns && data.columns.length > 0) {
          // Luôn đảm bảo 2 quy trình mặc định được kích hoạt trên mọi cột:
          // "Cập nhật trạng thái" (mặc định "Đang triển khai") và "Kiểu văn bản"
          // (mặc định In đậm, không đổi màu chữ) — kể cả cột lưu trước khi tính năng này có.
          setColumns(ensureColumnsHaveAutomationDefaults(data.columns));
          setColumnWidth(data.columnWidth);
        } else {
          fallbackToDefault();
        }
      }).catch(() => { if (active) fallbackToDefault(); });
    };
    fetchColumns();

    // Lắng nghe realtime khi cột thay đổi từ trình duyệt khác
    const handleColumnsRealtime = () => fetchColumns();
    window.addEventListener('hl-kanban-columns-updated', handleColumnsRealtime);
    return () => {
      active = false;
      window.removeEventListener('hl-kanban-columns-updated', handleColumnsRealtime);
    };
  }, [sector]);

  // Lắng nghe realtime: refresh ma trận phân quyền dự án từ thiết bị khác
  useEffect(() => {
    let active = true;
    const handleProjectPermissionsUpdated = async () => {
      if (!active) return;
      await syncProjectPermissionsFromDb();
      // force re-render để can()/loadProjectPermissions() tính lại
      setForcePermVersion(v => v + 1);
    };
    window.addEventListener('hl-project-permissions-updated', handleProjectPermissionsUpdated);
    return () => {
      active = false;
      window.removeEventListener('hl-project-permissions-updated', handleProjectPermissionsUpdated);
    };
  }, []);

  // ===========================================================================
  // saveColumns() - Lưu mảng columns vào state + Supabase
  // ===========================================================================
  const saveColumns = (newCols: KanbanColumn[]) => {
    setColumns(newCols);
    dbService.kanbanColumns.save(sector, newCols, columnWidth).catch(() => {});
  };


  // ===========================================================================
  // SECTION: STATES CÀI ĐẶT CỘT & AUTOMATION
  // ===========================================================================
  // editingColumnId/editColName/editColColor → cột đang sửa trong ColumnSettingsModal
  // editColRuleType/editColRuleParam → rule của cột (none/status/assignee/...)
  // showAutoWorkflowModal/activeWorkflowColId/selectedActionType → modal automation
  // activeSubtaskRuleIndex → chỉ số rule subtask đang chọn
  const [editingColumnId, setEditingColumnId] = useState<string | null>(null);
  const [editColName, setEditColName] = useState('');
  const [editColColor, setEditColColor] = useState('');
  const [editColRuleType, setEditColRuleType] = useState<string>('none');
  const [editColRuleParam, setEditColRuleParam] = useState<string>('');
  const [showAutoWorkflowModal, setShowAutoWorkflowModal] = useState(false);
  const [activeWorkflowColId, setActiveWorkflowColId] = useState<string>('col_design');
  const [openColMenuId, setOpenColMenuId] = useState<string | null>(null);
  // Vị trí menu "..." của cột (toạ độ màn hình, position: fixed) — tính lại mỗi lần mở để menu LUÔN nằm gọn trong màn hình:
  // sát mép phải thì xổ sang trái, sát mép dưới thì xổ lên trên. Dùng fixed để không bị khung cuộn ngang của bảng Kanban cắt mất.
  const [colMenuPos, setColMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const COL_MENU_W = 208, COL_MENU_H = 180, COL_MENU_GAP = 6, COL_MENU_EDGE = 8;
  const toggleColMenu = (colId: string, btn: HTMLElement) => {
    if (openColMenuId === colId) { setOpenColMenuId(null); return; }
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    // Ngang: ưu tiên căn trái theo nút; tràn mép phải thì căn phải theo nút; rồi kẹp trong màn hình
    let left = r.left;
    if (left + COL_MENU_W > vw - COL_MENU_EDGE) left = r.right - COL_MENU_W;
    left = Math.max(COL_MENU_EDGE, Math.min(left, vw - COL_MENU_W - COL_MENU_EDGE));
    // Dọc: ưu tiên xổ xuống; không đủ chỗ thì xổ lên trên nút
    let top = r.bottom + COL_MENU_GAP;
    if (top + COL_MENU_H > vh - COL_MENU_EDGE) top = Math.max(COL_MENU_EDGE, r.top - COL_MENU_H - COL_MENU_GAP);
    setColMenuPos({ top, left });
    setOpenColMenuId(colId);
  };
  // Áp cấu hình mới cho các thẻ ĐANG nằm trong cột: tính trước, hỏi xác nhận rồi mới ghi (xem lib/columnSync.ts)
  const syncColumnCards = (col: KanbanColumn) => {
    const cards = projects.filter(p => (p.type === sector || (sector === 'construction' && p.type === 'general'))
      && getProjectColumnId(p, columns) === col.id);
    const plan = planColumnSync(cards, columns, col.id);
    const missing = plan.noHistory ? `\n${plan.noHistory} thẻ không có nhật ký chuyển cột nên để trống ngày hoàn thành.` : '';
    if (!plan.changes.length) {
      addToast({ title: 'Không có gì cần đồng bộ', message: `Các thẻ ở cột "${col.name}" đã đúng cấu hình.${missing}`, type: 'info' });
      return;
    }
    const statusName = STATUS_SET_OPTIONS.find(o => o.value === (col.automation?.statusSet || STATUS_SET_DEFAULT))?.label;
    const lines = [
      plan.status && `• ${plan.status} thẻ đổi trạng thái thành "${statusName}"`,
      plan.completed && `• ${plan.completed} thẻ được ghi ngày hoàn thành (lấy theo lần kéo vào cột trước đây)`,
      plan.style && `• ${plan.style} thẻ đổi kiểu chữ theo cột`,
    ].filter(Boolean).join('\n');
    setConfirmDialog({
      title: `Đồng bộ cột "${col.name}"`,
      message: `Sẽ cập nhật ${plan.changes.length}/${cards.length} thẻ:\n${lines}${missing}\n\nKhông tạo, không xóa công việc và không đổi trưởng dự án.`,
      confirmText: 'Đồng bộ',
      onConfirm: async () => {
        let failed = 0;
        for (const c of plan.changes) {
          try { await onUpdateProject(c.id, c.updates); } catch { failed++; }
        }
        addToast(failed
          ? { title: '⚠️ Đồng bộ chưa xong', message: `${failed} thẻ chưa lưu được. Hãy thử đồng bộ lại.`, type: 'warning' }
          : { title: '✅ Đã đồng bộ', message: `Đã cập nhật ${plan.changes.length} thẻ ở cột "${col.name}".`, type: 'success' });
      },
    });
  };
  // Cuộn / đổi cỡ cửa sổ khi menu đang mở → đóng menu (vị trí fixed sẽ lệch khỏi nút)
  useEffect(() => {
    if (!openColMenuId) return;
    const close = () => setOpenColMenuId(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [openColMenuId]);
  const [selectedActionType, setSelectedActionType] = useState<
    'assignee' | 'statusSet' | 'status' | 'approval' | 'subtask' | 'textStyle' | 'noDeadline' | 'completedDate'
  >('assignee');
  const [activeSubtaskRuleIndex, setActiveSubtaskRuleIndex] = useState<number | null>(null);

  // ===========================================================================
  // SECTION: STATES DRAWER CHI TIẾT & CÔNG CỤ LIÊN THÔNG (Connected Tools)
  // ===========================================================================
  // selectedProjectId → dự án đang mở drawer
  // overlayTaskId → Task đang overlay (xem qua)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  // Mở sẵn chi tiết dự án được yêu cầu từ nơi khác (App đã kiểm tra quyền trước khi chuyển sang đây)
  useEffect(() => {
    if (!initialProjectId || !projects.some(p => p.id === initialProjectId)) return;
    setSelectedProjectId(initialProjectId);
    onInitialProjectOpened?.();
  }, [initialProjectId, projects]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [overlayTaskId, setOverlayTaskId] = useState<string | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

  // Custom confirmation dialog state to replace native blocked browser confirm()
  const [confirmDialog, setConfirmDialog] = useState<{
    title?: string;
    message: string;
    onConfirm?: () => void;
    confirmText?: string;
    cancelText?: string;
  } | null>(null);

  // States cho "Công cụ liên thông" (LT=Liên thông, HS=Hồ sơ, TP=Thầu phụ) trên Task
  const [activeConnectedTool, setActiveConnectedTool] = useState<'approval' | 'cost' | 'material' | 'quotation' | 'contract' | 'acceptance' | 'liquidation' | null>(null);
  const [connectedTaskId, setConnectedTaskId] = useState<string | null>(null);

  // State cho modal xem báo giá PDF (read-only)
  const [downloadedQuoteModal, setDownloadedQuoteModal] = useState<ArchivedQuote | null>(null);
  const [downloadedQuoteActiveTab, setDownloadedQuoteActiveTab] = useState<'quote' | 'contract' | 'acceptance' | 'liquidation'>('quote');
  const [activePopover, setActivePopover] = useState<{ taskId: string, group: 'LT' | 'HS' | 'TP' } | null>(null);

  // Zoom level state for Kanban columns (loaded from Supabase in useEffect above)
  const [columnWidth, setColumnWidth] = useState<number>(280);

  // ─── Phân trang: số trang + số dòng/trang cho từng cột Kanban Dự án ─────
  const KANBAN_PAGE_SIZES = [5, 10, 15, 20, 30, 50] as const;
  const [kbColPage, setKbColPage] = useState<Record<string, number>>({});
  const [kbColPageSize, setKbColPageSize] = useState<Record<string, number>>({});
  const getKbColPage = (id: string) => kbColPage[id] || 1;
  const getKbColPageSize = (id: string) => kbColPageSize[id] || 5;
  const kbColTotalPages = (id: string, count: number) => Math.max(1, Math.ceil(count / getKbColPageSize(id)));
  const setKbColPageSafe = (id: string, p: number) => setKbColPage(prev => ({ ...prev, [id]: Math.max(1, p) }));

  useEffect(() => {
    const handleOutsideClick = () => {
      setActivePopover(null);
    };
    document.addEventListener('click', handleOutsideClick);
    return () => {
      document.removeEventListener('click', handleOutsideClick);
    };
  }, []);
  
  // ===========================================================================
  // SECTION: STATES CỦA CÁC CÔNG CỤ LIÊN THÔNG (Connected Tools modals)
  // Tiền tố "ct" = Connected Tool
  // Các nhóm: Approval (Duyệt), Cost (Chi phí), Material (Vật tư), Quote/Doc (Báo giá/Hồ sơ)
  // ===========================================================================
  const [ctApprovalSubject, setCtApprovalSubject] = useState('Phê duyệt kết quả bàn giao thiết kế sơ bộ');
  const [ctApprovalType, setCtApprovalType] = useState<'1-level' | 'multi-level'>('1-level');
  const [ctApprovalSteps, setCtApprovalSteps] = useState<{ id: string; levelName: string; approverId: string; status: 'pending' | 'approved' | 'rejected'; notes?: string }[]>([
    { id: 'step_1', levelName: 'Cấp 1: Trưởng phòng thiết kế kỹ thuật', approverId: 'emp_2', status: 'pending' },
    { id: 'step_2', levelName: 'Cấp 2: Quản lý dự án thầu thợ', approverId: 'emp_3', status: 'pending' },
    { id: 'step_3', levelName: 'Cấp 3: Giám đốc phê duyệt đóng dấu', approverId: 'emp_1', status: 'pending' }
  ]);
  const [ctApprovalLogs, setCtApprovalLogs] = useState<string[]>([]);
  const [ctApprovalCurrentStepIdx, setCtApprovalCurrentStepIdx] = useState<number>(0);

  // States cho Đề xuất chi phí (Cost Proposal)
  const [ctCostType, setCtCostType] = useState<'contractor-advance' | 'expense-advance'>('expense-advance');
  const [ctContractorName, setCtContractorName] = useState('Đội thợ thi công số 4 - Thợ mộc và liên kết vách');
  const [ctAdvancePercentage, setCtAdvancePercentage] = useState(30);
  const [ctExpenseRows, setCtExpenseRows] = useState<{ id: string; item: string; amount: number; recipientId?: string; note: string }[]>([]);
  const [ctCostLogs, setCtCostLogs] = useState<string[]>([]);
  const [lastCostProposalId, setLastCostProposalId] = useState<string | null>(null);
  const [ctCostProposalId, setCtCostProposalId] = useState('');
  const [ctCostDescription, setCtCostDescription] = useState('Đề xuất chi phí mua sắm lẻ phát sinh phục vụ thi công công trình');
  const [ctCostApproverId, setCtCostApproverId] = useState('');
  const [ctCostSettlerId, setCtCostSettlerId] = useState('');
  const [ctCostProposalDate, setCtCostProposalDate] = useState<string>(new Date().toISOString().split('T')[0]);

  useEffect(() => {
    if (activeConnectedTool === 'cost') {
      const generatedId = `DX-EXP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString().slice(-4)}`;
      setCtCostProposalId(generatedId);
      
      const activeTask = tasks.find(t => t.id === connectedTaskId || t.id === overlayTaskId);

      // Lấy đúng người xét duyệt / quyết toán từ cấu hình của công việc con.
      // Nếu chưa cấu hình → để trống, bắt buộc chọn trước khi gửi đề xuất.
      setCtCostApproverId(activeTask?.costApproverId || '');
      setCtCostSettlerId(activeTask?.costSettlerId || '');
      setCtCostDescription('Đề xuất chi phí mua sắm lẻ phát sinh phục vụ thi công công trình');
      setCtCostProposalDate(new Date().toISOString().split('T')[0]);
    }
  }, [activeConnectedTool, employees, connectedTaskId, overlayTaskId, tasks]);

  // States cho Đề xuất vật tư (Material Proposal)
  const [ctMaterialRows, setCtMaterialRows] = useState<{ id: string; name: string; qty: number; unit: string; spec: string }[]>([]);
  const [ctMaterialLogs, setCtMaterialLogs] = useState<string[]>([]);
  const [ctMaterialCoordinationType, setCtMaterialCoordinationType] = useState<'self' | 'assign'>('self');
  const [ctMaterialCoordinatorId, setCtMaterialCoordinatorId] = useState<string>('');

  useEffect(() => {
    if (activeConnectedTool === 'material') {
      const activeTask = tasks.find(t => t.id === connectedTaskId || t.id === overlayTaskId);
      if (activeTask) {
        if (activeTask.isMaterialSelfCoordinated === true) {
          setCtMaterialCoordinationType('self');
          setCtMaterialCoordinatorId('');
        } else if (activeTask.isMaterialSelfCoordinated === false) {
          setCtMaterialCoordinationType('assign');
          setCtMaterialCoordinatorId(activeTask.materialCoordinatorId || '');
        } else {
          setCtMaterialCoordinationType('self');
          setCtMaterialCoordinatorId('');
        }
      }
    }
  }, [activeConnectedTool, connectedTaskId, overlayTaskId, tasks]);

  // States for Quotation
  // States cho Báo giá (Quote) gán vào project
  const [ctQuoteSector, setCtQuoteSector] = useState<'furniture' | 'construction' | 'mechanical'>('furniture');
  const [ctQuoteTitle, setCtQuoteTitle] = useState('Bản chào Báo giá thi công hoàn thiện chi tiết');
  const [ctQuoteRows, setCtQuoteRows] = useState<{ id: string; desc: string; unit: string; qty: number; price: number; note: string }[]>([
    { id: 'q_row_1', desc: 'Sản xuất và lắp đặt vách ván mộc ốp tường tiêu chuẩn', unit: 'm2', qty: 35, price: 650000, note: 'Gỗ MDF phủ Melamine chống ẩm vách mộc' },
    { id: 'q_row_2', desc: 'Gia công tủ hộc kéo gỗ công nghiệp kéo giảm chấn tủ áo', unit: 'Bộ', qty: 3, price: 4200000, note: 'Mặt ngăn kéo thiết kế chìm âm kịch phẳng' }
  ]);

  // States for Document Templates (Contract, Acceptance, Liquidation)
  // States cho soạn thảo văn bản Hồ sơ (Document draft: Quote/Contract/Acceptance/Liquidation)
  const [ctDocSector, setCtDocSector] = useState<'furniture' | 'construction' | 'mechanical'>('furniture');
  const [ctDocRepA, setCtDocRepA] = useState('Phan Văn Nam');
  const [ctDocPosA, setCtDocPosA] = useState('Chủ đầu tư / Đại diện chủ nhà công trình');
  const [ctDocRepB, setCtDocRepB] = useState('Trương Hữu Long');
  const [ctDocPosB, setCtDocPosB] = useState('Trưởng Dự Án thi công đại diện nhà thầu');
  const [ctDocWarranty, setCtDocWarranty] = useState('18 tháng kể từ ngày nghiệm thu');
  const [ctDocLocation, setCtDocLocation] = useState('Văn phòng đại diện Hoàng Long, Bảo Lộc, Lâm Đồng');
  const [ctDocAcceptRate, setCtDocAcceptRate] = useState(100);

  // States for Quotation links, document templates selection, and custom editable text body
  const [ctDocSelectedQuoteId, setCtDocSelectedQuoteId] = useState<string>('draft');
  const [ctDocTemplateId, setCtDocTemplateId] = useState<string>('mau_chuan');
  const [ctDocCustomText, setCtDocCustomText] = useState<string>('');

  // Hàm sinh nội dung văn bản thầu tự động dồi dào từ Báo giá nguồn & Mẫu văn bản
  // ===========================================================================
  // generateDocumentContent() → Sinh nội dung text cho các loại Hồ sơ (Quote/Contract/Acceptance/Liquidation)
  // Dùng khi đồng bộ văn bản từ project sang Documents
  // ===========================================================================
  const generateDocumentContent = (
    toolType: 'contract' | 'acceptance' | 'liquidation',
    templateId: string,
    quoteSourceId: string,
    repA: string,
    posA: string,
    repB: string,
    posB: string,
    warranty: string,
    location: string,
    rate: number
  ) => {
    if (!selectedProject) return '';
    const customer = customers.find(c => c.id === selectedProject.customerId) || { name: 'Chưa rõ', phone: '', address: '' };
    
    // Lấy danh sách hạng mục từ báo giá nguồn
    let quoteTitle = 'Bản báo giá thầu';
    let quoteValue = selectedProject.contractValue;
    let itemsList: { desc: string; unit: string; qty: number; price: number; note: string }[] = [];

    if (quoteSourceId === 'draft') {
      quoteTitle = ctQuoteTitle;
      quoteValue = ctQuoteRows.reduce((sum, r) => sum + r.qty * r.price, 0) * 1.1; // Bao gồm VAT
      itemsList = ctQuoteRows;
    } else if (quoteSourceId !== 'none') {
      const savedDoc = selectedProject.documents?.find(d => d.id === quoteSourceId);
      if (savedDoc) {
        quoteTitle = savedDoc.name;
        quoteValue = savedDoc.value || selectedProject.contractValue;
        if (savedDoc.customFields && savedDoc.customFields.length > 0) {
          itemsList = savedDoc.customFields.map((f, i) => ({
            id: `imported_${i}`,
            desc: f.label,
            unit: 'Hạng mục',
            qty: 1,
            price: savedDoc.value ? Math.round(savedDoc.value / savedDoc.customFields!.length) : 15000000,
            note: f.value
          }));
        } else {
          itemsList = [
            { desc: savedDoc.name, unit: 'Gói thầu', qty: 1, price: Math.round(quoteValue / 1.1), note: 'Chi tiết định mức theo sơ khảo liên thông' }
          ];
        }
      } else {
        itemsList = ctQuoteRows;
      }
    } else {
      itemsList = [
        { desc: 'Hạng mục thi công khảo sát thực địa định mức', unit: 'Hệ móng/Cột phẳng', qty: 1, price: Math.round(selectedProject.contractValue / 1.1), note: 'Thiết kế theo điều động chỉ huy thợ thầu' }
      ];
    }

    // Tạo chuỗi danh mục định mức
    let tableStr = '';
    if (itemsList.length > 0) {
      tableStr = `DANH SÁCH CHI TIẾT CÁC HẠNG MỤC BÁO GIÁ ĐỊNH MỨC:\n` +
                 `(Nguồn dữ liệu: ${quoteTitle.toUpperCase()})\n` +
                 `---------------------------------------------------------------------------------\n` +
                 itemsList.map((item, idx) => 
                   `${idx + 1}. Hạng mục: ${item.desc}\n` +
                   `   - Khối lượng: ${item.qty} ${item.unit} | Đơn giá ước tính: ${item.price.toLocaleString('vi-VN')} VNĐ\n` +
                   `   - Thành tiền tạm tính: ${(item.qty * item.price).toLocaleString('vi-VN')} VNĐ\n` +
                   `   - Chi tiết: ${item.note || 'Thi công tinh vững chãi theo tiêu chuẩn mẫu thợ'}`
                 ).join('\n\n') + 
                 `\n---------------------------------------------------------------------------------\n` +
                 `CỘNG TIỀN TRƯỚC THUẾ: ${itemsList.reduce((s, r) => s + (r.qty * r.price), 0).toLocaleString('vi-VN')} VNĐ\n` +
                 `TỔNG GIÁ TRỊ PHÁP QUY SAU THUẾ VAT (10%): ${Math.round(quoteValue).toLocaleString('vi-VN')} VNĐ`;
    } else {
      tableStr = `Chưa chọn báo giá thầu liên thông dữ liệu.`;
    }

    const todayStr = new Date().toLocaleDateString('vi-VN');

    if (toolType === 'contract') {
      if (templateId === 'mau_rut_gon') {
        return `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nĐộc lập - Tự do - Hạnh phúc\n\nHỢP ĐỒNG KINH TẾ (THI CÔNG TIỂU MỤC RÚT GỌN)\nMã số dự án: HL-${selectedProject.code}/CON-ST\n\n- Căn cứ nhu cầu và nguyện vọng thi công mộc xưởng/thi công thô hai bên.\nHôm nay, ngày ${todayStr}, tại ${location}, gồm các bên đại diện:\n\nĐẠI DIỆN CHỦ ĐẦU TƯ (BÊN A):\n- Đại diện: Ông/Bà ${repA}\n- Chức vụ: ${posA}\n- Địa chỉ thường trú / thi công: ${selectedProject.address}\n- Điện thoại liên hệ: ${customer.phone || 'Chưa cập nhật'}\n\nĐẠI DIỆN ĐƠN VỊ THI CÔNG (BÊN B):\n- Đại diện: Ông ${repB}\n- Chức vụ: ${posB}\n- Đơn vị đại diện: HOÀNG LONG CONSTRUCTION & FURNITURE Co.\n\nHai bên đồng ý ký kết triển khai nhanh từng phần các hạng mục sau:\n\nĐIỀU 1. DANH MỤC THI CÔNG VÀ TIẾN ĐỘ\nBên B cam kết hoàn thiện bàn giao dọn dẹp sạch theo đúng dải báo giá chi tiết:\n\n${tableStr}\n\nĐIỀU 2. TRỊ GIÁ HỢP ĐỒNG VÀ THANH TOÁN\n- Tổng chi phí trọn gói dứt điểm của cam kết này là: ${Math.round(quoteValue).toLocaleString('vi-VN')} VNĐ (Đã bao gồm VAT).\n- Tạm ứng Giai đoạn 1: 50% trị giá ngay khi bắt đầu triển khai sản xuất phôi.\n- Thanh toán Giai đoạn 2: 50% trị giá còn lại ngay khi lắp ráp nghiệm thu hoàn chỉnh.\n\nĐIỀU 3. CHẾ ĐỘ BẢO HÀNH KỸ THUẬT\n- Bên B bảo trì bền bỉ, mộc dẻo dai chống mục sủi, kết cấu móng cột vững chắc liên tục trong ${warranty}.\n\nBiên bản lập thành 02 bản gồm trị giá tương ứng gốc lưu trữ số hóa an tâm.\n\nĐẠI DIỆN BÊN A                               ĐẠI DIỆN BÊN B\n(Ký và ghi rõ họ tên)                      (Ký tên và đóng dấu số đỏ)`;
      } else if (templateId === 'mau_thuong_mai') {
        return `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nĐộc lập - Tự do - Hạnh phúc\n\nHỢP ĐỒNG THƯƠNG MẠI & SẢN XUẤT NỘI THẤT HOÀNG LONG\nSố thầu trực thuộc: HL-${selectedProject.code}/HDTM\n\n- Căn cứ Luật Thương mại nước Cộng hòa Xã hội Chủ nghĩa Việt Nam.\n- Căn cứ năng lực vận hành thực phẩm và dải định mức kỹ thuật hai bên.\n\nHôm nay, ngày ${todayStr}, tại ${location}, các bên bao gồm:\n\nĐẠI DIỆN BÊN MUA (BÊN A):\n- Đại diện: Ông/Bà ${repA}\n- Chức vụ: ${posA}\n- Địa chỉ tiếp nhận sản phẩm: ${selectedProject.address}\n- Khách hàng kết nối: ${customer.name} | Điện thoại: ${customer.phone || ''}\n\nĐẠI DIỆN BÊN CUNG CẤP (BÊN B):\n- Đại diện: Ông ${repB}\n- Chức vụ: ${posB}\n- Cơ sở thầu thợ: HOÀNG LONG CONSTRUCTION & FURNITURE Co.\n\nHai bên thống nhất điều khoản cung ứng mộc dán thô chi tiết như sau:\n\nĐIỀU I: DANH MỤC KHỐI LƯỢNG VÀ THÔNG SỐ VẬT TƯ\nBên B đồng ý xuất kho gia công liên kết và giao cho Bên A đúng thông số kỹ thuật định mức:\n\n${tableStr}\n\nĐIỀU II: TIẾN ĐỘ GIAO NHẬN VÀ LẮP TOÀN KHU\n- Thời gian bàn giao công trình thực tế dự kiến kịch trần trước ngày: ${selectedProject.endDate}.\n- Cơ sở hoàn công thanh quyết toán: ${selectedProject.address}.\n\nĐIỀU III: CHẤT LƯỢNG NGUYÊN LIỆU VÀ BẢO HÀNH\n- Bên B chịu trách nhiệm sản xuất phôi vách móng dầm mộc từ dòng vật liệu gỗ công nghiệp An Cường / thép kẽm mạ kẽm chất lượng chịu dẻo dai phẳng.\n- Thời gian bảo dưỡng công trình: ${warranty}.\n- Quá trình thi công được giám sát camera hành trình, bảo đảm an toàn thợ mộc.\n\nĐẠI DIỆN BÊN A                               ĐẠI DIỆN BÊN B\n(Ký và ghi rõ họ tên)                      (Đã ký điện tử & Đóng dấu số đỏ)`;
      } else {
        // mau_chuan (Hoàng Long Tiêu chuẩn)
        return `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nĐộc lập - Tự do - Hạnh phúc\n--------------------------\n\nHỢP ĐỒNG KINH TẾ (THI CÔNG MỘC & VÁN DÂN)\nSố hiệu thầu: HL-${selectedProject.code}/CON\n\n- Căn cứ Bộ luật Dân sự nước Cộng hòa Xã hội Chủ nghĩa Việt Nam.\n- Căn cứ nhu cầu kiến thiết, trang hoàng thực tế của Chủ đầu tư tại Bảo Lộc, Lâm Đồng.\nHôm nay, ngày ${todayStr} tại ${location}, chúng tôi gồm các bên:\n\nĐẠI DIỆN BÊN A (CHỦ NHÀ):\n- Ông/Bà: ${repA}\n- Chức vụ: ${posA}\n- Địa chỉ thi công thực tế: ${selectedProject.address}\n- Khách hàng liên thông: ${customer.name}\n- Điện thoại liên hệ: ${customer.phone}\n\nĐẠI DIỆN BÊN B (NHÀ THẦU):\n- Ông: ${repB}\n- Chức vụ: ${posB}\n- Đại diện pháp lý phía thợ: HOÀNG LONG CONSTRUCTION & FURNITURE Co.\n- Địa chỉ: Văn phòng đại diện Hoàng Long, Bảo Lộc, Lâm Đồng.\n\nSau khi rà sát, hai bên nhất trí đồng thuận ký kết các điều khoản kinh tế vững chãi như sau:\n\nĐIỀU 1: NỘI DUNG THỰC HẠNG & CHI TIẾT KHỐI LƯỢNG BÁO GIÁ\nBên B nhận trách nhiệm sản xuất, lắp ráp hoàn thiện phôi dán tại vị trí ${selectedProject.address} đúng định mức chi tiết từ Báo giá thầu:\n\n${tableStr}\n\nĐIỀU 2: GIÁ TRỊ HỢP ĐỒNG VÀ PHƯƠNG THỨC QUYẾT TOÁN\n- Tổng giá trị thầu cố định của Hợp đồng này là: ${Math.round(quoteValue).toLocaleString('vi-VN')} VNĐ (Đã bao gồm VAT 10%).\n- Phân bổ dòng tiền thanh toán tiến độ:\n  + Đợt 1: Tạm ứng 35% trị giá ngay khi ký kết hợp đồng thầu mộc dẻo dai.\n  + Đợt 2: Tạm ứng 35% trị giá bổ sung khi tập kết đầy đủ các tấm nguyên vật liệu / thép cát xi măng đến chân công trình.\n  + Đợt 3: Quyết toán dứt điểm 30% trị giá còn lại ngay sau khi rà soát ký Biên bản Nghiệm thu bàn giao hoàn tất.\n\nĐIỀU 3: BIÊN THỜI HẠN HOÀN THÀNH & ĐIỀU KHOẢN BẢO HÀNH\n- Cam kết hoàn tất sạch bàn giao đưa vào sử dụng trước ngày: ${selectedProject.endDate}.\n- Bảo hành gỗ / công trình: Cam kết chống mục sủi liên tục trong ${warranty}.\n- Biên bản được lập làm 02 bản có giá trị rà soát ngang nhau.\n\nĐẠI DIỆN BÊN A                               ĐẠI DIỆN BÊN B\n(Ký và ghi rõ họ tên)                      (Đã ký điện tử & Đóng mộc số đỏ)`;
      }
    } else if (toolType === 'acceptance') {
      if (templateId === 'mau_rut_gon') {
        return `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nĐộc lập - Tự do - Hạnh phúc\n\nBIÊN BẢN NGHIỆM THU TIẾN TRÌNH RÚT GỌN\nMã dự án: HL-${selectedProject.code}\n\n- Căn cứ Hợp đồng kinh tế dẻo dai số HL-${selectedProject.code}/CON.\n- Căn cứ kết quả khảo sát thực tế mộc xưởng bàn bàn giao hôm nay ngày ${todayStr}.\n\nChúng tôi tiến hành đo dạc bàn giao nghiệm thu từng phần:\nBên A (Chủ nhà): Ông/Bà ${repA}\nBên B (Nhà thầu): Ông ${repB}\n\nQua kiểm tra thước máy trực địa ghi nhận khối lượng tiến trình công việc đạt tỷ lệ nghiệm thu:\nTỷ lệ nghiệm thu tiến độ đạt: ${rate}%.\n\nKẾT LUẬN CHI TIẾT:\n- Đồng ý các dòng hạng mục lắp ráp mộc/xây thô đều đạt chuẩn khít phẳng.\n- Đồng ý thanh toán đợt giải ngân giai đoạn tương ứng dâng cao dòng tiền thầu.\n\nĐẠI DIỆN BÊN A                               ĐẠI DIỆN BÊN B\n(Ký và ghi rõ họ tên)                      (Đã ký điện tử mộc thợ)`;
      } else {
        // mau_chuan (Hoàng Long Tiêu chuẩn)
        return `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nĐộc lập - Tự do - Hạnh phúc\n--------------------------\n\nBIÊN BẢN NGHIỆM THU HOÀN THÀNH TIẾN ĐỘ THI CÔNG KỸ THUẬT\nSố hiệu thầu: HL-${selectedProject.code}/ACC\n\n- Căn cứ Hợp đồng thi công số HL-${selectedProject.code}/CON hai bên đã giao thi.\n- Căn cứ quá trình rà sát đo mốc định mức dốc sức tại địa chỉ: ${selectedProject.address}.\n\nHôm nay, ngày ${todayStr}, chúng tôi rà sát thực tế gồm đại diện:\nBên A (Chủ nhà): Ông/Bà ${repA} - Chức vụ: ${posA}\nBên B (Nhà thầu): Ông ${repB} - Chức vụ: ${posB}\n\nNội dung rà soát chi tiết khối lượng so với định mức hạng mục từ Báo giá nguồn kết nối:\n\n${tableStr}\n\nHai bên trực tiếp đo dạc bằng thước máy ghi nhận tỷ lệ nghiệm thu đạt: ${rate}%\nNhận xét kỹ thuật:\n- Toàn bộ vách ván mộc dán khít bám dính siêu phẳng, khung cơ cấu vững chịu lực.\n- Khối lượng gạch xi măng móng xây trát dầm mài đều phẳng dọn dẹp sạch đúng khuôn.\n- Thợ mộc dốc mồ hôi lắp ráp tận tâm. Đạt tỷ lệ kỹ nghệ rà soát nghiệm thu đợt thầu.\n\nĐẠI DIỆN BÊN A                               ĐẠI DIỆN BÊN B\n(Đã ký số điện tử)                            (Đã ký số đỏ & Đóng dấu nhà thầu)`;
      }
    } else {
      // liquidation
      if (templateId === 'mau_rut_gon') {
        return `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nĐộc lập - Tự do - Hạnh phúc\n\nBIÊN BẢN THANH LÝ QUYẾT TOÁN TIỂU MỤC RÚT GỌN\nDự án: HL-${selectedProject.code} - ${selectedProject.name}\n\nHôm nay, ngày ${todayStr}, tại ${location}, các bên gồm:\n\nBên A (Chủ đầu tư): Ông/Bà ${repA}\nBên B (Nhà thầu): Ông ${repB}\n\nHai bên xác nhận hoàn tất giao nhận chìa khóa sạch sẽ và dứt điểm mọi thủ tục thầu:\n\n1. Tổng giá trị quyết toán dứt điểm dọn dẹp sạch là: ${Math.round(quoteValue).toLocaleString('vi-VN')} VNĐ.\n2. Bên B bàn giao sạch, dọn mặt bằng sạch sẽ.\n3. Bên A hoàn tất chuyển nốt số dư dòng tiền tương ứng.\n4. Kích hoạt bảo hành bền vững dẻo dai mộc gỗ.\n\nĐẠI DIỆN BÊN A                               ĐẠI DIỆN BÊN B\n(Ký và ghi rõ họ tên)                      (Đã ký & Đóng dấu mộc đỏ)`;
      } else {
        // mau_chuan (Hoàng Long Tiêu chuẩn)
        return `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nĐộc lập - Tự do - Hạnh phúc\n--------------------------\n\nBIÊN BẢN THANH LÝ & QUYẾT TOÁN CÔNG TRÌNH HOÀN THÀNH BIÊN NHẬN\nSố hiệu thầu: HL-${selectedProject.code}/LIQ\n\n- Căn cứ Hợp đồng kinh tế HL-${selectedProject.code}/CON bền bỉ.\n- Căn cứ kết quả khảo sát nghiệm thu đưa vào bàn giao hoàn công hôm nay ngày ${todayStr}.\n\nChúng tôi gồm các đại diện chính thức hai bên:\nBên A (Chủ nhà): Ông/Bà ${repA} - Chức vụ: ${posA}\nBên B (Nhà thầu): Ông ${repB} - Chức vụ: ${posB}\n\nĐỒNG LÒNG KÝ BIÊN BẢN QUYẾT TOÁN SẠCH SẼ VỚI CÁC ĐIỀU KHOẢN:\n\nĐIỀU 1: XÁC NHẬN HOÀN TẤT CHUYỂN GIAO\nBên B đã chuyển giao toàn bộ 100% tài sản mộc xưởng dán/mộc nền dầm cột móng cho bên B đạt chất lượng cao dựa trên định mức báo giá nguồn:\n\n${tableStr}\n\nĐIỀU 2: GIÁ TRỊ TỔNG QUYẾT TOÁN CHUNG CUỘC\n- Tổng giá trị thanh toán quyết toán dứt điểm là: ${Math.round(quoteValue).toLocaleString('vi-VN')} VNĐ (Không phát sinh thêm bất cứ hóa đơn nào).\n- Hình thức thanh khoản: Bên A chuẩn bị tài chính chuyển khoản nốt dư nợ hợp đồng còn lại trong vòng 03 ngày làm việc.\n\nĐIỀU 3: BẢO TRÌ BỀN VỮNG VÀ PHÁP LÝ\n- Bên B kích hoạt phiếu bảo hành mộc dẻo dai theo đúng dải hợp đồng lắp ráp.\n- Hai bên cam kết thanh lý hoàn thầu dứt điểm không tranh chấp lẫn nhau.\n\nĐẠI DIỆN BÊN A                               ĐẠI DIỆN BÊN B\n(Ký tên và ghi rõ họ tên)                  (Đã ký số đỏ & Đóng dấu thợ thầu)`;
      }
    }
  };

  // ===========================================================================
  // handleSyncDocumentText() → Đồng bộ text hồ sơ dự án vào Project.documents
  // ===========================================================================
  const handleSyncDocumentText = (
    toolType: 'contract' | 'acceptance' | 'liquidation',
    tempId: string,
    quoteId: string,
    repA: string,
    posA: string,
    repB: string,
    posB: string,
    warranty: string,
    location: string,
    rate: number
  ) => {
    const text = generateDocumentContent(
      toolType,
      tempId,
      quoteId,
      repA,
      posA,
      repB,
      posB,
      warranty,
      location,
      rate
    );
    setCtDocCustomText(text);
  };

  // Khởi tạo và đồng bộ hóa văn bản thầu tự động khi mở modal ban đầu đổi dự án
  useEffect(() => {
    if (selectedProject && (activeConnectedTool === 'contract' || activeConnectedTool === 'acceptance' || activeConnectedTool === 'liquidation')) {
      const cust = customers.find(c => c.id === selectedProject.customerId);
      const tempRepA = cust ? cust.name : 'Phan Văn Nam';
      setCtDocRepA(tempRepA);

      const hasDraft = ctQuoteRows && ctQuoteRows.length > 0;
      const savedQuotes = selectedProject.documents?.filter(d => d.type === 'quotation') || [];
      const tempQuoteId = hasDraft ? 'draft' : savedQuotes.length > 0 ? savedQuotes[0].id : 'none';
      setCtDocSelectedQuoteId(tempQuoteId);

      const tempTemplateId = 'mau_chuan';
      setCtDocTemplateId(tempTemplateId);

      const rate = activeConnectedTool === 'acceptance' ? selectedProject.progress || 100 : 100;
      setCtDocAcceptRate(rate);

      const initialTxt = generateDocumentContent(
        activeConnectedTool,
        tempTemplateId,
        tempQuoteId,
        tempRepA,
        ctDocPosA,
        ctDocRepB,
        ctDocPosB,
        ctDocWarranty,
        ctDocLocation,
        rate
      );
      setCtDocCustomText(initialTxt);
    }
  }, [activeConnectedTool, selectedProjectId]);


  useEffect(() => {
    setIsConfirmingDelete(false);
  }, [selectedProjectId]);

  // Project original info editing states for drawer
  const [editImage, setEditImage] = useState<string>('');
  const [editAddress, setEditAddress] = useState<string>('');
  const [editStartDate, setEditStartDate] = useState<string>('');
  const [editDuration, setEditDuration] = useState<number | ''>('');
  const [editContractValue, setEditContractValue] = useState<number>(0);
  const [editCustomerId, setEditCustomerId] = useState<string>('');
  const [editCardColor, setEditCardColor] = useState<string>('');
  const [isEditingDetails, setIsEditingDetails] = useState<boolean>(false);

  // ===========================================================================
  // handleCreateReceipt(isFinal) → Tạo phiếu thu (Receipt) từ giá trị hợp đồng còn lại
  // isFinal=true → thu toàn bộ phần còn lại, false → thu 50% phần còn lại
  // ===========================================================================
  const handleCreateReceipt = (isFinal: boolean) => {
    if (!selectedProject) return;
    if (!canOn('settlePayment', selectedProject)) {
      addToast({ title: '⛔ Không đủ quyền', message: 'Bạn không có quyền lập phiếu tạm ứng/quyết toán cho dự án này.', type: 'warning' });
      return;
    }
    const projectReceipts = receipts.filter(r => r.projectId === selectedProject.id);
    const totalReceived = projectReceipts.reduce((sum, r) => sum + (r.amount || 0), 0);
    
    // Giá trị hợp đồng dùng để tính tiền tạm ứng/quyết toán: ƯU TIÊN tổng các Hợp
    // Đồng đã duyệt (totalApprovedContractValue) — nguồn chính thức mới, thay cho
    // báo giá (latestArchivedQuote) trước đây. Rơi về báo giá/nhập tay chỉ khi dự
    // án CHƯA có hợp đồng nào được duyệt.
    const grandTotal = totalApprovedContractValue || selectedProject.contractValue || editContractValue || 0;
    const remainingValue = Math.max(0, grandTotal - totalReceived);
    const amountToCollect = isFinal ? remainingValue : Math.round(remainingValue * 0.5);
    
    const notes = isFinal 
      ? `Thu tiền quyết toán công trình: ${selectedProject.name}`
      : `Thu tiền tạm ứng công trình: ${selectedProject.name}`;

    // Store pre-filled values in localStorage
    localStorage.setItem('hl_prefill_receipt_project_id', selectedProject.id);
    localStorage.setItem('hl_prefill_receipt_customer_id', selectedProject.customerId || '');
    localStorage.setItem('hl_prefill_receipt_amount', amountToCollect.toString());
    localStorage.setItem('hl_prefill_receipt_notes', notes);

    // Dispatch custom switch tab event
    window.dispatchEvent(new CustomEvent('hl-switch-tab', {
      detail: {
        tab: 'finance',
        financeSubTab: 'nhap_thu'
      }
    }));
  };

  // ===========================================================================
  // resetEditProjectDetails() → Reset các edit state về giá trị gốc của selectedProject
  // ===========================================================================
  const resetEditProjectDetails = () => {
    if (selectedProject) {
      setEditImage(selectedProject.image || '');
      setEditAddress(selectedProject.address || '');
      setEditStartDate(selectedProject.startDate ? selectedProject.startDate.split('T')[0] : '');
      setEditCardColor(selectedProject.cardColor || '');
      
      const savedDuration = (selectedProject as any).contractDuration;
      if (typeof savedDuration === 'number') {
        setEditDuration(savedDuration);
      } else {
        if (selectedProject.startDate && selectedProject.endDate && selectedProject.endDate.includes('-') && !selectedProject.endDate.includes('ngày')) {
          const s = new Date(selectedProject.startDate);
          const e = new Date(selectedProject.endDate);
          const diff = e.getTime() - s.getTime();
          const days = Math.round(diff / (1000 * 60 * 60 * 24));
          setEditDuration(days > 0 ? days : '');
        } else {
          // If the endDate has a duration string, extract number
          const match = selectedProject.endDate ? selectedProject.endDate.match(/^(\d+)/) : null;
          if (match) {
            setEditDuration(Number(match[1]));
          } else {
            setEditDuration('');
          }
        }
      }
      // Ưu tiên tổng Hợp Đồng đã duyệt (totalApprovedContractValue) — xem ghi chú
      // ở handleCreateReceipt phía trên. Chỉ rơi về contractValue nhập tay khi
      // chưa có hợp đồng nào được duyệt.
      const finalVal = totalApprovedContractValue || selectedProject.contractValue || 0;
      setEditContractValue(finalVal);
      setEditCustomerId(selectedProject.customerId || '');
    }
  };

  // Ô thông tin dự án (địa điểm, ngày khởi công, thời hạn...) khóa/mở theo isEditingDetails.
  // LỖI CŨ: effect phụ thuộc cả `projects` → mỗi lần danh sách dự án đổi (realtime, tự lưu, người khác sửa...)
  // thì tự thoát chế độ sửa và xóa chữ vừa gõ → người dùng thấy "không sửa được thời hạn".
  // NAY: chỉ thoát chế độ sửa khi ĐỔI sang dự án khác; còn khi danh sách đổi mà đang sửa dở thì giữ nguyên.
  const isEditingDetailsRef = useRef(false);
  isEditingDetailsRef.current = isEditingDetails;
  const lastEditProjectIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const projectChanged = lastEditProjectIdRef.current !== selectedProjectId;
    lastEditProjectIdRef.current = selectedProjectId;
    if (projectChanged) {
      resetEditProjectDetails();
      setIsEditingDetails(false);
    } else if (!isEditingDetailsRef.current) {
      // Không đang sửa: chỉ làm mới ô hiển thị theo dữ liệu mới nhất.
      resetEditProjectDetails();
    }
  }, [selectedProjectId, projects]);

  // ===========================================================================
  // handleSaveProjectDetails() → Lưu chi tiết dự án đã chỉnh sửa (callback onUpdateProject)
  // ===========================================================================
  const handleSaveProjectDetails = async () => {
    if (!selectedProject) return;
    if (!canOn('editProjectInfo', selectedProject)) {
      addToast({ title: '⛔ Không đủ quyền', message: 'Bạn không có quyền sửa thông tin dự án này.', type: 'warning' });
      return;
    }

    let calculatedEndStr = '';
    if (editStartDate && editDuration) {
      const dt = new Date(editStartDate);
      dt.setDate(dt.getDate() + Number(editDuration));
      calculatedEndStr = dt.toISOString().split('T')[0];
    } else if (editDuration) {
      calculatedEndStr = `${editDuration} ngày`;
    } else if (selectedProject.endDate) {
      calculatedEndStr = selectedProject.endDate;
    }

    // 📒 NHẬT KÝ: liệt kê CỤ THỂ trường nào đổi (cũ → mới) để tra cứu sau này, thay vì câu chung "đã cập nhật thông tin"
    const fmtVnd = (n: any) => (Number(n) || 0).toLocaleString('vi-VN') + 'đ';
    const custName = (id?: string) => customers.find(c => c.id === id)?.name || '(chưa chọn)';
    const diffs: string[] = [];
    if ((editAddress || '') !== (selectedProject.address || '')) diffs.push(`• Địa chỉ: ${selectedProject.address || '—'} → ${editAddress || '—'}`);
    if ((editStartDate || '') !== (selectedProject.startDate || '')) diffs.push(`• Ngày bắt đầu: ${selectedProject.startDate || '—'} → ${editStartDate || '—'}`);
    if ((calculatedEndStr || '') !== (selectedProject.endDate || '')) diffs.push(`• Ngày kết thúc: ${selectedProject.endDate || '—'} → ${calculatedEndStr || '—'}`);
    if (Number(editContractValue || 0) !== Number(selectedProject.contractValue || 0)) diffs.push(`• Giá trị hợp đồng: ${fmtVnd(selectedProject.contractValue)} → ${fmtVnd(editContractValue)}`);
    if ((editCustomerId || '') !== (selectedProject.customerId || '')) diffs.push(`• Khách hàng: ${custName(selectedProject.customerId)} → ${custName(editCustomerId)}`);

    try {
      await notifyProjectChatAfterSave(
        onUpdateProject(selectedProject.id, {
          image: editImage,
          address: editAddress,
          startDate: editStartDate,
          endDate: calculatedEndStr,
          // KHÔNG gửi contractDuration: bảng projects trên Supabase không có cột contract_duration nên upsert bị từ chối
          // ("Lưu thất bại") mỗi lần sửa thời hạn. Thời hạn được suy ra từ endDate (= ngày khởi công + số ngày,
          // hoặc "N ngày" khi chưa có ngày khởi công) — xem resetEditProjectDetails.
          contractValue: editContractValue,
          customerId: editCustomerId,
          cardColor: editCardColor || '',
        } as any),
        `💾 Cập nhật thông tin dự án ${selectedProject?.name || ''}` + (diffs.length ? `\n${diffs.join('\n')}` : '')
      );

      setIsEditingDetails(false);
      addToast({ title: '✅ Thành công', message: '💾 Đã cập nhật và lưu trữ thông tin công trình thành công!', type: 'success' });
    } catch (err) {
      addToast({ title: '❌ Lưu thất bại', message: 'Không thể lưu thông tin dự án. Vui lòng kiểm tra kết nối và thử lại.', type: 'error' });
    }
  };

  // 3.5. States for project creation modal in Kanban
  const [showAddProjectModal, setShowAddProjectModal] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjCustomer, setNewProjCustomer] = useState('');
  const [newProjType, setNewProjType] = useState<ProjectType>(sector as ProjectType);
  const [newProjValue, setNewProjValue] = useState(0); // Ẩn và mặc định là 0
  const [newProjPm, setNewProjPm] = useState('emp_3');
  const [columnAssignableId, setColumnAssignableId] = useState<string>('');
  const [newProjAddress, setNewProjAddress] = useState('');
  const [newProjStart, setNewProjStart] = useState(''); // Mặc định để trống hoàn toàn
  const [newProjDuration, setNewProjDuration] = useState<number | ''>(''); // Hạn hợp đồng tính theo ngày
  const [newProjNotes, setNewProjNotes] = useState('Tạo từ bảng Kanban.');
  const [newProjColumnId, setNewProjColumnId] = useState<string>('');

  // States for Quick Add Customer modal inside Kanban Box
  const [showQuickCustModal, setShowQuickCustModal] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [quickCustAddress, setQuickCustAddress] = useState('');
  const [quickCustType, setQuickCustType] = useState<'individual' | 'organization'>('individual');
  const [quickCustRep, setQuickCustRep] = useState('');
  const [quickCustTax, setQuickCustTax] = useState('');
  const [quickCustNotes, setQuickCustNotes] = useState('');

  const [prevCustId, setPrevCustId] = useState('');

  // Sync address from customer automatically but allow manual overrides
  useEffect(() => {
    if (newProjCustomer && newProjCustomer !== prevCustId) {
      const selectedCust = customers.find(c => c.id === newProjCustomer);
      if (selectedCust) {
        setNewProjAddress(selectedCust.address || '');
      }
      setPrevCustId(newProjCustomer);
    }
  }, [newProjCustomer, customers, prevCustId]);

  // Sync columnAssignableId và newProjPm khi modal mở hoặc cột thay đổi
  useEffect(() => {
    if (showAddProjectModal && newProjColumnId) {
      const targetCol = columns.find(c => c.id === newProjColumnId);
      const assignableId = targetCol?.automation?.assignId || '';
      console.log('[ProjectKanban] Modal opened:', { newProjColumnId, targetCol: targetCol?.name, assignableId, newProjPm });
      if (assignableId) {
        setColumnAssignableId(assignableId);
        setNewProjPm(assignableId);
      }
    }
  }, [showAddProjectModal, newProjColumnId, columns]);

  // ===========================================================================
  // openAddProjectModal(colId?) → Mở modal thêm dự án, gán cột mặc định nếu có colId
  // ===========================================================================
  const openAddProjectModal = (colId?: string) => {
    setNewProjName('');
    const defaultCustId = customers[0]?.id || '';
    setNewProjCustomer(defaultCustId);
    setPrevCustId(defaultCustId);
    setNewProjType(sector as ProjectType);
    setNewProjValue(0); // Ẩn và mặc định 0

    const targetColId = colId || columns[0]?.id || 'col_design';
    const targetCol = columns.find(c => c.id === targetColId);
    const assignableId = targetCol?.automation?.assignId || '';

    if (assignableId) {
      setColumnAssignableId(assignableId);
      setNewProjPm(assignableId);
    } else {
      setColumnAssignableId('');
      setNewProjPm(employees.filter(e => e.role === 'pm' || e.role === 'director')[0]?.id || 'emp_3');
    }

    setNewProjAddress(customers[0]?.address || '');
    setNewProjStart(''); // Mặc định để trống hoàn toàn
    setNewProjDuration(''); // Mặc định để trống
    setNewProjNotes('Tạo mới từ bảng Kanban.');
    setNewProjColumnId(targetColId);
    setShowAddProjectModal(true);
  };

  // ===========================================================================
  // handleQuickAddCustomerSubmit() → Thêm nhanh khách hàng từ modal (callback onAddCustomer)
  // ===========================================================================
  const handleQuickAddCustomerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCustName) return;
    if (!canQuickAddCustomer) {
      addToast({ title: '⛔ Không đủ quyền', message: 'Bạn không có quyền thêm nhanh khách hàng từ dự án.', type: 'warning' });
      return;
    }

    const abbrev = getAbbrev(quickCustName);
    // Dùng Date.now() thay vì customers.length + 1: mã theo độ dài mảng dễ bị
    // trùng khi 2 người tạo khách gần như đồng thời, hoặc khi khách cũ đã bị
    // xóa làm độ dài mảng tụt xuống rồi tái sử dụng lại đúng số thứ tự cũ.
    const generatedId = `KH_${abbrev}_${Date.now()}`;

    const newCust: Customer = {
      id: generatedId,
      name: quickCustName,
      type: quickCustType,
      phone: quickCustPhone,
      email: `${abbrev.toLowerCase()}@example.com`,
      address: quickCustAddress,
      representative: quickCustRep,
      taxOrIdNumber: quickCustTax,
      notes: quickCustNotes
    };

    if (onAddCustomer) {
      onAddCustomer(newCust);
    } else {
      // Fallback
      customers.push(newCust);
    }

    // Connect to newly created customer
    setNewProjCustomer(generatedId);
    setPrevCustId(generatedId);
    setNewProjAddress(quickCustAddress);

    // Reset fields
    setQuickCustName('');
    setQuickCustPhone('');
    setQuickCustAddress('');
    setQuickCustType('individual');
    setQuickCustRep('');
    setQuickCustTax('');
    setQuickCustNotes('');

    setShowQuickCustModal(false);
  };

  // 4. Searching & Filtering
  const [searchTerm, setSearchTerm] = useState('');
  // Kiểu xem bảng dự án: thẻ Kanban (mặc định) hoặc lịch tiến độ (chỉ để xem)
  const [boardView, setBoardView] = useState<'kanban' | 'timeline'>('kanban');
  const [selectedPmId, setSelectedPmId] = useState<string>('all');

  // Find selected project
  const selectedProject = projects.find(p => p.id === selectedProjectId);

  // BUG ĐÃ SỬA: trước đây tìm theo projectId mà KHÔNG lọc lĩnh vực (_sectorType), nên
  // nếu dự án XÂY DỰNG chưa từng có Hồ Sơ Báo Giá Xây Dựng nào, .find() sẽ "vơ" luôn
  // Hợp Đồng THẦU PHỤ (sector='subcontractor') cùng projectId làm "Giá trị Hợp đồng
  // Đồng bộ từ báo giá" — hiển thị sai giá trị/trạng thái không liên quan đến dự án.
  // Phải lọc đúng _sectorType khớp selectedProject.type, giống cách đã làm ở nơi khác
  // (xem "Hồ sơ dự án" trong card công việc con, phía dưới trong file này).
  const latestArchivedQuote = selectedProject
    ? (archivedQuotesList.find(q =>
        q.projectId === selectedProject.id &&
        !q.config?.appendix &&   // phụ lục hợp đồng (lĩnh vực mới) không phải "báo giá mới nhất"
        // quoteSectorsOfType: dự án đã chuyển sang lĩnh vực mới vẫn thấy hồ sơ lập ở lĩnh vực cũ
        ((!!q._sectorType && (q._sectorType === selectedProject.type || quoteSectorsOfType(selectedProject.type).includes(q._sectorType))) || (!q._sectorType && selectedProject.type === 'general'))
      ) || null)
    : null;

  // Giá trị Hợp Đồng của dự án — TÍNH ĐỘNG từ TẤT CẢ Hợp Đồng đã duyệt
  // (contractApproved===true) cùng projectId, thay cho "lấy 1 báo giá bất kỳ"
  // như latestArchivedQuote ở trên. 1 dự án có thể có NHIỀU hợp đồng theo từng
  // giai đoạn — cộng dồn tất cả, không chỉ lấy 1. Duyệt/hủy phê duyệt Hợp Đồng ở
  // ContractDocument.tsx bắn event 'hl-archived-quotes-updated' khiến
  // archivedQuotesList tự tải lại, nên danh sách này tự cập nhật theo, không cần
  // code cộng/trừ thủ công riêng.
  // Lọc theo `sector` THẬT trên bản ghi (không dùng `_sectorType`): archivedQuotesList
  // gộp 1 mảng KHÔNG lọc sector (generalList) + các mảng lọc riêng rồi dedupe theo id,
  // giữ bản ghi xuất hiện TRƯỚC — luôn là bản từ generalList (tag "_sectorType: 'general'"),
  // nên MỌI hồ sơ construction/furniture/mechanical đều bị gắn nhãn sai thành "general"
  // ở đây (bug có sẵn, không phải do thay đổi này). Field `sector` gốc trên chính bản ghi
  // thì luôn đúng bất kể bị dedupe từ list nào, nên dùng nó thay cho `_sectorType`.
  const projectContractsAll = selectedProject
    ? archivedQuotesList.filter((q: any) =>
        q.projectId === selectedProject.id &&
        q.sector !== 'subcontractor' &&
        (q.sector === selectedProject.type || quoteSectorsOfType(selectedProject.type).includes(q.sector) || selectedProject.type === 'general')
      )
    : [];
  const approvedProjectContracts = projectContractsAll.filter((q: any) => q.contractApproved === true);
  // Giá trị 1 hợp đồng: totalAmount là field chính thức, nhưng nhiều hồ sơ CŨ (lập
  // trước khi field này được ghi đều đặn) có totalAmount = null trong DB — rơi về
  // contractValue rồi tổng items.totalPrice (đúng cách bảng "Lưu Trữ Hồ Sơ" tự
  // tính cột "Tổng" cho các hồ sơ này) để không hiện sai thành 0đ.
  const getContractFinalValue = (q: any): number =>
    q.totalAmount || q.contractValue || (q.items || []).reduce((s: number, it: any) => s + (it.totalPrice || 0), 0) || 0;
  const totalApprovedContractValue = approvedProjectContracts.reduce((s: number, q: any) => s + getContractFinalValue(q), 0);

  // Filter projects by this sector (construction, furniture, mechanical) and search state
  const sectorProjects = projects.filter(p => {
    // Standard types mapped: construction, furniture, mechanical
    // If not matching directly, we can try to guess or let 'general' go into Construction
    const typeMatch = p.type === sector || (sector === 'construction' && p.type === 'general');
    const textMatch = p.name.toLowerCase().includes(searchTerm.toLowerCase()) || p.code.toLowerCase().includes(searchTerm.toLowerCase());
    const pmMatch = selectedPmId === 'all' || p.pmId === selectedPmId;
    return typeMatch && textMatch && pmMatch;
  });

  // Index hóa tasks/customers/employees TRƯỚC khi render thẻ dự án — tránh
  // tasks.filter()/customers.find()/employees.find() quét lại TOÀN BỘ mảng (có
  // thể hàng nghìn công việc/khách hàng/nhân sự toàn công ty) cho MỖI thẻ dự án
  // hiển thị trong MỖI cột (O(dự án × công việc)). File này không dùng useMemo
  // nào nên phần render chạy lại trên MỌI re-render (gõ tìm kiếm, mở menu "...",
  // kéo thả...) — dùng Map tra cứu O(1) để phép tính chỉ còn O(N) mỗi render.
  const tasksByProjectId = new Map<string, Task[]>();
  tasks.forEach(t => {
    if (!t.projectId) return;
    const arr = tasksByProjectId.get(t.projectId);
    if (arr) arr.push(t); else tasksByProjectId.set(t.projectId, [t]);
  });
  const customersById = new Map(customers.map(c => [c.id, c]));
  const employeesById = new Map(employees.map(e => [e.id, e]));
  const directorEmp = employees.find(e => e.role === 'director');

  // Get project columns configuration (Default mapping if columnId is absent in project object)

  // Tìm cột "Hoàn thành" / "Done" theo cấu hình hiện tại — KHÔNG dùng ID cứng.
  // Ưu tiên: cột có statusSet='completed' → cột tên chứa "HOÀN THÀNH" → col_done → cột cuối cùng.
  const findDoneColumnId = useCallback((): string | undefined => {
    const byStatus = columns.find(c => c.automation?.statusSet === 'completed');
    if (byStatus) return byStatus.id;
    const byName = columns.find(c => c.name.toUpperCase().includes('HOÀN THÀNH'));
    if (byName) return byName.id;
    if (columns.some(c => c.id === 'col_done')) return 'col_done';
    return columns.length > 0 ? columns[columns.length - 1].id : undefined;
  }, [columns]);

  // Kiểm tra cột có tồn tại trong danh sách cột hiện tại
  const hasColumn = useCallback((colId: string) => columns.some(c => c.id === colId), [columns]);

  // ===========================================================================
  // updateProjectWithRule() → Cập nhật Project kèm kích hoạt automation của cột
  // Tự động: chuyển cột, tạo subtask, gán PM, phê duyệt, log comment vào Documents
  // Đây là hàm lõi điều phối các rule của KanbanColumn.automation
  // ===========================================================================
  const updateProjectWithRule = async (projectId: string, updates: Partial<Project>, updatedTasksList?: Task[]) => {
    const proj = projects.find(p => p.id === projectId);
    if (!proj) return;

    // 📣 Thông báo THAY ĐỔI TRƯỞNG DỰ ÁN vào NHÓM CHAT DỰ ÁN (hàm sendGroupChatMessage)
    if (updates.pmId && updates.pmId !== proj.pmId) {
      const newPmName = employees.find(e => e.id === updates.pmId)?.name || 'Trưởng dự án mớí';
      await notifyProjectChatAfterSave(
        onUpdateProject(projectId, { ...updates, pmId: updates.pmId }),
        MT.nk.doiTruongDuAn({ project: proj.name, to: newPmName }),
        undefined,
        // ⚠️ FIX: notifyProjectChat mặc định lấy pmId từ `selectedProject` (state cục
        // bộ) — biến này CHƯA chắc đã re-render với PM mới ngay trong lần gọi này,
        // nên truyền thẳng `updates.pmId` để PM mới được add vào nhóm ngay lập tức.
        [updates.pmId],
        { objName: proj.name, from: employees.find(e => e.id === proj.pmId)?.name || '(chưa có)', to: newPmName }
      );
      // Return early since we've already called onUpdateProject with the PM change
      return;
    }

    const finalStatus = updates.status !== undefined ? updates.status : proj.status;
    const finalProgress = updates.progress !== undefined ? updates.progress : proj.progress;
    const wasCompleted = (proj.status === 'completed') || (proj.progress === 100);
    const isNowCompleted = (finalStatus === 'completed') || (finalProgress === 100);
    // CHỈ tự động chuyển cột khi dự án VỪA chuyển sang trạng thái hoàn thành
    // (transition false -> true). Không áp dụng cho dự án đã hoàn thành từ trước,
    // nếu không mỗi lần cập nhật / lưu chi tiết / kéo thả, thẻ lại bị ép về cột
    // hoàn thành gây hiện tượng "chạy lung tung", không theo đúng cấu hình.
    const justCompleted = !wasCompleted && isNowCompleted;

    // Cột HIỆN TẠI của dự án (trước khi cập nhật) — là gốc để tính quy tắc
    // "chuyển cột khi hoàn thành". Phải lấy từ vị trí thực của dự án, KHÔNG dùng
    // updates.kanbanColumnId (đó là cột đích được truyền vào, không phải cột gốc).
    const originalColId = getProjectColumnId(proj, columns);
    // Cột được yêu cầu chuyển tới (nếu caller truyền vào, ví dụ checkAutoMoveProject)
    const requestedColId = updates.kanbanColumnId;

    let targetColId = requestedColId || originalColId;

    if (justCompleted) {
      const currentCol = columns.find(c => c.id === originalColId);
      // CHỈ tự động chuyển khi cột HIỆN TẠI thực sự được bật "Chuyển cột khi hoàn thành"
      // (có statusUpdate hợp lệ). Nếu cột không bật feature này → KHÔNG ép chuyển,
      // để project yên vị ở cột hiện tại. Tránh hiện tượng "nhảy lung tung" khi user
      // chưa/không cấu hình auto-move.
      if (currentCol?.automation?.statusUpdate) {
        const autoTargetId = currentCol.automation.statusUpdate as string;
        if (autoTargetId && autoTargetId !== originalColId && hasColumn(autoTargetId)) {
          targetColId = autoTargetId;
          updates.kanbanColumnId = autoTargetId;
        }
      }
    }
    if (updates.kanbanColumnId || targetColId !== originalColId) {
      const finalTargetColId = updates.kanbanColumnId || targetColId;
      const targetCol = columns.find(c => c.id === finalTargetColId);
      if (targetCol && finalTargetColId !== originalColId) {
        // Validation check for blocking tasks: Đang làm (doing), Chờ duyệt (reviewing), Trễ hạn (overdue)
        const projTasks = (updatedTasksList || tasks).filter(t => t.projectId === projectId);
        const blockingTasks = projTasks.filter(t =>
          t.status === 'doing' || t.status === 'reviewing' || t.status === 'overdue'
        );

        if (blockingTasks.length > 0) {
          const names = blockingTasks.map(t => {
            const statusStr = t.status === 'doing' ? 'Đang làm' : t.status === 'reviewing' ? 'Chờ duyệt' : 'Trễ hạn';
            return `- ${t.name} [#${t.code}] (${statusStr})`;
          }).join('\n');
          addToast({ title: '⚠️ Thông báo', message: `⚠️ Không thể di chuyển dự án "${proj.name}" sang phân đoạn "${targetCol.name}"!\n\nLý do: Vẫn còn công việc con chưa hoàn thành hoặc đang xử lý:\n${names}\n\nVui lòng hoàn tất hoặc giải quyết các công việc này trước khi chuyển giai đoạn.`, type: 'warning' });
          return;
        }

        // Auto-delete todo tasks ("Chưa làm") - pass task IDs to parent callback
        const todoTasks = projTasks.filter(t => t.status === 'todo');
        if (todoTasks.length > 0) {
          const todoIds = todoTasks.map(t => t.id);
          if (onDeleteMultipleTasks) {
            onDeleteMultipleTasks(todoIds);
          } else if (onDeleteTask) {
            todoIds.forEach(id => onDeleteTask(id));
          }
        }

        updates.kanbanColumnId = finalTargetColId;
        // Ngày hoàn thành dự án theo cấu hình cột (ghi khi vào, xóa khi kéo lùi)
        const completion = completionUpdate(proj, columns, originalColId, finalTargetColId);
        Object.assign(updates, completion);

        let ruleLogs: string[] = [];
        if (completion.completedAt) ruleLogs.push(`Ghi ngày hoàn thành dự án: ${formatDateTime(completion.completedAt)}`);
        if (targetCol.automation) {
          const rule = targetCol.automation;

          // 1. Giao cho người thực hiện (Assign operator)
          if (rule.assignId) {
            updates.pmId = rule.assignId;
            const empName = employees.find(e => e.id === rule.assignId)?.name || 'Trưởng Dự Án mới';
            ruleLogs.push(`Giao cho PM phụ trách mới: ${empName}`);
          }

          // 1.1 Quy trình tự động "Cập nhật trạng thái" — LUÔN kích hoạt trên mọi cột.
          // Cập nhật project.status theo giá trị được cấu hình; nếu cột chưa cấu hình
          // thì dùng mặc định "Đang triển khai" (processing).
          const statusToSet = rule.statusSet || STATUS_SET_DEFAULT;
          updates.status = statusToSet;
          const stLabel = STATUS_SET_OPTIONS.find(o => o.value === statusToSet)?.label || String(statusToSet);
          ruleLogs.push(`Cập nhật trạng thái dự án: ${stLabel}`);
          // Đồng bộ: trạng thái Hoàn thành cũng đồng nghĩa với 100% tiến độ — để thẻ và
          // chỉ số tiến độ nhất quán.
          if (statusToSet === 'completed') {
            updates.progress = 100;
          }

          // 2.2 Quy trình tự động "Kiểu văn bản" — LUÔN kích hoạt trên mọi cột.
          // Mặc định: In đậm (Bold), không đổi màu chữ.
          updates.styleItalic = rule.textStyleStyleItalic;
          updates.styleBold = rule.textStyleStyleBold !== undefined ? rule.textStyleStyleBold : true;
          updates.styleStrike = rule.textStyleStyleStrike;
          updates.styleColor = rule.textStyleStyleColor || '';
          ruleLogs.push(`Tự động định dạng kiểu chữ & màu sắc cho công trình`);

          // 3. Gửi yêu cầu phê duyệt
          if (rule.approvalRole && rule.approvalRole !== 'none') {
            const roleLabel = rule.approvalRole === 'director' ? 'Giám Đốc (Trương Hữu Long)' : rule.approvalRole === 'accountant' ? 'Kế Toán trưởng (Lê Thị Mai)' : 'PM chuyên trách';
            ruleLogs.push(`Yêu cầu trình duyệt cấp: ${roleLabel}`);
          }

          // 6. Thêm công việc con (Hỗ trợ tối đa 5 công việc con)
          const tasksToAdd: string[] = [];
          if (rule.subtaskTitles && rule.subtaskTitles.length > 0) {
            rule.subtaskTitles.forEach(title => {
              if (title && title.trim()) {
                tasksToAdd.push(title.trim());
              }
            });
          } else if (rule.subtaskTitle && rule.subtaskTitle.trim()) {
            tasksToAdd.push(rule.subtaskTitle.trim());
          }

          if (tasksToAdd.length > 0) {
            tasksToAdd.forEach((title, idx) => {
              const newTaskId = `task_auto_${Date.now()}_${idx}`;
              const dayOffset = rule.dueDateDaysOffset || 7;
              const subtaskAuto = (rule.subtaskAutomations && rule.subtaskAutomations[idx]) ? rule.subtaskAutomations[idx] : {};
              
              const assigneeId = subtaskAuto.assignId || rule.assignId || proj.pmId || 'emp_3';

              // Send approval request
              let approvals = undefined;
              if (subtaskAuto.isApprovalEnabled === true) {
                const defaultApproverEmp = subtaskAuto.defaultApproverId ? employees.find(e => e.id === subtaskAuto.defaultApproverId) : null;
                const approverId = defaultApproverEmp ? defaultApproverEmp.id : (subtaskAuto.approvalRole === 'director' ? 'emp_1' : subtaskAuto.approvalRole === 'accountant' ? 'emp_2' : (proj.pmId || 'emp_3'));
                const approverName = defaultApproverEmp ? defaultApproverEmp.name : (subtaskAuto.approvalRole === 'director' ? 'Giám Đốc (Trương Hữu Long)' : subtaskAuto.approvalRole === 'accountant' ? 'Kế Toán trưởng (Lê Thị Mai)' : 'PM chuyên trách');
                
                approvals = [{
                  id: `app_sub_auto_${Date.now()}_${idx}`,
                  levelName: `Quy trình duyệt: ${approverName}`,
                  approverId: approverId,
                  status: 'pending' as const
                }];
              }

              const autoTask: Task = {
                id: newTaskId,
                code: `CV-AUTO-${Math.floor(Math.random() * 900) + 100}`,
                projectId: projectId,
                columnId: targetCol.id,
                name: title,
                description: `Công việc con được tạo tự động bởi quy trình khi di chuyển vào phân đoạn ${targetCol.name}. ${subtaskAuto.docTitle ? 'Yêu cầu lập hồ sơ thiết kế kèm theo.' : ''}`,
                assignerId: proj.pmId || 'emp_3',
                assigneeId: assigneeId,
                department: 'Thi công',
                deadline: new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
                priority: 'medium',
                status: 'todo',
                completionRate: 0,
                //notes: 'Nhiệm vụ tự trị Hoàng Long vách mộc',
                styleItalic: subtaskAuto.textStyleStyleItalic,
                styleBold: subtaskAuto.textStyleStyleBold,
                styleStrike: subtaskAuto.textStyleStyleStrike,
                styleColor: subtaskAuto.textStyleStyleColor,
                checklistTexts: subtaskAuto.checklistTexts || [],
                missions: subtaskAuto.subTaskMissions ? subtaskAuto.subTaskMissions.map((t: SubTaskMissionTemplate, i: number) => templateToMission(t, i)) : undefined,
                approvals: approvals,
                isApprovalEnabled: subtaskAuto.isApprovalEnabled === true,
                isApprovalRequired: subtaskAuto.isApprovalRequired === true,
                isDocGenerationEnabled: subtaskAuto.isDocGenerationEnabled === true,
                isCostEnabled: subtaskAuto.isCostEnabled === true,
                isMaterialEnabled: subtaskAuto.isMaterialEnabled === true,
                isSubcontractorEnabled: subtaskAuto.isSubcontractorEnabled === true,
                defaultApproverId: subtaskAuto.defaultApproverId,
                costApproverId: subtaskAuto.costApproverId,
                costSettlerId: subtaskAuto.costSettlerId,
                isMaterialSelfCoordinated: subtaskAuto.isMaterialSelfCoordinated,
                materialCoordinatorId: subtaskAuto.materialCoordinatorId,
                subcontractorApproverId: subtaskAuto.subcontractorApproverId,
                subcontractorSettlerId: subtaskAuto.subcontractorSettlerId
              };
              onAddTask(autoTask);
              // 📩 Thông báo công việc được giao tự động (quy trình Kanban) → tin cá nhân người được giao
              notifyAutoAssignedTask(autoTask, proj);

              // Thiết kế Hồ sơ
              if (subtaskAuto.docTemplateId && subtaskAuto.docTemplateId !== 'none') {
                const docTitle = subtaskAuto.docTitle || `Hồ sơ ${subtaskAuto.docTemplateId === 'quotation' ? 'Báo giá thầu' : subtaskAuto.docTemplateId === 'contract' ? 'Hợp đồng kinh tế' : subtaskAuto.docTemplateId === 'acceptance' ? 'Biên bản nghiệm thu' : 'Biên bản thanh lý'}`;
                const subtaskDoc: ProjectDoc = {
                  id: `doc_sub_auto_${Date.now()}_${idx}`,
                  type: subtaskAuto.docTemplateId as any,
                  name: docTitle,
                  code: `HS-AUTO-${Math.floor(Math.random() * 900) + 100}`,
                  createdAt: new Date().toISOString().split('T')[0],
                  status: 'draft',
                  templateName: 'Hồ sơ thiết lập tự động từ công việc con',
                  customFields: [
                    { label: 'Công việc liên kết', value: title }
                  ]
                };
                if (!updates.documents) {
                  updates.documents = [...(proj.documents || [])];
                }
                updates.documents.push(subtaskDoc);
              }
            });
            ruleLogs.push(`Tự động bổ nhiệm ${tasksToAdd.length} công việc con:\n` + tasksToAdd.map(t => `- "${t}"`).join('\n'));
          }

          // 8. Thêm checklist
          if (rule.checklistTexts && rule.checklistTexts.length > 0) {
            const chkItems = rule.checklistTexts.filter(chk => chk && chk.trim());
            if (chkItems.length > 0) {
              ruleLogs.push(`Thêm các mục checklist yêu cầu:\n` + chkItems.map(chk => `- ${chk}`).join('\n'));
            }
          } else if (rule.checklistText) {
            ruleLogs.push(`Thêm mục checklist yêu cầu: ${rule.checklistText}`);
          }

          // Fallback log
          if (ruleLogs.length === 0 && rule.type && rule.type !== 'none') {
            if (rule.type === 'auto_progress') {
              updates.progress = Number(rule.param) || 50;
              ruleLogs.push(`Cột tự động đặt tiến độ lên ${rule.param}%`);
            } else if (rule.type === 'auto_pm') {
              updates.pmId = String(rule.param) || 'emp_3';
              const empName = employees.find(e => e.id === rule.param)?.name || 'Người dùng';
              ruleLogs.push(`Cột tự động đổi PM phụ trách sang: ${empName}`);
            } else if (rule.type === 'auto_complete') {
              updates.status = 'completed';
              updates.progress = 100;
              ruleLogs.push(`Cột tự động chuyển trạng thái hoàn thành (100%)`);
            } else if (rule.type === 'auto_approval') {
              ruleLogs.push(`Yêu cầu tự động tạo quy trình phê duyệt cấp ${rule.param === 'director' ? 'Giám Đốc' : 'Trực tiếp'}`);
            } else if (rule.type === 'auto_comment') {
              ruleLogs.push(`Bộ kích hoạt ghi chú tự động chuyển mục.`);
            }
          }
        }

        const ruleLogged = ruleLogs.join('. ') || '';
        const autoComment: ProjectDoc = {
          id: `log_${Date.now()}`,
          type: 'acceptance',
          name: `Di chuyển sang cột : ${targetCol.name}`,
          code: `XN-${Math.floor(Math.random() * 900) + 100}`,
          createdAt: new Date().toISOString().split('T')[0],
          status: 'approved',
          templateName: 'Hệ thống tự động hóa',
          customFields: [
            { label: 'Hành động', value: `Di chuyển cột [${targetCol.name}]` },
            { label: 'Tự động kích hoạt', value: ruleLogged || 'Không có quy tắc áp dụng' }
          ]
        };

        const existingDocs = proj.documents || [];
        updates.documents = [...existingDocs, autoComment];

        if (ruleLogged) {
          // Tự động kích hoạt quy trình đã được ghi nhận vào tài liệu dự án (autoComment) ở trên.
        }
      }
    }
    await onUpdateProject(projectId, updates);

    // 📒 NHẬT KÝ: chuyển giai đoạn (cột Kanban) và đổi trạng thái dự án — trước đây không để lại dấu vết nào
    if (currentUser) {
      const colName = (id?: string) => columns.find(c => c.id === id)?.name || id || '';
      const actor = { id: currentUser.id, name: currentUser.name, role: currentUser.role };
      if (updates.kanbanColumnId && updates.kanbanColumnId !== originalColId) {
        postProjectNotice({ project: { id: proj.id, name: proj.name, pmId: updates.pmId || proj.pmId }, actor,
          content: `🔄 Giai đoạn dự án ${proj.name}`, objKind: 'project', objName: proj.name, from: colName(originalColId), to: colName(updates.kanbanColumnId) });
      }
      if (updates.status !== undefined && updates.status !== proj.status) {
        const ST: Record<string, string> = { new: 'Mới', processing: 'Đang thực hiện', paused: 'Tạm dừng', maintenance: 'Bảo trì', completed: 'Hoàn thành', cancelled: 'Đã hủy' };
        postProjectNotice({ project: { id: proj.id, name: proj.name, pmId: proj.pmId }, actor,
          content: `🔄 Trạng thái dự án ${proj.name}`, objKind: 'project', objName: proj.name, from: ST[proj.status] || proj.status, to: ST[updates.status] || updates.status });
      }
    }

    // 📣 Automation cột (rule.assignId / auto_pm) có thể đã đổi PM (updates.pmId)
    // ngay trong khối automation phía trên — khác nhánh đổi PM THỦ CÔNG ở đầu hàm
    // (đã return sớm và tự thông báo), nhánh automation này rơi thẳng xuống đây
    // nên trước đây KHÔNG gửi thông báo/không add PM mới vào nhóm chat dự án.
    // Dùng trực tiếp `proj` (không phải notifyProjectChat/selectedProject) vì rule
    // này có thể chạy trên bất kỳ project nào đang kéo-thả trên Kanban, không chỉ
    // project đang mở chi tiết.
    if (updates.pmId && updates.pmId !== proj.pmId) {
      const newPmName = employees.find(e => e.id === updates.pmId)?.name || 'Trưởng dự án mới';
      const newPmId = updates.pmId;
      postProjectNotice({
        project: { id: proj.id, name: proj.name, pmId: newPmId },
        actor: { id: currentUser?.id || 'system', name: currentUser?.name || 'Hệ thống', role: currentUser?.role },
        content: MT.nk.doiTruongDuAnTuDong({ project: proj.name, to: newPmName }),
        memberIds: [newPmId], objKind: 'project', objName: proj.name,
        from: employees.find(e => e.id === proj.pmId)?.name || '(chưa có)', to: newPmName,
      });
    }

    // ── Chain auto-move: Sau khi project di chuyển thành công sang cột mới,
    // clear marker autoMovedDoneRef để lần complete tiếp theo tại cột MỚI
    // có thể trigger auto-move tiếp (chain multi-step: A → B → C).
    // Chỉ clear khi cột đích có statusUpdate (tức có bước tiếp theo trong chain).
    if (updates.kanbanColumnId && updates.kanbanColumnId !== originalColId) {
      const targetStillHasChain = columns.find(c => c.id === updates.kanbanColumnId)?.automation?.statusUpdate;
      if (targetStillHasChain) {
        autoMovedDoneRef.current.delete(projectId);
      }
    }
  };

  // ===========================================================================
  // checkAutoMoveProject() → Kiểm tra và thực hiện auto-move project khi tất cả task hoàn thành
  // Được gọi từ useEffect khi tasks thay đổi
  // ===========================================================================
  // Lưu trạng thái "tất cả công việc con đã hoàn thành" + cột hiện tại của mỗi dự án
  // ở lần chạy trước (dùng để phát hiện transition false -> true).
  const prevAllCompletedRef = useRef<Map<string, boolean>>(new Map());
  const prevColumnIdRef = useRef<Map<string, string>>(new Map());
  // Đánh dấu dự án ĐÃ được tự động chuyển cột khi hoàn thành. Quan trọng: marker
  // này "dính" (sticky) — KHÔNG bị xoá khi công việc con bị tạo/mở lại (ví dụ cột
  // đích có tự động thêm công việc con, làm allCompleted tạm thời = false). Nhờ vậy
  // triệt tiêu hoàn toàn vòng lặp "nhảy qua lại" giữa các cột (cột cấu hình <-> col_done)
  // khi cấu hình tạo thành vòng lặp hoặc do tự động thêm công việc con. Chỉ bị xoá khi
  // người dùng KÉO THẺ thủ công (moveProjectToColumn).
  const autoMovedDoneRef = useRef<Set<string>>(new Set());

  const checkAutoMoveProject = useCallback(async (projectId: string) => {
    // Danh sách cột chưa tải xong → chưa biết cột thật của dự án và quy tắc tự động của từng
    // cột, không được cập nhật cờ theo dõi hay tự chuyển cột (xem ghi chú ở useEffect bên dưới).
    if (columns.length === 0) return;
    const proj = projects.find(p => p.id === projectId);
    if (!proj) return;

    // KHÔNG reject project không có task — project không có task cũng cần được
    // hiển thị đúng cột (ví dụ: vừa tạo xong, task chưa thêm).
    const projTasks = tasks.filter(t => t.projectId === projectId);

    // Check if all tasks are completed (project 0 task → coi như "chưa hoàn thành",
    // KHÔNG trigger auto-move — tránh project nhảy vô cột done ngay khi tạo).
    const allCompleted = projTasks.length > 0
      && projTasks.every(t => t.status === 'completed' || t.completionRate === 100);
    const wasCompleted = prevAllCompletedRef.current.get(projectId) ?? false;
    prevAllCompletedRef.current.set(projectId, allCompleted);
    if (!allCompleted) return;

    // Đã tự động chuyển rồi (sticky) → không chuyển nữa, dù công việc con có được
    // tạo/mở lại gây false->true giả. Đây là chốt chặn vòng lặp "chạy lung tung".
    if (autoMovedDoneRef.current.has(projectId)) return;
    // Đã ở trạng thái hoàn thành từ trước → không tự động chuyển nữa (tránh nhảy cột).
    if (wasCompleted) return;

    // Trigger auto-move using the existing updateProjectWithRule logic
    const currentColId = getProjectColumnId(proj, columns);
    const currentCol = columns.find(c => c.id === currentColId);

    let targetColId: string | undefined;
    // CHỈ auto-move khi cột hiện tại được bật "Chuyển cột khi hoàn thành"
    // (có statusUpdate hợp lệ). Nếu không → KHÔNG tự chuyển, để project ở nguyên vị trí.
    if (currentCol?.automation?.statusUpdate) {
      const cand = currentCol.automation.statusUpdate;
      if (cand && cand !== currentColId && hasColumn(cand)) {
        targetColId = cand;
      }
    }

    // CHỈ gọi updateProjectWithRule khi targetColId hợp lệ (tồn tại trong columns)
    if (targetColId && hasColumn(targetColId)) {
      autoMovedDoneRef.current.add(projectId);
      await updateProjectWithRule(projectId, { kanbanColumnId: targetColId }, tasks);
    }
  }, [projects, tasks, columns, getProjectColumnId, updateProjectWithRule, findDoneColumnId, hasColumn]);

  // ===========================================================================
  // Auto-move check when tasks change
  // ===========================================================================
  useEffect(() => {
    if (!tasks || tasks.length === 0) return;
    // Chưa tải xong danh sách cột thì getProjectColumnId() chỉ trả về cột giữ chỗ 'col_design'
    // cho MỌI dự án. Nếu ghi nhận lúc này, khi cột thật tải xong hệ thống tưởng mọi dự án vừa
    // "di chuyển cột", đặt lại cờ hoàn thành và có thể tự chuyển cột (chain auto-move) mỗi lần
    // mở trang — nguyên nhân thẻ Nội thất nhảy cột. Đợi có cột thật rồi mới theo dõi.
    if (columns.length === 0) return;

    // Ghi nhận trạng thái "đã hoàn thành" cho các dự án chưa được theo dõi
    // (ví dụ: dự án đã hoàn thành từ trước khi vừa tải trang, hoặc dự án mới tạo).
    // Việc này giúp không tự động đẩy thẻ đã hoàn thành từ trước về col_done ngay
    // khi mở trang, đồng thời không cản trở tự động chuyển khi công việc thực sự
    // chuyển từ "chưa xong" sang "đã xong" trong phiên làm việc.
    projects.forEach(p => {
      const pts = tasks.filter(t => t.projectId === p.id);
      const currentAllDone = pts.length > 0
        ? pts.every(t => t.status === 'completed' || t.completionRate === 100)
        : false;
      const currentColId = getProjectColumnId(p, columns);
      const prevColId = prevColumnIdRef.current.get(p.id);

      if (!prevAllCompletedRef.current.has(p.id)) {
        // Lần đầu thấy project — ghi nhận state hiện tại
        prevAllCompletedRef.current.set(p.id, currentAllDone);
        prevColumnIdRef.current.set(p.id, currentColId);
      } else if (prevColId && prevColId !== currentColId) {
        // ── Chain support: Project DI CHUYỂN CỘT (do auto-move ở bước trước).
        // Reset wasCompleted = false để checkAutoMoveProject có thể trigger
        // auto-move tiếp ở cột mới (chain multi-step: A → B → C).
        prevAllCompletedRef.current.set(p.id, false);
        prevColumnIdRef.current.set(p.id, currentColId);
      } else {
        // Cập nhật column tracking khi project di chuyển thủ công
        prevColumnIdRef.current.set(p.id, currentColId);
      }
    });

    // Check each project in this sector for auto-move conditions
    const projectsInSector = projects.filter(p => p.type === sector || (p as any).sector === sector);
    projectsInSector.forEach(proj => {
      // Small delay to avoid race conditions with rapid task updates
      setTimeout(() => {
        checkAutoMoveProject(proj.id);
      }, 100);
    });
  }, [tasks, checkAutoMoveProject, projects, sector, columns]);

  // ===========================================================================
  // localUpdateTask() → Cập nhật Task qua callback onUpdateTask rồi đồng bộ local state tasks
  // ===========================================================================
  const localUpdateTask = (taskId: string, taskUpdates: TaskUpdatePayload) => {
    // Call original prop - automation is now handled centrally in App.tsx
    // Trả về promise (nếu có) để TaskDetailModal biết kết quả lưu thành công hay không.
    return onUpdateTask(taskId, taskUpdates);
  };

  // Drag operations
  const [draggedProjectId, setDraggedProjectId] = useState<string | null>(null);

  // ===========================================================================
  // Drag & Drop handlers (Kéo thả thẻ dự án giữa các cột)
  // ===========================================================================
  const handleDragStart = (e: React.DragEvent, id: string) => {
    if (!canOn('moveCard', projects.find(p => p.id === id))) {
      e.preventDefault();
      addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền DI CHUYỂN thẻ dự án (không thể kéo thả).', type: 'error' });
      return;
    }
    setDraggedProjectId(id);
    e.dataTransfer.setData('text/plain', id);
  };

  // handleDrop() → Khi thả thẻ vào cột đích, gọi moveProjectToColumn
  const handleDrop = (e: React.DragEvent, targetColumnId: string) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain') || draggedProjectId;
    if (!id) return;

    // Move card
    moveProjectToColumn(id, targetColumnId);
    setDraggedProjectId(null);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  // Moving logic that delegates to the centralized update function
  // moveProjectToColumn() → Di chuyển project sang column (gọi updateProjectWithRule với kanbanColumnId)
  const moveProjectToColumn = async (projectId: string, columnId: string) => {
    // Thao tác thủ công → xoá marker auto-move để lần hoàn thành sau (nếu có)
    // vẫn có thể tự động chuyển tiếp theo cấu hình.
    autoMovedDoneRef.current.delete(projectId);
    await updateProjectWithRule(projectId, { kanbanColumnId: columnId });
  };

  // Open Column Editing dialogue
  // ===========================================================================
  // CÁC HÀM QUẢN LÝ CỘT KANBAN (Column management)
  // ===========================================================================
  const openEditColumn = (col: KanbanColumn) => {
    // RÀ SOÁT 2026-09: 1 trong 2 điểm gọi hàm này (menu chuột phải trên cột) không kiểm
    // tra canEditColumn trước khi gọi — gate lại ngay trong hàm để không có đường vòng.
    if (!canEditColumn) {
      addToast({ title: '⛔ Không đủ quyền', message: 'Bạn không có quyền sửa cột này.', type: 'warning' });
      return;
    }
    setEditingColumnId(col.id);
    setEditColName(col.name);
    setEditColColor(col.color);
    setEditColRuleType(col.automation?.type || 'none');
    setEditColRuleParam(String(col.automation?.param || ''));
  };

  // updateColProperty() → Cập nhật thuộc tính cơ bản của cột (name/color/...)
  const updateColProperty = (colId: string, updates: Partial<KanbanColumn>) => {
    const updated = columns.map(c => {
      if (c.id === colId) {
        return { ...c, ...updates };
      }
      return c;
    });
    saveColumns(updated);
  };

  // updateColAutomation() → Cập nhật automation của cột (kết hợp với current automation)
  const updateColAutomation = (colId: string, updates: Partial<NonNullable<KanbanColumn['automation']>>) => {
    const updated = columns.map(c => {
      if (c.id === colId) {
        const curAuto = { ...(c.automation || { type: 'none' }) } as any;
        Object.entries(updates).forEach(([k, val]) => {
          if (val === undefined) {
            delete curAuto[k];
          } else {
            curAuto[k] = val;
          }
        });
        return {
          ...c,
          automation: curAuto
        };
      }
      return c;
    });
    saveColumns(updated);
  };

  // saveColumnSettings() → Lưu cài đặt cột đang edit (dùng các reducer từ kanbanLogic)
  // Nhận giá trị trực tiếp từ modal để tránh race condition với React setState
  const saveColumnSettings = (edits: { name: string; color: string; ruleType: string; ruleParam: string; progressFrom?: string; progressTo?: string; stuckDays?: string }) => {
    if (!editingColumnId || !edits.name.trim()) return;

    // Số tùy chọn: để trống → bỏ cấu hình (về mặc định); có số → kẹp vào miền hợp lệ
    const optNum = (v: string | undefined, min: number, max: number): number | undefined => {
      if (v === undefined || String(v).trim() === '') return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : undefined;
    };
    const from = optNum(edits.progressFrom, 0, 100);
    let to = optNum(edits.progressTo, 0, 100);
    if (from !== undefined && to !== undefined && to < from) to = from;

    const updated = columns.map(c => {
      if (c.id === editingColumnId) {
        // ⚠️ Giữ nguyên các thiết lập tự động khác của cột (trạng thái, kiểu chữ, khoảng tiến độ…) — chỉ ghi đè loại/tham số quy tắc.
        const automation: any = { ...(c.automation || {}), type: edits.ruleType as any, param: edits.ruleType === 'auto_progress' ? Number(edits.ruleParam) : edits.ruleParam };
        const stuck = optNum(edits.stuckDays, 0, 3650);
        if (from === undefined) delete automation.progressFrom; else automation.progressFrom = from;
        if (to === undefined) delete automation.progressTo; else automation.progressTo = to;
        if (stuck === undefined) delete automation.stuckDays; else automation.stuckDays = stuck;
        return { ...c, name: edits.name.toUpperCase(), color: edits.color, automation };
      }
      return c;
    });

    saveColumns(updated);
    setEditingColumnId(null);
  };

  // addNewColumn() → Thêm cột mới (dùng addColumnReducer), lưu và đóng modal
  const addNewColumn = () => {
    const newId = `col_custom_${Date.now()}`;
    const newCol: KanbanColumn = {
      id: newId,
      name: 'BƯỚC CẢI TIẾN MỚI',
      color: 'bg-slate-700',
      iconColor: 'text-slate-400',
      automation: { type: 'none' }
    };
    const updated = [...columns, newCol];
    saveColumns(updated);
    openEditColumn(newCol);
  };

  // deleteColumn(id) → Xóa cột (dùng deleteColumnReducer), lưu và reset state edit
  //
  // Quyết định nghiệp vụ (2026-08-26): vị trí cột của dự án CHỈ do kanbanColumnId
  // quyết định (kéo thả thủ công / quy tắc "Chuyển cột khi hoàn thành") — không
  // còn cơ chế "đoán lại" theo % tiến độ/trạng thái. Vì vậy nếu xóa 1 cột còn
  // đang chứa dự án, kanbanColumnId của các dự án đó sẽ treo (trỏ tới cột không
  // còn tồn tại) và tự động rơi về cột đầu tiên — KHÔNG đúng ý người phụ trách,
  // đây chính là nguồn gốc "nhảy cột lung tung" trước đây. Nên CHẶN xóa hẳn khi
  // cột còn dự án, bắt người dùng tự kéo hết dự án sang cột khác trước.
  const deleteColumn = (id: string) => {
    const colName = columns.find(c => c.id === id)?.name || '';
    // Đếm trên TOÀN BỘ dự án của sector này (không lọc theo ô tìm kiếm/PM đang
    // chọn trên UI) để không bỏ sót dự án nào đang thực sự nằm trong cột.
    const projectsInColumn = projects.filter(p => {
      const typeMatch = p.type === sector || (sector === 'construction' && p.type === 'general');
      return typeMatch && getProjectColumnId(p, columns) === id;
    });
    if (projectsInColumn.length > 0) {
      addToast({
        title: '⚠️ Không thể xóa cột',
        message: `Cột [${colName}] vẫn còn ${projectsInColumn.length} dự án: ${projectsInColumn.map(p => p.name).join(', ')}. Vui lòng kéo hết các dự án này sang cột khác trước khi xóa.`,
        type: 'error'
      });
      return;
    }
    setConfirmDialog({
      title: 'Xóa cột phân đoạn',
      message: `Bạn có chắc chắn muốn xóa cột phân đoạn [${colName}] này? Cột này hiện không còn dự án nào.`,
      onConfirm: () => {
        saveColumns(columns.filter(c => c.id !== id));
      },
      confirmText: 'Xác nhận xóa'
    });
  };

  // Sub-task (Công việc con) dynamic generation
  const [subTaskName, setSubTaskName] = useState('');
  const [subTaskAssignee, setSubTaskAssignee] = useState('emp_4');
  const [subTaskDeadline, setSubTaskDeadline] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 10);
    d.setHours(12, 0, 0, 0);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  });
  const [subTaskPriority, setSubTaskPriority] = useState<TaskPriority>('medium');
  const [showSubtaskForm, setShowSubtaskForm] = useState(false);
  // Điện thoại: ngăn kéo chi tiết dự án chia 2 thẻ "Thông tin" | "Công việc" (trước đây danh sách công việc chiếm hết màn hình, che mất thông tin dự án). Máy tính vẫn hiện 2 cột.
  const [mobileTab, setMobileTab] = useState<'info' | 'tasks'>('info');
  const [activityOpen, setActivityOpen] = useState(false); // khung Nhật ký dự án
  useEffect(() => { setMobileTab('info'); }, [selectedProjectId]);
  const [subTaskIsApprovalEnabled, setSubTaskIsApprovalEnabled] = useState(false);
  const [subTaskIsCostEnabled, setSubTaskIsCostEnabled] = useState(false);
  const [subTaskIsMaterialEnabled, setSubTaskIsMaterialEnabled] = useState(false);
  const [subTaskIsDocGenerationEnabled, setSubTaskIsDocGenerationEnabled] = useState(false);
  const [subTaskSubcontractorEnabled, setSubTaskSubcontractorEnabled] = useState(false);
  const [subTaskSubcontractorId, setSubTaskSubcontractorId] = useState('');
  const [subTaskSubcontractorName, setSubTaskSubcontractorName] = useState('');
  const [subTaskDefaultApproverId, setSubTaskDefaultApproverId] = useState('');
  const [subTaskCostApproverId, setSubTaskCostApproverId] = useState('');
  const [subTaskCostSettlerId, setSubTaskCostSettlerId] = useState('');
  const [subTaskMaterialSelfCoordinated, setSubTaskMaterialSelfCoordinated] = useState(false);
  const [subTaskMaterialCoordinatorId, setSubTaskMaterialCoordinatorId] = useState('');
  const [subTaskSubcontractorApproverId, setSubTaskSubcontractorApproverId] = useState('');
  const [subTaskSubcontractorSettlerId, setSubTaskSubcontractorSettlerId] = useState('');
  // Subcontractors from Supabase (accounting_subcontractors table)
  const [subcontractors, setSubcontractors] = useState<Supplier[]>([]);

  useEffect(() => {
    const loadSubcontractors = async () => {
      try {
        const data = await dbService.accountingSubcontractors.list();
        setSubcontractors(data);
      } catch (e) {
        console.error("Lỗi load thầu phụ từ Supabase:", e);
      }
    };
    loadSubcontractors();
    const handleSync = () => loadSubcontractors();
    window.addEventListener('hl-suppliers-updated', handleSync);
    return () => window.removeEventListener('hl-suppliers-updated', handleSync);
  }, []);

  // Đầu mục đo kiểm / Checklist kỹ thuật (công việc con)
  const [subTaskChecklistTexts, setSubTaskChecklistTexts] = useState<string[]>([]);
  // NHIỆM VỤ CHI TIẾT cấu hình trước (công việc con mới)
  const [subTaskMissionConfigs, setSubTaskMissionConfigs] = useState<SubTaskMissionTemplate[]>([]);

  // Additional subtask form states for synchronized linkage
  const [subTaskAssignerId, setSubTaskAssignerId] = useState(currentUser?.id || '');
  const [subTaskAssigneeId, setSubTaskAssigneeId] = useState('emp_4');

  // States and variables for editing an existing sub-task
  const [editingSubTask, setEditingSubTask] = useState<Task | null>(null);
  const [editSubName, setEditSubName] = useState('');
  const [editSubDeadline, setEditSubDeadline] = useState('');
  const [editSubPriority, setEditSubPriority] = useState<TaskPriority>('medium');
  const [editSubAssignerId, setEditSubAssignerId] = useState('');
  const [editSubAssigneeId, setEditSubAssigneeId] = useState('');
  const [editSubIsApprovalEnabled, setEditSubIsApprovalEnabled] = useState(false);
  const [editSubIsCostEnabled, setEditSubIsCostEnabled] = useState(false);
  const [editSubIsMaterialEnabled, setEditSubIsMaterialEnabled] = useState(false);
  const [editSubIsDocGenerationEnabled, setEditSubIsDocGenerationEnabled] = useState(false);
  const [editSubSubcontractorEnabled, setEditSubSubcontractorEnabled] = useState(false);
  const [editSubDefaultApproverId, setEditSubDefaultApproverId] = useState('');
  const [editSubCostApproverId, setEditSubCostApproverId] = useState('');
  const [editSubCostSettlerId, setEditSubCostSettlerId] = useState('');
  const [editSubMaterialSelfCoordinated, setEditSubMaterialSelfCoordinated] = useState(false);
  const [editSubMaterialCoordinatorId, setEditSubMaterialCoordinatorId] = useState('');
  const [editSubSubcontractorApproverId, setEditSubSubcontractorApproverId] = useState('');
  const [editSubSubcontractorSettlerId, setEditSubSubcontractorSettlerId] = useState('');
  const [editSubSubcontractorId, setEditSubSubcontractorId] = useState('');
  const [editSubSubcontractorName, setEditSubSubcontractorName] = useState('');
  // Đầu mục đo kiểm / Checklist kỹ thuật (sửa công việc con)
  const [editSubChecklistTexts, setEditSubChecklistTexts] = useState<string[]>([]);
  // NHIỆM VỤ CHI TIẾT cấu hình trước (sửa công việc con)
  const [editSubMissionConfigs, setEditSubMissionConfigs] = useState<SubTaskMissionTemplate[]>([]);
  
  // Track open menu for subtask cards
  const [openMenuTaskId, setOpenMenuTaskId] = useState<string | null>(null);
  // Vị trí menu "⋮" của công việc con (tọa độ màn hình). Menu vẽ dạng `fixed` theo nút bấm để KHÔNG bị khung cuộn của danh sách
  // cắt mất (trên điện thoại, hàng cuối/hàng gần đáy làm menu "Sửa công việc" bị khuất nên không bấm được). Gần đáy màn hình thì bật lên phía trên.
  const [taskMenuPos, setTaskMenuPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);

  // ===========================================================================
  // CÁC HÀM QUẢN LÝ CÔNG VIỆC CON (Subtask)
  // ===========================================================================

  // templateToMission() → Chuyển NHIỆM VỤ CHI TIẾT cấu hình trước thành
  // SubTaskMission thật (status 'todo', chưa có báo cáo/bằng chứng).
  // `idx` (thứ tự trong danh sách cấu hình) được dùng để làm createdAt tăng dần,
  // sao cho khi hiển thị trong công việc con (sắp xếp mới nhất → cũ nhất) thì
  // nhiệm vụ được cấu hình sau cùng nằm trên cùng — giống logic tạo nhiệm vụ thủ công.
  // Người Phụ trách chính cũng được tính là Nhân sự tham gia thực hiện (memberIds),
  // để không phải gán tên 2 lần khi thêm công tác phí.
  const templateToMission = (t: SubTaskMissionTemplate, idx: number = 0): SubTaskMission => ({
    id: `mission_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: t.name,
    memberIds: t.mainAssigneeId
      ? Array.from(new Set([...(t.memberIds || []), t.mainAssigneeId]))
      : (t.memberIds || []),
    mainAssigneeId: t.mainAssigneeId,
    status: 'todo',
    workReports: '',
    evidence: '',
    createdAt: new Date(Date.now() + idx).toISOString(),
    deadline: t.deadline || undefined,
  });

  const handleStartEditSubTask = (task: Task) => {
    setEditingSubTask(task);
    setEditSubName(task.name);
    setEditSubDeadline(task.deadline ? task.deadline.split('T')[0] : '');
    setEditSubPriority(task.priority || 'medium');
    setEditSubAssignerId(task.assignerId || '');
    setEditSubAssigneeId(task.assigneeId || '');
    setEditSubIsApprovalEnabled(task.isApprovalEnabled === true);
    setEditSubIsCostEnabled(task.isCostEnabled === true);
    setEditSubIsMaterialEnabled(task.isMaterialEnabled === true);
    setEditSubIsDocGenerationEnabled(task.isDocGenerationEnabled === true);
    setEditSubSubcontractorEnabled(!!task.isSubcontractorEnabled);
    setEditSubSubcontractorId(task.subcontractorId || '');
    setEditSubSubcontractorName(task.subcontractorName || '');
    setEditSubDefaultApproverId(task.defaultApproverId || '');
    setEditSubCostApproverId(task.costApproverId || '');
    setEditSubCostSettlerId(task.costSettlerId || '');
    setEditSubMaterialSelfCoordinated(!!task.isMaterialSelfCoordinated);
    setEditSubMaterialCoordinatorId(task.materialCoordinatorId || '');
    setEditSubSubcontractorApproverId(task.subcontractorApproverId || '');
    setEditSubSubcontractorSettlerId(task.subcontractorSettlerId || '');
    setEditSubChecklistTexts(task.checklistTexts || []);
    setEditSubMissionConfigs((task.missions || []).map(m => ({
      id: m.id,
      name: m.name,
      deadline: m.deadline ? m.deadline.split('T')[0] : m.deadline,
      mainAssigneeId: m.mainAssigneeId,
      memberIds: m.memberIds || [],
    })));
    setOpenMenuTaskId(null);
  };

  // handleSaveEditSubTask() → Lưu subtask đã chỉnh sửa (gọi localUpdateTask)
  const handleSaveEditSubTask = () => {
    if (!editingSubTask) return;
    if (!canOn('editTask', selectedProject, editingSubTask)) {
      addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền SỬA công việc con.', type: 'error' });
      return;
    }

    // Validate required fields
    if (!editSubDeadline) {
      addToast({ title: '⛔ Thiếu thông tin', message: 'Vui lòng nhập Thời hạn (Deadline) cho công việc con.', type: 'error' });
      return;
    }
    if (!editSubAssignerId) {
      addToast({ title: '⛔ Thiếu thông tin', message: 'Vui lòng chọn Người giao việc.', type: 'error' });
      return;
    }
    if (!editSubAssigneeId) {
      addToast({ title: '⛔ Thiếu thông tin', message: 'Vui lòng chọn Người thi hành chính.', type: 'error' });
      return;
    }
    // Conditional validation for approval
    if (editSubIsApprovalEnabled && !editSubDefaultApproverId) {
      addToast({ title: '⛔ Thiếu thông tin', message: 'Khi bật Cấu hình Quy trình Phê duyệt, vui lòng chọn Người phê duyệt mặc định.', type: 'error' });
      return;
    }
    const updates: Partial<Task> = {
      name: editSubName,
      deadline: editSubDeadline,
      priority: 'medium', // Default priority since field was removed
      assignerId: editSubAssignerId,
      assigneeId: editSubAssigneeId,
      isApprovalEnabled: editSubIsApprovalEnabled,
      isApprovalRequired: editSubIsApprovalEnabled,
      isCostEnabled: editSubIsCostEnabled,
      isMaterialEnabled: editSubIsMaterialEnabled,
      isDocGenerationEnabled: editSubIsDocGenerationEnabled,
      isSubcontractorEnabled: editSubSubcontractorEnabled,
      subcontractorId: editSubSubcontractorEnabled ? editSubSubcontractorId : undefined,
      subcontractorName: editSubSubcontractorEnabled ? editSubSubcontractorName : undefined,
      defaultApproverId: editSubDefaultApproverId || undefined,
      costApproverId: editSubCostApproverId || undefined,
      costSettlerId: editSubCostSettlerId || undefined,
      isMaterialSelfCoordinated: editSubMaterialSelfCoordinated || undefined,
      materialCoordinatorId: editSubMaterialCoordinatorId || undefined,
      subcontractorApproverId: editSubSubcontractorApproverId || undefined,
      subcontractorSettlerId: editSubSubcontractorSettlerId || undefined,
      checklistTexts: editSubChecklistTexts.length > 0 ? [...editSubChecklistTexts] : undefined,
    };

    // NHIỆM VỤ CHI TIẾT: merge giữ tiến độ nếu có cấu hình, KHÔNG xóa nhiệm vụ thật nếu config rỗng
    if (editSubMissionConfigs.length > 0) {
      const existingMissions = editingSubTask.missions || [];
      const mergedMissions = editSubMissionConfigs.map(cfg => {
        const existing = existingMissions.find(m => m.id === cfg.id || m.name === cfg.name);
        if (existing) {
          const mergedMainAssigneeId = cfg.mainAssigneeId ?? existing.mainAssigneeId;
          const mergedMemberIds = cfg.memberIds ?? existing.memberIds ?? [];
          return {
            ...existing,
            name: cfg.name,
            deadline: cfg.deadline || existing.deadline,
            mainAssigneeId: mergedMainAssigneeId,
            // Phụ trách chính cũng tính là Nhân sự tham gia thực hiện (memberIds)
            memberIds: mergedMainAssigneeId
              ? Array.from(new Set([...mergedMemberIds, mergedMainAssigneeId]))
              : mergedMemberIds,
          };
        }
        return templateToMission(cfg);
      });
      updates.missions = mergedMissions;
    }

    onUpdateTask(editingSubTask.id, updates);

    // 👥 Thêm người giao/người thi hành chính (có thể vừa bị ĐỔI) và Phụ trách
    // chính + Nhân sự tham gia của các Nhiệm vụ (có thể vừa được gán) vào nhóm
    // chat dự án — nếu không, người mới lần đầu được gán qua form "Sửa công
    // việc con" sẽ không thấy nhóm chat dự án dù được nhắc tên trong tin nhắn.
    if (selectedProject) {
      const missionMemberIds = (updates.missions || []).flatMap(m => [m.mainAssigneeId, ...(m.memberIds || [])]);
      const memberIds = Array.from(new Set([
        editSubAssignerId,
        editSubAssigneeId,
        currentUser?.id,
        ...missionMemberIds,
      ].filter(Boolean) as string[]));
      ensureProjectChatGroup({ id: selectedProject.id, name: selectedProject.name, pmId: selectedProject.pmId })
        .then(conv => {
          if (!conv) return;
          memberIds.forEach(mid => addMemberToConversation(conv.id, mid));
        })
        .catch(() => {});
      notifyProjectChat(MT.nk.suaViecCon(editSubName), { type: 'task', id: editingSubTask.id });
    }

    setEditingSubTask(null);
  };

  // handleAddSubTask() → Thêm subtask mới vào dự án (callback onAddTask)
  const handleAddSubTask = async () => {
    if (!selectedProject || !subTaskName.trim()) return;

    // Validate required fields
    if (!subTaskDeadline) {
      addToast({ title: '⛔ Thiếu thông tin', message: 'Vui lòng nhập Thời hạn (Deadline) cho công việc con.', type: 'error' });
      return;
    }
    if (!subTaskAssignerId) {
      addToast({ title: '⛔ Thiếu thông tin', message: 'Vui lòng chọn Người giao việc.', type: 'error' });
      return;
    }
    if (!subTaskAssigneeId) {
      addToast({ title: '⛔ Thiếu thông tin', message: 'Vui lòng chọn Người thi hành chính (Phụ trách chính).', type: 'error' });
      return;
    }
    // Conditional validation for approval
    if (subTaskIsApprovalEnabled && !subTaskDefaultApproverId) {
      addToast({ title: '⛔ Thiếu thông tin', message: 'Khi bật Cấu hình Quy trình Phê duyệt, vui lòng chọn Người phê duyệt mặc định.', type: 'error' });
      return;
    }
    // Create a real Task in global state matching the design
    const codeNum = tasks.length + 1;
    const paddingCode = codeNum < 10 ? `00${codeNum}` : codeNum < 100 ? `0${codeNum}` : `${codeNum}`;
    
    const childTask: Task = {
      id: `task_child_${Date.now()}`,
      code: `CV-${paddingCode}`,
      projectId: selectedProject.id,
      columnId: selectedProject.kanbanColumnId || getProjectColumnId(selectedProject, columns),
      name: subTaskName,
      description: `Kiểm tra, gia công và giám sát hạng mục [${subTaskName}] cho công trình ${selectedProject.name}. Đảm bảo chất lượng nghiệm thu.`,
      // Người Giao Việc = người khởi tạo (currentUser) hoặc người được chọn trong dropdown "Người giao việc" của form "Khai việc con mới".
      // KHÔNG liên kết với Trưởng Dự Án (pmId) của Chi tiết Dự Án.
      assignerId: subTaskAssignerId || currentUser?.id || 'emp_1',
      assigneeId: subTaskAssigneeId,
      department: isCustomSector(sector) ? (sectorName || 'Phòng Dự Án') : sector === 'construction' ? 'Kỹ Thuật Xây Dựng' : sector === 'furniture' ? 'Phòng Dự Án - Nội Thất' : 'Tổ Xưởng Cơ Khí',
      deadline: subTaskDeadline,
      priority: 'medium', // Default priority since field was removed
      status: 'todo',
      completionRate: 0,
      
      // Configuration for automations
      isApprovalEnabled: subTaskIsApprovalEnabled,
      isApprovalRequired: subTaskIsApprovalEnabled,
      isCostEnabled: subTaskIsCostEnabled,
      isMaterialEnabled: subTaskIsMaterialEnabled,
      isDocGenerationEnabled: subTaskIsDocGenerationEnabled,
      isSubcontractorEnabled: subTaskSubcontractorEnabled,
      subcontractorId: subTaskSubcontractorEnabled ? subTaskSubcontractorId : undefined,
      subcontractorName: subTaskSubcontractorEnabled ? subTaskSubcontractorName : undefined,
      defaultApproverId: subTaskDefaultApproverId || undefined,
      costApproverId: subTaskCostApproverId || undefined,
      costSettlerId: subTaskCostSettlerId || undefined,
      isMaterialSelfCoordinated: subTaskMaterialSelfCoordinated || undefined,
      materialCoordinatorId: subTaskMaterialCoordinatorId || undefined,
      subcontractorApproverId: subTaskSubcontractorApproverId || undefined,
      subcontractorSettlerId: subTaskSubcontractorSettlerId || undefined,
      checklistTexts: subTaskChecklistTexts.length > 0 ? [...subTaskChecklistTexts] : undefined,
      missions: subTaskMissionConfigs.length > 0 ? subTaskMissionConfigs.map((t, i) => templateToMission(t, i)) : undefined,

      // 1. DỮ LIỆU ĐỒNG BỘ: QUY TRÌNH DUYỆT NHIỀU CẤP ("VÕ VĂN NAM -> PHẠM ANH TUẤN -> TRƯƠNG HỮU LONG")
      approvals: [
        {
          id: `app_sub_c1_${Date.now()}`,
          levelName: "Cấp 1: Phụ Trách Công Việc cam kết chất lượng thô",
          approverId: subTaskAssigneeId, // Người làm tự nhận lỗi thô
          status: 'pending' as const
        },
        {
          id: `app_sub_c2_${Date.now()}`,
          levelName: "Cấp 2: Quản lý kỹ thuật (PM) kiểm chuẩn dung sai",
          approverId: selectedProject.pmId || 'emp_3', // PM
          status: 'pending' as const
        },
        {
          id: `app_sub_c3_${Date.now()}`,
          levelName: "Cấp 3: Giám Đốc Trương Hữu Long chốt đạt nghiệm thu gốc",
          approverId: 'emp_1', // Long (Director)
          status: 'pending' as const
        }
      ],

      // 2. DỮ LIỆU ĐỒNG BỘ: NHẬT KÝ KHAI TẠO (không còn gửi thông báo vào nhóm chat công việc).

      // 3. ĐỀ XUẤT TÀI CHÍNH: để trống, người dùng tự tạo khi cần
      advanceRequests: [],

      comments: [],
      timeLogs: []
    };

    try {
      await onAddTask(childTask);
      // 📣 Gửi thông báo vào NHÓM CHAT DỰ ÁN (hàm sendGroupChatMessage) - CHỈ SAU KHI SAVE THÀNH CÔNG
      notifyProjectChat(MT.nk.giaoViecCon({ task: childTask.name, project: selectedProject?.name }), { type: 'task', id: childTask.id });

      // 📩 Thông báo GIAO VIỆC CON → HỘI THOẠI CÁ NHÂN người được giao (người thi hành chính).
      // Người nhận việc có thể CHƯA có trong nhóm chat dự án → nhắn riêng 1-1 để họ
      // thấy tin + badge đỏ ngay, không phụ thuộc đã được đồng bộ vào nhóm hay chưa.
      const assigneeEmp = employees.find(e => e.id === subTaskAssigneeId);
      if (currentUser?.id && subTaskAssigneeId && currentUser.id !== subTaskAssigneeId && assigneeEmp) {
        sendApprovalDirectMessage({
          senderId: currentUser.id,
          senderName: currentUser.name,
          senderRole: currentUser.role,
          recipientId: subTaskAssigneeId,
          recipientName: assigneeEmp.name,
          content: MT.giaoViecCon({ task: subTaskName, deadline: subTaskDeadline, project: selectedProject?.name }),
          relatedEntity: { type: 'task', id: childTask.id },
        });
      }
      // 👥 Thêm người giao (assigner), người được giao (assignee) và người đang tạo vào
      // nhóm chat dự án để họ mở được nhóm qua deep-link "💬 Nhóm dự án" trên tin nhắn
      // giao việc (membership = phân quyền của hệ chat).
      if (selectedProject) {
        ensureProjectChatGroup({ id: selectedProject.id, name: selectedProject.name, pmId: selectedProject.pmId })
          .then(conv => {
            if (!conv) return;
            const members = Array.from(new Set([subTaskAssignerId, subTaskAssigneeId, currentUser?.id].filter(Boolean) as string[]));
            members.forEach(mid => addMemberToConversation(conv.id, mid));
          })
          .catch(() => {});
      }
    } catch (err) {
      addToast({ title: '❌ Lưu thất bại', message: 'Không thể tạo công việc con. Vui lòng kiểm tra kết nối và thử lại.', type: 'error' });
      return;
    }

    // Mở ngay lập tức giao diện chi tiết công việc của công việc con vừa được tạo
    setOverlayTaskId(childTask.id);

    // Reset and close
    setSubTaskName('');
    setSubTaskAssignerId(currentUser?.id || '');
    setSubTaskAssigneeId('emp_4');
    setSubTaskIsApprovalEnabled(false);
    setSubTaskIsCostEnabled(false);
    setSubTaskIsMaterialEnabled(false);
    setSubTaskIsDocGenerationEnabled(false);
    setSubTaskSubcontractorEnabled(false);
    setSubTaskSubcontractorId('');
    setSubTaskSubcontractorName('');
    setSubTaskDefaultApproverId('');
    setSubTaskCostApproverId('');
    setSubTaskCostSettlerId('');
    setSubTaskMaterialSelfCoordinated(false);
    setSubTaskMaterialCoordinatorId('');
    setSubTaskSubcontractorApproverId('');
    setSubTaskSubcontractorSettlerId('');
    setSubTaskChecklistTexts([]);
    setSubTaskMissionConfigs([]);
    setShowSubtaskForm(false);
  };

  // Financial statistics from receipts & payments
  // ===========================================================================
  // getProjBudget() → Tính thu (receipts) và chi (payments approved) của dự án
  // ===========================================================================
  const getProjBudget = (pId: string) => {
    const inComes = receipts.filter(r => r.projectId === pId).reduce((sum, r) => sum + r.amount, 0);
    const outComes = payments.filter(p => p.projectId === pId && p.status === 'approved').reduce((sum, p) => sum + p.amount, 0);
    return { inComes, outComes, profit: inComes - outComes };
  };

  // AI assistant simulation based on sector and project name
  // ===========================================================================
  // getAISuggestions() → Trả về gợi ý text mô phỏng AI cho dự án (hard-coded suggestions)
  // ===========================================================================
  const getAISuggestions = (pName: string) => {
    if (isCustomSector(sector)) return [];   // chưa có gợi ý riêng, không mượn gợi ý của lĩnh vực khác
    if (sector === 'construction') {
      return [
        'Khảo sát địa chất thô móng biệt thự và kiểm định độ lún ép cọc ly tâm.',
        'Ký cam kết an toàn lao động giàn giáo cao mét ngoài thực địa.',
        'Lập bảng đề xuất cấp dầm thép Mac bê tông 250 thạch cao đóng trần.'
      ];
    } else if (sector === 'furniture') {
      return [
        'Vào sổ kho cắt ván dán chỉ cạnh Acrylic không đường line tủ bếp trên.',
        'Chốt phụ kiện ray âm giảm chấn Hafele / Blum và pít-tông bật cánh cánh lật.',
        'Khảo sát thực địa khoang chứa tủ lạnh Side-by-side và hệ đèn led cảm biến nhiệt.'
      ];
    } else {
      return [
        'Hiệu chuẩn máy hàn Tic gá đỡ trục rulo băng tải khung thép chịu lực.',
        'Sơn phủ chống gỉ Alkyd 2 lớp cấu thép đầm thép bệ tỳ cẩu tháp.',
        'Lên hồ sơ kiểm định thử tải tải trọng cơ khí của khối giàn chịu rung.'
      ];
    }
  };

  // ===========================================================================
  // RENDER CHÍNH – CẤU TRÚC JSX GỒM 5 PHẦN CHÍNH:
  // 1. Header + Bộ lọc (Search, PM Filter, nút Thêm dự án)
  // 2. Drawer chi tiết dự án (Mở khi chọn project)
  //    2a. Thông tin cơ bản & chỉnh sửa
  //    2b. Quản lý Subtask (Công việc con)
  //    2c. Popover LT/HS/TP (Liên thông / Hồ sơ / Thầu phụ)
  // 3. Bảng Kanban chính (vòng lặp columns → project cards)
  // 4. Modal Workflow Automation (Cài đặt tự động hóa cho cột)
  // 5. Modal xem trước Báo giá PDF (downloadedQuoteModal)
  // ===========================================================================

  // ─── Thanh phân trang tối (dùng chung cho các cột Kanban) ────────────────
  // Luôn nằm gọn trong cột: nút "+" (Thêm dự án) đặt cùng hàng với "Số dòng:"
  // (căn phải); khi cột hẹp (columnWidth < 240px) điều hướng trang xuống hàng riêng.
  const KbPaginationBar = ({ page, totalPages, pageSize, onPage, onPageSize, total, onAdd }: {
    page: number; totalPages: number; pageSize: number;
    onPage: (p: number) => void; onPageSize: (s: number) => void; total: number; onAdd: () => void;
  }) => {
    const compact = columnWidth < 240;
    const pageText = total > 0 ? `${page}/${totalPages}` : '0';
    const navBtn = `flex items-center justify-center shrink-0 rounded border border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-all ${compact ? 'w-6 h-5' : 'p-1'}`;
    const addBtn = `flex items-center justify-center shrink-0 rounded border border-slate-200 bg-white text-slate-500 hover:text-emerald-700 hover:border-emerald-300 hover:bg-emerald-50 cursor-pointer transition-all ${compact ? 'w-6 h-5' : 'p-1'}`;
    const navGroup = (
      <div className={`flex items-center min-w-0 gap-1 ${compact ? 'justify-center' : ''}`}>
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          className={navBtn}
        >
          <ChevronLeft className="w-3 h-3" />
        </button>
        <span className="text-[9px] font-mono font-bold text-slate-500 whitespace-nowrap shrink-0" title={total > 0 ? `Trang ${page}/${totalPages}` : '0 dự án'}>
          {pageText}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
          className={navBtn}
        >
          <ChevronRight className="w-3 h-3" />
        </button>
      </div>
    );
    return (
      <div className={`border-t border-slate-200/80 bg-white/60 shrink-0 w-full min-w-0 pt-1.5 pb-2 ${compact ? 'space-y-1 px-2' : 'px-2.5'}`}>
        {/* Hàng 1: Số dòng (trái) + Nút thêm "+" (phải, cùng hàng với Số dòng) */}
        <div className="flex items-center justify-between gap-1 min-w-0 w-full">
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-[8px] font-bold text-slate-400 uppercase tracking-wide shrink-0">Số dòng: </span>
            <select
              value={pageSize}
              onChange={(e) => onPageSize(Number(e.target.value))}
              title="Số dòng hiển thị trên 1 trang"
              className="bg-white border border-slate-200 rounded px-1 py-0.5 text-[9px] font-bold text-slate-600 outline-none cursor-pointer shrink-0"
            >
              {KANBAN_PAGE_SIZES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!compact && navGroup}
            <button
              type="button"
              onClick={onAdd}
              title="Thêm trực tiếp vào cột"
              className={addBtn}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>
        {/* Hàng 2 (chỉ khi cột hẹp): điều hướng trang căn giữa */}
        {compact && navGroup}
      </div>
    );
  };

  return (
    <div className="space-y-4 text-xs font-sans text-slate-300" id={`board_${sector}`}>
      {/* 1. TOP HEADER & SEARCH SEARCH BOX WITH FILTER */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center bg-slate-900 border border-slate-800 p-4 rounded-xl gap-3">
        <div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto text-[11px]">
          {canCreate && (
          <button
            type="button"
            onClick={() => {
              if (!canCreate) {
                addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền THÊM dự án ở phân hệ này.', type: 'error' });
                return;
              }
              openAddProjectModal();
            }}
            style={canCreate ? { color: '#ffffff' } : undefined} className={`font-extrabold text-[11px] px-2.5 py-1.5 rounded-xl flex items-center gap-1 transition-all shadow-md ${
              canCreate 
                ? 'bg-[#0d47c9] hover:bg-[#0a3aa8] cursor-pointer hover:scale-[1.02]' 
                : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
            }`}
            title="Tạo dự án mới đưa vào sơ đồ Kanban"
          >
            <Plus className="w-3.5 h-3.5" />
            Tạo Dự án
          </button>
          )}

          {canConfigureColumnAutomation && (
          <button
            type="button"
            onClick={() => {
              if (!canConfigureColumnAutomation) {
                addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền CẤU HÌNH tự động hóa cột ở phân hệ này.', type: 'error' });
                return;
              }
              setActiveWorkflowColId(columns[0]?.id || 'col_design');
              setShowAutoWorkflowModal(true);
            }}
            style={canConfigureColumnAutomation ? { color: '#ffffff' } : undefined} className={`font-extrabold text-[11px] px-2.5 py-1.5 rounded-xl flex items-center gap-1 transition-all shadow-md ${
              canConfigureColumnAutomation
                ? 'bg-[#0d47c9] hover:bg-[#0a3aa8] cursor-pointer hover:scale-[1.02] shadow-md'
                : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
            }`}
            title="Thiết lập các quy tắc tự trị thông minh cho từng phân đoạn"
          >
            <Zap className="w-3.5 h-3.5 text-yellow-300 animate-pulse" />
            Tự động hóa
          </button>
          )}

          {canCreateColumn && (
          <button
            type="button"
            onClick={() => {
              if (!canCreateColumn) {
                addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền THÊM cột/phân đoạn ở phân hệ này.', type: 'error' });
                return;
              }
              addNewColumn();
            }}
            style={canCreateColumn ? { color: '#ffffff' } : undefined} className={`font-extrabold text-[11px] px-2.5 py-1.5 rounded-xl flex items-center gap-1 transition-colors ${
              canCreateColumn
                ? 'bg-[#0d47c9] hover:bg-[#0a3aa8] cursor-pointer'
                : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Thêm Cột
          </button>
          )}

          {canEditColumn && (
          <button
            type="button"
            onClick={() => {
              if (!canEditColumn) {
                addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền SỬA cột ở phân hệ này.', type: 'error' });
                return;
              }
              setConfirmDialog({
                title: 'Khôi phục Mặc định',
                message: 'Bạn có chắc chắn muốn khôi phục hoàn toàn cấu hình cột mặc định? Hành động này sẽ dọn sạch các cột tự tạo thêm và khôi phục cài đặt gốc.',
                onConfirm: () => {
                  saveColumns(getDefaultColumns());
                },
                confirmText: 'Khôi phục'
              });
            }}
            className={`font-extrabold text-[11px] px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-colors ${
              canEditColumn
                ? 'bg-slate-800 hover:bg-slate-705 border border-slate-700 text-slate-350 hover:text-white cursor-pointer'
                : 'bg-slate-900 text-slate-650 border border-slate-850 cursor-not-allowed'
            }`}
            title="Khôi phục dải cột Kanban về thiết lập mặc định"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Khôi phục Mặc định
          </button>
          )}

          {/* Các nút Tạo Dự án / Tự động hóa / Thêm Cột / Khôi phục Mặc định chỉ hiện khi có quyền tương ứng (trước đây hiện mờ, bấm mới báo "Không có quyền") */}
          {/* Chuyển kiểu xem: Kanban / Lịch tiến độ */}
          <div className="flex gap-1 rounded-xl border border-[#bcd0ff] bg-[#e8efff] p-0.5" role="group" aria-label="Kiểu xem">
            {([['kanban', 'Bảng Kanban'], ['timeline', 'Lịch tiến độ']] as const).map(([key, name]) => (
              <button key={key} type="button" onClick={() => setBoardView(key)} aria-pressed={boardView === key}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold cursor-pointer ${boardView === key ? 'bg-white text-[#0d47c9] shadow-sm' : 'text-[#0a3aa8]'}`}>
                {name}
              </button>
            ))}
          </div>

          {/* Zoom Controls */}
          {boardView === 'kanban' && (
          <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1 select-none text-[11px]">
            <span className="text-slate-400 font-bold text-[10px] uppercase mr-1">Thu phóng:</span>
            <button
              type="button"
              onClick={() => {
                const newVal = Math.max(180, columnWidth - 20);
                setColumnWidth(newVal);
                dbService.kanbanColumns.saveWidth(sector, newVal).catch(() => {});
              }}
              className="text-slate-400 hover:text-white px-1 py-0.5 rounded hover:bg-slate-800 transition-colors cursor-pointer flex items-center justify-center"
              title="Thu nhỏ cột"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min="180"
              max="400"
              value={columnWidth}
              onChange={(e) => {
                const newVal = parseInt(e.target.value, 10);
                setColumnWidth(newVal);
                dbService.kanbanColumns.saveWidth(sector, newVal).catch(() => {});
              }}
              className="w-16 accent-emerald-500 h-1 cursor-pointer"
              title="Kéo để chỉnh kích thước cột"
            />
            <button
              type="button"
              onClick={() => {
                const newVal = Math.min(400, columnWidth + 20);
                setColumnWidth(newVal);
                dbService.kanbanColumns.saveWidth(sector, newVal).catch(() => {});
              }}
              className="text-slate-400 hover:text-white px-1 py-0.5 rounded hover:bg-slate-800 transition-colors cursor-pointer flex items-center justify-center"
              title="Phóng to cột"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <span className="text-[10px] text-emerald-400 font-mono font-bold w-9 text-right">{columnWidth}px</span>
          </div>
          )}
        </div>
      </div>

      {/* PROJECT CREATION MODAL */}
      {showAddProjectModal && (
        <div className="lolo-ui fixed inset-0 backdrop-blur-[2px] flex items-center justify-center z-50 p-4" style={{ background: 'rgba(15,23,42,.5)' }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newProjName.trim()) return;
              // Nút mở modal đã kiểm tra canCreate, nhưng modal 1 khi đã mở thì submit
              // không kiểm tra lại — kiểm tra lại ở đây để không có đường vòng qua quyền.
              if (!canCreate) {
                addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền THÊM dự án ở phân hệ này.', type: 'error' });
                return;
              }

              // 1. Prepare initial project object helper for name initials
              const code = `DA_${getAbbrev(newProjName) || 'DA'}_${projects.length + 1}`;
              
              let calculatedEndStr = '';
              if (newProjStart && newProjDuration) {
                const dt = new Date(newProjStart);
                dt.setDate(dt.getDate() + Number(newProjDuration));
                calculatedEndStr = dt.toISOString().split('T')[0];
              } else if (newProjDuration) {
                calculatedEndStr = `${newProjDuration} ngày`;
              }

              const customProject: Project = {
                id: generateProjectId(newProjType),
                code,
                name: newProjName.trim(),
                customerId: newProjCustomer,
                address: newProjAddress.trim(),
                type: newProjType,
                contractValue: Number(newProjValue) || 0,
                startDate: newProjStart || '',
                endDate: calculatedEndStr,
                pmId: newProjPm,
                status: 'new',
                progress: 10,
                image: newProjType === 'furniture'
                  ? 'https://images.unsplash.com/photo-1540518614846-7eded433c457?auto=format&fit=crop&w=400&q=80'
                  : newProjType === 'mechanical'
                  ? 'https://images.unsplash.com/photo-1504307651254-35680f356dfd?auto=format&fit=crop&w=400&q=80'
                  : 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=400&q=80',
                notes: newProjNotes.trim()
              };
              (customProject as any).kanbanColumnId = newProjColumnId;

              // 2. Run target column automation rules when initializing
              const targetCol = columns.find(c => c.id === newProjColumnId);
              let ruleLogs: string[] = [];
              // Tạo thẳng vào cột hoàn thành thì ngày hoàn thành là lúc tạo
              if (targetCol?.automation?.setCompletedDate) customProject.completedAt = new Date().toISOString();
              if (targetCol && targetCol.automation) {
                const rule = targetCol.automation;

                // rule 1: Assign operator
                if (rule.assignId) {
                  customProject.pmId = rule.assignId;
                  const empName = employees.find(e => e.id === rule.assignId)?.name || 'Trưởng Dự Án mới';
                  ruleLogs.push(`Giao cho PM phụ trách mới: ${empName}`);
                }

                // rule 2.2: Quy trình "Kiểu văn bản" — LUÔN kích hoạt (mặc định In đậm, không đổi màu chữ)
                customProject.styleItalic = rule.textStyleStyleItalic;
                customProject.styleBold = rule.textStyleStyleBold !== undefined ? rule.textStyleStyleBold : true;
                customProject.styleStrike = rule.textStyleStyleStrike;
                customProject.styleColor = rule.textStyleStyleColor || '';
                ruleLogs.push(`Tự động định dạng kiểu chữ & màu sắc cho công trình`);

                // rule 3: Approval request
                if (rule.approvalRole && rule.approvalRole !== 'none') {
                  const roleLabel = rule.approvalRole === 'director' ? 'Giám Đốc (Trương Hữu Long)' : rule.approvalRole === 'accountant' ? 'Kế Toán trưởng (Lê Thị Mai)' : 'PM chuyên trách';
                  ruleLogs.push(`Yêu cầu trình duyệt cấp: ${roleLabel}`);
                }

                // rule 6: Spawn subtasks
                const tasksToAdd: string[] = [];
                if (rule.subtaskTitles && rule.subtaskTitles.length > 0) {
                  rule.subtaskTitles.forEach(title => {
                    if (title && title.trim()) {
                      tasksToAdd.push(title.trim());
                    }
                  });
                } else if (rule.subtaskTitle && rule.subtaskTitle.trim()) {
                  tasksToAdd.push(rule.subtaskTitle.trim());
                }

                if (tasksToAdd.length > 0) {
                  tasksToAdd.forEach((title, idx) => {
                    const newTaskId = `task_auto_${Date.now()}_${idx}`;
                    const dayOffset = rule.dueDateDaysOffset || 7;
                    const subtaskAuto = (rule.subtaskAutomations && rule.subtaskAutomations[idx]) ? rule.subtaskAutomations[idx] : {};
                    
                    const assigneeId = subtaskAuto.assignId || rule.assignId || customProject.pmId || 'emp_3';

                    // Send approval request
                    let approvals = undefined;
                    if (subtaskAuto.isApprovalEnabled === true) {
                      const defaultApproverEmp = subtaskAuto.defaultApproverId ? employees.find(e => e.id === subtaskAuto.defaultApproverId) : null;
                      const approverId = defaultApproverEmp ? defaultApproverEmp.id : (subtaskAuto.approvalRole === 'director' ? 'emp_1' : subtaskAuto.approvalRole === 'accountant' ? 'emp_2' : (customProject.pmId || 'emp_3'));
                      const approverName = defaultApproverEmp ? defaultApproverEmp.name : (subtaskAuto.approvalRole === 'director' ? 'Giám Đốc (Trương Hữu Long)' : subtaskAuto.approvalRole === 'accountant' ? 'Kế Toán trưởng (Lê Thị Mai)' : 'PM chuyên trách');
                      
                      approvals = [{
                        id: `app_sub_auto_${Date.now()}_${idx}`,
                        levelName: `Quy trình duyệt: ${approverName}`,
                        approverId: approverId,
                        status: 'pending' as const
                      }];
                    }

                    const autoTask: Task = {
                      id: newTaskId,
                      code: `CV-AUTO-${Math.floor(Math.random() * 900) + 100}`,
                      projectId: customProject.id,
                      columnId: targetCol.id,
                      name: title,
                      description: `Công việc con được tạo tự động bởi quy trình khi khởi tạo vào phân đoạn ${targetCol.name}. ${subtaskAuto.docTitle ? 'Yêu cầu lập hồ sơ thiết kế kèm theo.' : ''}`,
                      assignerId: customProject.pmId || 'emp_3',
                      assigneeId: assigneeId,
                      department: 'Thi công',
                      deadline: new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
                      priority: 'medium',
                      status: 'todo',
                      completionRate: 0,
                      //notes: 'Nhiệm vụ tự trị Hoàng Long vách mộc',
                      styleItalic: subtaskAuto.textStyleStyleItalic,
                      styleBold: subtaskAuto.textStyleStyleBold,
                      styleStrike: subtaskAuto.textStyleStyleStrike,
                      styleColor: subtaskAuto.textStyleStyleColor,
                      checklistTexts: subtaskAuto.checklistTexts || [],
                      missions: subtaskAuto.subTaskMissions ? subtaskAuto.subTaskMissions.map((t: SubTaskMissionTemplate, i: number) => templateToMission(t, i)) : undefined,
                      approvals: approvals,
                      isApprovalEnabled: subtaskAuto.isApprovalEnabled === true,
                      isApprovalRequired: subtaskAuto.isApprovalRequired === true,
                      isDocGenerationEnabled: subtaskAuto.isDocGenerationEnabled === true,
                      isCostEnabled: subtaskAuto.isCostEnabled === true,
                      isMaterialEnabled: subtaskAuto.isMaterialEnabled === true,
                      isSubcontractorEnabled: subtaskAuto.isSubcontractorEnabled === true
                    };
                    onAddTask(autoTask);
                    // 📩 Thông báo công việc được giao tự động (quy trình Kanban) → tin cá nhân người được giao
                    notifyAutoAssignedTask(autoTask, customProject);

                    // Thiết kế Hồ sơ
                    if (subtaskAuto.docTemplateId && subtaskAuto.docTemplateId !== 'none') {
                      const docTitle = subtaskAuto.docTitle || `Hồ sơ ${subtaskAuto.docTemplateId === 'quotation' ? 'Báo giá thầu' : subtaskAuto.docTemplateId === 'contract' ? 'Hợp đồng kinh tế' : subtaskAuto.docTemplateId === 'acceptance' ? 'Biên bản nghiệm thu' : 'Biên bản thanh lý'}`;
                      const subtaskDoc: ProjectDoc = {
                        id: `doc_sub_auto_${Date.now()}_${idx}`,
                        type: subtaskAuto.docTemplateId as any,
                        name: docTitle,
                        code: `HS-AUTO-${Math.floor(Math.random() * 900) + 100}`,
                        createdAt: new Date().toISOString().split('T')[0],
                        status: 'draft',
                        templateName: 'Hồ sơ thiết lập tự động từ công việc con',
                        customFields: [
                          { label: 'Công việc liên kết', value: title }
                        ]
                      };
                      if (!customProject.documents) {
                        customProject.documents = [];
                      }
                      customProject.documents.push(subtaskDoc);
                    }
                  });
                  ruleLogs.push(`Tự động bổ nhiệm ${tasksToAdd.length} công việc con:\n` + tasksToAdd.map(t => `- "${t}"`).join('\n'));
                }

                // rule 8: Add checklist text
                if (rule.checklistTexts && rule.checklistTexts.length > 0) {
                  const chkItems = rule.checklistTexts.filter(chk => chk && chk.trim());
                  if (chkItems.length > 0) {
                    ruleLogs.push(`Thêm các mục checklist yêu cầu:\n` + chkItems.map(chk => `- ${chk}`).join('\n'));
                  }
                } else if (rule.checklistText) {
                  ruleLogs.push(`Thêm mục checklist yêu cầu: ${rule.checklistText}`);
                }

              }

              const ruleLogged = ruleLogs.join('. ') || '';
              const autoComment: ProjectDoc = {
                id: `log_${Date.now()}`,
                type: 'acceptance',
                name: `Khởi tạo dự án trực tiếp vào cột : ${targetCol ? targetCol.name : 'Khác'}`,
                code: `XN-${Math.floor(Math.random() * 900) + 100}`,
                createdAt: new Date().toISOString().split('T')[0],
                status: 'approved',
                templateName: 'Hệ thống tự động hóa',
                customFields: [
                  { label: 'Hành động', value: `Khởi tạo tại cột [${targetCol ? targetCol.name : 'Khác'}]` },
                  { label: 'Tự động kích hoạt', value: ruleLogged || 'Không có quy tắc áp dụng' }
                ]
              };
              customProject.documents = [autoComment];

              onAddProject(customProject);
              setSearchTerm('');
              setSelectedPmId('all');
              setColumnAssignableId('');
              setShowAddProjectModal(false);
            }} 
            className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full max-h-full flex flex-col text-[13px] shadow-2xl animate-in fade-in zoom-in-95 duration-200 text-slate-700"
          >
            <div className="shrink-0 flex justify-between items-center px-5 py-3.5 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-[#e8efff] rounded-xl border border-[#bcd0ff]">
                  <Plus className="w-4 h-4 text-[#0d47c9]" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-[15px]">Tạo dự án mới</h3>
                  <p className="text-[12px] text-slate-500">Nhập thông tin dự án trước khi đưa vào bảng Kanban</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setColumnAssignableId('');
                  setShowAddProjectModal(false);
                }}
                aria-label="Đóng"
                className="text-slate-500 hover:text-slate-800 cursor-pointer p-1.5 rounded-full hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
              {/* Tên dự án/công trình */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Tên dự án/công trình <span className="text-rose-500 font-extrabold">*</span></label>
                <input
                  type="text"
                  required
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="ví dụ: Biệt Thự Sân Vườn - Phan Văn Nam"
                  className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 transition-colors"
                />
              </div>

              {/* Mã dự án tự sinh */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Mã dự án (Khóa nhập liệu)</label>
                <input
                  type="text"
                  disabled
                  value={newProjName ? `DA_${getAbbrev(newProjName) || 'DA'}_${projects.length + 1}` : 'DA_[Initials]_[Index]'}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-600 font-mono select-none cursor-not-allowed opacity-80"
                />
              </div>

              {/* Chủ đầu tư và Loại khách hàng */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-slate-700 font-bold">Chủ đầu tư <span className="text-rose-500 font-extrabold">*</span></label>
                    <button
                      type="button"
                      onClick={() => setShowQuickCustModal(true)}
                      className="text-[#0d47c9] hover:text-[#0a3aa8] font-bold text-[12px] flex items-center gap-0.5 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <span>➕ Thêm nhanh</span>
                    </button>
                  </div>
                  <select
                    required
                    value={newProjCustomer}
                    onChange={(e) => setNewProjCustomer(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2 text-slate-900 outline-none cursor-pointer focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 transition-colors text-[13px]"
                  >
                    <option value="">-- Chọn khách hàng --</option>
                    {customers.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Loại khách hàng (Chỉ đọc)</label>
                  <input
                    type="text"
                    disabled
                    value={
                      (() => {
                        const sel = customers.find(c => c.id === newProjCustomer);
                        if (!sel) return 'Chưa phân loại';
                        return sel.type === 'organization' ? '🏢 Tổ chức' : '👤 Cá nhân';
                      })()
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-600 outline-none select-none cursor-not-allowed opacity-80"
                  />
                </div>
              </div>

              {/* Lĩnh vực và PM phụ trách */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Lĩnh vực (Loại dự án) <span className="text-rose-500 font-extrabold">*</span></label>
                  <select
                    required
                    value={newProjType}
                    onChange={(e) => setNewProjType(e.target.value as any)}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2 text-slate-900 outline-none cursor-pointer focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 transition-colors text-[13px]"
                  >
                    {/* Bảng của lĩnh vực tự tạo chỉ tạo dự án cho chính nó */}
                    {isCustomSector(sector) ? (
                      <option value={sector}>{sectorName || 'Lĩnh vực mới'}</option>
                    ) : (<>
                    <option value="">-- Chọn lĩnh vực --</option>
                    <option value="construction">Xây dựng (Construction)</option>
                    <option value="furniture">Nội thất (Furniture)</option>
                    <option value="mechanical">Cơ khí (Mechanical)</option>
                    <option value="general">Tổng hợp (General)</option>
                    </>)}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1 col-span-1">
                    Trưởng dự án <span className="text-rose-500 font-extrabold">*</span>
                    {columnAssignableId && <span className="text-[#0d47c9] text-[13px] font-semibold ml-1">(Cột Kanban chỉ định)</span>}
                  </label>
                  {(() => {
                    console.log('[ProjectKanban] Render PM field:', { columnAssignableId, newProjPm, pmName: employees.find(e => e.id === newProjPm)?.name });
                    if (columnAssignableId) {
                      return (
                        <div className="w-full bg-[#e8efff] border border-[#bcd0ff] rounded-xl p-2.5 text-[#0d47c9] outline-none text-[13px] font-semibold flex items-center gap-2">
                          <div className="w-4 h-4 rounded-full bg-white border border-[#bcd0ff] flex items-center justify-center flex-shrink-0">
                            <span className="text-[8px]">✓</span>
                          </div>
                          <span>{employees.find(e => e.id === newProjPm)?.name || 'Không xác định'}</span>
                        </div>
                      );
                    }
                    return (
                      <select
                        required
                        value={newProjPm}
                        onChange={(e) => setNewProjPm(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-xl p-2 text-slate-900 outline-none cursor-pointer focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 transition-colors text-[13px]"
                      >
                        <option value="">-- Chọn Trưởng dự án --</option>
                        {employees.filter(emp => emp.role === 'pm' || emp.role === 'director').map(emp => (
                          <option key={emp.id} value={emp.id}>{emp.name}</option>
                        ))}
                      </select>
                    );
                  })()}
                </div>
              </div>

              {/* Địa điểm thi công */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Địa điểm thi công <span className="text-rose-500 font-extrabold">*</span></label>
                <input
                  type="text"
                  required
                  value={newProjAddress}
                  onChange={(e) => setNewProjAddress(e.target.value)}
                  placeholder="ví dụ: 120 Hùng Vương, Đà Lạt, Lâm Đồng"
                  className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 transition-colors"
                />
              </div>

              {/* Ngày bắt đầu và Thời hạn HĐ */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Ngày bắt đầu</label>
                  <input
                    type="date"
                    value={newProjStart}
                    onChange={(e) => setNewProjStart(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2 text-slate-900 outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 transition-colors font-mono text-[13px]"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Thời hạn HĐ (tính theo ngày)</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="ví dụ: 90"
                    value={newProjDuration}
                    onChange={(e) => setNewProjDuration(e.target.value ? Number(e.target.value) : '')}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2 text-slate-900 outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 transition-colors font-mono"
                  />
                </div>
              </div>

              {/* Phân đoạn khởi tạo (Cột Kanban) */}
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Phân đoạn khởi tạo (Cột Kanban)</label>
                  <select
                    value={newProjColumnId}
                    onChange={(e) => setNewProjColumnId(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2 text-slate-900 outline-none cursor-pointer focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 transition-colors font-bold text-[13px]"
                  >
                    {columns.map(col => (
                      <option key={col.id} value={col.id}>{col.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Ghi chú đặc thù */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">Ghi chú đặc thù (Nhật trình / Yêu cầu kỹ nghệ)</label>
                <textarea
                  value={newProjNotes}
                  onChange={(e) => setNewProjNotes(e.target.value)}
                  rows={2}
                  placeholder="mô tả các yêu cầu cốt thô, nội mộc hay các ràng buộc tiến độ liên thông..."
                  className="w-full bg-white border border-slate-300 rounded-xl p-2 text-slate-900 outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 transition-colors"
                />
              </div>
            </div>

            <div className="shrink-0 flex justify-end gap-2.5 px-5 py-3.5 border-t border-slate-200 bg-slate-50 rounded-b-2xl">
              <button
                type="button"
                onClick={() => {
                  setColumnAssignableId('');
                  setShowAddProjectModal(false);
                }}
                className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-[13px] px-4 py-2 rounded-xl cursor-pointer transition-colors"
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                style={{ color: '#ffffff' }} className="bg-[#0d47c9] hover:bg-[#0a3aa8] font-extrabold text-[13px] px-4 py-2 rounded-xl cursor-pointer transition-colors flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                Tạo dự án
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QUICK ADD CUSTOMER MODAL OVERLAY */}
      {showQuickCustModal && (
        <div className="lolo-ui fixed inset-0 backdrop-blur-[2px] flex items-center justify-center z-[60] p-4 font-sans text-slate-700" style={{ background: 'rgba(15,23,42,.5)' }}>
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full max-h-full overflow-y-auto p-5 space-y-4 shadow-2xl text-[13px] text-slate-700 text-left animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-[#0d47c9]" />
                <h3 className="font-extrabold text-slate-900 text-[15px]">Thêm nhanh Khách hàng mới</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickCustModal(false)}
                className="text-slate-500 hover:text-slate-800 cursor-pointer p-1.5 rounded-full hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleQuickAddCustomerSubmit} className="space-y-3.5">
              <div>
                <label className="block text-slate-600 font-semibold mb-1">Mã khách hàng tự sinh</label>
                <input
                  type="text"
                  disabled
                  value={quickCustName ? `KH_${getAbbrev(quickCustName)}_...` : 'KH_[Tên viết tắt]_[Mã duy nhất]'}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-slate-600 font-mono font-bold cursor-not-allowed outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-700 text-[12px] font-bold mb-1.5">Tên khách hàng <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  required
                  placeholder="Nhập tên khách hàng..."
                  value={quickCustName}
                  onChange={(e) => setQuickCustName(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 text-[12px] font-bold mb-1.5">Loại khách hàng</label>
                  <select
                    value={quickCustType}
                    onChange={(e) => setQuickCustType(e.target.value as any)}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 outline-none cursor-pointer focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 font-bold"
                  >
                    <option value="individual">👤 Cá nhân</option>
                    <option value="organization">🏢 Tổ chức</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-700 text-[12px] font-bold mb-1.5">Số điện thoại (* kiểu số)</label>
                  <input
                    type="text"
                    required
                    pattern="[0-9]*"
                    inputMode="numeric"
                    placeholder="ví dụ: 0912345678"
                    value={quickCustPhone}
                    onChange={(e) => setQuickCustPhone(e.target.value.replace(/[^0-9]/g, ''))}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 outline-none font-mono focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15"
                  />
                </div>
              </div>

              {quickCustType === 'organization' && (
                <div>
                  <label className="block text-slate-700 text-[12px] font-bold mb-1.5">Người đại diện <span className="text-red-400">*</span></label>
                  <input
                    type="text"
                    required={quickCustType === 'organization'}
                    placeholder="Nhập họ tên người đại diện pháp nhân..."
                    value={quickCustRep}
                    onChange={(e) => setQuickCustRep(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15"
                  />
                </div>
              )}

              <div>
                <label className="block text-slate-700 text-[12px] font-bold mb-1.5">Địa chỉ</label>
                <input
                  type="text"
                  placeholder="Địa chỉ liên hệ nhà thô..."
                  value={quickCustAddress}
                  onChange={(e) => setQuickCustAddress(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15"
                />
              </div>

              <div>
                <label className="block text-slate-700 text-[12px] font-bold mb-1.5">MST / CMND (* kiểu số)</label>
                <input
                  type="text"
                  pattern="[0-9]*"
                  inputMode="numeric"
                  placeholder="Mã số thuế hoặc Mã CMND..."
                  value={quickCustTax}
                  onChange={(e) => setQuickCustTax(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 outline-none font-mono focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15"
                />
              </div>

              <div>
                <label className="block text-slate-700 text-[12px] font-bold mb-1.5">Ghi chú lưu ý</label>
                <textarea
                  rows={2}
                  placeholder="Nhật trình hoặc vật tư gỗ ván mong muốn..."
                  value={quickCustNotes}
                  onChange={(e) => setQuickCustNotes(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 outline-none"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowQuickCustModal(false)}
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold px-4 py-2 rounded-xl cursor-pointer transition-colors"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  style={{ color: '#ffffff' }} className="bg-[#0d47c9] hover:bg-[#0a3aa8] font-extrabold px-4 py-2 rounded-xl cursor-pointer transition-colors"
                >
                  Thêm & Chọn
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDITING COLUMN SETTINGS MODAL */}
      {editingColumnId && (
        <ColumnSettingsModal
          column={columns.find(c => c.id === editingColumnId)!}
          onSave={(edits) => {
            saveColumnSettings(edits);
          }}
          onDelete={(id) => deleteColumn(id)}
          onClose={() => setEditingColumnId(null)}
        />
      )}
          {/* ===========================================================================
          SECTION 1: MAIN KANBAN BOARD VIEWPORT
          Vòng lặp columns.map(col) → render từng cột với:
          - colProjects: dự án thuộc cột (lọc qua getProjectColumnId)
          - styles: màu viền/tiêu đề từ getColumnStyleDetails
          - hasActiveAutomation: cờ có rule automation nào được bật
          - Mỗi project card: kéo thả (onDrop/onDragOver), badge LT/HS/TP, nút mở drawer
          =========================================================================== */}
          {/* 3. MAIN KANBAN BOARD VIEWPORT */}
      {boardView === 'timeline' ? (
        <ProjectTimeline
          projects={sectorProjects}
          tasks={tasks}
          columns={columns}
          employeesById={employeesById}
          visibleTasksOf={(project) => {
            // Cùng quy tắc quyền xem công việc như trong ngăn chi tiết dự án
            const matrix = loadTaskPermissionMatrix();
            return (tasksByProjectId.get(project.id) || []).filter(t => canViewTask(currentUser, t, project, matrix));
          }}
          onOpen={setSelectedProjectId}
          currentUserId={currentUser?.id}
        />
      ) : (
      <div className="overflow-x-auto pb-4" id="kanban_board_viewport">
        <div className="flex gap-4 min-w-[1280px] h-auto items-stretch" id="kanban_columns_row">
          {columns.map((col) => {
            // Find projects mapped to this column
            // Thẻ trong cột SẮP THEO SỐ NGÀY CÒN LẠI TĂNG DẦN: dự án trễ hạn lên đầu, rồi sắp hết hạn;
            // dự án đã hoàn thành / chưa có hạn xuống cuối (sort ổn định nên giữ thứ tự cũ giữa các thẻ bằng nhau).
            const colProjects = sectorProjects
              .filter(p => getProjectColumnId(p, columns) === col.id)
              .map(p => ({ p, left: col.automation?.noDeadline ? null : getProjectDaysLeft(p) })) // cột đặt "không tính thời hạn" → không xếp theo hạn
              .sort((a, b) => compareByDaysLeft(a.left, b.left))
              .map(x => x.p);
            const kbSize = getKbColPageSize(col.id);
            const kbTotal = kbColTotalPages(col.id, colProjects.length);
            const kbPageClamped = Math.min(getKbColPage(col.id), kbTotal);
            const pagedColProjects = colProjects.slice((kbPageClamped - 1) * kbSize, kbPageClamped * kbSize);
            const styles = getColumnStyleDetails(col.color);

            // Check if column has any active automation rule
            const hasActiveAutomation = [
              col.automation?.assignId,
              col.automation?.statusSet,
              col.automation?.statusUpdate,
              col.automation?.noDeadline,
              col.automation?.setCompletedDate,
              (col.automation?.textStyleStyleItalic || col.automation?.textStyleStyleBold || col.automation?.textStyleStyleStrike || col.automation?.textStyleStyleColor),
              col.automation?.approvalRole && col.automation.approvalRole !== 'none',
              col.automation?.subtaskTitle || (col.automation?.subtaskTitles && col.automation.subtaskTitles.some(t => !!t))
            ].some(Boolean);

            return (
              <div
                key={col.id}
                onDrop={(e) => handleDrop(e, col.id)}
                onDragOver={handleDragOver}
                className={`kanban-column flex-1 bg-white/50 border ${styles.borderCol} rounded-2xl sm:rounded-3xl overflow-hidden shadow-lg sm:shadow-2xl flex flex-col justify-between min-h-[75vh] h-auto shrink-0 relative transition-all duration-300 hover:shadow-xl hover:shadow-slate-100`}
                style={{ minWidth: `${columnWidth}px`, maxWidth: `${columnWidth}px` }}
              >
                {/* Column Header */}
                <div className={`p-3 sm:p-4 border-b border-slate-200/80 flex items-center justify-between shrink-0 ${styles.bg}`}>
                  <div className="flex items-center gap-2 overflow-hidden">
                    {hasActiveAutomation && (
                      <span title="Đã kích hoạt quy trình tự động">
                        <Zap className="w-3.5 h-3.5 text-emerald-500 hover:text-emerald-400 animate-pulse shrink-0 select-none" />
                      </span>
                    )}
                    <h4 className={`font-extrabold text-[11.5px] sm:text-[12.5px] ${styles.text} tracking-wider truncate uppercase`}>
                      {col.name}
                    </h4>
                    <span className={`text-[11px] font-mono font-black px-2.5 py-0.5 rounded-full ${styles.text} bg-white/80 border border-slate-200/80 shrink-0`}>
                      {colProjects.length}
                    </span>
                  </div>

                  {/* Column actions: gom 3 thao tác vào nút menu "..." */}
                  <div className="relative shrink-0">
                    <button
                      onClick={(e) => toggleColMenu(col.id, e.currentTarget)}
                      className={`p-1 rounded transition-colors ${openColMenuId === col.id ? 'bg-slate-200 text-slate-900' : 'hover:bg-slate-200 text-slate-500 hover:text-slate-900 cursor-pointer'}`}
                      title="Thao tác cột phân đoạn"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                    {openColMenuId === col.id && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setOpenColMenuId(null)} />
                        {/* Menu đặt theo toạ độ đã tính (colMenuPos): tự đổi chiều ngang/dọc khi sát mép màn hình; nền trắng, bóng đổ, bo góc 12px */}
                        <div style={{ top: colMenuPos.top, left: colMenuPos.left }} className="fixed z-40 w-52 rounded-xl bg-white shadow-xl ring-1 ring-black/5 border border-slate-200 py-1.5 text-left">
                          <button
                            onClick={() => {
                              setOpenColMenuId(null);
                              if (!canEditColumn) {
                                addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền SỬA cấu hình cột ở phân hệ này.', type: 'error' });
                                return;
                              }
                              openEditColumn(col);
                            }}
                            className={`flex items-center gap-2.5 w-full px-3.5 py-2.5 text-[13px] transition-colors ${canEditColumn ? 'text-slate-700 hover:bg-[#e8efff] hover:text-[#0d47c9] cursor-pointer' : 'text-slate-300 cursor-not-allowed'}`}
                          >
                            <Edit2 className="w-3.5 h-3.5 text-[#0d47c9]" />
                            <span className="font-semibold">Đổi tên & cấu hình</span>
                          </button>
                          <button
                            onClick={() => {
                              setOpenColMenuId(null);
                              if (!canConfigureColumnAutomation) {
                                addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền CẤU HÌNH quy trình tự động ở phân hệ này.', type: 'error' });
                                return;
                              }
                              setActiveWorkflowColId(col.id);
                              setShowAutoWorkflowModal(true);
                            }}
                            className={`flex items-center gap-2.5 w-full px-3.5 py-2.5 text-[13px] transition-colors ${canConfigureColumnAutomation ? 'text-slate-700 hover:bg-[#e8efff] hover:text-[#0d47c9] cursor-pointer' : 'text-slate-300 cursor-not-allowed'}`}
                          >
                            <Settings className="w-3.5 h-3.5 text-[#0d47c9]" />
                            <span className="font-semibold">Cấu hình tự động</span>
                          </button>
                          {canConfigureColumnAutomation && (
                          <button
                            onClick={() => { setOpenColMenuId(null); syncColumnCards(col); }}
                            className="flex items-center gap-2.5 w-full px-3.5 py-2.5 text-[13px] text-slate-700 hover:bg-[#e8efff] hover:text-[#0d47c9] cursor-pointer transition-colors"
                          >
                            <RefreshCw className="w-3.5 h-3.5 text-[#0d47c9]" />
                            <span className="font-semibold">Đồng bộ theo cấu hình</span>
                          </button>
                          )}
                          <div className="my-1 border-t border-slate-200" />
                          <button
                            onClick={() => {
                              setOpenColMenuId(null);
                              if (!canDeleteColumn) {
                                addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền XÓA cột phân đoạn ở phân hệ này.', type: 'error' });
                                return;
                              }
                              deleteColumn(col.id);
                            }}
                            className={`flex items-center gap-2.5 w-full px-3.5 py-2.5 text-[13px] transition-colors ${canDeleteColumn ? 'text-red-600 hover:bg-red-50 cursor-pointer' : 'text-slate-300 cursor-not-allowed'}`}
                          >
                            <X className="w-3.5 h-3.5 text-red-500" />
                            <span className="font-semibold">Xóa cột phân đoạn</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Cards Container without scroll */}
                <div className="flex-1 p-3.5 space-y-3.5" id={`cards_scroller_${col.id}`}>
                  {colProjects.length === 0 ? (
                    <div className="h-28 border border-dashed border-slate-300 rounded-xl flex flex-col items-center justify-center text-slate-400 gap-1 select-none">
                      <Briefcase className="w-5 h-5 opacity-40" />
                      <span className="text-[10px] text-slate-500">Kéo công trình thả vào đây</span>
                    </div>
                  ) : (
                    pagedColProjects.map((p) => {
                      const custName = customersById.get(p.customerId)?.name || 'Vãng lai';
                      const pmName = employeesById.get(p.pmId)?.name || 'Chưa gán';
                      const directorName = directorEmp?.name || 'Trương Hữu Long';
                      // Count tasks (completion)
                      const projTasks = tasksByProjectId.get(p.id) || [];
                      const doneTasks = projTasks.filter(t => t.status === 'completed');
                      const isSelected = selectedProjectId === p.id;
                      // null = đã hoàn thành / chưa có hạn / cột đang đặt "không tính thời hạn" (VD cột HOÀN THÀNH) → thẻ không hiện trễ hẹn
                      const daysLeft = col.automation?.noDeadline ? null : getProjectDaysLeft(p);

                      return (
                        <div
                          key={p.id}
                          draggable
                          onDragStart={(e) => handleDragStart(e, p.id)}
                          onClick={() => setSelectedProjectId(p.id)}
                          className={`border rounded-xl p-2.5 cursor-pointer transition-all duration-200 relative group overflow-hidden ${
                            isSelected ? 'bg-white border-amber-500/60 shadow-md ring-1 ring-amber-500/20' : 'bg-white border-slate-200 hover:border-amber-300 hover:bg-amber-50/40 hover:shadow-md'
                          }`}
                        >
                          {/* Accent left border based on stats or custom selected color */}
                          <div className={`absolute left-0 top-0 bottom-0 w-1 ${
                            p.cardColor ? p.cardColor : (
                              p.status === 'completed' ? 'bg-emerald-500' :
                              p.status === 'maintenance' ? 'bg-orange-500' :
                              p.status === 'paused' ? 'bg-amber-500' : 'bg-[#0d47c9]'
                            )
                          }`}></div>

                          {/* Mã dự án (trái) + Giá trị số công việc đã xong (phải) */}
                          <div className="flex items-center justify-between text-[9px] mb-1.5">
                            <span className={`font-mono font-extrabold px-1.5 py-0.5 rounded truncate max-w-[100px] ${styles.badge}`} title={p.code || p.name}>
                              {p.code || '—'}
                            </span>
                            <div className="flex items-center gap-1 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold select-none shrink-0">
                              <CheckSquare className={`w-2.5 h-2.5 ${doneTasks.length === projTasks.length && projTasks.length > 0 ? 'text-emerald-600' : 'text-slate-400'}`} />
                              <span className={doneTasks.length === projTasks.length && projTasks.length > 0 ? 'text-emerald-700' : 'text-slate-500'}>
                                {doneTasks.length}/{projTasks.length}
                              </span>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            {/* Tên Dự Án */}
                            <h5
                              className={`text-[11.5px] line-clamp-2 leading-snug transition-colors ${
                                p.styleBold !== false ? 'font-extrabold' : 'font-normal'
                              } ${
                                p.styleItalic ? 'italic' : ''
                              } ${
                                p.styleStrike ? 'line-through' : ''
                              }   ${
                                p.styleColor || (isSelected ? 'text-amber-600' : 'text-slate-800 group-hover:text-amber-600')
                              }`}
                            >
                              {p.name}
                            </h5>

                            {/* Tên khách hàng — badge pastel */}
                            <span className="inline-block text-emerald-700 bg-emerald-50 border border-emerald-200 font-bold text-[9px] truncate uppercase tracking-wider px-1.5 py-0.5 rounded-full max-w-full">
                              {custName}
                            </span>

                            {/* Thông tin dự án */}
                            <div className="space-y-1 text-[9.5px] text-slate-500 border-t border-slate-100 pt-1.5">
                              {/* Người chịu trách nhiệm (TRƯỞNG DỰ ÁN) */}
                              <div className="flex items-center gap-1 min-w-0">
                                <User className="w-3 h-3 text-slate-400 shrink-0 select-none" />
                                <span className="text-slate-600 font-semibold truncate flex-1">PM: {pmName}</span>
                              </div>
                              {/* Số ngày còn lại (nhỏ): đỏ khi trễ hạn, cam khi ≤ 7 ngày, xám còn lại */}
                              {p.completedAt && (
                                <div className="flex items-center gap-1 min-w-0" data-testid={`project-completed-at-${p.id}`}>
                                  <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-600" />
                                  <span className="font-semibold truncate text-emerald-700">Hoàn thành {formatDateTime(p.completedAt)}</span>
                                </div>
                              )}
                              {daysLeft !== null && !p.completedAt && (
                                <div className="flex items-center gap-1 min-w-0" data-testid={`project-days-left-${p.id}`}>
                                  <Clock className={`w-3 h-3 shrink-0 select-none ${daysLeft < 0 ? 'text-rose-500' : daysLeft <= 7 ? 'text-amber-500' : 'text-slate-400'}`} />
                                  <span className={`font-semibold truncate ${daysLeft < 0 ? 'text-rose-600' : daysLeft <= 7 ? 'text-amber-600' : 'text-slate-500'}`}>
                                    {daysLeft < 0 ? `Trễ ${Math.abs(daysLeft)} ngày` : daysLeft === 0 ? 'Hạn hôm nay' : `Còn ${daysLeft} ngày`}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <KbPaginationBar
                  page={kbPageClamped}
                  totalPages={kbTotal}
                  pageSize={kbSize}
                  total={colProjects.length}
                  onPage={(p) => setKbColPageSafe(col.id, p)}
                  onPageSize={(s) => { setKbColPageSize(prev => ({ ...prev, [col.id]: s })); setKbColPageSafe(col.id, 1); }}
                  onAdd={() => openAddProjectModal(col.id)}
                />
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* ===========================================================================
            SECTION 2: DRAWER CHI TIẾT DỰ ÁN (Side Panel)
            Hiển thị khi selectedProjectId !== null
            Chứa: Header, Tab Basic/Subtask, 3 Popover (LT/HS/TP), Subtask Form
            =========================================================================== */}
        {/* 4. HIGHLY DETAILED DRAWER FOR CARD SELECTION (Mô phỏng 100% hình mồi) */}
      {selectedProject && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex justify-end z-50 animate-fade-in" onClick={() => setSelectedProjectId(null)}>
          <div 
            className="w-full max-w-[1536px] bg-slate-900 border-l border-slate-800 h-full flex flex-col text-xs text-slate-300 overflow-hidden" 
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="lx-drawer-head p-4 bg-slate-950 border-b border-slate-800 shrink-0 flex flex-col md:flex-row md:justify-between md:items-center gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="lx-dh-icon w-9 h-9 bg-emerald-500 rounded-xl flex items-center justify-center shadow-lg shrink-0">
                  <Briefcase className="w-5 h-5 text-slate-950" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[10px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                      {selectedProject.code}
                    </span>
                    <span className="font-bold text-[9.5px] uppercase tracking-wider text-slate-400">
                       {isCustomSector(sector) ? `PHÂN HỆ ${(sectorName || 'LĨNH VỰC MỚI').toLocaleUpperCase('vi')}` : sector === 'construction' ? 'PHÂN HỆ XÂY DỰNG' : sector === 'furniture' ? 'PHÂN HỆ NỘI THẤT' : 'PHÂN HỆ CƠ KHÍ'}
                    </span>
                  </div>
                  <h4 className="lx-dh-title font-black text-white text-base mt-0.5 break-words">{selectedProject.name}</h4>
                  <div className="lx-dh-sub flex flex-wrap items-center gap-x-1.5 mt-0.5 text-slate-400">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500">Khách hàng / Chủ nhà:</span>
                    <span className="text-emerald-400 font-extrabold text-[11px]">
                      {customers.find(c => c.id === editCustomerId)?.name || 'Ẩn danh'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="lx-dh-actions md:shrink-0">
                <button
                  onClick={() => {
                    try {
                      const projTasks = tasks.filter(t => t.projectId === selectedProject.id);
                      const exportObject = {
                        exportedAt: new Date().toISOString(),
                        author: 'Hoang Long Construction ERP',
                        project: {
                          id: selectedProject.id,
                          code: selectedProject.code,
                          name: selectedProject.name,
                          address: selectedProject.address,
                          type: selectedProject.type,
                          contractValue: selectedProject.contractValue,
                          startDate: selectedProject.startDate,
                          endDate: selectedProject.endDate,
                          pmId: selectedProject.pmId,
                          status: selectedProject.status,
                          // Tiến độ tự tính theo cột Kanban (khớp màn hình), không dùng số cũ
                          progress: computeProjectProgress(selectedProject, tasks, columns).value,
                          notes: selectedProject.notes,
                          documents: selectedProject.documents || [],
                        },
                        tasks: projTasks.map(t => ({
                          id: t.id,
                          code: t.code,
                          name: t.name,
                          description: t.description,
                          assigneeId: t.assigneeId,
                          status: t.status,
                          completionRate: t.completionRate,
                          priority: t.priority,
                          deadline: t.deadline,
                          comments: t.comments || []
                        })),
                        systemConfig: {
                          sector
                        }
                      };

                      const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(
                        JSON.stringify(exportObject, null, 2)
                      )}`;
                      const downloadAnchor = document.createElement('a');
                      downloadAnchor.setAttribute('href', jsonString);
                      downloadAnchor.setAttribute(
                        'download',
                        `HO_SO_CONG_TRINH_${selectedProject.code}_${selectedProject.name.replace(/[^a-zA-Z0-9]/g, '_')}.json`
                      );
                      document.body.appendChild(downloadAnchor);
                      downloadAnchor.click();
                      downloadAnchor.remove();

                      // Log action to project documents
                      const newExportDoc: ProjectDoc = {
                        id: `doc_export_${Date.now()}`,
                        type: 'liquidation',
                        name: `Đóng gói & Sao lưu Toàn bộ hồ sơ Dự án thành công`,
                        code: `BACKUP-${selectedProject.code}`,
                        createdAt: new Date().toISOString().split('T')[0],
                        status: 'approved',
                        templateName: 'Hệ thống Lưu kho đám mây sao lưu'
                      };
                      
                      updateProjectWithRule(selectedProject.id, {
                        documents: [...(selectedProject.documents || []), newExportDoc]
                      });

                      addToast({ title: '✅ Thành công', message: `📁 Đã nén và tải về file lưu trữ thành công!\nFile tên: HO_SO_CONG_TRINH_${selectedProject.code}.json\nBao gồm thông tin dự án, cấu trúc thẻ Kanban và các tài liệu liên thông.`, type: 'success' });
                    } catch (err) {
                      addToast({ title: '❌ Lỗi', message: 'Đã xảy ra lỗi khi đóng gói dữ liệu công trình.', type: 'error' });
                    }
                  }}
                  className="p-1 px-3 bg-[#e8efff] hover:bg-[#d6e2ff] text-[#0d47c9] hover:text-[#0d47c9] rounded-xl border border-[#bcd0ff] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Save className="w-4 h-4 text-[#0d47c9]" />
                  Tải Dự Án
                </button>

                {onDeleteProject && canOn('deleteProject', selectedProject) && (
                  <>
                    <button
                      onClick={() => setIsConfirmingDelete(true)}
                      className="p-1 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-800 rounded-xl border border-rose-200 font-bold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-4 h-4 text-rose-700" />
                      Xóa dự án
                    </button>

                    {isConfirmingDelete && (() => {
                      // Không còn chặn xóa khi dự án vẫn còn công việc (kể cả công việc
                      // đã hoàn thành). Xóa dự án sẽ cuốn sạch mọi dữ liệu phát sinh
                      // trên Supabase — xem dbService.projects.deleteCascade().
                      const projectTaskCount = tasks.filter(t => t.projectId === selectedProject.id).length;
                      return (
                        <div
                          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
                          onClick={() => setIsConfirmingDelete(false)}
                        >
                          <div
                            className="bg-slate-900 border border-rose-300 p-4 rounded-xl shadow-2xl w-80 max-w-[90vw] animate-in fade-in zoom-in-95 duration-200 text-left"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <p className="text-rose-700 font-bold text-[10.5px] leading-relaxed font-sans">
                              ⚠️ Cảnh báo: Bạn có chắc chắn muốn xóa dự án "{selectedProject.name}"?
                              {projectTaskCount > 0 && (
                                <> Kèm theo <strong>{projectTaskCount}</strong> công việc trực thuộc (cả công việc đã hoàn thành).</>
                              )}
                            </p>
                            <p className="text-slate-400 font-semibold text-[10px] leading-relaxed font-sans mt-2">
                              Toàn bộ dữ liệu phát sinh sẽ bị xóa vĩnh viễn khỏi cơ sở dữ liệu và không thể khôi phục:
                              Công việc, Nhiệm vụ, Nhóm chat, Ghi nhận vi phạm, Công tác phí, Báo giá, Hợp đồng,
                              Nghiệm thu, Thanh lý, HĐ thầu, Công nợ, Đề xuất, Phiếu thu, Phiếu chi.
                            </p>
                            <div className="flex gap-2 mt-3">
                              <button
                                onClick={() => {
                                  if (!canOn('deleteProject', selectedProject)) {
                                    addToast({ title: '⛔ Không đủ quyền', message: 'Bạn không có quyền xóa dự án này.', type: 'warning' });
                                    setIsConfirmingDelete(false);
                                    return;
                                  }
                                  onDeleteProject(selectedProject.id);
                                  setSelectedProjectId(null);
                                  setIsConfirmingDelete(false);
                                }}
                                style={{ color: '#ffffff' }} className="flex-1 bg-red-600 hover:bg-red-500 font-extrabold text-[10px] py-1.5 rounded-xl cursor-pointer transition-colors text-center font-sans"
                              >
                                Xóa vĩnh viễn
                              </button>
                              <button
                                onClick={() => setIsConfirmingDelete(false)}
                                className="flex-1 bg-slate-800 hover:bg-slate-750 text-slate-300 font-extrabold text-[10px] py-1.5 rounded-xl cursor-pointer transition-colors text-center font-sans"
                              >
                                Hủy bỏ
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}

                {/* Nhật ký dự án: mọi hành động của dự án, công việc, nhiệm vụ, đề xuất (có lọc + xuất Excel) */}
                <button onClick={() => setActivityOpen(true)} className="lx-dh-close" aria-label="Nhật ký dự án" data-testid="project-activity-open">
                  <span>🕘</span>
                  <span className="lx-dh-close-text">Nhật ký</span>
                </button>
                <button onClick={() => setSelectedProjectId(null)} className="lx-dh-close" aria-label="Đóng" data-testid="project-detail-close">
                  <X className="w-4 h-4" />
                  <span className="lx-dh-close-text">Đóng Chi tiết</span>
                </button>
              </div>
            </div>

            {activityOpen && createPortal(
              <ProjectActivityModal
                projectId={selectedProject.id}
                projectName={selectedProject.name}
                viewerId={currentUser?.id}
                onClose={() => setActivityOpen(false)}
                onExport={async () => {
                  try {
                    const file = await exportProjectLogExcel({
                      project: selectedProject, customer: customers.find(c => c.id === selectedProject.customerId) || null,
                      employees, tasks, stageName: columns.find(c => c.id === getProjectColumnId(selectedProject, columns))?.name, progress: computeProjectProgress(selectedProject, tasks, columns).value, exportedBy: currentUser?.name,
                    });
                    addToast({ title: '✅ Đã xuất nhật ký', message: `Đã tải file ${file}`, type: 'success' });
                  } catch (e: any) {
                    addToast({ title: '❌ Không xuất được', message: e?.message || 'Có lỗi khi xuất nhật ký dự án.', type: 'error' });
                  }
                }}
              />, document.body)}

            {/* Drawer Content */}
            {/* Thẻ chuyển Thông tin | Công việc — chỉ hiện ở màn hình hẹp (dưới 1024px) */}
            <div className="lg:hidden shrink-0 grid grid-cols-2 bg-white border-b border-slate-200" role="tablist" aria-label="Chi tiết dự án" data-testid="project-mobile-tabs">
              {([['info', 'Thông tin dự án'], ['tasks', `Công việc (${tasks.filter(t => t.projectId === selectedProject.id).length})`]] as const).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={mobileTab === k} onClick={() => setMobileTab(k)}
                  className={`py-3 text-[13px] font-extrabold border-b-[3px] cursor-pointer transition-colors ${mobileTab === k ? 'text-[#0a4fd8] border-[#0a4fd8] bg-[#f3f7ff]' : 'text-slate-500 border-transparent'}`}>{label}</button>))}
            </div>
            <div className="lx-drawer-body flex-1 min-h-0 overflow-hidden flex flex-col lg:flex-row" id="drawer_scrollable_body">
              {/* Left major side detail (7 columns width analog) */}
              <div className={`flex-1 p-4 md:p-5 space-y-6 overflow-y-auto h-full border-b lg:border-b-0 lg:border-r border-slate-800 ${mobileTab === 'info' ? '' : 'max-lg:hidden'}`} id="drawer_left_pane">
                
                {/* 0. Tiến độ dự án: tự tính theo giai đoạn (cột kanban) + việc con xong; PM/người có quyền sửa thông tin được ghi đè */}
                <ProjectProgressCard
                  progress={computeProjectProgress(selectedProject, tasks, columns)}
                  canEdit={canOn('editProjectInfo', selectedProject)}
                  onSave={async (value) => {
                    const before = computeProjectProgress(selectedProject, tasks, columns);
                    try {
                      await notifyProjectChatAfterSave(
                        onUpdateProject(selectedProject.id, { progressManual: value } as any),
                        value === null
                          ? `📊 ${selectedProject.name}: bỏ ghi đè tiến độ — về tự tính (${before.auto}%)`
                          : `📊 ${selectedProject.name}: PM ghi đè tiến độ ${before.value}% → ${value}% (tự tính: ${before.auto}%)`
                      );
                      addToast({ title: '✅ Thành công', message: value === null ? 'Đã về chế độ tự tính tiến độ.' : `Đã ghi đè tiến độ ${value}%.`, type: 'success' });
                    } catch {
                      addToast({ title: 'Không lưu được', message: 'Chưa lưu được tiến độ ghi đè. Vui lòng thử lại.', type: 'error' });
                    }
                  }}
                />

                {/* 1. Basic detail card */}
                <div className="bg-white border border-slate-200 p-4 md:p-5 rounded-2xl shadow-sm space-y-4" data-testid="project-info-card">
                  {/* Tiêu đề thẻ + nút "Chỉnh sửa" ngay đầu thẻ (trước đây nút nằm tít cuối thẻ, khó thấy nên người dùng tưởng không sửa được) */}
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <span className="font-extrabold text-[13px] text-slate-800 flex items-center gap-2 uppercase tracking-wide">
                      <span className="w-7 h-7 rounded-xl bg-[#e8efff] text-[#0d47c9] inline-flex items-center justify-center"><FileText className="w-4 h-4" /></span>
                      Thông tin dự án
                    </span>
                    {!isEditingDetails ? (
                      canOn('editProjectInfo', selectedProject) && (
                        <button type="button" onClick={() => setIsEditingDetails(true)} data-testid="project-info-edit"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12px] font-bold cursor-pointer active:scale-[0.98]"
                          style={{ background: '#0d47c9', color: '#ffffff' }}>
                          <Edit2 className="w-3.5 h-3.5" /> Chỉnh sửa
                        </button>
                      )
                    ) : (
                      <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-bold">Đang chỉnh sửa</span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Địa điểm thi công */}
                    <div className="col-span-2">
                      <span className="text-slate-600 block text-[12px] font-bold mb-1.5">Địa điểm thi công:</span>
                      <input
                        type="text"
                        disabled={!isEditingDetails}
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                        className={`outline-none border px-3 py-2.5 text-[14px] md:text-[13px] w-full transition-all rounded-xl ${
                          isEditingDetails
                            ? 'bg-white border-slate-300 text-slate-900 focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15'
                            : 'bg-slate-50 border-slate-200 text-slate-700 select-none cursor-not-allowed'
                        }`}
                        placeholder="Nhập địa lý/địa điểm thi công..."
                      />
                    </div>

                    {/* Ngày khởi công */}
                    <div>
                      <span className="text-slate-600 block text-[12px] font-bold mb-1.5">Ngày khởi công:</span>
                      <input
                        type="date"
                        disabled={!isEditingDetails}
                        value={editStartDate}
                        onChange={(e) => setEditStartDate(e.target.value)}
                        className={`outline-none border px-3 py-2.5 text-[14px] md:text-[13px] w-full transition-all rounded-xl ${
                          isEditingDetails
                            ? 'bg-white border-slate-300 text-slate-900 focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15'
                            : 'bg-slate-50 border-slate-200 text-slate-700 select-none cursor-not-allowed'
                        }`}
                      />
                    </div>

                    {/* Thời hạn Hợp đồng */}
                    <div>
                      <span className="text-slate-600 block text-[12px] font-bold mb-1.5">Thời hạn Hợp đồng (ngày):</span>
                      <input
                        type="number"
                        min="1"
                        disabled={!isEditingDetails}
                        value={editDuration}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditDuration(val ? Number(val) : '');
                        }}
                        className={`outline-none border px-3 py-2.5 text-[14px] md:text-[13px] w-full transition-all rounded-xl ${
                          isEditingDetails
                            ? 'bg-white border-slate-300 text-slate-900 focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15'
                            : 'bg-slate-50 border-slate-200 text-slate-700 select-none cursor-not-allowed'
                        }`}
                        placeholder="Ví dụ: 90"
                      />
                    </div>

                    {/* Diễn giải thời hạn hợp đồng */}
                    <div className="col-span-2 p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-[12.5px] text-slate-600">
                      <div className="flex justify-between items-center">
                        <span>📅 Dự kiến ngày hoàn thành:</span>
                        {(() => {
                          if (!editStartDate || !editDuration) {
                            return <span className="text-slate-650 italic">Nhập ngày khởi công & thời hạn thầu</span>;
                          }
                          const d = new Date(editStartDate);
                          if (isNaN(d.getTime())) return <span className="text-slate-650 italic">Ngày không hợp lệ</span>;
                          d.setDate(d.getDate() + Number(editDuration));
                          return <strong className="text-slate-900 font-extrabold">{d.toLocaleDateString('vi-VN')}</strong>;
                        })()}
                      </div>
                      {selectedProject.completedAt && (
                        <div className="flex justify-between items-center">
                          <span>✅ Ngày hoàn thành dự án:</span>
                          <strong className="text-emerald-700 font-extrabold">{formatDateTime(selectedProject.completedAt)}</strong>
                        </div>
                      )}
                      <div className="flex justify-between items-center">
                        <span>⏳ Số ngày còn lại:</span>
                        {(() => {
                          // Dự án đang ở cột đặt "Không tính thời hạn" (VD HOÀN THÀNH) → không đếm ngày, không báo trễ hạn
                          const curCol = columns.find(c => c.id === getProjectColumnId(selectedProject, columns));
                          if (selectedProject.completedAt) return <span className="text-slate-500 italic">Đã hoàn thành</span>;
                          if (curCol?.automation?.noDeadline) return <span className="text-slate-500 italic">Không tính thời hạn (cột {curCol.name})</span>;
                          if (!editStartDate || !editDuration) {
                            return <span className="text-slate-650 italic">-</span>;
                          }
                          const d = new Date(editStartDate);
                          if (isNaN(d.getTime())) return <span className="text-slate-650 italic">-</span>;
                          d.setDate(d.getDate() + Number(editDuration));
                          
                          const today = new Date();
                          today.setHours(0,0,0,0);
                          d.setHours(0,0,0,0);
                          const diff = d.getTime() - today.getTime();
                          const diffDays = Math.ceil(diff / (1000 * 60 * 60 * 24));
                          
                          if (diffDays > 0) {
                            return <strong className="text-amber-600 font-extrabold">Còn {diffDays} ngày hữu hiệu</strong>;
                          } else if (diffDays === 0) {
                            return <strong className="text-rose-600 font-extrabold">Thời hạn hoàn công hôm nay!</strong>;
                          } else {
                            return <strong className="text-rose-600 font-extrabold">Đã trễ hạn {Math.abs(diffDays)} ngày</strong>;
                          }
                        })()}
                      </div>
                    </div>

                    {/* TÀI CHÍNH DỰ ÁN (giá trị hợp đồng, đã thu/còn lại, hợp đồng thầu phụ): chỉ hiện khi có quyền "Xem tài chính dự án" (viewProjectFinance) —
                        mặc định Giám đốc / Trưởng dự án / Kế toán. Trước đây mọi người mở được thẻ dự án đều thấy số tiền. */}
                    {canOn('viewProjectFinance', selectedProject) && (<>
                    {/* Vốn trị hợp đồng VNĐ */}
                    <div className="col-span-2">
                      <span className="text-slate-800 block font-extrabold text-[13px] uppercase tracking-wide mb-2.5">
                        💰 Giá trị Hợp đồng (VNĐ)
                      </span>
                      {(() => {
                        const projectReceipts = receipts.filter(r => r.projectId === selectedProject.id);
                        const totalReceived = projectReceipts.reduce((sum, r) => sum + (r.amount || 0), 0);

                        // Giá trị hợp đồng: TỔNG các Hợp Đồng ĐÃ DUYỆT của dự án (có thể nhiều
                        // hợp đồng theo từng giai đoạn) — nguồn chính thức mới thay cho báo giá.
                        const grandTotal = approvedProjectContracts.length > 0
                          ? totalApprovedContractValue
                          : (selectedProject.contractValue || editContractValue || 0);

                        const remainingValue = Math.max(0, grandTotal - totalReceived);

                        return (
                          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col justify-center text-slate-800">
                            {approvedProjectContracts.length > 0 ? (
                              <>
                                <div className="flex items-center justify-between mb-1.5">
                                  <span className="text-[9.5px] text-emerald-700 bg-emerald-50 border border-emerald-200/60 font-extrabold tracking-widest uppercase px-2 py-0.5 rounded">
                                    {approvedProjectContracts.length} hợp đồng đã duyệt
                                  </span>
                                </div>
                                <div className="text-emerald-700 font-mono text-2xl font-black tracking-tight mt-1">
                                  {totalApprovedContractValue.toLocaleString('vi-VN')} VNĐ
                                </div>
                                {/* Chi tiết từng Hợp Đồng đã duyệt — 1 dự án có thể nhiều giai đoạn */}
                                <div className="space-y-1.5 mt-2 border-t border-slate-100 pt-2">
                                  {approvedProjectContracts.map((q: any) => (
                                    <div key={q.id} className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
                                      <span className="text-[10px] text-slate-600 font-mono font-bold truncate">{q.code || q.id}</span>
                                      <span className="text-[10px] font-mono font-black text-emerald-700 shrink-0 ml-2">
                                        {getContractFinalValue(q).toLocaleString('vi-VN')} đ
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </>
                            ) : (
                              <>
                                {isEditingDetails ? (
                                  <div className="space-y-3">
                                    <input
                                      type="number"
                                      value={editContractValue}
                                      onChange={(e) => setEditContractValue(Number(e.target.value))}
                                      className="outline-none border px-3 py-2 font-mono text-[12px] w-full transition-all focus:border-emerald-500 rounded bg-slate-50 border-slate-200 text-slate-800"
                                      placeholder="Nhập giá trị hợp đồng VNĐ..."
                                    />
                                    {editContractValue > 0 && (
                                      <div className="text-emerald-700 font-mono text-base font-extrabold bg-emerald-50 border border-emerald-100 p-2 rounded-xl text-center shadow-sm">
                                        {editContractValue.toLocaleString('vi-VN')} VNĐ
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex flex-col justify-center">
                                    <div className="text-[9.5px] text-slate-400 uppercase font-black tracking-wider mb-1">
                                      Giá trị tạm tính (Chưa có Hợp Đồng nào được duyệt)
                                    </div>
                                    <div className="text-slate-800 font-mono text-lg font-black tracking-tight">
                                      {grandTotal.toLocaleString('vi-VN')} VNĐ
                                    </div>
                                  </div>
                                )}
                              </>
                            )}

                            {/* Remaining status metrics */}
                            <div className="text-[12px] text-slate-600 mt-3 flex flex-col gap-1.5 bg-slate-50 border border-slate-200 p-3 rounded-xl">
                              <div className="flex justify-between">
                                <span className="text-slate-450 font-medium">Thực tế đã thu:</span>
                                <span className="font-mono text-emerald-600 font-bold">{totalReceived.toLocaleString('vi-VN')} đ</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-slate-450 font-medium">Còn lại chưa thu:</span>
                                <span className="font-mono text-orange-600 font-black">{remainingValue.toLocaleString('vi-VN')} đ</span>
                              </div>
                            </div>

                            {/* Easy quick action receipt billing buttons — chỉ hiện khi có quyền "Quyết toán thanh toán" (trước đây hiện cho mọi người, bấm mới bị chặn) */}
                            {canOn('settlePayment', selectedProject) && (
                            <div className="grid grid-cols-2 gap-2 mt-3 pt-2.5 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => handleCreateReceipt(false)}
                                className="bg-white hover:bg-[#f3f7ff] text-[#0d47c9] font-bold text-[12px] py-2.5 px-2 rounded-xl border border-[#bcd0ff] transition-all cursor-pointer flex items-center justify-center gap-1.5"
                                title="Tạm ứng 50% số tiền chưa thu còn lại"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                Lập Phiếu Tạm Ứng
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCreateReceipt(true)}
                                className="font-bold text-[12px] py-2.5 px-2 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5"
                                style={{ background: '#0d47c9', color: '#ffffff' }}
                                title="Quyết toán toàn bộ số tiền chưa thu còn lại"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Lập Phiếu Quyết Toán
                              </button>
                            </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Tổng giá trị HĐ Thầu Phụ + danh sách chi tiết từng thầu phụ của dự án này */}
                    <div className="col-span-2 border-t border-slate-100 pt-4 space-y-3">
                      <span className="text-slate-800 font-extrabold block text-[13px] uppercase tracking-wide">
                        🤝 Tổng giá trị HĐ Thầu Phụ
                      </span>
                      {(() => {
                        // Mỗi thầu phụ chỉ lấy 1 HĐ MỚI NHẤT trong dự án này (nếu thầu phụ có nhiều
                        // HĐ do lập lại/điều chỉnh) — tránh cộng trùng khi tính tổng giá trị.
                        const projectSubContracts = subcontractorContracts.filter(q => q.projectId === selectedProject.id);
                        const latestBySub = [...new Map(
                          projectSubContracts.map(q => [q.subcontractorId || q.id, q])
                        ).values()];
                        const totalSubValue = latestBySub.reduce((sum, q) => sum + (q.contractValue || q.totalAmount || 0), 0);

                        if (latestBySub.length === 0) {
                          return (
                            <div className="text-[12px] text-slate-500 italic bg-slate-50 border border-dashed border-slate-300 rounded-xl p-3 text-center">
                              Dự án này chưa có Hợp Đồng Thầu Phụ nào.
                            </div>
                          );
                        }

                        return (
                          <>
                            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm text-slate-800">
                              <div className="text-[11px] text-orange-700 bg-orange-50 border border-orange-200 font-bold px-2.5 py-0.5 rounded-full w-fit mb-1.5">
                                {latestBySub.length} thầu phụ
                              </div>
                              <div className="text-orange-700 font-mono text-2xl font-black tracking-tight">
                                {totalSubValue.toLocaleString('vi-VN')} VNĐ
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              {latestBySub.map((q) => {
                                const statusNormalized = (q.status || '').trim().toLowerCase();
                                const isApproved = q.isApproved === true || statusNormalized === 'hoàn thành';
                                return (
                                  <div key={q.id} className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5">
                                    <div className="min-w-0">
                                      <div className="text-[13px] text-slate-900 font-bold truncate">{q.subcontractorName || 'Thầu phụ vãng lai'}</div>
                                      <div className={`text-[9px] font-bold mt-0.5 ${isApproved ? 'text-emerald-600' : 'text-amber-600'}`}>
                                        {isApproved ? 'Đã Duyệt' : 'Chưa Duyệt'}
                                      </div>
                                    </div>
                                    <div className="text-[13px] font-mono font-black text-orange-600 shrink-0 ml-2">
                                      {(q.contractValue || q.totalAmount || 0).toLocaleString('vi-VN')} đ
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        );
                      })()}
                    </div>

                    </>)}

                    {/* Tùy chọn màu sắc thẻ Dự án */}
                    <div className="col-span-2 border-t border-slate-100 pt-4 space-y-3">
                      <span className="text-slate-800 font-extrabold block text-[13px] uppercase tracking-wide">
                        🎨 Màu sắc thẻ dự án (Đường dọc bên trái)
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {/* Option: Default (No custom override) */}
                        <button
                          type="button"
                          disabled={!isEditingDetails}
                          onClick={() => setEditCardColor('')}
                          className={`px-3.5 py-2 rounded-xl text-[12px] font-bold border transition-all ${
                            !editCardColor
                              ? 'bg-[#e8efff] text-[#0d47c9] border-[#bcd0ff]'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                          } ${!isEditingDetails ? 'opacity-80 cursor-not-allowed' : 'cursor-pointer'}`}
                        >
                          Mặc định (Theo Trạng thái)
                        </button>

                        {/* List of custom colors */}
                        {AVAILABLE_CARD_COLORS.map((color) => {
                          const isSelected = editCardColor === color.className;
                          return (
                            <button
                              key={color.className}
                              type="button"
                              disabled={!isEditingDetails}
                              onClick={() => setEditCardColor(color.className)}
                              className={`group relative w-8 h-8 rounded-full flex items-center justify-center transition-all ${color.className} ${
                                isSelected
                                  ? 'ring-2 ring-[#0d47c9] ring-offset-2 ring-offset-white scale-110 shadow-md'
                                  : 'hover:scale-105 opacity-80 hover:opacity-100'
                              } ${!isEditingDetails ? 'opacity-95 cursor-not-allowed' : 'cursor-pointer'}`}
                              title={color.name}
                            >
                              {isSelected && (
                                <Check className="w-4 h-4 text-white drop-shadow" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[12px] text-slate-500">
                        Chọn màu sắc nổi bật riêng biệt cho thẻ dự án này để dễ dàng theo dõi và nhận diện nhanh trên bảng phân đoạn Kanban.
                      </p>
                    </div>

                    {/* Thanh Hoàn tác / Lưu: chỉ hiện khi đang chỉnh sửa; nút "Chỉnh sửa" nay nằm ở đầu thẻ. Trên điện thoại dính đáy để luôn thấy nút Lưu. */}
                    {isEditingDetails && (
                      <div className="col-span-2 sticky bottom-0 z-10 -mx-4 md:mx-0 px-4 md:px-0 py-3 bg-white/95 backdrop-blur border-t border-slate-200 flex justify-end gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            resetEditProjectDetails();
                            setIsEditingDetails(false);
                          }}
                          className="bg-white hover:bg-slate-50 text-slate-700 font-bold px-4 py-2.5 rounded-xl flex items-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer text-[13px] border border-slate-300 flex-1 md:flex-none justify-center"
                        >
                          <RotateCcw className="w-4 h-4" />
                          Hoàn tác
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveProjectDetails}
                          data-testid="project-info-save"
                          className="font-bold px-5 py-2.5 rounded-xl flex items-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer text-[13px] flex-1 md:flex-none justify-center"
                          style={{ background: '#0d47c9', color: '#ffffff' }}
                        >
                          <Save className="w-4 h-4" />
                          Lưu thông tin
                        </button>
                      </div>
                    )}


                    {/* KHU VỰC NHÂN SỰ BẬC CAO: TRƯỞNG DỰ ÁN VÀ LIÊN QUAN */}
                    <div className="col-span-2 border-t border-slate-100 pt-4 space-y-3">
                      <span className="text-slate-800 block font-extrabold text-[13px] uppercase tracking-wide">
                        👥 NHÂN SỰ DỰ ÁN
                      </span>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {/* 1. TRƯỞNG DỰ ÁN CHUYÊN TRÁCH */}
                        <div className="bg-slate-50 border border-slate-200 p-3 rounded-xl flex items-center gap-3 relative group hover:border-[#bcd0ff] transition-colors">
                          {(() => {
                            const pm = employees.find(e => e.id === selectedProject.pmId);
                            return (
                              <>
                                {/* Interactive Avatar (Clicking triggers employee select via select overlay) */}
                                <div className="relative shrink-0 w-11 h-11">
                                  <UserAvatar employee={pm || null} size="lg" className="shadow-md" />
                                  <span className="absolute -bottom-1 -right-0.5 bg-slate-950 text-emerald-400 border border-slate-800 w-4.5 h-4.5 rounded-full flex items-center justify-center text-[9px] font-bold">
                                    ⚙️
                                  </span>
                                  {/* Transparent select over avatar for easy click trigger */}
                                  <select
                                    value={selectedProject.pmId || ''}
                                    // Đổi Trưởng dự án = quyền "Sửa thông tin dự án" (editProjectInfo); trước đây ai mở được chi tiết dự án cũng đổi được.
                                    disabled={!canOn('editProjectInfo', selectedProject)}
                                    onChange={(e) => {
                                      if (!canOn('editProjectInfo', selectedProject)) {
                                        addToast({ title: '⛔ Không có quyền', message: 'Bạn không có quyền đổi Trưởng dự án (cần quyền "Sửa thông tin dự án").', type: 'error' });
                                        return;
                                      }
                                      updateProjectWithRule(selectedProject.id, { pmId: e.target.value });
                                    }}
                                    className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10 disabled:cursor-not-allowed"
                                    title="Nhấp vào avatar để thay đổi Trưởng Dự Án chuyên trách"
                                  >
                                    <option value="" disabled className="bg-slate-950 text-slate-400">-- Thay đổi Trưởng Dự Án --</option>
                                    {employees.map(emp => (
                                      <option key={emp.id} value={emp.id} className="bg-slate-950 text-slate-200">
                                        {emp.name} ({emp.department})
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="flex-1 min-w-0">
                                  <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-wider">TRƯỞNG DỰ ÁN</span>
                                  <div className="relative">
                                    <select
                                      value={selectedProject.pmId || ''}
                                      disabled={!canOn('editProjectInfo', selectedProject)}
                                      onChange={(e) => {
                                        if (!canOn('editProjectInfo', selectedProject)) {
                                          addToast({ title: '⛔ Không có quyền', message: 'Bạn không có quyền đổi Trưởng dự án (cần quyền "Sửa thông tin dự án").', type: 'error' });
                                          return;
                                        }
                                        updateProjectWithRule(selectedProject.id, { pmId: e.target.value });
                                      }}
                                      className="bg-transparent text-slate-200 font-bold text-xs border-none outline-none focus:ring-0 p-0 hover:text-emerald-400 transition-colors cursor-pointer w-full"
                                    >
                                      <option value="" disabled className="bg-slate-950 text-slate-400">-- Chưa gán --</option>
                                      {employees.map(emp => (
                                        <option key={emp.id} value={emp.id} className="bg-slate-950 text-slate-200">
                                          {emp.name} ({emp.department})
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <span className="block text-[9.5px] text-slate-400 font-mono truncate">
                                    {pm ? pm.department : 'Nhấp để chỉ định'}
                                  </span>
                                </div>
                              </>
                            );
                          })()}
                        </div>

                        {/* 2. NÚT ĐỒNG BỘ NHÂN SỰ VÀO NHÓM CHAT */}
                        <button
                          type="button"
                          onClick={handleSyncProjectMembersToChat}
                          disabled={isSyncingChatMembers || !canOn('editProjectInfo', selectedProject)}
                          title="Thêm toàn bộ nhân sự trong công việc và nhiệm vụ của dự án vào nhóm chat (mỗi người 1 lần)"
                          className={`bg-slate-50 border border-slate-200 p-3 rounded-xl flex items-center gap-3 relative transition-colors text-left ${
                            (isSyncingChatMembers || !canOn('editProjectInfo', selectedProject))
                              ? 'opacity-60 cursor-not-allowed'
                              : 'hover:border-[#bcd0ff] hover:bg-[#f3f7ff] cursor-pointer group'
                          }`}
                        >
                          <div className="relative shrink-0 w-11 h-11">
                            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#0d47c9] to-[#0a3aa8] flex items-center justify-center text-slate-950 shadow-md border border-[#bcd0ff] group-hover:scale-105 transition-all">
                              {isSyncingChatMembers
                                ? <MiniLoader size={20} />
                                : <MessageSquare className="w-5 h-5" />}
                            </div>
                            <span className="absolute -bottom-1 -right-0.5 bg-slate-950 text-[#0d47c9] border border-slate-800 w-4.5 h-4.5 rounded-full flex items-center justify-center text-[9px] font-bold">
                              <Users className="w-2.5 h-2.5" />
                            </span>
                          </div>
                          <div className="flex-1 min-w-0">
                            <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-wider">Nhóm chat dự án</span>
                            <span className="text-slate-200 font-bold text-xs block group-hover:text-[#0d47c9] transition-colors">
                              {isSyncingChatMembers ? 'Đang đồng bộ...' : 'Đồng Bộ Nhân Sự Vào Nhóm Chát'}
                            </span>
                            <span className="block text-[9.5px] text-slate-400 font-mono truncate">
                              Thêm nhân sự công việc & nhiệm vụ
                            </span>
                          </div>
                        </button>

                      </div>
                    </div>
                  </div>

                </div>

              </div>

              {/* Right utility rail panels - REPLACED WITH SUBTASK LIST & CREATION */}
              <div className={`w-full lg:w-[640px] bg-slate-50 p-3 md:p-5 space-y-4 flex flex-col shrink-0 h-full overflow-hidden border-t lg:border-t-0 lg:border-l border-slate-800 ${mobileTab === 'tasks' ? '' : 'max-lg:hidden'}`} id="drawer_right_pane">
                <div className="flex-1 flex flex-col min-h-0">
                  
                  {/* ===========================================================================
                    2. CHƯƠNG TRÌNH KÍCH HOẠT QUY TẮC CÔNG VIỆC CON TRỰC BIÊN (Sub-tasks Section)
                    Form thêm/mở Subtask: Tên, Deadline, Ưu tiên, Người giao/Thực hiện,
                    Các công tắc (Approval/Cost/Material/Doc/Subcontractor), Checklist
                    =========================================================================== */}
                  {/* 2. CHƯƠNG TRÌNH KÍCH HOẠT QUY TẮC CÔNG VIỆC CON TRỰC BIÊN (Sub-tasks Section) */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4 shadow-sm text-left flex-1 flex flex-col min-h-0">
                    <div className="flex justify-between items-center gap-3 border-b border-slate-100 pb-3 shrink-0">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-xl bg-[#e8efff] text-[#0d47c9] inline-flex items-center justify-center"><CheckSquare className="w-4 h-4" /></span>
                        <span className="font-extrabold text-[13px] uppercase tracking-wide text-slate-800">
                          Danh sách công việc
                        </span>
                      </div>

                      {canOn('createTask', selectedProject) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!canOn('createTask', selectedProject)) {
                            addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền TẠO công việc con.', type: 'error' });
                            return;
                          }
                          setShowSubtaskForm(!showSubtaskForm);
                        }}
                        style={canOn('createTask', selectedProject) ? { background: '#0d47c9', color: '#ffffff' } : undefined}
                        className={canOn('createTask', selectedProject) ? "font-bold px-3.5 py-2 rounded-xl text-[12px] flex items-center gap-1.5 cursor-pointer transition-colors active:scale-[0.98]" : "bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed font-bold px-3.5 py-2 rounded-xl text-[12px] flex items-center gap-1.5"}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tạo Việc Con
                      </button>
                      )}
                    </div>
                    {/* Form to add subtask — hiển thị dạng hộp thoại (modal) nằm trên cùng */}
                    {showSubtaskForm && (
                      <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center z-[300] p-4 animate-fade-in" onClick={() => setShowSubtaskForm(false)}>
                        <div className="bg-slate-950 rounded-xl border border-emerald-200 shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden text-left animate-in fade-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
                        <div className="font-bold text-[10.5px] text-white uppercase flex items-center gap-1 text-emerald-400 shrink-0 p-4 pb-3 border-b border-slate-800">
                          <Zap className="w-3.5 h-3.5" />
                          Tạo thẻ việc con chi tiết
                        </div>

                        {/* Vùng cuộn cho nội dung form (tránh tràn ra khỏi thẻ DANH SÁCH CÔNG VIỆC) */}
                        <div className="overflow-y-auto p-4 pr-5.5 custom-scrollbar space-y-3 min-h-0 flex-1">

                        <div className="space-y-2">
                          <div>
                            <label className="block text-slate-400 font-bold mb-0.5 text-[10px]">Tên công việc con:</label>
                            <input
                              type="text"
                              required
                              value={subTaskName}
                              onChange={(e) => setSubTaskName(e.target.value)}
                              placeholder="vd: Côn thô hàn định vị khung gầm rơ-moóc sườn"
                              className="w-full bg-slate-900 border border-slate-800 rounded p-2 text-slate-200 outline-none text-[11px] focus:border-emerald-500"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-slate-400 font-bold mb-0.5 text-[10px]">Thời hạn (Deadline) <span className="text-rose-400">*</span>:</label>
                              <input
                                type="date"
                                required
                                value={subTaskDeadline}
                                onChange={(e) => setSubTaskDeadline(e.target.value)}
                                className="w-full bg-slate-900 border border-slate-800 rounded p-2 text-slate-200 outline-none text-[11px] focus:border-emerald-500 font-mono"
                              />
                            </div>
                            {/* Đã xóa trường Độ ưu tiên theo yêu cầu */}
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-slate-400 font-bold mb-0.5 text-[10px]">Người giao việc <span className="text-rose-400">*</span>:</label>
                              <SearchableEmployeeSelect
                                value={subTaskAssignerId}
                                onChange={(val) => setSubTaskAssignerId(val)}
                                employees={employees}
                                placeholder="-- Chọn người giao --"
                                required
                              />
                            </div>
                            <div>
                              <label className="block text-slate-400 font-bold mb-0.5 text-[10px]">Phụ trách chính <span className="text-rose-400">*</span>:</label>
                              <SearchableEmployeeSelect
                                value={subTaskAssigneeId}
                                onChange={(val) => setSubTaskAssigneeId(val)}
                                employees={employees}
                                placeholder="-- Chọn người phụ trách --"
                                required
                              />
                            </div>
                          </div>

                          {/* CẤU HÌNH TỰ ĐỘNG CHO CÔNG VIỆC CON */}
                          <div className="border border-slate-800 rounded-xl p-3 bg-slate-950/40 text-left space-y-3">                            <div className="space-y-2.5">

                              {/* 3. Các công tắc tự động (giống popup tham khảo) */}
                              <div className="space-y-3">
                                {/* Phê duyệt */}
                                <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
                                  <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                      <Shield className={`w-4 h-4 ${subTaskIsApprovalEnabled ? 'text-[#0d47c9]' : 'text-slate-600'}`} />
                                      <div>
                                        <span className="font-extrabold text-slate-200 text-[11px] block">Cấu hình Quy trình Phê duyệt</span>
                                        <span className="text-[9.5px] text-slate-450 block">Mở nút "Yêu cầu phê duyệt" & Bắt buộc duyệt đối với việc con này</span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const currentVal = subTaskIsApprovalEnabled === true;
                                        setSubTaskIsApprovalEnabled(!currentVal);
                                        if (!currentVal) {
                                          setSubTaskDefaultApproverId('');
                                        }
                                      }}
                                      className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                                        subTaskIsApprovalEnabled ? 'bg-[#0d47c9]' : 'subcontractor-toggle-orange-off'
                                      }`}
                                    >
                                      <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                        subTaskIsApprovalEnabled ? 'translate-x-4' : 'translate-x-0'
                                      }`} />
                                    </button>
                                  </div>
                                  {subTaskIsApprovalEnabled && (
                                    <div className="mt-2.5 pt-2.5 border-t border-slate-800 space-y-1">
                                      <label className="block text-[9px] font-black text-rose-400 uppercase tracking-wider">Người phê duyệt mặc định <span className="text-rose-400">*</span>:</label>
                                      {/* Bật phê duyệt thì bắt buộc chọn người cụ thể, nên không ghi "Mặc định" gây hiểu nhầm là bỏ trống được. */}
                                      <SearchableEmployeeSelect
                                        value={subTaskDefaultApproverId || ''}
                                        onChange={(val) => setSubTaskDefaultApproverId(val || '')}
                                        employees={employees}
                                        placeholder="-- Chọn người phê duyệt --"
                                        required
                                      />
                                    </div>
                                  )}
                                </div>

                                {/* Đề xuất chi phí */}
                                <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
                                  <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                      <DollarSign className={`w-4 h-4 ${subTaskIsCostEnabled ? 'text-emerald-400' : 'text-slate-600'}`} />
                                      <div>
                                        <span className="font-extrabold text-slate-200 text-[11px] block">Cấu hình Đề xuất chi phí</span>
                                        <span className="text-[9.5px] text-slate-450 block">Mở/Đóng nút "Đề xuất chi phí" trong chi tiết công việc con</span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const currentVal = subTaskIsCostEnabled === true;
                                        setSubTaskIsCostEnabled(!currentVal);
                                        if (!currentVal) {
                                          setSubTaskCostApproverId('');
                                          setSubTaskCostSettlerId('');
                                        }
                                      }}
                                      className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                                        subTaskIsCostEnabled ? 'bg-emerald-500' : 'subcontractor-toggle-orange-off'
                                      }`}
                                    >
                                      <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                        subTaskIsCostEnabled ? 'translate-x-4' : 'translate-x-0'
                                      }`} />
                                    </button>
                                  </div>
                                  {subTaskIsCostEnabled && (
                                    <div className="mt-2.5 pt-2.5 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                      <div className="space-y-1">
                                        <label className="block text-[9px] font-black text-slate-400 uppercase tracking-wider">Người xét duyệt mặc định:</label>
                                        <SearchableEmployeeSelect
                                          value={subTaskCostApproverId || ''}
                                          onChange={(val) => setSubTaskCostApproverId(val || '')}
                                          employees={employees}
                                          placeholder="-- Mặc định (Giám đốc / PM) --"
                                        />
                                      </div>
                                      <div className="space-y-1">
                                        <label className="block text-[9px] font-black text-slate-400 uppercase tracking-wider">Người quyết toán mặc định:</label>
                                        <SearchableEmployeeSelect
                                          value={subTaskCostSettlerId || ''}
                                          onChange={(val) => setSubTaskCostSettlerId(val || '')}
                                          employees={employees}
                                          placeholder="-- Mặc định (Kế toán) --"
                                        />
                                      </div>
                                    </div>
                                  )}
                                </div>

                                {/* Đề xuất vật tư */}
                                <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
                                  <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                      <Zap className={`w-4 h-4 ${subTaskIsMaterialEnabled ? 'text-amber-400' : 'text-slate-600'}`} />
                                      <div>
                                        <span className="font-extrabold text-slate-200 text-[11px] block">Cấu hình Đề xuất vật tư</span>
                                        <span className="text-[9.5px] text-slate-450 block">Mở/Đóng nút "Đề xuất vật tư" trong chi tiết công việc con</span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const currentVal = subTaskIsMaterialEnabled === true;
                                        setSubTaskIsMaterialEnabled(!currentVal);
                                        if (!currentVal) {
                                          setSubTaskMaterialSelfCoordinated(false);
                                          setSubTaskMaterialCoordinatorId('');
                                        }
                                      }}
                                      className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                                        subTaskIsMaterialEnabled ? 'bg-amber-500' : 'subcontractor-toggle-orange-off'
                                      }`}
                                    >
                                      <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                        subTaskIsMaterialEnabled ? 'translate-x-4' : 'translate-x-0'
                                      }`} />
                                    </button>
                                  </div>
                                </div>

                                {/* Hồ sơ công trình */}
                                <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
                                  <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                      <FileText className={`w-4 h-4 ${subTaskIsDocGenerationEnabled ? 'text-rose-400' : 'text-slate-600'}`} />
                                      <div>
                                        <span className="font-extrabold text-slate-200 text-[11px] block">Hồ sơ công trình</span>
                                        <span className="text-[9.5px] text-slate-450 block">Mở bộ nút lưu trữ thiết kế</span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setSubTaskIsDocGenerationEnabled(!subTaskIsDocGenerationEnabled)}
                                      className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 shrink-0 ${
                                        subTaskIsDocGenerationEnabled ? 'bg-rose-500' : 'subcontractor-toggle-orange-off'
                                      }`}
                                    >
                                      <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                        subTaskIsDocGenerationEnabled ? 'translate-x-4' : 'translate-x-0'
                                      }`} />
                                    </button>
                                  </div>
                                </div>

                                {/* Liên kết thầu phụ */}
                                <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
                                  <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                      <Link className={`w-4 h-4 ${subTaskSubcontractorEnabled ? 'text-orange-400' : 'text-slate-600'}`} />
                                      <div>
                                        <span className="font-extrabold text-slate-200 text-[11px] block">Cấu hình Liên kết Thầu phụ</span>
                                        <span className="text-[9.5px] text-slate-450 block">Mở/Đóng nút "Liên kết Thầu phụ" trong chi tiết công việc con</span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const currentVal = subTaskSubcontractorEnabled === true;
                                        setSubTaskSubcontractorEnabled(!currentVal);
                                        if (!currentVal) {
                                          setSubTaskSubcontractorApproverId('');
                                          setSubTaskSubcontractorSettlerId('');
                                        }
                                      }}
                                      className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                                        subTaskSubcontractorEnabled ? 'bg-orange-500' : 'subcontractor-toggle-orange-off'
                                      }`}
                                    >
                                      <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                        subTaskSubcontractorEnabled ? 'translate-x-4' : 'translate-x-0'
                                      }`} />
                                    </button>
                                  </div>
                                  {subTaskSubcontractorEnabled && (
                                    <div className="mt-2.5 pt-2.5 border-t border-slate-800 space-y-3">
                                      {/* Dropdown chọn thầu phụ từ Supabase (accounting_subcontractors table) */}
                                      <div>
                                        <label className="block text-orange-400 font-bold text-[9px] uppercase tracking-wider mb-1">Chọn Thầu Phụ từ Dữ Liệu Kế Toán:</label>
                                        <select
                                          value={subTaskSubcontractorId || ''}
                                          onChange={(e) => {
                                            const subId = e.target.value;
                                            setSubTaskSubcontractorId(subId);
                                            const matched = subcontractors.find((s: any) => s.id === subId || s.code === subId);
                                            if (matched) {
                                              setSubTaskSubcontractorName(matched.name);
                                            } else {
                                              const fallbackSuppliers = [
                                                { code: 'NTN_2', name: 'Công ty Cổ phần Thép tiền chế Nam Trung Nam' },
                                                { code: 'XD_1', name: 'Tổ thợ hồ móng cứng Bảo Lộc - Đại diện chú Ba' },
                                                { code: 'KM_3', name: 'Thợ kính cường lực Kim Minh' }
                                              ];
                                              const fbMatched = fallbackSuppliers.find(s => s.code === subId);
                                              if (fbMatched) {
                                                setSubTaskSubcontractorName(fbMatched.name);
                                              }
                                            }
                                          }}
                                          className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-slate-200 outline-none text-[10px] focus:border-orange-500 font-medium"
                                        >
                                          <option value="">-- Chọn đối tác thầu phụ --</option>
                                          {subcontractors.map((sup: any) => (
                                            <option key={sup.code || sup.id} value={sup.code || sup.id}>
                                              {sup.name} ({sup.code || sup.id})
                                            </option>
                                          ))}
                                        </select>
                                      </div>

                                      {/* Approver & Settler dropdowns (theo mẫu popup) */}
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                          <label className="block text-[9px] font-black text-slate-400 uppercase tracking-wider">Người xét duyệt mặc định:</label>
                                          <SearchableEmployeeSelect
                                            value={subTaskSubcontractorApproverId || ''}
                                            onChange={(val) => setSubTaskSubcontractorApproverId(val || '')}
                                            employees={employees}
                                            placeholder="-- Mặc định (Giám đốc) --"
                                          />
                                        </div>
                                        <div className="space-y-1">
                                          <label className="block text-[9px] font-black text-slate-400 uppercase tracking-wider">Người quyết toán mặc định:</label>
                                          <SearchableEmployeeSelect
                                            value={subTaskSubcontractorSettlerId || ''}
                                            onChange={(val) => setSubTaskSubcontractorSettlerId(val || '')}
                                            employees={employees}
                                            placeholder="-- Mặc định (Kế toán) --"
                                          />
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Checklist / Đo kiểm */}
                          <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                              <div className="flex items-center gap-2">
                                <CheckSquare className="w-4 h-4 text-amber-500 animate-pulse" />
                                <div>
                                  <span className="font-extrabold text-slate-200 text-[11px] block text-left">Đầu mục đo kiểm / Checklist kỹ thuật</span>
                                  <span className="text-[9.5px] text-slate-450 block text-left">Các bước thợ thi công phải đo, kiểm tra thực tế, chụp ảnh đối chứng</span>
                                </div>
                              </div>
                            </div>

                            {/* Danh sách các mục */}
                            {subTaskChecklistTexts && subTaskChecklistTexts.length > 0 ? (
                              <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
                                {subTaskChecklistTexts.map((chk: string, chkIdx: number) => {
                                  return (
                                    <div key={chkIdx} className="flex items-center justify-between bg-slate-950 border border-slate-800 px-2.5 py-1.5 rounded-xl text-slate-300 font-mono text-[9.5px]">
                                      <div className="flex items-center gap-2 truncate">
                                        <span className="text-[8px] font-bold bg-slate-800 text-slate-450 w-4 h-4 flex items-center justify-center rounded">
                                          {chkIdx + 1}
                                        </span>
                                        <span className="truncate">{chk}</span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const updated = (subTaskChecklistTexts || []).filter((_: any, i: number) => i !== chkIdx);
                                          setSubTaskChecklistTexts(updated);
                                        }}
                                        className="text-slate-500 hover:text-rose-400 p-1 hover:bg-rose-950/20 rounded cursor-pointer transition-all shrink-0"
                                        title="Xóa mục này"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="text-center py-4 bg-slate-950/40 rounded-xl border border-dashed border-slate-800 text-slate-500 text-[10px]">
                                Chưa có cấu hình checklist.
                              </div>
                            )}

                            {/* Thêm mới */}
                            <div className="flex gap-2">
                              <input
                                type="text"
                                id="new_checklist_input_subtask"
                                placeholder="VD: Kiểm tra kích thước phủ bì cánh tủ..."
                                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl py-1.5 px-2.5 text-[10.5px] text-slate-200 placeholder-slate-600 outline-none focus:border-[#0d47c9] transition-colors"
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !isImeComposing(e)) {
                                    e.preventDefault();
                                    const inputEl = document.getElementById('new_checklist_input_subtask') as HTMLInputElement;
                                    if (inputEl && inputEl.value.trim()) {
                                      const currentText = inputEl.value.trim();
                                      const list = subTaskChecklistTexts || [];
                                      if (!list.includes(currentText)) {
                                        setSubTaskChecklistTexts([...list, currentText]);
                                      }
                                      inputEl.value = '';
                                    }
                                  }
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const inputEl = document.getElementById('new_checklist_input_subtask') as HTMLInputElement;
                                  if (inputEl && inputEl.value.trim()) {
                                    const currentText = inputEl.value.trim();
                                    const list = subTaskChecklistTexts || [];
                                    if (!list.includes(currentText)) {
                                      setSubTaskChecklistTexts([...list, currentText]);
                                    }
                                    inputEl.value = '';
                                  }
                                }}
                                style={{ color: '#ffffff' }} className="bg-[#0d47c9] hover:bg-[#0a3aa8] text-[10px] font-bold px-3 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <Plus className="w-3 h-3" /> Thêm
                              </button>
                            </div>
                          </div>

                          {/* NHIỆM VỤ CHI TIẾT cấu hình trước */}
                          <MissionConfigEditor
                            value={subTaskMissionConfigs}
                            onChange={setSubTaskMissionConfigs}
                            employees={employees}
                            defaultDeadlineHint={subTaskDeadline}
                          />

                          {/* End scrollable form content */}
                          </div>

                          <div className="p-4 pt-3 flex justify-end gap-2 shrink-0 border-t border-slate-800 bg-slate-950">
                            <button
                              type="button"
                              onClick={() => setShowSubtaskForm(false)}
                              className="bg-slate-850 hover:bg-slate-800 text-slate-400 px-3.5 py-1.5 rounded-xl text-[10.5px] font-bold cursor-pointer"
                            >
                              Hủy
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (!canOn('createTask', selectedProject)) {
                                  addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền TẠO công việc con.', type: 'error' });
                                  return;
                                }
                                handleAddSubTask();
                              }}
                              style={{ color: '#ffffff' }} className={canOn('createTask', selectedProject) ? "bg-emerald-600 hover:bg-emerald-500 px-4 py-1.5 rounded-xl text-[10.5px] font-black cursor-pointer shadow-md" : "bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed px-4 py-1.5 rounded-xl text-[10.5px] font-black"}
                            >
                              Lưu
                            </button>
                          </div>
                        </div>
                        </div>
                      </div>
                    )}

                    {/* Subtasks List */}
                    <div className="space-y-2 flex-1 overflow-y-auto pr-1 text-left min-h-0">
                      {(() => {
                        const taskMatrix = loadTaskPermissionMatrix();
                        const projectTasks = tasks.filter(t => t.projectId === selectedProject.id);
                        const visibleTasks = projectTasks.filter(t =>
                          canViewTask(currentUser, t, selectedProject, taskMatrix)
                        );
                        if (visibleTasks.length === 0) {
                          return (
                            <p className="text-[10.5px] text-slate-500 italic text-center py-6 bg-slate-950/40 rounded-xl border border-dashed border-slate-850">
                              {projectTasks.length === 0
                                ? 'Chưa lập bất kỳ công việc con nào cho dự án này. Hãy nhấn "Tạo Việc Con" bên trên.'
                                : 'Bạn không có quyền xem công việc nào trong dự án này.'}
                            </p>
                          );
                        }
                        return (
                          <>
                            {visibleTasks.map(task => {
                          const isOverdue = task.deadline && new Date(task.deadline) < new Date() && task.status !== 'completed';

                          return (
                            <div
                              key={task.id}
                              onClick={() => {
                                setOverlayTaskId(task.id);
                              }}
                              className="bg-slate-950 hover:bg-slate-900 border border-slate-850 hover:border-slate-800 p-2.5 rounded-xl flex items-center justify-between gap-3 cursor-pointer transition duration-150 relative group animate-fade-in"
                            >
                              {/* Left status border indicator */}
                              <div className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-lg ${
                                task.status === 'completed' ? 'bg-emerald-500' :
                                task.status === 'doing' ? 'bg-[#0d47c9]' :
                                task.status === 'reviewing' ? 'bg-[#0d47c9]' :
                                isOverdue ? 'bg-rose-500' : 'bg-slate-700'
                              }`} />

                              <div className="space-y-1.5 min-w-0 pl-1.5 flex-1">
                                <span className="font-bold text-slate-200 text-[11px] block font-sans truncate">
                                  {task.name}
                                </span>
                                <div className="flex flex-wrap items-center gap-2">
                                  <div className={`text-[10px] font-mono ${isOverdue ? 'text-rose-400 font-bold' : 'text-slate-500'}`}>
                                    {(() => {
                                      if (!task.deadline) return 'Hạn: Chưa đặt';
                                      try {
                                        const deadlineDate = new Date(task.deadline);
                                        if (isNaN(deadlineDate.getTime())) return 'Hạn: Chưa đặt';
                                        const today = new Date();
                                        today.setHours(0, 0, 0, 0);
                                        deadlineDate.setHours(0, 0, 0, 0);
                                        const diffTime = deadlineDate.getTime() - today.getTime();
                                        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                                        
                                        if (task.status === 'completed') {
                                          return 'Hạn: Đã hoàn thành';
                                        }
                                        if (diffDays === 0) {
                                          return 'Hạn: Hôm nay';
                                        } else if (diffDays > 0) {
                                          return `Hạn: Còn ${diffDays} ngày`;
                                        } else {
                                          return `Hạn: Quá hạn ${Math.abs(diffDays)} ngày`;
                                        }
                                      } catch (e) {
                                        return 'Hạn: Chưa đặt';
                                      }
                                    })()}
                                  </div>

                                  {/* Shortened Indicator Buttons for Groups */}
                                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                    {/* ===========================================================================
                                        POPOVER NHÓM LT (Liên Thông) — Các nút mở công cụ:
                                        Duyệt (Approval), Chi phí (Cost), Vật tư (Material)
                                        =========================================================================== */}
                                    {/* 1. LT (Liên Thông) Badge */}
                                    {(task.isApprovalEnabled === true || task.isCostEnabled === true || task.isMaterialEnabled === true) && (
                                      <div className="relative inline-block">
                                      <button
                                        type="button"
                                        disabled={task.status === 'completed'}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setActivePopover(activePopover?.taskId === task.id && activePopover?.group === 'LT' ? null : { taskId: task.id, group: 'LT' });
                                        }}
                                        className="bg-[#e8efff] hover:bg-[#d6e2ff] border border-[#bcd0ff] text-[#0d47c9] text-[8.5px] font-black px-1.5 py-0.5 rounded transition duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:border-slate-700 disabled:text-slate-500 select-none"
                                        title={task.status === 'completed' ? "Công việc đã hoàn thành" : "Công cụ liên thông"}
                                      >
                                        LIÊN THÔNG
                                      </button>
                                      
                                      {activePopover?.taskId === task.id && activePopover?.group === 'LT' && (
                                        <>
                                          <div 
                                            className="fixed inset-0 z-[90] bg-transparent cursor-default" 
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setActivePopover(null);
                                            }}
                                          />
                                          <div 
                                            className="absolute top-full mt-1.5 left-0 z-[100] bg-slate-900 border border-slate-800/95 rounded-xl p-2 w-52 shadow-2xl space-y-1 text-left"
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                          <div className="px-1.5 py-0.5 border-b border-white/5 pb-1 mb-1 flex items-center justify-between">
                                            <span className="text-[8px] uppercase tracking-wider text-slate-500 font-bold">Công cụ liên thông</span>
                                            <span className="bg-[#e8efff] text-[#0d47c9] text-[7.5px] px-1 rounded-sm border border-[#bcd0ff] font-mono">LIÊN THÔNG</span>
                                          </div>
                                          
                                          {task.status === 'todo' ? (
                                            <div className="p-2 text-center text-[9px] text-slate-400 leading-normal">
                                              Các công cụ liên thông sẽ khả dụng sau khi chuyển sang <span className="text-[#0d47c9] font-bold">Đang làm</span>.
                                            </div>
                                          ) : (
                                            <>
                                              {/* Button: Yêu cầu phê duyệt */}
                                              {(() => {
                                                const isCompleted = task.status === 'completed';
                                                const isApprovalLocked = task.isApprovalRequired === true && task.status === 'reviewing';
                                                // Công cụ liên thông: chỉ mở được khi có quyền "Công cụ Phê duyệt" (Quyền Dự Án) — trước đây nút luôn bấm được, đến lúc gửi mới bị từ chối
                                                const coQuyenPheDuyet = canOn('openToolApproval', projects.find(p => p.id === task.projectId), task);
                                                const isApprovalEnabled = task.isApprovalEnabled !== false && !isApprovalLocked && !isCompleted && coQuyenPheDuyet;
                                                
                                                let btnLabel = "Yêu cầu phê duyệt";
                                                let btnColor = "text-[#0d47c9] hover:bg-[#d6e2ff]";
                                                let btnIcon = <Shield className="w-3.5 h-3.5 text-[#0d47c9]" />;
                                                
                                                if (isCompleted) {
                                                  btnLabel = "Hoàn thành";
                                                  btnColor = "text-emerald-400 cursor-not-allowed bg-emerald-950/10";
                                                  btnIcon = <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />;
                                                } else if (isApprovalLocked) {
                                                  btnLabel = "Chờ duyệt...";
                                                  btnColor = "text-[#0d47c9] animate-pulse cursor-not-allowed bg-[#e8efff]";
                                                  btnIcon = <Shield className="w-3.5 h-3.5 text-[#0d47c9]" />;
                                                } else if (!isApprovalEnabled) {
                                                  btnColor = "text-slate-600 cursor-not-allowed";
                                                }
                                                
                                                return (
                                                  <button
                                                    type="button"
                                                    disabled={isCompleted || !isApprovalEnabled || isApprovalLocked}
                                                    title={!coQuyenPheDuyet ? 'Bạn không có quyền dùng Công cụ Phê duyệt (Quyền Dự Án → Công cụ liên thông)' : undefined}
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setActivePopover(null);
                                                      if (isApprovalEnabled && !isApprovalLocked && !isCompleted) {
                                                        const proj = projects.find(p => p.id === task.projectId);
                                                        if (proj) {
                                                          setSelectedProjectId(task.projectId!);
                                                          setConnectedTaskId(task.id);
                                                          setActiveConnectedTool('approval');
                                                          setCtApprovalSubject(`Yêu cầu phê duyệt cho công trình: ${proj.name}`);
                                                        }
                                                      }
                                                    }}
                                                    className={`w-full text-left px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-colors ${btnColor}`}
                                                  >
                                                    {btnIcon}
                                                    <span>{btnLabel}</span>
                                                  </button>
                                                );
                                              })()}

                                              {/* Button: Đề xuất chi phí */}
                                              {(() => {
                                                const coQuyenChiPhi = canOn('openToolCost', projects.find(p => p.id === task.projectId), task);
                                                const isCostEnabled = task.isCostEnabled !== false && task.status !== 'completed' && coQuyenChiPhi;
                                                return (
                                                  <button
                                                    type="button"
                                                    disabled={!isCostEnabled}
                                                    title={!coQuyenChiPhi ? 'Bạn không có quyền dùng Công cụ Chi phí (Quyền Dự Án → Công cụ liên thông)' : undefined}
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setActivePopover(null);
                                                      if (isCostEnabled) {
                                                        setSelectedProjectId(task.projectId!);
                                                        setConnectedTaskId(task.id);
                                                        setActiveConnectedTool('cost');
                                                        setCtCostType('expense-advance');
                                                      }
                                                    }}
                                                    className={`w-full text-left px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-colors ${
                                                      isCostEnabled 
                                                        ? 'text-emerald-400 hover:bg-emerald-500/10 cursor-pointer' 
                                                        : 'text-slate-600 cursor-not-allowed'
                                                    }`}
                                                  >
                                                    <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                                                    <span>Đề xuất chi phí</span>
                                                  </button>
                                                );
                                              })()}

                                              {/* Button: Đề xuất vật tư */}
                                              {(() => {
                                                const coQuyenVatTu = canOn('openToolMaterial', projects.find(p => p.id === task.projectId), task);
                                                const isMaterialEnabled = task.isMaterialEnabled !== false && task.status !== 'completed' && coQuyenVatTu;
                                                return (
                                                  <button
                                                    type="button"
                                                    disabled={!isMaterialEnabled}
                                                    title={!coQuyenVatTu ? 'Bạn không có quyền dùng Công cụ Vật tư (Quyền Dự Án → Công cụ liên thông)' : undefined}
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setActivePopover(null);
                                                      if (isMaterialEnabled) {
                                                        setSelectedProjectId(task.projectId!);
                                                        setConnectedTaskId(task.id);
                                                        setActiveConnectedTool('material');
                                                      }
                                                    }}
                                                    className={`w-full text-left px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-colors ${
                                                      isMaterialEnabled 
                                                        ? 'text-amber-400 hover:bg-amber-500/10 cursor-pointer' 
                                                        : 'text-slate-600 cursor-not-allowed'
                                                    }`}
                                                  >
                                                    <Zap className="w-3.5 h-3.5 text-amber-400" />
                                                    <span>Đề xuất vật tư</span>
                                                  </button>
                                                );
                                              })()}
                                            </>
                                          )}
                                        </div>
                                       </>
                                      )}
                                    </div>
                                    )}

                                    {/* ===========================================================================
                                        POPOVER NHÓM HS (Hồ Sơ Dự Án) — Các nút mở:
                                        Báo giá (Quote), Hợp đồng (Contract), Nghiệm thu (Acceptance), Thanh lý (Liquidation), Hồ sơ pháp lý (Legal)
                                        =========================================================================== */}
                                    {/* 2. HS (Hồ Sơ Dự Án) Badge */}
                                    {task.isDocGenerationEnabled === true && (
                                      <div className="relative inline-block">
                                      <button
                                        type="button"
                                        disabled={task.status === 'completed'}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setActivePopover(activePopover?.taskId === task.id && activePopover?.group === 'HS' ? null : { taskId: task.id, group: 'HS' });
                                        }}
                                        className="bg-[#e8efff] hover:bg-[#d6e2ff] border border-[#bcd0ff] text-[#0d47c9] text-[8.5px] font-black px-1.5 py-0.5 rounded transition duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:border-slate-700 disabled:text-slate-500 select-none"
                                        title={task.status === 'completed' ? "Công việc đã hoàn thành" : "Hồ sơ dự án"}
                                      >
                                        HỒ SƠ
                                      </button>
                                      
                                      {activePopover?.taskId === task.id && activePopover?.group === 'HS' && (
                                        <>
                                          <div 
                                            className="fixed inset-0 z-[90] bg-transparent cursor-default" 
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setActivePopover(null);
                                            }}
                                          />
                                          <div 
                                            className="absolute top-full mt-1.5 left-0 z-[100] bg-slate-900 border border-slate-800/95 rounded-xl p-2 w-52 shadow-2xl space-y-1 text-left"
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                          <div className="px-1.5 py-0.5 border-b border-white/5 pb-1 mb-1 flex items-center justify-between">
                                            <span className="text-[8px] uppercase tracking-wider text-[#0d47c9] font-bold">Hồ sơ dự án</span>
                                            <span className="bg-[#e8efff] text-[#0d47c9] text-[7.5px] px-1 rounded-sm border border-[#bcd0ff] font-mono">HỒ SƠ</span>
                                          </div>
                                          
                                          {(() => {
                                            const projectArchivedQuotes = archivedQuotesList.filter(q => 
                                              q.projectId === selectedProject.id && 
                                              !q.config?.appendix &&   // bỏ phụ lục hợp đồng
                                              ((!!q._sectorType && (q._sectorType === selectedProject.type || quoteSectorsOfType(selectedProject.type).includes(q._sectorType))) || (!q._sectorType && selectedProject.type === 'general'))
                                            );
                                            const latestArchivedQuote = projectArchivedQuotes.length > 0 ? projectArchivedQuotes[projectArchivedQuotes.length - 1] : null;
                                            const hasQuoteFile = latestArchivedQuote;

                                            // Tính trạng thái hồ sơ (luôn tính, kể cả khi chưa có báo giá)
                                              let quoteStatusText = "Chưa Lập";
                                              let quoteStatusColor = "text-slate-600 bg-slate-50";
                                              if (hasQuoteFile) {
                                                if (latestArchivedQuote.isApproved) {
                                                  quoteStatusText = "Đã Duyệt";
                                                  quoteStatusColor = "text-emerald-700 bg-emerald-50";
                                                } else {
                                                  quoteStatusText = "Chờ Duyệt";
                                                  quoteStatusColor = "text-amber-700 bg-amber-50";
                                                }
                                              }

                                              let contractStatusText = "Chưa Lập";
                                              let contractStatusColor = "text-slate-600 bg-slate-50";
                                              if (hasQuoteFile) {
                                                if (!latestArchivedQuote.isApproved) {
                                                  contractStatusText = "Chờ Duyệt";
                                                  contractStatusColor = "text-amber-700 bg-amber-50";
                                                } else if (latestArchivedQuote.contractHtml) {
                                                  if (latestArchivedQuote.contractApproved) {
                                                    contractStatusText = "Đã Duyệt";
                                                    contractStatusColor = "text-emerald-700 bg-emerald-50";
                                                  } else {
                                                    contractStatusText = "Chờ Duyệt";
                                                    contractStatusColor = "text-amber-700 bg-amber-50";
                                                  }
                                                } else {
                                                  // BG đã duyệt nhưng HĐ chưa lưu/tạo → vẫn "Chờ Duyệt", không phải "Chưa Lập"
                                                  contractStatusText = "Chờ Duyệt";
                                                  contractStatusColor = "text-amber-700 bg-amber-50";
                                                }
                                              }

                                              let acceptanceStatusText = "Chưa Lập";
                                              let acceptanceStatusColor = "text-slate-600 bg-slate-50";
                                              if (hasQuoteFile) {
                                                if (!latestArchivedQuote.isApproved) {
                                                  acceptanceStatusText = "Chờ Duyệt";
                                                  acceptanceStatusColor = "text-amber-700 bg-amber-50";
                                                } else if (latestArchivedQuote.acceptanceHtml) {
                                                  if (latestArchivedQuote.acceptanceApproved) {
                                                    acceptanceStatusText = "Đã Duyệt";
                                                    acceptanceStatusColor = "text-emerald-700 bg-emerald-50";
                                                  } else {
                                                    acceptanceStatusText = "Chờ Duyệt";
                                                    acceptanceStatusColor = "text-amber-700 bg-amber-50";
                                                  }
                                                } else {
                                                  // BG đã duyệt nhưng NT chưa lưu/tạo → vẫn "Chờ Duyệt"
                                                  acceptanceStatusText = "Chờ Duyệt";
                                                  acceptanceStatusColor = "text-amber-700 bg-amber-50";
                                                }
                                              }

                                              let liquidationStatusText = "Chưa Lập";
                                              let liquidationStatusColor = "text-slate-600 bg-slate-50";
                                              if (hasQuoteFile) {
                                                if (!latestArchivedQuote.isApproved) {
                                                  liquidationStatusText = "Chờ Duyệt";
                                                  liquidationStatusColor = "text-amber-700 bg-amber-50";
                                                } else if (latestArchivedQuote.liquidationHtml) {
                                                  if (latestArchivedQuote.liquidationApproved) {
                                                    liquidationStatusText = "Đã Duyệt";
                                                    liquidationStatusColor = "text-emerald-700 bg-emerald-50";
                                                  } else {
                                                    liquidationStatusText = "Chờ Duyệt";
                                                    liquidationStatusColor = "text-amber-700 bg-amber-50";
                                                  }
                                                } else {
                                                  // BG đã duyệt nhưng TL chưa lưu/tạo → vẫn "Chờ Duyệt"
                                                  liquidationStatusText = "Chờ Duyệt";
                                                  liquidationStatusColor = "text-amber-700 bg-amber-50";
                                                }
                                              }

                                              // Hồ Sơ Pháp Lý Dự Án: mặc định Chờ Duyệt (bản in tự sinh từ mẫu) → Đã Duyệt khi duyệt riêng
                                              let legalStatusText = "Chưa Lập";
                                              let legalStatusColor = "text-slate-600 bg-slate-50";
                                              if (hasQuoteFile) {
                                                if ((latestArchivedQuote as any).legalApproved) {
                                                  legalStatusText = "Đã Duyệt";
                                                  legalStatusColor = "text-emerald-700 bg-emerald-50";
                                                } else {
                                                  legalStatusText = "Chờ Duyệt";
                                                  legalStatusColor = "text-amber-700 bg-amber-50";
                                                }
                                              }

                                              // Khi Báo Giá chưa lập → khóa HĐ / Nghiệm thu / Thanh lý / Hồ sơ pháp lý
                                              const quoteLocked = quoteStatusText === 'Chưa Lập';
                                              // Lĩnh vực mới: mở thẳng báo giá / hợp đồng mới nhất của dự án (như Menu Hồ Sơ trong Công việc).
                                              // Lĩnh vực cũ giữ nguyên: chỉ mở màn lưu trữ.
                                              const goArchive = (docType?: 'quote' | 'contract') => {
                                                window.dispatchEvent(new CustomEvent('hl-switch-tab', {
                                                  detail: {
                                                    tab: sectorArchiveTab(selectedProject.type),
                                                    projectId: selectedProject.id,
                                                    customerId: selectedProject.customerId,
                                                    ...(docType && isCustomSector(selectedProject.type) ? { quotesSubTab: 'archive', docType } : {}),
                                                  },
                                                }));
                                                setActivePopover(null);
                                              };
                                              // Riêng Hồ Sơ Pháp Lý mở thẳng vào tab pháp lý của hồ sơ báo giá (giống Menu trong Công việc)
                                              const goLegalArchive = () => {
                                                window.dispatchEvent(new CustomEvent('hl-switch-tab', {
                                                  detail: {
                                                    tab: sectorArchiveTab(selectedProject.type),
                                                    projectId: selectedProject.id,
                                                    customerId: selectedProject.customerId,
                                                    quotesSubTab: 'archive',
                                                    docType: 'legal',
                                                  },
                                                }));
                                                setActivePopover(null);
                                              };

                                              return (
                                                <>
                                                  <button
                                                    type="button"
                                                    onClick={() => goArchive('quote')}
                                                    className="w-full text-left px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center justify-between transition-colors text-[#0d47c9] hover:bg-[#d6e2ff] cursor-pointer"
                                                  >
                                                    <div className="flex items-center gap-1.5">
                                                      <FileText className="w-3.5 h-3.5 text-[#0d47c9]" />
                                                      <span>Báo Giá</span>
                                                    </div>
                                                    <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded border border-slate-200 ${quoteStatusColor}`}>{quoteStatusText}</span>
                                                  </button>

                                                  <button
                                                    type="button"
                                                    onClick={() => goArchive('contract')}
                                                    disabled={quoteLocked}
                                                    className={`w-full text-left px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center justify-between transition-colors text-rose-400 hover:bg-rose-500/10 ${quoteLocked ? 'opacity-40 cursor-not-allowed pointer-events-none' : 'cursor-pointer'}`}
                                                  >
                                                    <div className="flex items-center gap-1.5">
                                                      <Briefcase className="w-3.5 h-3.5 text-rose-400" />
                                                      <span>Hợp Đồng</span>
                                                    </div>
                                                    <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded border border-slate-200 ${contractStatusColor}`}>{contractStatusText}</span>
                                                  </button>

                                                  {!isCustomSector(selectedProject.type) && (<>
                                                  <button
                                                    type="button"
                                                    onClick={() => goArchive()}
                                                    disabled={quoteLocked}
                                                    className={`w-full text-left px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center justify-between transition-colors text-emerald-400 hover:bg-emerald-500/10 ${quoteLocked ? 'opacity-40 cursor-not-allowed pointer-events-none' : 'cursor-pointer'}`}
                                                  >
                                                    <div className="flex items-center gap-1.5">
                                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                                      <span>Nghiệm Thu</span>
                                                    </div>
                                                    <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded border border-slate-200 ${acceptanceStatusColor}`}>{acceptanceStatusText}</span>
                                                  </button>

                                                  <button
                                                    type="button"
                                                    onClick={() => goArchive()}
                                                    disabled={quoteLocked}
                                                    className={`w-full text-left px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center justify-between transition-colors text-amber-400 hover:bg-amber-500/10 ${quoteLocked ? 'opacity-40 cursor-not-allowed pointer-events-none' : 'cursor-pointer'}`}
                                                  >
                                                    <div className="flex items-center gap-1.5">
                                                      <Award className="w-3.5 h-3.5 text-amber-400" />
                                                      <span>Thanh Lý</span>
                                                    </div>
                                                    <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded border border-slate-200 ${liquidationStatusColor}`}>{liquidationStatusText}</span>
                                                  </button>
                                                  </>)}

                                                  <button
                                                    type="button"
                                                    onClick={goLegalArchive}
                                                    disabled={quoteLocked && !isCustomSector(selectedProject.type)}
                                                    className={`w-full text-left px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center justify-between transition-colors text-[#0d47c9] hover:bg-[#d6e2ff] ${quoteLocked && !isCustomSector(selectedProject.type) ? 'opacity-40 cursor-not-allowed pointer-events-none' : 'cursor-pointer'}`}
                                                  >
                                                    <div className="flex items-center gap-1.5">
                                                      <Scale className="w-3.5 h-3.5 text-[#0d47c9]" />
                                                      <span>Hồ Sơ Pháp Lý</span>
                                                    </div>
                                                    {/* Lĩnh vực mới: hồ sơ pháp lý là kho tệp, không có trạng thái duyệt */}
                                                    {!isCustomSector(selectedProject.type) && <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded border border-slate-200 ${legalStatusColor}`}>{legalStatusText}</span>}
                                                  </button>
                                                </>
                                              );
                                          })()}
                                        </div>
                                       </>
                                      )}
                                    </div>
                                    )}

                                    {/* ===========================================================================
                                        POPOVER NHÓM TP (Thầu Phụ) — Nút điều hướng sang
                                        module Thầu phụ (onRedirectToSubcontractor) hoặc xem hợp đồng
                                        =========================================================================== */}
                                    {/* 3. TP (Thầu Phụ) Badge */}
                                    {task.isSubcontractorEnabled && task.subcontractorId && (
                                      <div className="relative inline-block">
                                        <button
                                          type="button"
                                          disabled={task.status === 'completed'}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setActivePopover(activePopover?.taskId === task.id && activePopover?.group === 'TP' ? null : { taskId: task.id, group: 'TP' });
                                          }}
                                          className="bg-orange-500/10 hover:bg-orange-500/25 border border-orange-500/25 text-orange-400 text-[8.5px] font-black px-1.5 py-0.5 rounded transition duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:border-slate-700 disabled:text-slate-500 select-none"
                                          title={task.status === 'completed' ? "Công việc đã hoàn thành" : "Menu Thầu Phụ"}
                                        >
                                          THẦU PHỤ
                                        </button>
                                        
                                        {activePopover?.taskId === task.id && activePopover?.group === 'TP' && (
                                          <>
                                            <div 
                                              className="fixed inset-0 z-[90] bg-transparent cursor-default" 
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setActivePopover(null);
                                              }}
                                            />
                                            <div 
                                              className="absolute top-full mt-1.5 left-0 z-[100] bg-slate-900 border border-slate-800/95 rounded-xl p-2 w-52 shadow-2xl space-y-1 text-left"
                                              onClick={(e) => e.stopPropagation()}
                                            >
                                            <div className="px-1.5 py-0.5 border-b border-white/5 pb-1 mb-1 flex items-center justify-between">
                                              <span className="text-[8px] uppercase tracking-wider text-orange-400 font-bold">Thầu phụ</span>
                                              <span className="bg-orange-500/15 text-orange-400 text-[7.5px] px-1 rounded-sm border border-orange-500/20 font-mono">THẦU PHỤ</span>
                                            </div>
                                            
                                            {(() => {
                                              const matchedContract = subcontractorContracts.find(q => q.taskId === task.id) || 
                                                                      subcontractorContracts.find(q => q.projectId === task.projectId && q.subcontractorId === task.subcontractorId);
                                              
                                              const statusNormalized = (matchedContract?.status || "").trim().toLowerCase();
                                              const isApproved = matchedContract && (
                                                statusNormalized === 'hoàn thành' || 
                                                matchedContract.isApproved === true
                                              );

                                              let contractStateText = "Chưa Lập";
                                              let contractStateColor = "text-rose-700 bg-rose-50";

                                              if (matchedContract) {
                                                if (isApproved) {
                                                  contractStateText = "Đã Duyệt";
                                                  contractStateColor = "text-emerald-700 bg-emerald-50";
                                                } else {
                                                  contractStateText = "Chưa Duyệt";
                                                  contractStateColor = "text-amber-700 bg-amber-50";
                                                }
                                              }

                                              return (
                                                <>
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setActivePopover(null);
                                                      
                                                      if (matchedContract) {
                                                        // Đã có HĐ → App.tsx sẽ redirect tới Lưu Trữ Hồ Sơ Thầu Phụ (Đường 2)
                                                        // Xóa hl_preselected_task_id còn sót lại từ lần bấm "Lập HĐ mới" trước đó
                                                        // (nếu không xóa, dự án nhiều thầu phụ có thể lẫn dữ liệu công việc cũ).
                                                        localStorage.removeItem('hl_preselected_task_id');
                                                        localStorage.setItem('hl_view_contract_id', matchedContract.id);
                                                      } else {
                                                        // Chưa có HĐ → set task ID để form Lập HĐ tự điền sẵn
                                                        // Xóa hl_view_contract_id còn sót lại từ lần xem HĐ khác trước đó — nếu
                                                        // không, QuotationSystem sẽ tự nạp nhầm hợp đồng cũ (kể cả đã duyệt)
                                                        // vào form đang lập cho thầu phụ mới, khiến hợp đồng mới bị khóa do
                                                        // "dính" trạng thái Đã Duyệt của hợp đồng thầu phụ trước.
                                                        localStorage.removeItem('hl_view_contract_id');
                                                        localStorage.setItem('hl_preselected_task_id', task.id);
                                                        window.dispatchEvent(new CustomEvent('hl-subcontractor-new-contract-requested', { detail: { taskId: task.id } }));
                                                      }

                                                      if (onRedirectToSubcontractor) {
                                                        onRedirectToSubcontractor(task.projectId || '', task.subcontractorId || '', task.name);
                                                      }
                                                    }}
                                                    className="w-full text-left px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center justify-between transition-colors text-orange-400 hover:bg-orange-500/10 cursor-pointer"
                                                  >
                                                    <div className="flex items-center gap-1.5">
                                                      <Briefcase className="w-3.5 h-3.5 text-orange-400" />
                                                      <span>HĐ Giao Khoán</span>
                                                    </div>
                                                    <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded border border-slate-200 ${contractStateColor}`}>{contractStateText}</span>
                                                  </button>

                                                  {isApproved && (
                                                    <button
                                                      type="button"
                                                      onClick={(e) => {
                                                        e.stopPropagation();
                                                        setActivePopover(null);
                                                        
                                                        // Open Task Detail modal AND pre-open subcontractor advance
                                                        localStorage.setItem('hl_open_subcontractor_advance', 'true');
                                                        setOverlayTaskId(task.id);
                                                      }}
                                                      className="w-full text-left px-2 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1.5 transition-colors text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                                                    >
                                                      <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                                                      <span>Đề Xuất Tạm Ứng</span>
                                                    </button>
                                                  )}
                                                </>
                                              );
                                            })()}
                                          </div>
                                         </>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                                <span className={`px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase border ${
                                  task.status === 'todo' ? 'bg-white text-slate-500 border-slate-300 shadow-sm' :
                                  task.status === 'doing' ? 'bg-white text-[#0d47c9] border-[#bcd0ff] shadow-sm' :
                                  task.status === 'reviewing' ? 'bg-white text-[#0d47c9] border-[#bcd0ff] shadow-sm' :
                                  task.status === 'completed' ? 'bg-white text-emerald-600 border-emerald-300 shadow-sm' :
                                  task.status === 'overdue' ? 'bg-white text-rose-600 border-rose-300 shadow-sm' :
                                  'bg-white text-slate-400 border-slate-300 shadow-sm'
                                }`}>
                                  {task.status === 'todo' ? 'Chưa làm' :
                                   task.status === 'doing' ? 'Đang làm' :
                                   task.status === 'reviewing' ? 'Chờ duyệt' :
                                   task.status === 'completed' ? 'Hoàn thành' :
                                   task.status === 'overdue' ? 'Trễ hạn' :
                                   'Chưa làm'}
                                </span>

                                <div className="relative">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const r = e.currentTarget.getBoundingClientRect();
                                      const right = Math.max(8, window.innerWidth - r.right);
                                      // Dưới nút còn < 130px (menu cao ~90px) → mở lên phía trên nút
                                      setTaskMenuPos(window.innerHeight - r.bottom < 130 ? { bottom: window.innerHeight - r.top + 6, right } : { top: r.bottom + 6, right });
                                      setOpenMenuTaskId(openMenuTaskId === task.id ? null : task.id);
                                    }}
                                    className="p-1 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-300 rounded border border-slate-800 transition duration-150 cursor-pointer flex items-center justify-center"
                                    title="Thao tác"
                                  >
                                    <MoreVertical className="w-3.5 h-3.5" />
                                  </button>
                                  
                                  {openMenuTaskId === task.id && (
                                    <>
                                      <div 
                                        className="fixed inset-0 z-[80] bg-transparent cursor-default" 
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setOpenMenuTaskId(null);
                                        }}
                                      />
                                      <div 
                                        className="fixed z-[90] bg-slate-900 border border-slate-800/95 rounded-xl p-1.5 w-40 shadow-2xl space-y-1 text-left"
                                        style={taskMenuPos ?? { top: 0, right: 8 }}
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {canOn('editTask', selectedProject, task) && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            if (!canOn('editTask', selectedProject, task)) {
                                              addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền SỬA công việc con.', type: 'error' });
                                              return;
                                            }
                                            handleStartEditSubTask(task);
                                          }}
                                          className="w-full text-left px-2.5 py-1.5 rounded-xl text-[10.5px] font-bold flex items-center gap-2 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer transition-colors"
                                        >
                                          <Edit2 className="w-3.5 h-3.5 text-[#0d47c9]" />
                                          Sửa công việc
                                        </button>
                                        )}

                                        {onDeleteTask && canOn('deleteTask', selectedProject, task) && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setOpenMenuTaskId(null);
                                              setConfirmDialog({
                                                title: 'Xác nhận xóa công việc con',
                                                message: `Bạn có chắc chắn muốn xóa công việc con "${task.name}" này không? Toàn bộ hồ sơ liên thông của công việc này sẽ bị xóa bỏ hoàn toàn và không thể hoàn tác.`,
                                                onConfirm: () => {
                                                  onDeleteTask(task.id);
                                                },
                                                confirmText: 'Xóa ngay',
                                                cancelText: 'Hủy bỏ'
                                              });
                                            }}
                                            className="w-full text-left px-2.5 py-1.5 rounded-xl text-[10.5px] font-bold flex items-center gap-2 text-rose-400 hover:bg-rose-500/10 cursor-pointer transition-colors"
                                          >
                                            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                                            Xóa công việc
                                          </button>
                                        )}
                                      </div>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                          </>
                        );
                      })()}
                    </div>
                  </div>

                </div>

              </div>
            </div>

          </div>
        </div>
      )}

      {/* ===========================================================================
          SECTION 3: MODAL WORKFLOW AUTOMATION (Cài đặt tự động hóa cột Kanban)
          Mở khi showAutoWorkflowModal === true
          Chứa: Tabs (Giao việc/Chuyển cột/Duyệt/Subtask/Cộng sự/Kiểu chữ), logic updateColAutomation
          =========================================================================== */}
      {/* 2.5 WORKFLOW AUTOMATION MODAL */}
      {showAutoWorkflowModal && (() => {
        const activeCol = columns.find(c => c.id === activeWorkflowColId);
        // Quy trình "Cập nhật trạng thái" (statusSet) và "Kiểu văn bản" (textStyle)
        // LUÔN kích hoạt trên mọi cột — không cho phép tắt (luôn trả true) để đúng
        // yêu cầu "mặc định luôn bật".
        const alwaysOnAutomation = selectedActionType === 'statusSet' || selectedActionType === 'textStyle';
        const isActionActive = activeCol?.automation
          ? (alwaysOnAutomation ? true
            : selectedActionType === 'assignee' ? !!activeCol.automation.assignId
            : selectedActionType === 'status' ? !!activeCol.automation.statusUpdate
            : selectedActionType === 'noDeadline' ? !!activeCol.automation.noDeadline
            : selectedActionType === 'completedDate' ? !!activeCol.automation.setCompletedDate
            : selectedActionType === 'approval' ? (!!activeCol.automation.approvalRole && activeCol.automation.approvalRole !== 'none')
            : selectedActionType === 'subtask' ? (!!activeCol.automation.subtaskTitle || (activeCol.automation.subtaskTitles && activeCol.automation.subtaskTitles.some(t => !!t)))
            : false)
          : false;

        const actionsConfig = {
          assignee: {
            title: 'Giao cho người thực hiện',
            description: 'Chỉ định lại PM quản lý hoặc người phụ trách.',
            helpText: 'Dự án sẽ tự động bàn giao tài khoản phụ trách chính (PM) sang thành viên được chọn dưới đây khi chuyển tới giai đoạn này.',
            icon: User,
            iconBg: 'bg-[#e8efff] border border-[#bcd0ff]',
            iconColor: 'text-[#0d47c9]',
            isActive: (auto: any) => !!auto?.assignId,
          },
          statusSet: {
            title: 'Cập nhật trạng thái',
            description: 'Tự động đổi trạng thái dự án khi kéo thẻ vào cột.',
            helpText: 'Dự án sẽ tự động cập nhật trạng thái (Đang triển khai / Tạm ngưng / Hoàn thành / Đang Bảo Trì / Đã Hủy) khi thẻ công trình được kéo vào phân đoạn này. Quy trình này LUÔN được kích hoạt trên mọi cột với giá trị mặc định "Đang triển khai" — bạn chỉ việc chọn giá trị phù hợp cho từng cột.',
            icon: ListTodo,
            iconBg: 'bg-[#e8efff] border border-[#bcd0ff]',
            iconColor: 'text-[#0d47c9]',
            isActive: (auto: any) => !!auto?.statusSet,
          },
          status: {
            title: 'Chuyển cột khi hoàn thành',
            description: 'Tự động chuyển dự án sang phân đoạn khác khi hoàn thành.',
            helpText: 'Hệ thống sẽ tự động chuyển thẻ dự án này sang cột/giai đoạn được chỉ định dưới đây khi toàn bộ các công việc con hiện có hoàn thành (Ví dụ: Đạt mốc 2/2, 3/3, ... việc con hoàn tất).',
            icon: ArrowRight,
            iconBg: 'bg-[#e8efff] border border-[#bcd0ff]',
            iconColor: 'text-[#0d47c9]',
            isActive: (auto: any) => !!auto?.statusUpdate,
          },
          noDeadline: {
            title: 'Không tính thời hạn',
            description: 'Thẻ ở cột này không hiện trễ hẹn / số ngày còn lại.',
            helpText: 'Dùng cho cột đã xong việc (VD: Hoàn thành). Khi bật, thẻ dự án nằm trong cột này sẽ không còn hiện "Trễ n ngày" hay "Còn n ngày" dù đã quá thời hạn.',
            icon: Clock,
            iconBg: 'bg-[#e8efff] border border-[#bcd0ff]',
            iconColor: 'text-[#0d47c9]',
            isActive: (auto: any) => !!auto?.noDeadline,
          },
          completedDate: {
            title: 'Ghi ngày hoàn thành dự án',
            description: 'Kéo thẻ vào cột này là dự án được tính hoàn thành tại ngày giờ đó.',
            helpText: 'Ngày giờ kéo thẻ vào cột được lưu làm "Ngày hoàn thành dự án". Kéo lùi thẻ về cột trước thì ngày này được xóa; chuyển tiếp sang cột sau (VD Bảo hành) thì giữ nguyên.',
            icon: CheckCircle2,
            iconBg: 'bg-[#e8efff] border border-[#bcd0ff]',
            iconColor: 'text-[#0d47c9]',
            isActive: (auto: any) => !!auto?.setCompletedDate,
          },
          textStyle: {
            title: 'Kiểu văn bản',
            description: 'Tự động cập nhật định dạng chữ của thẻ Dự Án.',
            helpText: 'Dự án sẽ tự động thay đổi kiểu chữ (in đậm, in nghiêng, gạch giữa) và màu sắc của thẻ khi di chuyển vào phân đoạn này. Quy trình này LUÔN kích hoạt trên mọi cột — mặc định In đậm và không thay đổi màu chữ; bạn chỉ việc điều chỉnh thêm định dạng cho từng cột.',
            icon: Type,
            iconBg: 'bg-[#e8efff] border border-[#bcd0ff]',
            iconColor: 'text-[#0d47c9]',
            isActive: (auto: any) => auto?.textStyleStyleItalic !== undefined || auto?.textStyleStyleBold !== undefined || auto?.textStyleStyleStrike !== undefined || auto?.textStyleStyleColor !== undefined,
          },
          approval: {
            title: 'Gửi yêu cầu phê duyệt',
            description: 'Kích hoạt tờ trình duyệt cấp quản lý tối cao.',
            helpText: 'Tự động gửi thông tin và đề xuất trạng thái chờ Ban Giám Đốc hoặc Kế Toán Trưởng phê duyệt liên thông.',
            icon: Shield,
            iconBg: 'bg-[#e8efff] border border-[#bcd0ff]',
            iconColor: 'text-[#0d47c9]',
            isActive: (auto: any) => !!auto?.approvalRole && auto.approvalRole !== 'none',
          },
          subtask: {
            title: 'Thêm công việc con',
            description: 'Tạo công việc độc lập tự kích hoạt trong xưởng.',
            helpText: 'Tự động bổ nhiệm thêm các tác vụ thi công phụ trực thuộc hồ sơ công trình hiện tại.',
            icon: Plus,
            iconBg: 'bg-[#e8efff] border border-[#bcd0ff]',
            iconColor: 'text-[#0d47c9]',
            isActive: (auto: any) => !!auto?.subtaskTitle || (auto?.subtaskTitles && auto.subtaskTitles.some((t: any) => !!t)),
          },
        };

        const handleToggleAction = () => {
          if (!activeWorkflowColId) return;
          const col = columns.find(c => c.id === activeWorkflowColId);
          if (!col) return;

          const updates: Partial<NonNullable<KanbanColumn['automation']>> = {};

          // 2 quy trình mặc định ("Cập nhật trạng thái" & "Kiểu văn bản") không bao giờ
          // tắt — chỉ cập nhật giá trị theo cấu hình hiện tại.
          if (alwaysOnAutomation) {
            const currentAuto = activeCol?.automation || { type: 'none' as const };
            if (selectedActionType === 'statusSet') {
              updateColAutomation(activeWorkflowColId, { statusSet: currentAuto.statusSet || STATUS_SET_DEFAULT });
            } else {
              updateColAutomation(activeWorkflowColId, {
                textStyleStyleBold: currentAuto.textStyleStyleBold !== undefined ? currentAuto.textStyleStyleBold : true,
                textStyleStyleItalic: currentAuto.textStyleStyleItalic,
                textStyleStyleStrike: currentAuto.textStyleStyleStrike,
                textStyleStyleColor: currentAuto.textStyleStyleColor || '',
              });
            }
            return;
          }

          if (isActionActive) {
            // Deactivate
            if (selectedActionType === 'assignee') updates.assignId = undefined;
            else if (selectedActionType === 'noDeadline') updates.noDeadline = false;
            else if (selectedActionType === 'completedDate') updates.setCompletedDate = false;
            else if (selectedActionType === 'status') updates.statusUpdate = undefined;
            else if (selectedActionType === 'approval') updates.approvalRole = 'none';
            else if (selectedActionType === 'subtask') {
              updates.subtaskTitle = undefined;
              updates.subtaskTitles = undefined;
            }
          } else {
            // Activate with default value
            if (selectedActionType === 'assignee') updates.assignId = employees[0]?.id || 'emp_3';
            else if (selectedActionType === 'noDeadline') updates.noDeadline = true;
            else if (selectedActionType === 'completedDate') updates.setCompletedDate = true;
            else if (selectedActionType === 'status') updates.statusUpdate = findDoneColumnId() || columns[columns.length - 1]?.id || 'col_done';
            else if (selectedActionType === 'approval') updates.approvalRole = 'director';
            else if (selectedActionType === 'subtask') {
              updates.subtaskTitle = 'Khảo sát hiện trạng công xưởng thực tế';
              updates.subtaskTitles = ['Khảo sát hiện trạng công xưởng thực tế'];
            }
          }

          updateColAutomation(activeWorkflowColId, updates);
        };

        const handleResetAllInColumn = () => {
          if (!activeWorkflowColId) return;
          setConfirmDialog({
            title: 'Khôi phục cài đặt cột',
            message: `Bạn có chắc muốn xóa sạch toàn bộ quy tắc tự động cho cột phân đoạn này không?`,
            onConfirm: () => {
              const updated = columns.map(c => {
                if (c.id === activeWorkflowColId) {
                  return {
                    ...c,
                    automation: { type: 'none' as const }
                  };
                }
                return c;
              });
              saveColumns(updated);
              addToast({ title: '✅ Thành công', message: 'Đã khôi phục cài đặt cột về chế độ thủ công.', type: 'success' });
            },
            confirmText: 'Xóa quy tắc'
          });
        };

        const renderActionInputs = () => {
          if (!activeCol) return null;
          const auto: NonNullable<KanbanColumn['automation']> = activeCol.automation || { type: 'none' };

          switch (selectedActionType) {
            case 'assignee':
              return (
                <div className="space-y-2 text-left">
                  <label className="block text-slate-700 font-bold mb-1">Trưởng Dự Án phụ trách mới</label>
                  <select
                    value={auto.assignId || ''}
                    onChange={(e) => updateColAutomation(activeWorkflowColId, { assignId: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 outline-none cursor-pointer text-[11px]"
                  >
                    <option value="">-- Chọn cán bộ phụ trách --</option>
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.department} - {(emp.role || '').toUpperCase()})
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-500">
                    PM chịu quyền điều động xe, thợ cơ động gỗ gia công thực hiện bàn giao chi phối.
                  </p>
                </div>
              );

            case 'statusSet':
              return (
                <div className="space-y-2 text-left">
                  <label className="block text-slate-700 font-bold mb-1">Trạng thái dự án được cập nhật khi kéo thẻ vào cột</label>
                  <select
                    value={auto.statusSet || STATUS_SET_DEFAULT}
                    onChange={(e) => updateColAutomation(activeWorkflowColId, { statusSet: e.target.value as ProjectStatus })}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 outline-none cursor-pointer text-[11px]"
                  >
                    {STATUS_SET_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-500">
                    Khi thẻ dự án được kéo vào cột này, hệ thống sẽ tự động cập nhật trạng thái dự án thành <strong className="text-slate-700">{STATUS_SET_OPTIONS.find(o => o.value === (auto.statusSet || STATUS_SET_DEFAULT))?.label}</strong>.
                  </p>
                </div>
              );

            case 'status':
              return (
                <div className="space-y-2 text-left">
                  <label className="block text-slate-700 font-bold mb-1">Cột phân đoạn tự chuyển dự án sang</label>
                  <select
                    value={auto.statusUpdate || ''}
                    onChange={(e) => updateColAutomation(activeWorkflowColId, { statusUpdate: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 outline-none cursor-pointer text-[11px]"
                  >
                    <option value="">-- Chọn cột chuyển tới --</option>
                    {columns.filter(c => c.id !== activeWorkflowColId).map(col => (
                      <option key={col.id} value={col.id}>
                        {col.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-500">
                    Khi tất cả các công việc con của dự án đạt mốc hoàn thành (Ví dụ: 2/2, 3/3... việc con hoàn tất), hệ thống sẽ tự động dời thẻ sang Cột phân đoạn được chọn trên.
                  </p>
                </div>
              );

            case 'noDeadline':
              return (
                <div className="space-y-2 text-left">
                  <p className="text-[11px] text-slate-700">
                    {auto.noDeadline
                      ? 'Đang BẬT: thẻ dự án ở cột này không hiện trễ hẹn hay số ngày còn lại.'
                      : 'Đang TẮT: thẻ dự án ở cột này vẫn hiện số ngày còn lại / trễ hẹn như bình thường.'}
                  </p>
                  <p className="text-[10px] text-slate-500">Bấm nút Bật/Tắt phía trên để đổi. Thời hạn của dự án vẫn được giữ nguyên, chỉ không hiển thị khi thẻ nằm ở cột này.</p>
                </div>
              );

            case 'completedDate':
              return (
                <div className="space-y-2 text-left">
                  <p className="text-[11px] text-slate-700">
                    {auto.setCompletedDate
                      ? 'Đang BẬT: thẻ được kéo vào cột này sẽ ghi ngày giờ hoàn thành dự án.'
                      : 'Đang TẮT: cột này không ghi ngày hoàn thành.'}
                  </p>
                  <p className="text-[10px] text-slate-500">Bấm nút Bật/Tắt phía trên để đổi. Với thẻ đã nằm sẵn trong cột: mở menu ⋯ của cột, chọn "Đồng bộ theo cấu hình".</p>
                </div>
              );

            case 'approval':
              return (
                <div className="space-y-2 text-left">
                  <label className="block text-slate-700 font-bold mb-1">Trình phê duyệt chỉ tiêu</label>
                  <select
                    value={auto.approvalRole || 'director'}
                    onChange={(e) => updateColAutomation(activeWorkflowColId, { approvalRole: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 outline-none cursor-pointer text-[11px]"
                  >
                    <option value="director">Giám Đốc tối cao (Trương Hữu Long)</option>
                    <option value="accountant">Kế Toán chi phí (Lê Thị Mai)</option>
                    <option value="pm">Trưởng Dự Án chuyên bồi mẫu nội xưởng</option>
                  </select>
                </div>
              );

            case 'subtask': {
              const subtasks = [...(auto.subtaskTitles || [])];
              if (subtasks.length === 0 && auto.subtaskTitle) {
                subtasks.push(auto.subtaskTitle);
              }
              if (subtasks.length === 0) {
                subtasks.push('');
              }

              const handleSubtaskChange = (index: number, val: string) => {
                const updated = [...subtasks];
                updated[index] = val;
                updateColAutomation(activeWorkflowColId, {
                  subtaskTitle: updated[0] || '', // keep in sync with legacy
                  subtaskTitles: updated
                });
              };

              const handleAddSubtask = () => {
                const updated = [...subtasks, ''];
                const currentAutos = [...(auto.subtaskAutomations || [])];
                currentAutos.push({});
                updateColAutomation(activeWorkflowColId, { 
                  subtaskTitles: updated,
                  subtaskAutomations: currentAutos
                });
              };

              const handleRemoveSubtask = (index: number) => {
                let updated = subtasks.filter((_, i) => i !== index);
                if (updated.length === 0) {
                  updated = [''];
                }
                const currentAutos = (auto.subtaskAutomations || []).filter((_: any, i: number) => i !== index);
                updateColAutomation(activeWorkflowColId, {
                  subtaskTitle: updated[0] || '',
                  subtaskTitles: updated,
                  subtaskAutomations: currentAutos
                });
                if (activeSubtaskRuleIndex === index) {
                  setActiveSubtaskRuleIndex(null);
                } else if (activeSubtaskRuleIndex !== null && activeSubtaskRuleIndex > index) {
                  setActiveSubtaskRuleIndex(activeSubtaskRuleIndex - 1);
                }
              };

              const updateSubtaskAutomation = (subtaskIdx: number, subtaskUpdates: any) => {
                const currentAutos = [...(auto.subtaskAutomations || [])];
                while (currentAutos.length <= subtaskIdx) {
                  currentAutos.push({});
                }
                const currentItem = { ...currentAutos[subtaskIdx] };
                Object.entries(subtaskUpdates).forEach(([k, val]) => {
                  if (val === undefined) {
                    delete currentItem[k];
                  } else {
                    currentItem[k] = val;
                  }
                });
                currentAutos[subtaskIdx] = currentItem;
                updateColAutomation(activeWorkflowColId, {
                  subtaskAutomations: currentAutos
                });
              };

              return (
                <div className="space-y-3 text-left">
                  <div className="flex justify-between items-center bg-slate-50 p-2 rounded-xl border border-slate-300">
                    <span className="text-slate-700 font-bold text-xs uppercase tracking-wider">
                      Danh sách công việc con ({subtasks.length} công việc)
                    </span>
                    <button
                      type="button"
                      onClick={handleAddSubtask}
                      style={{ color: '#ffffff' }} className="flex items-center gap-1 bg-[#0d47c9] hover:bg-[#0a3aa8] font-bold text-[10px] px-2 py-1 rounded cursor-pointer transition-colors"
                    >
                      <Plus className="w-3" /> Thêm công việc
                    </button>
                  </div>
                  
                  <div className="space-y-2.5">
                    {subtasks.map((task, index) => {
                      const subtaskAuto = (auto.subtaskAutomations && auto.subtaskAutomations[index]) ? auto.subtaskAutomations[index] : {};
                      return (
                        <div key={index} className="space-y-1.5 p-2.5 rounded-xl border border-slate-300 bg-slate-50 transition-colors">
                          <div className="flex gap-2 items-center">
                            <span className="text-[10px] font-mono text-slate-500 bg-white w-5 h-5 flex items-center justify-center rounded-full shrink-0 font-bold">
                              {index + 1}
                            </span>
                            <input
                              type="text"
                              value={task}
                              onChange={(e) => handleSubtaskChange(index, e.target.value)}
                              placeholder={`Nhập nội dung công việc con thứ ${index + 1}...`}
                              className="flex-1 bg-white border border-slate-300 rounded-xl p-2 text-slate-900 outline-none text-[11px] focus:border-[#0d47c9] transition-colors"
                            />
                            
                            {/* Nút Quy Trình Tự Động Công Việc Con */}
                            <button
                              type="button"
                              onClick={() => setActiveSubtaskRuleIndex(activeSubtaskRuleIndex === index ? null : index)}
                              className={`p-1.5 rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 text-[10px] font-bold ${
                                activeSubtaskRuleIndex === index 
                                  ? 'bg-amber-500 border-amber-500/50 text-slate-950 shadow-md scale-[1.02]' 
                                  : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-600 hover:text-white'
                              }`}
                              title="Kiểm soát cấu hình Quy trình tự động"
                            >
                              <Zap className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Cấu hình tự động</span>
                            </button>

                            {subtasks.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveSubtask(index)}
                                className="p-1.5 hover:bg-red-500/10 text-slate-500 hover:text-red-400 rounded-xl transition-colors cursor-pointer shrink-0"
                                title="Xóa công việc này"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {/* Preview Badges for Configured Automation Details */}
                          {(() => {
                            const hasAssignee = !!subtaskAuto.assignId;
                            const hasApproval = subtaskAuto.isApprovalEnabled === true;
                            const hasCost = subtaskAuto.isCostEnabled === true;
                            const hasMaterial = subtaskAuto.isMaterialEnabled === true;
                            const hasDocs = subtaskAuto.isDocGenerationEnabled === true;
                            const hasSubcontractor = subtaskAuto.isSubcontractorEnabled === true;
                            const hasCheck = subtaskAuto.checklistTexts && subtaskAuto.checklistTexts.length > 0;

                            if (!hasAssignee && !hasApproval && !hasCost && !hasMaterial && !hasDocs && !hasSubcontractor && !hasCheck) return null;

                            return (
                              <div className="flex flex-wrap gap-1.5 items-center px-7 text-[9.5px] text-slate-600 select-none pb-1">
                                {hasAssignee && (
                                  <span className="text-[#0d47c9] bg-[#e8efff] border border-[#bcd0ff] px-2 py-0.5 rounded font-extrabold flex items-center gap-1">
                                    👤 Thợ: {employees.find(e => e.id === subtaskAuto.assignId)?.name || 'Mặc định'}
                                  </span>
                                )}
                                {hasApproval && (
                                  <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded font-extrabold flex items-center gap-1 animate-pulse">
                                    🛡️ {subtaskAuto.isApprovalRequired === true ? 'Phê duyệt bắt buộc' : 'Có phê duyệt'}
                                  </span>
                                )}
                                {hasCost && (
                                  <span className="text-[#0d47c9] bg-[#e8efff] border border-[#bcd0ff] px-2 py-0.5 rounded font-extrabold flex items-center gap-1">
                                    💵 Nhận chi phí
                                  </span>
                                )}
                                {hasMaterial && (
                                  <span className="text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded font-extrabold flex items-center gap-1">
                                    ⚡ Nhận vật tư
                                  </span>
                                )}
                                {hasDocs && (
                                  <span className="text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded font-extrabold flex items-center gap-1 font-mono">
                                    📄 Có hồ sơ
                                  </span>
                                )}
                                {hasSubcontractor && (
                                  <span className="text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded font-extrabold flex items-center gap-1">
                                    🔗 Thầu phụ
                                  </span>
                                )}
                                {hasCheck && (
                                  <span className="text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded font-extrabold">
                                    ✓ {subtaskAuto.checklistTexts.length} bước đo kiểm
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>

                  {/* POPUP OVERLAY FOR SUBTASK AUTOMATION (Cửa sổ cài đặt đè lên trên) */}
                  {activeSubtaskRuleIndex !== null && (() => {
                    const index = activeSubtaskRuleIndex;
                    const task = subtasks[index] || '';
                    const subtaskAuto = (auto.subtaskAutomations && auto.subtaskAutomations[index]) ? auto.subtaskAutomations[index] : {};
                    
                    return (
                      <div 
                        className="fixed inset-0 bg-black/80 backdrop-blur-xs flex items-center justify-center z-[70] p-4 overflow-y-auto animate-fade-in"
                        onClick={() => setActiveSubtaskRuleIndex(null)}
                      >
                        <div 
                          className="w-full max-w-4xl bg-white border border-slate-300 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95 duration-200"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {/* Modal Header */}
                          <div className="flex justify-between items-center bg-white p-4.5 border-b border-slate-300 shrink-0">
                            <div className="flex items-center gap-3">
                              <div className="p-2 bg-amber-500/10 rounded-xl border border-amber-500/20">
                                <Zap className="w-5 h-5 text-amber-600 animate-pulse" />
                              </div>
                              <div>
                                <h4 className="font-extrabold text-sm text-slate-900 uppercase tracking-wider">
                                  Cấu hình Quy trình tự động công việc con
                                </h4>
                                <p className="text-[10px] text-amber-600 font-bold uppercase tracking-wider mt-0.5">
                                  CÔNG VIỆC CON #{index + 1}: "{task || 'Công việc con'}"
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveSubtaskRuleIndex(null)}
                              className="p-1.5 hover:bg-slate-100 rounded-xl text-slate-600 hover:text-white transition-colors cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          {/* Modal Content */}
                          <div className="p-6 overflow-y-auto space-y-4 custom-scrollbar text-[11.5px] text-slate-700">
                            {/* Layout 2 cột giống Nhân sự công triển */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              {/* 1. Giao cho người thực hiện (Sử dụng cấu trúc avatar & select đè lên giống PM chính) */}
                              <div className="bg-white border border-slate-300 p-3 rounded-xl flex items-center gap-3 relative group hover:border-slate-400 transition-colors">
                                {(() => {
                                  const assignedEmp = employees.find(e => e.id === subtaskAuto.assignId);
                                  return (
                                    <>
                                      {/* Avatar tròn tương tác */}
                                      <div className="relative shrink-0 w-11 h-11">
                                        <UserAvatar employee={assignedEmp || null} size="lg" className={`shadow-md ${assignedEmp ? '' : 'opacity-50'}`} />
                                        <span className="absolute -bottom-1 -right-0.5 bg-white text-[#0d47c9] border border-slate-300 w-4.5 h-4.5 rounded-full flex items-center justify-center text-[9px] font-bold">
                                          ⚙️
                                        </span>
                                        {/* Select ẩn đè lên avatar */}
                                        <select
                                          value={subtaskAuto.assignId || ''}
                                          onChange={(e) => updateSubtaskAutomation(index, { assignId: e.target.value || undefined })}
                                          className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10"
                                          title="Nhấp vào avatar để thay đổi người thực hiện"
                                        >
                                          <option value="" className="bg-white text-slate-600">-- Chưa gán / Theo PM --</option>
                                          {employees.map(emp => (
                                            <option key={emp.id} value={emp.id} className="bg-white text-slate-700">
                                              {emp.name} ({emp.department})
                                            </option>
                                          ))}
                                        </select>
                                      </div>

                                      <div className="flex-1 min-w-0 text-left">
                                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-wider mb-0.5">NGƯỜI THỰC HIỆN CHÍNH</span>
                                        <SearchableEmployeeSelect
                                          value={subtaskAuto.assignId || ''}
                                          onChange={(val) => updateSubtaskAutomation(index, { assignId: val || undefined })}
                                          employees={employees}
                                          placeholder="Mặc định (Sử dụng PM)"
                                        />
                                        <span className="block text-[9.5px] text-slate-600 font-mono mt-1 truncate">
                                          {assignedEmp ? assignedEmp.department : 'Nhấp chọn để gán thợ...'}
                                        </span>
                                      </div>
                                    </>
                                  );
                                })()}
                              </div>

                            </div>

                            {/* Gửi yêu cầu phê duyệt */}
                            <div className="bg-white border border-slate-300 p-3.5 rounded-xl">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <Shield className={`w-4 h-4 ${subtaskAuto.isApprovalEnabled === true ? 'text-[#0d47c9]' : 'text-slate-600'}`} />
                                  <div>
                                    <span className="font-extrabold text-slate-700 text-[11px] block">Cấu hình Quy trình Phê duyệt</span>
                                    <span className="text-[9.5px] text-slate-600 block">Mở nút "Yêu cầu phê duyệt" & Bắt buộc duyệt đối với việc con này</span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const currentVal = subtaskAuto.isApprovalEnabled === true;
                                    updateSubtaskAutomation(index, { 
                                      isApprovalEnabled: !currentVal,
                                      isApprovalRequired: !currentVal,
                                      approvalRole: !currentVal ? 'director' : 'none',
                                      defaultApproverId: undefined
                                    });
                                  }}
                                  className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                                    subtaskAuto.isApprovalEnabled === true ? 'bg-[#0d47c9]' : 'subcontractor-toggle-orange-off'
                                  }`}
                                >
                                  <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                    subtaskAuto.isApprovalEnabled === true ? 'translate-x-4' : 'translate-x-0'
                                  }`} />
                                </button>
                              </div>
                              {subtaskAuto.isApprovalEnabled === true && (
                                <div className="mt-2.5 pt-2.5 border-t border-slate-300 space-y-1">
                                  <label className="block text-[9px] font-black text-rose-600 uppercase tracking-wider">Người phê duyệt mặc định <span className="text-rose-600">*</span>:</label>
                                  <SearchableEmployeeSelect
                                    value={subtaskAuto.defaultApproverId || ''}
                                    onChange={(val) => updateSubtaskAutomation(index, { defaultApproverId: val || undefined })}
                                    employees={employees}
                                    placeholder="-- Chọn người phê duyệt --"
                                    required
                                  />
                                </div>
                              )}
                            </div>

                            {/* Đề xuất chi phí */}
                            <div className="bg-white border border-slate-300 p-3.5 rounded-xl">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <DollarSign className={`w-4 h-4 ${subtaskAuto.isCostEnabled === true ? 'text-emerald-600' : 'text-slate-600'}`} />
                                  <div>
                                    <span className="font-extrabold text-slate-700 text-[11px] block">Cấu hình Đề xuất chi phí</span>
                                    <span className="text-[9.5px] text-slate-600 block">Mở/Đóng nút "Đề xuất chi phí" trong chi tiết công việc con</span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const currentVal = subtaskAuto.isCostEnabled === true;
                                    updateSubtaskAutomation(index, { 
                                      isCostEnabled: !currentVal,
                                      costApproverId: undefined,
                                      costSettlerId: undefined
                                    });
                                  }}
                                  className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                                    subtaskAuto.isCostEnabled === true ? 'bg-emerald-500' : 'subcontractor-toggle-orange-off'
                                  }`}
                                >
                                  <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                    subtaskAuto.isCostEnabled === true ? 'translate-x-4' : 'translate-x-0'
                                  }`} />
                                </button>
                              </div>
                              {subtaskAuto.isCostEnabled === true && (
                                <div className="mt-2.5 pt-2.5 border-t border-slate-300 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <div className="space-y-1">
                                    <label className="block text-[9px] font-black text-rose-600 uppercase tracking-wider">Người xét duyệt mặc định:</label>
                                    <SearchableEmployeeSelect
                                      value={subtaskAuto.costApproverId || ''}
                                      onChange={(val) => updateSubtaskAutomation(index, { costApproverId: val || undefined })}
                                      employees={employees}
                                      placeholder="-- Mặc định (Giám đốc / PM) --"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="block text-[9px] font-black text-rose-600 uppercase tracking-wider">Người quyết toán mặc định:</label>
                                    <SearchableEmployeeSelect
                                      value={subtaskAuto.costSettlerId || ''}
                                      onChange={(val) => updateSubtaskAutomation(index, { costSettlerId: val || undefined })}
                                      employees={employees}
                                      placeholder="-- Mặc định (Kế toán) --"
                                    />
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Đề xuất vật tư */}
                            <div className="bg-white border border-slate-300 p-3.5 rounded-xl">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <Zap className={`w-4 h-4 ${subtaskAuto.isMaterialEnabled === true ? 'text-amber-600' : 'text-slate-600'}`} />
                                  <div>
                                    <span className="font-extrabold text-slate-700 text-[11px] block">Cấu hình Đề xuất vật tư</span>
                                    <span className="text-[9.5px] text-slate-600 block">Mở/Đóng nút "Đề xuất vật tư" trong chi tiết công việc con</span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const currentVal = subtaskAuto.isMaterialEnabled === true;
                                    updateSubtaskAutomation(index, { 
                                      isMaterialEnabled: !currentVal,
                                      isMaterialSelfCoordinated: !currentVal ? true : undefined,
                                      materialCoordinatorId: undefined
                                    });
                                  }}
                                  className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                                    subtaskAuto.isMaterialEnabled === true ? 'bg-amber-500' : 'subcontractor-toggle-orange-off'
                                  }`}
                                >
                                  <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                    subtaskAuto.isMaterialEnabled === true ? 'translate-x-4' : 'translate-x-0'
                                  }`} />
                                </button>
                              </div>
                            </div>


                            {/* Hồ sơ công trình */}
                            <div className="bg-white border border-slate-300 p-3.5 rounded-xl">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <FileText className={`w-4 h-4 ${subtaskAuto.isDocGenerationEnabled === true ? 'text-rose-600' : 'text-slate-600'}`} />
                                  <div>
                                    <span className="font-extrabold text-slate-700 text-[11px] block">Hồ sơ công trình</span>
                                    <span className="text-[9.5px] text-slate-600 block">Mở bộ nút lưu trữ thiết kế</span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = subtaskAuto.isDocGenerationEnabled !== true;
                                    updateSubtaskAutomation(index, { isDocGenerationEnabled: next });
                                  }}
                                  className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                                    subtaskAuto.isDocGenerationEnabled === true ? 'bg-rose-500' : 'subcontractor-toggle-orange-off'
                                  }`}
                                >
                                  <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                    subtaskAuto.isDocGenerationEnabled === true ? 'translate-x-4' : 'translate-x-0'
                                  }`} />
                                </button>
                              </div>
                            </div>

                            {/* Liên kết Thầu phụ */}
                            <div className="bg-white border border-slate-300 p-3.5 rounded-xl">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <Link className={`w-4 h-4 ${subtaskAuto.isSubcontractorEnabled === true ? 'text-[#0d47c9]' : 'text-slate-600'}`} />
                                  <div>
                                    <span className="font-extrabold text-slate-700 text-[11px] block">Cấu hình Liên kết Thầu phụ</span>
                                    <span className="text-[9.5px] text-slate-600 block">Mở/Đóng nút "Liên kết Thầu phụ" trong chi tiết công việc con</span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const currentVal = subtaskAuto.isSubcontractorEnabled === true;
                                    updateSubtaskAutomation(index, { 
                                      isSubcontractorEnabled: !currentVal,
                                      subcontractorApproverId: undefined,
                                      subcontractorSettlerId: undefined
                                    });
                                  }}
                                  className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                                    subtaskAuto.isSubcontractorEnabled === true
                                      ? 'bg-orange-500'
                                      : 'subcontractor-toggle-orange-off'
                                  }`}
                                >
                                  <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                    subtaskAuto.isSubcontractorEnabled === true ? 'translate-x-4' : 'translate-x-0'
                                  }`} />
                                </button>
                              </div>
                              {subtaskAuto.isSubcontractorEnabled === true && (
                                <div className="mt-2.5 pt-2.5 border-t border-slate-300 space-y-3">
                                  {/* Dropdown chọn thầu phụ từ Supabase (accounting_subcontractors table) */}
                                  <div>
                                    <label className="block text-[#0d47c9] font-bold text-[9px] uppercase tracking-wider mb-1">Chọn Thầu Phụ từ Dữ Liệu Kế Toán:</label>
                                    <select
                                      value={subtaskAuto.subcontractorId || ''}
                                      onChange={(e) => {
                                        const subId = e.target.value;
                                        updateSubtaskAutomation(index, { subcontractorId: subId || undefined });
                                        const matched = subcontractors.find((s: any) => s.id === subId || s.code === subId);
                                        if (matched) {
                                          updateSubtaskAutomation(index, { subcontractorName: matched.name });
                                        } else {
                                          const fallbackSuppliers = [
                                            { code: 'NTN_2', name: 'Công ty Cổ phần Thép tiền chế Nam Trung Nam' },
                                            { code: 'XD_1', name: 'Tổ thợ hồ móng cứng Bảo Lộc - Đại diện chú Ba' },
                                            { code: 'KM_3', name: 'Thợ kính cường lực Kim Minh' }
                                          ];
                                          const fbMatched = fallbackSuppliers.find(s => s.code === subId);
                                          if (fbMatched) {
                                            updateSubtaskAutomation(index, { subcontractorName: fbMatched.name });
                                          }
                                        }
                                      }}
                                      className="w-full bg-white border border-slate-300 rounded p-2 text-slate-700 outline-none text-[10px] focus:border-[#0d47c9] font-medium"
                                    >
                                      <option value="">-- Chọn đối tác thầu phụ --</option>
                                      {subcontractors.map((sup: any) => (
                                        <option key={sup.code || sup.id} value={sup.code || sup.id}>
                                          {sup.name} ({sup.code || sup.id})
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  {/* Approver & Settler dropdowns (theo mẫu popup) */}
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="space-y-1">
                                      <label className="block text-[9px] font-black text-rose-600 uppercase tracking-wider">Người xét duyệt mặc định:</label>
                                      <SearchableEmployeeSelect
                                        value={subtaskAuto.subcontractorApproverId || ''}
                                        onChange={(val) => updateSubtaskAutomation(index, { subcontractorApproverId: val || undefined })}
                                        employees={employees}
                                        placeholder="-- Mặc định (Giám đốc) --"
                                      />
                                    </div>
                                    <div className="space-y-1">
                                      <label className="block text-[9px] font-black text-rose-600 uppercase tracking-wider">Người quyết toán mặc định:</label>
                                      <SearchableEmployeeSelect
                                        value={subtaskAuto.subcontractorSettlerId || ''}
                                        onChange={(val) => updateSubtaskAutomation(index, { subcontractorSettlerId: val || undefined })}
                                        employees={employees}
                                        placeholder="-- Mặc định (Kế toán) --"
                                      />
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Checklist / Đo kiểm */}
                            <div className="bg-white border border-slate-300 p-3.5 rounded-xl space-y-3">
                              <div className="flex items-center justify-between border-b border-slate-300 pb-2">
                                <div className="flex items-center gap-2">
                                  <CheckSquare className="w-4 h-4 text-amber-500 animate-pulse" />
                                  <div>
                                    <span className="font-extrabold text-slate-700 text-[11px] block text-left">Đầu mục đo kiểm / Checklist kỹ thuật</span>
                                    <span className="text-[9.5px] text-slate-600 block text-left">Các bước thợ thi công phải đo, kiểm tra thực tế, chụp ảnh đối chứng</span>
                                  </div>
                                </div>
                              </div>

                              {/* Danh sách các mục */}
                              {subtaskAuto.checklistTexts && subtaskAuto.checklistTexts.length > 0 ? (
                                <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
                                  {subtaskAuto.checklistTexts.map((chk: string, chkIdx: number) => {
                                    return (
                                      <div key={chkIdx} className="flex items-center justify-between bg-white border border-slate-300 px-2.5 py-1.5 rounded-xl text-slate-700 font-mono text-[9.5px]">
                                        <div className="flex items-center gap-2 truncate">
                                          <span className="text-[8px] font-bold bg-slate-100 text-slate-600 w-4 h-4 flex items-center justify-center rounded">
                                            {chkIdx + 1}
                                          </span>
                                          <span className="truncate">{chk}</span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const updated = (subtaskAuto.checklistTexts || []).filter((_: any, i: number) => i !== chkIdx);
                                            updateSubtaskAutomation(index, { checklistTexts: updated });
                                          }}
                                          className="text-slate-500 hover:text-rose-400 p-1 hover:bg-rose-950/20 rounded cursor-pointer transition-all shrink-0"
                                          title="Xóa mục này"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                <div className="text-center py-4 bg-slate-50 rounded-xl border border-dashed border-slate-300 text-slate-500 text-[10px]">
                                  Chưa có cấu hình checklist.
                                </div>
                              )}

                              {/* Thêm mới */}
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  id={`new_checklist_input_${index}`}
                                  placeholder="VD: Kiểm tra kích thước phủ bì cánh tủ..."
                                  className="flex-1 bg-white border border-slate-300 rounded-xl py-1.5 px-2.5 text-[10.5px] text-slate-700 placeholder-slate-400 outline-none focus:border-[#0d47c9] transition-colors"
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !isImeComposing(e)) {
                                      e.preventDefault();
                                      const inputEl = document.getElementById(`new_checklist_input_${index}`) as HTMLInputElement;
                                      if (inputEl && inputEl.value.trim()) {
                                        const currentText = inputEl.value.trim();
                                        const list = subtaskAuto.checklistTexts || [];
                                        if (!list.includes(currentText)) {
                                          updateSubtaskAutomation(index, { checklistTexts: [...list, currentText] });
                                        }
                                        inputEl.value = '';
                                      }
                                    }
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const inputEl = document.getElementById(`new_checklist_input_${index}`) as HTMLInputElement;
                                    if (inputEl && inputEl.value.trim()) {
                                      const currentText = inputEl.value.trim();
                                      const list = subtaskAuto.checklistTexts || [];
                                      if (!list.includes(currentText)) {
                                        updateSubtaskAutomation(index, { checklistTexts: [...list, currentText] });
                                      }
                                      inputEl.value = '';
                                    }
                                  }}
                                  style={{ color: '#ffffff' }} className="bg-[#0d47c9] hover:bg-[#0a3aa8] text-[10px] font-bold px-3 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <Plus className="w-3 h-3" /> Thêm
                                </button>
                              </div>
                            </div>

                            {/* NHIỆM VỤ CHI TIẾT cấu hình trước */}
                            <MissionConfigEditor
                              value={subtaskAuto.subTaskMissions || []}
                              onChange={(next) => updateSubtaskAutomation(index, { subTaskMissions: next })}
                              employees={employees}
                            />
                          </div>

                          {/* Modal Footer */}
                          <div className="bg-white px-5 py-3 border-t border-slate-300 flex justify-end shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                // Validate required conditional fields
                                if (subtaskAuto.isApprovalEnabled === true && !subtaskAuto.defaultApproverId) {
                                  addToast({ title: '⛔ Thiếu thông tin', message: 'Khi bật Cấu hình Quy trình Phê duyệt, vui lòng chọn Người phê duyệt mặc định.', type: 'error' });
                                  return;
                                }
                                setActiveSubtaskRuleIndex(null);
                              }}
                              style={{ color: '#ffffff' }} className="bg-[#0d47c9] hover:bg-[#0a3aa8] font-bold text-xs px-5 py-2 rounded-xl cursor-pointer transition-colors"
                            >
                              Lưu & Đóng cài đặt
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                  <p className="text-[10px] text-slate-500 italic mt-1">
                    * Hệ thống hỗ trợ tự động khởi tạo toàn bộ số lượng danh sách công việc con trên khi thẻ công trình di chuyển vào cột phân đoạn {activeCol?.name || ''}.
                  </p>
                </div>
              );
            }




            case 'textStyle':
              return (
                <div className="space-y-4 text-left">
                  <span className="block text-slate-700 font-bold mb-1">Cấu hình kiểu chữ & màu sắc cho công trình</span>
                  
                  <div className="p-4 bg-slate-50 border border-slate-300 rounded-xl space-y-4">
                    <div className="space-y-2.5">
                      <label className="block text-xs uppercase tracking-wider font-extrabold text-slate-600">Định dạng kiểu chữ (Đa tùy chọn)</label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {/* In Đậm là mặc định LUÔN bật — không cho phép tắt */}
                        <label className="flex items-center gap-2.5 bg-white border border-slate-300 p-3 rounded-xl select-none transition-colors cursor-not-allowed opacity-90">
                          <input
                            type="checkbox"
                            checked
                            readOnly
                            disabled
                            className="w-4 h-4 text-[#0d47c9] border-slate-300 bg-white rounded focus:ring-[#0d47c9] cursor-not-allowed"
                          />
                          <span className="font-bold text-[11px] text-slate-900">In Đậm (Bold)</span>
                          <span className="text-[8px] font-bold text-emerald-600 bg-emerald-500/10 border border-emerald-500/20 px-1 py-0.5 rounded">Mặc định</span>
                        </label>

                        <label className="flex items-center gap-2.5 bg-white border border-slate-300 p-3 rounded-xl cursor-pointer hover:border-slate-400 select-none transition-colors">
                          <input
                            type="checkbox"
                            checked={!!auto.textStyleStyleItalic}
                            onChange={(e) => updateColAutomation(activeWorkflowColId, { textStyleStyleItalic: e.target.checked })}
                            className="w-4 h-4 text-[#0d47c9] border-slate-300 bg-white rounded focus:ring-[#0d47c9] cursor-pointer"
                          />
                          <span className="italic text-[11px] text-slate-900">In Nghiêng (Italic)</span>
                        </label>

                        <label className="flex items-center gap-2.5 bg-white border border-slate-300 p-3 rounded-xl cursor-pointer hover:border-slate-400 select-none transition-colors">
                          <input
                            type="checkbox"
                            checked={!!auto.textStyleStyleStrike}
                            onChange={(e) => updateColAutomation(activeWorkflowColId, { textStyleStyleStrike: e.target.checked })}
                            className="w-4 h-4 text-[#0d47c9] border-slate-300 bg-white rounded focus:ring-[#0d47c9] cursor-pointer"
                          />
                          <span className="line-through text-[11px] text-slate-900">Gạch Giữa (Strike)</span>
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs uppercase tracking-wider font-extrabold text-slate-600">Màu sắc tiêu đề (5 màu cơ bản)</label>
                      <select
                        value={auto.textStyleStyleColor || ''}
                        onChange={(e) => updateColAutomation(activeWorkflowColId, { textStyleStyleColor: e.target.value })}
                        className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 outline-none cursor-pointer text-[11px]"
                      >
                        <option value="">🔘 Không thay đổi màu chữ (Mặc định)</option>
                        <option value="text-red-500">🔴 Đỏ (Red - Hoạt động mạnh)</option>
                        <option value="text-[#0d47c9]">🟠 Cam (Orange - Sáng tạo)</option>
                        <option value="text-emerald-500">🟢 Xanh lá (Green - Hoàn tất / An toàn)</option>
                        <option value="text-[#0d47c9]">🔵 Xanh dương (Blue - Thiết kế / Xây lắp)</option>
                        <option value="text-[#0d47c9]">🌸 Hồng (Pink - Đang chào thầu)</option>
                      </select>
                    </div>
                  </div>

                  <p className="text-[10px] text-slate-500 leading-normal">
                    * Kiểu văn bản tự động: Thiết lập các quy tắc phong cách chữ trên. Khi dự án được di chuyển qua cột phân đoạn này, hệ thống sẽ tự động cấu hình hiệu ứng kiểu chữ cho thẻ tiêu đề công trình tương ứng.
                  </p>
                </div>
              );

            default:
              return null;
          }
        };

        return (
          <div className="lolo-ui fixed inset-0 backdrop-blur-[2px] flex justify-end z-50 animate-fade-in" style={{ background: 'rgba(15,23,42,.5)' }} onClick={() => setShowAutoWorkflowModal(false)}>
            {/* Ngăn kéo quy trình tự động — chuẩn LoLo: nền trắng, xanh #0d47c9 cho mục đang chọn / đang bật */}
            <div 
              className="w-full max-w-[1536px] bg-white border-l border-slate-200 h-full flex flex-col text-slate-700 shadow-2xl overflow-hidden animate-slideLeft" 
              onClick={(e) => e.stopPropagation()}
            >
              
              {/* Modal Header */}
              <div className="flex justify-between items-center bg-white px-5 py-3.5 border-b border-slate-200 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-[#e8efff] rounded-xl border border-[#bcd0ff]">
                    <Zap className="w-5 h-5 text-[#0d47c9]" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-[15px] text-slate-900">
                      Quy trình tự động của cột
                    </h3>
                    <p className="text-[12px] text-slate-500 mt-0.5">
                      Cột <span className="text-[#0d47c9] font-bold">{activeCol?.name}</span> — chọn việc hệ thống tự làm khi thẻ dự án được kéo vào
                    </p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowAutoWorkflowModal(false)}
                  aria-label="Đóng"
                  className="p-1.5 hover:bg-slate-100 rounded-full text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Column horizontal selector bar */}
              <div className="bg-slate-50 px-5 py-2.5 border-b border-slate-200 flex flex-wrap gap-2 shrink-0 select-none">
                {columns.map(col => {
                  const isActive = col.id === activeWorkflowColId;
                  const count = [
                    col.automation?.assignId,
                    col.automation?.statusUpdate,
                    (col.automation?.textStyleStyleItalic || col.automation?.textStyleStyleBold || col.automation?.textStyleStyleStrike || col.automation?.textStyleStyleColor),
                    col.automation?.approvalRole && col.automation.approvalRole !== 'none',
                    col.automation?.subtaskTitle || (col.automation?.subtaskTitles && col.automation.subtaskTitles.some(t => !!t)),
                    col.automation?.checklistText || (col.automation?.checklistTexts && col.automation.checklistTexts.some(t => !!t))
                  ].filter(Boolean).length;

                  return (
                    <div
                      key={col.id}
                      style={isActive ? { color: '#ffffff' } : undefined} className={`px-3 py-1.5 rounded-xl font-bold text-[11px] uppercase transition-all duration-150 flex items-center gap-2 ${
                        isActive 
                          ? 'bg-[#0d47c9] border border-[#0d47c9] shadow-sm' 
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveWorkflowColId(col.id)}
                        className="flex items-center gap-2 text-left cursor-pointer outline-none font-bold uppercase text-[11px] text-inherit"
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${col.color || 'bg-[#0d47c9]'}`} />
                        <span>{col.name}</span>
                        {count > 0 && (
                          <span className="bg-[#e8efff] text-[#0d47c9] font-mono px-1.5 rounded-md text-[10px]">
                            {count}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditColumn(col);
                        }}
                        className={`p-1 rounded-md transition-colors cursor-pointer ${isActive ? 'hover:bg-white/20' : 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'}`}
                        title="Đổi tên & cấu hình cột"
                      >
                        <Edit2 className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDialog({
                            title: 'Xóa cột phân đoạn',
                            message: `Bạn có chắc chắn muốn xóa cột phân đoạn [${col.name}] này? Các công trình trong cột này sẽ tự về mốc phân đoạn mặc định.`,
                            onConfirm: () => {
                              const filtered = columns.filter(c => c.id !== col.id);
                              saveColumns(filtered);
                              if (col.id === activeWorkflowColId) {
                                const remaining = filtered[0];
                                if (remaining) {
                                  setActiveWorkflowColId(remaining.id);
                                }
                              }
                            },
                            confirmText: 'Xác nhận xóa'
                          });
                        }}
                        className={`p-1 rounded-md transition-colors cursor-pointer ${isActive ? 'hover:bg-white/20' : 'text-slate-400 hover:bg-red-50 hover:text-red-600'}`}
                        title="Xóa cột phân đoạn này"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Workspace Body */}
              <div className="flex-1 flex overflow-hidden">
                
                {/* Left visual trigger cards */}
                <div className="w-5/12 border-r border-slate-200 p-4 overflow-y-auto space-y-2 select-none bg-slate-50">
                  <span className="font-extrabold text-[12px] text-slate-600 block mb-2 px-1">
                    Việc hệ thống tự làm
                  </span>

                  {Object.entries(actionsConfig).map(([key, item]) => {
                    const activeState = item.isActive(activeCol?.automation);
                    const isSelected = selectedActionType === key;

                    return (
                      <button
                        type="button"
                        key={key}
                        onClick={() => setSelectedActionType(key as any)}
                        className={`w-full p-2.5 rounded-xl border flex items-center justify-between transition-all duration-155 cursor-pointer text-left outline-none ${
                          isSelected 
                            ? 'bg-[#e8efff] border-[#0d47c9]' 
                            : 'bg-white hover:bg-slate-100 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <div className={`p-2 rounded-xl shrink-0 ${item.iconBg} ${item.iconColor}`}>
                            <item.icon className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <p className="font-extrabold text-[13px] text-slate-900">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1 max-w-[220px]">
                              {item.description}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {(activeState || key === 'statusSet' || key === 'textStyle') ? (
                            <span className="text-[11px] font-bold text-[#0d47c9] bg-[#e8efff] border border-[#bcd0ff] px-2 py-0.5 rounded-full">
                              Bật
                            </span>
                          ) : (
                            <span className="text-[11px] font-bold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
                              Tắt
                            </span>
                          )}
                          <ChevronRight className={`w-3.5 h-3.5 ${isSelected ? 'text-[#0d47c9] translate-x-0.5' : 'text-slate-400'} transition-all`} />
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Right detailed settings pane */}
                <div className="w-7/12 p-5 overflow-y-auto bg-white flex flex-col justify-between">
                  {activeCol ? (
                    <div className="space-y-4">
                      {/* Active Title Banner */}
                      <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
                        <div className={`p-3 rounded-xl shadow-inner ${actionsConfig[selectedActionType].iconBg} ${actionsConfig[selectedActionType].iconColor}`}>
                          {React.createElement(actionsConfig[selectedActionType].icon, { className: 'w-5 h-5' })}
                        </div>
                        <div>
                          <h4 className="font-extrabold text-[15px] text-slate-900">
                            {actionsConfig[selectedActionType].title}
                          </h4>
                          <p className="text-[12px] text-slate-500 mt-0.5">
                            Áp dụng cho cột <span className="font-bold text-[#0d47c9]">{activeCol.name}</span>
                          </p>
                        </div>
                      </div>

                      {/* Explanation banner */}
                      <div className="bg-[#e8efff] border border-[#bcd0ff] p-3 rounded-xl text-[12.5px] leading-relaxed text-slate-700">
                        <strong className="text-[#0d47c9]">Cách hoạt động:</strong> {actionsConfig[selectedActionType].helpText}
                      </div>

                      {/* Config Area */}
                      <div className="bg-white border border-slate-200 p-4 rounded-2xl space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                          <div>
                            <span className="font-extrabold text-slate-900 block text-[13px]">
                              {alwaysOnAutomation ? 'Quy trình luôn kích hoạt' : 'Trạng thái tự động hóa'}
                            </span>
                            <span className="text-[11.5px] text-slate-500 block mt-0.5">
                              {alwaysOnAutomation
                                ? `${actionsConfig[selectedActionType].title} luôn bật trên mọi cột — không thể tắt.`
                                : 'Bật hoặc tắt hành động quy trình này'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className={`text-[11px] font-bold ${isActionActive ? 'text-[#0d47c9]' : 'text-slate-500'}`}>
                              {alwaysOnAutomation
                                ? 'Luôn bật'
                                : (isActionActive ? 'Đang bật' : 'Đang tắt')}
                            </span>
                            {alwaysOnAutomation ? (
                              <div className="w-9 h-5 rounded-full p-0.5 relative bg-[#0d47c9] opacity-70 cursor-not-allowed">
                                <div className="bg-white w-4 h-4 rounded-full shadow-md translate-x-4" />
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={handleToggleAction}
                                className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                                  isActionActive ? 'bg-[#0d47c9]' : 'bg-slate-300'
                                }`}
                              >
                                <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                                  isActionActive ? 'translate-x-4' : 'translate-x-0'
                                }`} />
                              </button>
                            )}
                          </div>
                        </div>

                        {isActionActive ? (
                          <div className="pt-1 select-text">
                            {renderActionInputs()}
                          </div>
                        ) : (
                          <div className="py-6 text-center text-slate-500 flex flex-col items-center justify-center gap-2">
                            <Zap className="w-6 h-6 text-slate-300" />
                            <p className="text-[12.5px]">Quy tắc này chưa được bật cho cột này.</p>
                            <button
                              type="button"
                              onClick={handleToggleAction}
                              style={{ color: '#ffffff' }} className="text-[13px] bg-[#0d47c9] hover:bg-[#0a3aa8] px-4 py-2 rounded-xl font-extrabold cursor-pointer transition-colors"
                            >
                              Bật quy tắc này
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center h-full text-slate-500 gap-2">
                      <AlertCircle className="w-8 h-8 text-slate-400" />
                      <span>Không tìm thấy thông tin cột thi công đã gán</span>
                    </div>
                  )}

                  {/* Foot warning and actions */}
                  <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-[12px]">
                    <span className="text-slate-500">
                      Quy tắc có hiệu lực ngay khi kéo thẻ vào cột.
                    </span>
                    <button
                      type="button"
                      onClick={handleResetAllInColumn}
                      className="text-red-600 hover:text-red-700 transition-colors cursor-pointer text-[12px] font-bold hover:underline"
                    >
                      Xóa hết quy tắc của cột
                    </button>
                  </div>
                </div>

              </div>

              {/* Modal Footer */}
              <div className="bg-slate-50 px-5 py-3.5 border-t border-slate-200 flex justify-between items-center gap-4 shrink-0">
                <p className="text-[12px] text-slate-500 max-w-lg leading-relaxed">
                  * Quy trình tự trị Hoàng Long được lưu cục bộ và an toàn. Khi di chuyển thẻ, hệ thống sẽ tự sinh bản vẽ con, đổi quản lý, cập nhật trạng thái liên hợp ngay lập tức.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      addToast({ title: 'ℹ️ Thông báo', message: `Đã hoàn tất cấu hình tự động cho phân đoạn: ${activeCol?.name || 'mục'}!`, type: 'info' });
                      setShowAutoWorkflowModal(false);
                    }}
                    style={{ color: '#ffffff' }} className="bg-[#0d47c9] hover:bg-[#0a3aa8] font-extrabold text-[13px] px-6 py-2 rounded-xl transition-colors cursor-pointer"
                  >
                    Xong
                  </button>
                </div>
              </div>

            </div>
          </div>
        );
      })()}

      {/* Dynamic Connected Tool Modals ("Công cụ liên thông") */}
      <ConnectedToolsModal
        currentUser={currentUser}
        employees={employees}
        tasks={tasks}
        selectedProject={selectedProject || null}
        activeConnectedTool={activeConnectedTool}
        setActiveConnectedTool={setActiveConnectedTool}
        connectedTaskId={connectedTaskId}
        setConnectedTaskId={setConnectedTaskId}
        overlayTaskId={overlayTaskId}
        customers={customers}
        updateProjectWithRule={updateProjectWithRule}
        localUpdateTask={localUpdateTask}
        confirmDialog={confirmDialog}
        setConfirmDialog={setConfirmDialog}
        
        ctApprovalSubject={ctApprovalSubject}
        setCtApprovalSubject={setCtApprovalSubject}
        ctApprovalType={ctApprovalType}
        setCtApprovalType={setCtApprovalType}
        ctApprovalSteps={ctApprovalSteps}
        setCtApprovalSteps={setCtApprovalSteps}
        ctApprovalLogs={ctApprovalLogs}
        setCtApprovalLogs={setCtApprovalLogs}
        ctApprovalCurrentStepIdx={ctApprovalCurrentStepIdx}
        setCtApprovalCurrentStepIdx={setCtApprovalCurrentStepIdx}
        
        ctCostType={ctCostType}
        setCtCostType={setCtCostType}
        ctContractorName={ctContractorName}
        setCtContractorName={setCtContractorName}
        ctAdvancePercentage={ctAdvancePercentage}
        setCtAdvancePercentage={setCtAdvancePercentage}
        ctExpenseRows={ctExpenseRows}
        setCtExpenseRows={setCtExpenseRows}
        ctCostLogs={ctCostLogs}
        setCtCostLogs={setCtCostLogs}
        lastCostProposalId={lastCostProposalId}
        setLastCostProposalId={setLastCostProposalId}
        ctCostProposalId={ctCostProposalId}
        setCtCostProposalId={setCtCostProposalId}
        ctCostDescription={ctCostDescription}
        setCtCostDescription={setCtCostDescription}
        ctCostApproverId={ctCostApproverId}
        setCtCostApproverId={setCtCostApproverId}
        ctCostSettlerId={ctCostSettlerId}
        setCtCostSettlerId={setCtCostSettlerId}
        ctCostProposalDate={ctCostProposalDate}
        setCtCostProposalDate={setCtCostProposalDate}
        
        ctMaterialRows={ctMaterialRows}
        setCtMaterialRows={setCtMaterialRows}
        ctMaterialLogs={ctMaterialLogs}
        setCtMaterialLogs={setCtMaterialLogs}
        ctMaterialCoordinationType={ctMaterialCoordinationType}
        setCtMaterialCoordinationType={setCtMaterialCoordinationType}
        ctMaterialCoordinatorId={ctMaterialCoordinatorId}
        setCtMaterialCoordinatorId={setCtMaterialCoordinatorId}
        
        ctQuoteSector={ctQuoteSector}
        setCtQuoteSector={setCtQuoteSector}
        ctQuoteTitle={ctQuoteTitle}
        setCtQuoteTitle={setCtQuoteTitle}
        ctQuoteRows={ctQuoteRows}
        setCtQuoteRows={setCtQuoteRows}
        
        ctDocSector={ctDocSector}
        setCtDocSector={setCtDocSector}
        ctDocRepA={ctDocRepA}
        setCtDocRepA={setCtDocRepA}
        ctDocPosA={ctDocPosA}
        setCtDocPosA={setCtDocPosA}
        ctDocRepB={ctDocRepB}
        setCtDocRepB={setCtDocRepB}
        ctDocPosB={ctDocPosB}
        setCtDocPosB={setCtDocPosB}
        ctDocWarranty={ctDocWarranty}
        setCtDocWarranty={setCtDocWarranty}
        ctDocLocation={ctDocLocation}
        setCtDocLocation={setCtDocLocation}
        ctDocAcceptRate={ctDocAcceptRate}
        setCtDocAcceptRate={setCtDocAcceptRate}
        ctDocSelectedQuoteId={ctDocSelectedQuoteId}
        setCtDocSelectedQuoteId={setCtDocSelectedQuoteId}
        ctDocTemplateId={ctDocTemplateId}
        setCtDocTemplateId={setCtDocTemplateId}
        ctDocCustomText={ctDocCustomText}
        setCtDocCustomText={setCtDocCustomText}
      />

      {/* Task Detail Modal overlay popup */}
      {overlayTaskId && (() => {
        const openedTaskObj = tasks.find(t => t.id === overlayTaskId);
        const activeUserObj = currentUser || employees.find(e => e.id === 'emp_1') || {
          id: 'emp_1',
          name: 'Trương Hữu Long',
          role: 'director',
          department: 'Ban Giám Đốc',
          phone: '',
          email: ''
        };
        // Chế độ chỉ-xem theo ma trận Quyền Công việc (+ danh tính cũ) — xem isTaskReadOnlyFor (hrTaskPermissions.ts)
        const isReadOnlyTask = openedTaskObj
          ? isTaskReadOnlyFor(activeUserObj as any, openedTaskObj, projects.find(p => p.id === openedTaskObj.projectId), loadTaskPermissionMatrix())
          : false;

        return (
          <TaskDetailModal
            taskId={overlayTaskId}
            onClose={() => setOverlayTaskId(null)}
            tasks={tasks}
            projects={projects}
            employees={employees}
            currentUser={activeUserObj}
            onUpdateTask={localUpdateTask}
            onUpdateProject={updateProjectWithRule}
            customers={customers}
            isReadOnly={isReadOnlyTask}
            onRedirectToSubcontractor={onRedirectToSubcontractor}
            onOpenConnectedTool={(tool) => {
              const task = tasks.find(t => t.id === overlayTaskId);
              if (task && task.projectId) {
                // Lĩnh vực tự tạo: báo giá và hợp đồng nằm chung một màn riêng; không dùng nghiệm thu, thanh lý
                const customProject = isCustomSector(projects.find(p => p.id === task.projectId)?.type);
                if (['acceptance', 'liquidation'].includes(tool) && customProject) {
                  addToast({ title: 'Dùng Hồ sơ pháp lý', message: 'Lĩnh vực này không dùng nghiệm thu, thanh lý. Tải biên bản đã ký lên mục Hồ sơ pháp lý.', type: 'info' });
                  return;
                }
                if (tool === 'contract' && customProject && onRedirectToQuote) {
                  setOverlayTaskId(null);
                  onRedirectToQuote(task.projectId);
                  return;
                }
                if (tool === 'quotation' && onRedirectToQuote) {
                  setOverlayTaskId(null); // Close the detail modal
                  onRedirectToQuote(task.projectId);
                  return;
                }
                
                setSelectedProjectId(task.projectId!);
                setConnectedTaskId(task.id);
                const proj = projects.find(p => p.id === task.projectId);
                if (proj) {
                  setActiveConnectedTool(tool);
                  if (tool === 'approval') {
                    setCtApprovalSubject(`Yêu cầu phê duyệt cho công trình: ${proj.name}`);
                  }
                  if (tool === 'cost') {
                    setCtCostType('expense-advance');
                  }
                  if (tool === 'quotation') {
                    // Lĩnh vực tự tạo chưa có công cụ báo giá riêng → không chọn sẵn lĩnh vực nào
                    const quoteSector = builtinSectorKey(proj.type, 'mechanical');
                    if (quoteSector) setCtQuoteSector(quoteSector);
                  }
                  if (tool === 'contract' || tool === 'acceptance' || tool === 'liquidation') {
                    const docSector = builtinSectorKey(proj.type, 'mechanical');
                    if (docSector) setCtDocSector(docSector);
                    if (tool === 'acceptance') {
                      setCtDocAcceptRate(proj.progress || 100);
                    }
                  }
                }
              }
            }}
          />
        );
      })()}

      {/* Custom Confirmation Modal */}
      {confirmDialog && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[300] p-4 animate-fadeIn">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-sm p-5 text-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-start gap-4">
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-full text-rose-600 shrink-0 mt-0.5">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="font-extrabold text-[14px] text-white">
                  {confirmDialog.title}
                </h4>
                <p className="text-[11px] text-slate-400 leading-relaxed font-semibold whitespace-pre-line">
                  {confirmDialog.message}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 mt-5">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-755 text-slate-300 font-bold text-[10px] rounded-xl cursor-pointer transition-colors"
              >
                {confirmDialog.cancelText || 'Hủy bỏ'}
              </button>
              {confirmDialog.onConfirm && (
                <button
                  type="button"
                  onClick={() => {
                    confirmDialog.onConfirm?.();
                    setConfirmDialog(null);
                  }}
                  style={{ color: '#ffffff' }} className="px-4 py-2 bg-red-600 hover:bg-red-500 font-extrabold text-[10px] rounded-xl transition-all hover:scale-[1.02] cursor-pointer"
                >
                  {confirmDialog.confirmText || 'Xác nhận'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub-task Edit Modal */}
      {editingSubTask && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[200] p-4 animate-fadeIn overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-full flex flex-col p-5 md:p-6 text-slate-200 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200" data-testid="subtask-edit-panel">
            <div className="shrink-0 flex justify-between items-center border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <CheckSquare className="w-5 h-5 text-emerald-400" />
                <h3 className="text-[13px] uppercase font-black tracking-wider text-slate-100">
                  Sửa công việc con: {editingSubTask.code}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingSubTask(null)}
                className="text-slate-400 hover:text-white p-1 hover:bg-slate-800 rounded transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 flex-1 min-h-0 overflow-y-auto pr-1">
              <div>
                <label className="block text-slate-400 font-bold mb-1 text-[10px] uppercase">Tên công việc con:</label>
                <input
                  type="text"
                  required
                  value={editSubName}
                  onChange={(e) => setEditSubName(e.target.value)}
                  placeholder="vd: Côn thô hàn định vị khung gầm rơ-moóc sườn"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-slate-200 outline-none text-[11.5px] focus:border-emerald-500 font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 font-bold mb-1 text-[10px] uppercase">Thời hạn (Deadline) <span className="text-rose-400">*</span>:</label>
                  <input
                    type="date"
                    required
                    value={editSubDeadline}
                    onChange={(e) => setEditSubDeadline(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-slate-200 outline-none text-[11.5px] focus:border-emerald-500 font-mono font-medium"
                  />
                </div>
                {/* Đã xóa trường Độ ưu tiên theo yêu cầu */}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 font-bold mb-1 text-[10px] uppercase">Người giao việc <span className="text-rose-400">*</span>:</label>
                  <select
                    value={editSubAssignerId}
                    required
                    onChange={(e) => setEditSubAssignerId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-slate-200 outline-none text-[11.5px] focus:border-emerald-500 font-medium"
                  >
                    <option value="">-- Chọn --</option>
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.department})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 font-bold mb-1 text-[10px] uppercase">Người thi hành chính <span className="text-rose-400">*</span>:</label>
                  <select
                    value={editSubAssigneeId}
                    required
                    onChange={(e) => setEditSubAssigneeId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-slate-200 outline-none text-[11.5px] focus:border-emerald-500 font-medium"
                  >
                    <option value="">-- Chọn người phụ trách --</option>
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.department})</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* CẤU HÌNH TỰ ĐỘNG CHO CÔNG VIỆC CON */}
              <div className="border border-slate-800 rounded-xl p-3 bg-slate-950/40 text-left space-y-3">
                <div className="space-y-2.5">

                  {/* 3. Các công tắc tự động (giống popup tham khảo) */}
                  <div className="space-y-3">
                    {/* Phê duyệt */}
                    <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Shield className={`w-4 h-4 ${editSubIsApprovalEnabled ? 'text-[#0d47c9]' : 'text-slate-600'}`} />
                          <div>
                            <span className="font-extrabold text-slate-200 text-[11px] block">Cấu hình Quy trình Phê duyệt</span>
                            <span className="text-[9.5px] text-slate-450 block">Mở nút "Yêu cầu phê duyệt" & Bắt buộc duyệt đối với việc con này</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const currentVal = editSubIsApprovalEnabled === true;
                            setEditSubIsApprovalEnabled(!currentVal);
                            if (!currentVal) {
                              setEditSubDefaultApproverId('');
                            }
                          }}
                          className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                            editSubIsApprovalEnabled ? 'bg-[#0d47c9]' : 'subcontractor-toggle-orange-off'
                          }`}
                        >
                          <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                            editSubIsApprovalEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`} />
                        </button>
                      </div>
                      {editSubIsApprovalEnabled && (
                        <div className="mt-2.5 pt-2.5 border-t border-slate-800 space-y-1">
                          <label className="block text-[9px] font-black text-rose-400 uppercase tracking-wider">Người phê duyệt mặc định <span className="text-rose-400">*</span>:</label>
                          <SearchableEmployeeSelect
                            value={editSubDefaultApproverId || ''}
                            onChange={(val) => setEditSubDefaultApproverId(val || '')}
                            employees={employees}
                            placeholder="-- Chọn người phê duyệt --"
                            required
                          />
                        </div>
                      )}
                    </div>

                    {/* Đề xuất chi phí */}
                    <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <DollarSign className={`w-4 h-4 ${editSubIsCostEnabled ? 'text-emerald-400' : 'text-slate-600'}`} />
                          <div>
                            <span className="font-extrabold text-slate-200 text-[11px] block">Cấu hình Đề xuất chi phí</span>
                            <span className="text-[9.5px] text-slate-450 block">Mở/Đóng nút "Đề xuất chi phí" trong chi tiết công việc con</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const currentVal = editSubIsCostEnabled === true;
                            setEditSubIsCostEnabled(!currentVal);
                            if (!currentVal) {
                              setEditSubCostApproverId('');
                              setEditSubCostSettlerId('');
                            }
                          }}
                          className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                            editSubIsCostEnabled ? 'bg-emerald-500' : 'subcontractor-toggle-orange-off'
                          }`}
                        >
                          <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                            editSubIsCostEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`} />
                        </button>
                      </div>
                      {editSubIsCostEnabled && (
                        <div className="mt-2.5 pt-2.5 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="block text-[9px] font-black text-rose-400 uppercase tracking-wider">Người xét duyệt mặc định:</label>
                            <SearchableEmployeeSelect
                              value={editSubCostApproverId || ''}
                              onChange={(val) => setEditSubCostApproverId(val || '')}
                              employees={employees}
                              placeholder="-- Mặc định (Giám đốc / PM) --"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[9px] font-black text-rose-400 uppercase tracking-wider">Người quyết toán mặc định:</label>
                            <SearchableEmployeeSelect
                              value={editSubCostSettlerId || ''}
                              onChange={(val) => setEditSubCostSettlerId(val || '')}
                              employees={employees}
                              placeholder="-- Mặc định (Kế toán) --"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Đề xuất vật tư */}
                    <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Zap className={`w-4 h-4 ${editSubIsMaterialEnabled ? 'text-amber-400' : 'text-slate-600'}`} />
                          <div>
                            <span className="font-extrabold text-slate-200 text-[11px] block">Cấu hình Đề xuất vật tư</span>
                            <span className="text-[9.5px] text-slate-450 block">Mở/Đóng nút "Đề xuất vật tư" trong chi tiết công việc con</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const currentVal = editSubIsMaterialEnabled === true;
                            setEditSubIsMaterialEnabled(!currentVal);
                            if (!currentVal) {
                              setEditSubMaterialSelfCoordinated(false);
                              setEditSubMaterialCoordinatorId('');
                            }
                          }}
                          className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                            editSubIsMaterialEnabled ? 'bg-amber-500' : 'subcontractor-toggle-orange-off'
                          }`}
                        >
                          <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                            editSubIsMaterialEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`} />
                        </button>
                      </div>
                    </div>

                    {/* Hồ sơ công trình */}
                    <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <FileText className={`w-4 h-4 ${editSubIsDocGenerationEnabled ? 'text-rose-400' : 'text-slate-600'}`} />
                          <div>
                            <span className="font-extrabold text-slate-200 text-[11px] block">Hồ sơ công trình</span>
                            <span className="text-[9.5px] text-slate-450 block">Mở bộ nút lưu trữ thiết kế</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditSubIsDocGenerationEnabled(!editSubIsDocGenerationEnabled)}
                          className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 shrink-0 ${
                            editSubIsDocGenerationEnabled ? 'bg-rose-500' : 'subcontractor-toggle-orange-off'
                          }`}
                        >
                          <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                            editSubIsDocGenerationEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`} />
                        </button>
                      </div>
                    </div>

                    {/* Liên kết thầu phụ */}
                    <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Link className={`w-4 h-4 ${editSubSubcontractorEnabled ? 'text-orange-400' : 'text-slate-600'}`} />
                          <div>
                            <span className="font-extrabold text-slate-200 text-[11px] block">Cấu hình Liên kết Thầu phụ</span>
                            <span className="text-[9.5px] text-slate-450 block">Mở/Đóng nút "Liên kết Thầu phụ" trong chi tiết công việc con</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const currentVal = editSubSubcontractorEnabled === true;
                            setEditSubSubcontractorEnabled(!currentVal);
                            if (!currentVal) {
                              setEditSubSubcontractorApproverId('');
                              setEditSubSubcontractorSettlerId('');
                            }
                          }}
                          className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer relative duration-150 ${
                            editSubSubcontractorEnabled ? 'bg-orange-500' : 'subcontractor-toggle-orange-off'
                          }`}
                        >
                          <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-150 ${
                            editSubSubcontractorEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`} />
                        </button>
                      </div>
                      {editSubSubcontractorEnabled && (
                        <div className="mt-2.5 pt-2.5 border-t border-slate-800 space-y-3">
                          {/* Dropdown chọn thầu phụ từ Supabase (accounting_subcontractors table) */}
                          <div>
                            <label className="block text-orange-400 font-bold text-[9px] uppercase tracking-wider mb-1">Chọn Thầu Phụ từ Dữ Liệu Kế Toán:</label>
                            <select
                              value={editSubSubcontractorId || ''}
                              onChange={(e) => {
                                const subId = e.target.value;
                                setEditSubSubcontractorId(subId);
                                const matched = subcontractors.find((s: any) => s.id === subId || s.code === subId);
                                if (matched) {
                                  setEditSubSubcontractorName(matched.name);
                                } else {
                                  const fallbackSuppliers = [
                                    { code: 'NTN_2', name: 'Công ty Cổ phần Thép tiền chế Nam Trung Nam' },
                                    { code: 'XD_1', name: 'Tổ thợ hồ móng cứng Bảo Lộc - Đại diện chú Ba' },
                                    { code: 'KM_3', name: 'Thợ kính cường lực Kim Minh' }
                                  ];
                                  const fbMatched = fallbackSuppliers.find(s => s.code === subId);
                                  if (fbMatched) {
                                    setEditSubSubcontractorName(fbMatched.name);
                                  }
                                }
                              }}
                              className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-slate-200 outline-none text-[10px] focus:border-orange-500 font-medium"
                            >
                              <option value="">-- Chọn đối tác thầu phụ --</option>
                              {subcontractors.map((sup: any) => (
                                <option key={sup.code || sup.id} value={sup.code || sup.id}>
                                  {sup.name} ({sup.code || sup.id})
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Approver & Settler dropdowns (theo mẫu popup) */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="block text-[9px] font-black text-rose-400 uppercase tracking-wider">Người xét duyệt mặc định:</label>
                              <SearchableEmployeeSelect
                                value={editSubSubcontractorApproverId || ''}
                                onChange={(val) => setEditSubSubcontractorApproverId(val || '')}
                                employees={employees}
                                placeholder="-- Mặc định (Giám đốc) --"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-[9px] font-black text-rose-400 uppercase tracking-wider">Người quyết toán mặc định:</label>
                              <SearchableEmployeeSelect
                                value={editSubSubcontractorSettlerId || ''}
                                onChange={(val) => setEditSubSubcontractorSettlerId(val || '')}
                                employees={employees}
                                placeholder="-- Mặc định (Kế toán) --"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Checklist / Đo kiểm (sửa công việc con) */}
                  <div className="bg-slate-900 border border-slate-800 p-3.5 rounded-xl space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <div className="flex items-center gap-2">
                        <CheckSquare className="w-4 h-4 text-amber-500 animate-pulse" />
                        <div>
                          <span className="font-extrabold text-slate-200 text-[11px] block text-left">Đầu mục đo kiểm / Checklist kỹ thuật</span>
                          <span className="text-[9.5px] text-slate-450 block text-left">Các bước thợ thi công phải đo, kiểm tra thực tế, chụp ảnh đối chứng</span>
                        </div>
                      </div>
                    </div>

                    {/* Danh sách các mục */}
                    {editSubChecklistTexts && editSubChecklistTexts.length > 0 ? (
                      <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
                        {editSubChecklistTexts.map((chk: string, chkIdx: number) => {
                          return (
                            <div key={chkIdx} className="flex items-center justify-between bg-slate-950 border border-slate-800 px-2.5 py-1.5 rounded-xl text-slate-300 font-mono text-[9.5px]">
                              <div className="flex items-center gap-2 truncate">
                                <span className="text-[8px] font-bold bg-slate-800 text-slate-450 w-4 h-4 flex items-center justify-center rounded">
                                  {chkIdx + 1}
                                </span>
                                <span className="truncate">{chk}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = (editSubChecklistTexts || []).filter((_: any, i: number) => i !== chkIdx);
                                  setEditSubChecklistTexts(updated);
                                }}
                                className="text-slate-500 hover:text-rose-400 p-1 hover:bg-rose-950/20 rounded cursor-pointer transition-all shrink-0"
                                title="Xóa mục này"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-center py-4 bg-slate-950/40 rounded-xl border border-dashed border-slate-800 text-slate-500 text-[10px]">
                        Chưa có cấu hình checklist.
                      </div>
                    )}

                    {/* Thêm mới */}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        id="edit_checklist_input_subtask"
                        placeholder="VD: Kiểm tra kích thước phủ bì cánh tủ..."
                        className="flex-1 bg-slate-950 border border-slate-800 rounded-xl py-1.5 px-2.5 text-[10.5px] text-slate-200 placeholder-slate-600 outline-none focus:border-[#0d47c9] transition-colors"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !isImeComposing(e)) {
                            e.preventDefault();
                            const inputEl = document.getElementById('edit_checklist_input_subtask') as HTMLInputElement;
                            if (inputEl && inputEl.value.trim()) {
                              const currentText = inputEl.value.trim();
                              const list = editSubChecklistTexts || [];
                              if (!list.includes(currentText)) {
                                setEditSubChecklistTexts([...list, currentText]);
                              }
                              inputEl.value = '';
                            }
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const inputEl = document.getElementById('edit_checklist_input_subtask') as HTMLInputElement;
                          if (inputEl && inputEl.value.trim()) {
                            const currentText = inputEl.value.trim();
                            const list = editSubChecklistTexts || [];
                            if (!list.includes(currentText)) {
                              setEditSubChecklistTexts([...list, currentText]);
                            }
                            inputEl.value = '';
                          }
                        }}
                        style={{ color: '#ffffff' }} className="bg-[#0d47c9] hover:bg-[#0a3aa8] text-[10px] font-bold px-3 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Plus className="w-3 h-3" /> Thêm
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* NHIỆM VỤ CHI TIẾT cấu hình trước */}
              <MissionConfigEditor
                value={editSubMissionConfigs}
                onChange={setEditSubMissionConfigs}
                employees={employees}
              />
            </div>

            <div className="shrink-0 flex justify-end gap-2.5 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingSubTask(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-750 text-slate-300 font-bold text-[10.5px] rounded-xl cursor-pointer transition-colors"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleSaveEditSubTask}
                style={{ color: '#ffffff' }} className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 font-extrabold text-[10.5px] rounded-xl transition-all hover:scale-[1.02] cursor-pointer shadow-md"
              >
                Lưu thay đổi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===========================================================================
          SECTION 5: MODAL XEM TRƯỚC BÁO GIÁ PDF (Downloaded Quote Modal)
          Mở khi downloadedQuoteModal !== null
          Dùng QuotationTableSheet để hiển thị chi tiết báo giá (read-only)
          =========================================================================== */}
      {/* Tải Báo giá PDF Modal */}
      {downloadedQuoteModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[220] p-4 animate-fadeIn select-text">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-4xl text-slate-800 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 text-left">
            
            {/* Header of Popup */}
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 flex items-center justify-center border border-emerald-200">
                  <FileText className="w-4 h-4 text-[#00a651]" />
                </div>
                <div>
                  <h4 className="font-extrabold text-sm text-slate-900 uppercase tracking-wider">
                    Bản Xem Trước Báo Giá Nội Thất
                  </h4>
                  <p className="text-[10px] text-slate-500 font-medium">Báo giá chính thức từ thương hiệu nội thất HOANG LONG</p>
                </div>
              </div>
              <button 
                onClick={() => setDownloadedQuoteModal(null)} 
                className="text-slate-500 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 p-2 rounded-xl transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content Body */}
            <div className="p-4 md:p-6 bg-slate-100 max-h-[75vh] overflow-y-auto">
              <QuotationTableSheet quoteData={downloadedQuoteModal} initialTab={downloadedQuoteActiveTab} />
            </div>

            {/* Footer Buttons */}
            <div className="bg-slate-50 border-t border-slate-200 px-6 py-4 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDownloadedQuoteModal(null)}
                className="px-5 py-2.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-extrabold text-xs rounded-xl cursor-pointer transition-colors"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => {
                  const element = document.createElement("a");
                  // Fallback content or full dynamic text summary representation
                  const fileContent = downloadedQuoteModal.content || `BẢNG BÁO GIÁ SẢN PHẨM HOANG LONG\nMã: ${downloadedQuoteModal.code}\nKhách hàng: ${downloadedQuoteModal.customerName}\nTổng trị giá: ${(downloadedQuoteModal.totalAmount || 0).toLocaleString('vi-VN')} đ`;
                  const file = new Blob([fileContent], {type: 'text/plain'});
                  element.href = URL.createObjectURL(file);
                  element.download = downloadedQuoteModal.name || `Bao_gia_Noi_that_${downloadedQuoteModal.customerName || 'Khach'}.txt`;
                  document.body.appendChild(element);
                  element.click();
                  document.body.removeChild(element);
                }}
                style={{ color: '#ffffff' }} className="px-5 py-2.5 bg-[#0d47c9] hover:bg-[#0a3aa8] font-extrabold text-xs rounded-xl cursor-pointer transition-all hover:scale-[1.01]"
              >
                Tải xuống file TXT bản thô
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
