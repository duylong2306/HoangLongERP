import { recordProjectEventFromMessage } from '../lib/projectEvents';
import { isImeComposing } from '../lib/ime';   // Enter lúc đang ghép chữ tiếng Việt chỉ chốt chữ, không kích hoạt hành động
import * as MT from '../lib/messageTemplates';
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { isUserInRoleGroup, getMaterialCoordinators, getMaterialApprovers, isRoleAdmin, isRoleAccounting, isRoleOffice, isRoleTechnical, hasModulePermission } from '../context';
import { useSettings } from '../context/SettingsContext';
import {
  Project,
  Employee,
  Customer,
  Supplier,
  WAREHOUSE_SOURCE_ID,
  WAREHOUSE_PROJECT_ID,
} from '../types';
import { dbService } from '../lib/dbService';
import { createMaterialProposalsFromItems } from '../lib/materialProposals';
import { matchesMaterialSearch } from '../lib/materialSearch';   // tìm đề xuất theo tên/mã/dự án/mã đơn hàng
import { ordersToVoidOnProposalDelete } from '../lib/proposalVoid';   // hủy đơn treo trước khi xóa đề xuất đã hủy
import { ensureProjectChatGroup, sendGroupChatMessage, addMemberToConversation } from '../lib/chatStore';
import {
  Boxes,
  Search,
  CheckCircle,
  Clock,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  Layers,
  Plus,
  Trash2,
  FileText,
  Printer,
  TrendingUp,
  AlertTriangle,
  Info,
  Share2,
  Send,
  RefreshCcw,
  Store,
  PackageCheck,
  ShieldCheck,
  Truck,
  MapPin,
  Pencil,
  Eye,
  PanelRightOpen,
  PanelRightClose,
  Zap,
  Download,
  Undo2,
  ExternalLink,
} from 'lucide-react';
import SearchableSelect from './SearchableSelect';
import TablePagination from './TablePagination';

interface MaterialCoordinationProps {
  projects: Project[];
  employees: Employee[];
  onUpdateProject: (id: string, updates: Partial<Project>) => void;
  onUpdateMultipleProjects?: (updatedProjectsList: Project[]) => Promise<void>;
  currentUser?: Employee;
  customers?: Customer[];
  /** Deep-link: mở chi tiết 1 đề xuất từ module khác (vd: từ tab Đơn Hàng) */
  initialProposalId?: string | null;
  onInitialProposalConsumed?: () => void;
}

type ProposalStatus = 'find_supplier' | 'waiting_approval' | 'waiting_order' | 'ordered' | 'received' | 'cancelled';

// Trạng thái hiển thị của 1 thẻ trên bảng điều phối
interface BoardItem {
  key: string;
  kind: 'proposal';
  project: Project;
  doc: any; // material_proposals
}

// Sentinel "projectId" đại diện cho đề xuất "Đề Xuất Kho" — mua hàng từ NCC để NHẬP
// KHO (không thuộc công trình nào). Board coi đây như 1 "dự án ảo" (boardItems đã có
// sẵn cơ chế fallback dựng project giả từ projectId/projectName khi không khớp project
// thật nào trong `projects`) nên tái dùng được toàn bộ luồng board hiện có.
// (WAREHOUSE_PROJECT_ID định nghĩa dùng chung trong types.ts để FinanceManagement
// cũng nhận diện được đơn hàng thuộc luồng nhập kho.)
const WAREHOUSE_PROJECT_NAME = '📦 Kho Tổng (Nhập hàng)';

const STATUS_LABEL: Record<ProposalStatus, string> = {
  find_supplier: 'TÌM NHÀ CUNG CẤP',
  waiting_approval: 'CHỜ DUYỆT',
  waiting_order: 'CHỜ ĐẶT HÀNG',
  ordered: 'ĐẶT HÀNG THÀNH CÔNG',
  received: 'ĐÃ NHẬN HÀNG',
  cancelled: 'HỦY',
};

export default function MaterialCoordination({
  projects,
  employees,
  onUpdateProject,
  onUpdateMultipleProjects,
  currentUser,
  customers,
  initialProposalId,
  onInitialProposalConsumed,
}: MaterialCoordinationProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const [selectedDocKey, setSelectedDocKey] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);

  // Custom dialog states to replace window.confirm and window.alert
  const [customConfirm, setCustomConfirm] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmText?: string;
    cancelText?: string;
  } | null>(null);

  const [customAlert, setCustomAlert] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type?: 'success' | 'warning' | 'info';
  } | null>(null);

  // Print & share preview state
  const [isCopied, setIsCopied] = useState(false);

  // Dữ liệu mới: đề xuất vật tư + đơn mua hàng
  const [proposals, setProposals] = useState<any[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  // Quote modal state
  const [quoteModal, setQuoteModal] = useState<{ open: boolean; proposalId: string }>({ open: false, proposalId: '' });
  const [quoteSupplierId, setQuoteSupplierId] = useState('');
  const [quotePrices, setQuotePrices] = useState<Record<string, number>>({});
  const [quoteItemSuppliers, setQuoteItemSuppliers] = useState<Record<string, string>>({});
  const [showQuickSupplier, setShowQuickSupplier] = useState(false);
  const [quickSupplierName, setQuickSupplierName] = useState('');
  // Chosen quote for approval
  const [chosenQuoteId, setChosenQuoteId] = useState('');
  // Edit existing quote
  const [editingQuoteId, setEditingQuoteId] = useState('');
  // Quote detail (view-only) modal
  const [quoteDetailModal, setQuoteDetailModal] = useState<{ open: boolean; quote: any | null; proposalCode: string }>({ open: false, quote: null, proposalCode: '' });
  // Per-item supplier assignment (waiting_order)
  const [itemSupplierDraft, setItemSupplierDraft] = useState<Record<string, string>>({});
  // Order edit & share modal state
  const [orderEditModal, setOrderEditModal] = useState<{ open: boolean; order: any | null }>({ open: false, order: null });
  const [orderEditDraft, setOrderEditDraft] = useState<any>(null);
  const [orderDetailModal, setOrderDetailModal] = useState<{ open: boolean; order: any | null; proposal?: any; project?: any }>({ open: false, order: null });
  const [orderSupplierOpen, setOrderSupplierOpen] = useState(false);
  // Thùng rác: cửa sổ đề xuất bị HỦY + cột đích khi khôi phục
  const [trashOpen, setTrashOpen] = useState(false);
  const [restoreTargets, setRestoreTargets] = useState<Record<string, ProposalStatus>>({});
  // Nhận hàng từng phần: chọn đơn hàng + modal nhận hàng
  const [selectedOrderForReceive, setSelectedOrderForReceive] = useState<string | null>(null);
  const [receiveModal, setReceiveModal] = useState<{ open: boolean; order: any | null; proposal: any | null }>({ open: false, order: null, proposal: null });
  const [receiveQuantities, setReceiveQuantities] = useState<Record<string, number>>({});
  // Chặn double-submit "Tạo đơn hàng" / "Nhận hàng" — bấm nhanh 2 lần (hoặc 2 người cùng bấm gần
  // như đồng thời) trước khi state proposals/purchaseOrders kịp đồng bộ lại từ server sẽ khiến
  // hàm chạy 2 lần trên cùng dữ liệu CŨ: sinh ĐÔI đơn mua hàng cho cùng 1 đề xuất, và với vật tư
  // "Xuất từ Kho có sẵn" / nhận hàng nhập kho thì bị TRỪ/CỘNG tồn kho 2 LẦN cho cùng 1 số lượng
  // thực tế — đúng lỗi thực tế đã gặp (tồn kho ghi nhận sai do trùng đơn hàng). Cùng nguyên tắc
  // isSubmittingPayment đã áp dụng ở FinanceManagement.tsx (xem PC-2026-274/PC-2026-927).
  const [isCreatingOrder, setIsCreatingOrder] = useState(false);
  const [isReceivingOrder, setIsReceivingOrder] = useState(false);
  // Trả hàng NCC: chứng từ ĐỘC LẬP với PO gốc (không sửa receivedQty/items của
  // PO — giữ nguyên lịch sử đã nhận). Chỉ áp dụng cho đơn đã nhận đủ.
  const [supplierReturns, setSupplierReturns] = useState<any[]>([]);
  const [returnModal, setReturnModal] = useState<{ open: boolean; order: any | null; proposal: any | null }>({ open: false, order: null, proposal: null });
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [returnReason, setReturnReason] = useState('');
  // Hồ sơ Thông tin doanh nghiệp (header Đơn Mua Hàng)
  // Hồ sơ doanh nghiệp lấy trực tiếp từ SettingsContext (nguồn thật duy nhất,
  // nơi màn hình "Thông Tin Doanh Nghiệp" lưu vào bảng business_profile) —
  // KHÔNG tự fetch riêng từ shift_config nữa (đó là 1 bảng khác, không liên
  // quan, khiến header Đơn Mua Hàng trước đây luôn hiện placeholder trống).
  const { businessInfo } = useSettings();
  // Mobile: toggle right tools pane trong detail drawer
  const [showRightPane, setShowRightPane] = useState(false);
  // Quick proposal modal state
  const [quickPropModal, setQuickPropModal] = useState(false);
  const [quickPropProject, setQuickPropProject] = useState('');
  const [quickPropTask, setQuickPropTask] = useState('');
  const [quickPropItems, setQuickPropItems] = useState<any[]>([]);
  const [quickPropNotes, setQuickPropNotes] = useState('');
  // true = modal đang tạo "Đề Xuất Kho" (mua hàng nhập kho, không thuộc công trình)
  const [quickPropIsWarehouse, setQuickPropIsWarehouse] = useState(false);
  // Tồn kho hiện tại — dùng để tự điền đơn giá & chặn vượt tồn khi chọn "Xuất từ Kho có sẵn"
  const [inventory, setInventory] = useState<any[]>([]);

  // ─── Autocomplete "Tên vật tư" theo Danh mục MUA (purchase_product_catalog) —
  // giống hệt cơ chế ở cửa sổ "ĐỀ XUẤT CUNG ỨNG VẬT TƯ" (ConnectedToolsModal.tsx) ──
  const [purchaseCatalog, setPurchaseCatalog] = React.useState<any[]>([]);
  const [quickPropCatalogOpenIdx, setQuickPropCatalogOpenIdx] = React.useState<number | null>(null);
  const [quickPropCatalogOpenUp, setQuickPropCatalogOpenUp] = React.useState<boolean>(false);
  const [quickPropCatalogRect, setQuickPropCatalogRect] = React.useState<DOMRect | null>(null);
  const quickPropCatalogInputRef = React.useRef<HTMLInputElement | null>(null);
  const quickPropCatalogDropdownRef = React.useRef<HTMLDivElement | null>(null);

  // ─── Phân trang: số trang + số dòng/trang cho từng cột ──────────────────
  const COL_PAGE_SIZES = [5, 10, 15, 20] as const;
  const [colPage, setColPage] = useState<Record<string, number>>({});
  // Số dòng/trang dùng CHUNG cho mọi cột Kanban (đổi ở cột nào thì cả 5 cột đổi theo)
  const [sharedColPageSize, setSharedColPageSize] = useState<number>(5);
  const getColPage = (id: string) => colPage[id] || 1;
  const getColPageSize = (_id: string) => sharedColPageSize;
  const colTotalPages = (id: string, count: number) => Math.max(1, Math.ceil(count / getColPageSize(id)));
  const setColPageSafe = (id: string, p: number) => setColPage(prev => ({ ...prev, [id]: Math.max(1, p) }));
  // Thùng rác
  const [trashPage, setTrashPage] = useState(1);
  const [trashPageSize, setTrashPageSize] = useState(5);
  const getTrashTotalPages = () => Math.max(1, Math.ceil(cancelledProposals.length / trashPageSize));


  const showNotification = (message: string, title: string = 'Thông báo', type: 'success' | 'warning' | 'info' = 'success') => {
    setCustomAlert({ isOpen: true, title, message, type });
  };

  const askConfirmation = (message: string, title: string, onConfirm: () => void, confirmText: string = 'Xác nhận', cancelText: string = 'Hủy bỏ') => {
    setCustomConfirm({
      isOpen: true,
      title,
      message,
      onConfirm: () => {
        onConfirm();
        setCustomConfirm(null);
      },
      confirmText,
      cancelText,
    });
  };

  // ─── Load data ─────────────────────────────────────────────────────────
  const loadProposals = React.useCallback(() => {
    dbService.materialProposals.list().then(setProposals).catch(() => {});
  }, []);
  const loadOrders = React.useCallback(() => {
    dbService.purchaseOrders.list().then(setPurchaseOrders).catch(() => {});
  }, []);
  const loadSupplierReturns = React.useCallback(() => {
    dbService.supplierReturns.list().then(setSupplierReturns).catch(() => {});
  }, []);
  const loadSuppliers = React.useCallback(() => {
    dbService.suppliers.list().then(list => setSuppliers(list)).catch(() => {});
  }, []);
  const loadInventory = React.useCallback(() => {
    dbService.inventory.list().then(list => setInventory(list)).catch(() => {});
  }, []);

  React.useEffect(() => {
    loadProposals();
    loadOrders();
    loadSuppliers();
    loadInventory();
    loadSupplierReturns();
  }, [loadProposals, loadOrders, loadSuppliers, loadInventory, loadSupplierReturns]);

  React.useEffect(() => {
    const reload = () => { loadProposals(); loadOrders(); };
    const reloadOrdersOnly = () => { loadOrders(); };
    const reloadSuppliers = () => loadSuppliers();
    const reloadInventory = () => loadInventory();
    const reloadSupplierReturns = () => loadSupplierReturns();
    window.addEventListener('hl-material-proposals-updated', reload);
    window.addEventListener('hl-purchase-orders-updated', reloadOrdersOnly);
    window.addEventListener('hl-suppliers-updated', reloadSuppliers);
    window.addEventListener('hl-inventory-updated', reloadSuppliers);
    window.addEventListener('hl-inventory-updated', reloadInventory);
    window.addEventListener('hl-supplier-returns-updated', reloadSupplierReturns);
    return () => {
      window.removeEventListener('hl-material-proposals-updated', reload);
      window.removeEventListener('hl-purchase-orders-updated', reloadOrdersOnly);
      window.removeEventListener('hl-suppliers-updated', reloadSuppliers);
      window.removeEventListener('hl-inventory-updated', reloadSuppliers);
      window.removeEventListener('hl-inventory-updated', reloadInventory);
      window.removeEventListener('hl-supplier-returns-updated', reloadSupplierReturns);
    };
  }, [loadProposals, loadOrders, loadSuppliers, loadInventory, loadSupplierReturns]);

  // Deep-link: mở chi tiết đề xuất khi được gọi từ module khác (tab Đơn Hàng)
  React.useEffect(() => {
    if (!initialProposalId) return;
    setSelectedDocKey(initialProposalId);
    onInitialProposalConsumed?.();
  }, [initialProposalId, onInitialProposalConsumed]);

  // ─── Helpers ─────────────────────────────────────────────────────────────
  const resolveStatus = (item: BoardItem): ProposalStatus => item.doc.status as ProposalStatus;

  // Lấy danh sách dòng vật tư của 1 thẻ (mới: items; cũ: materials)
  const getDocItems = (doc: any): any[] => {
    if (doc && Array.isArray(doc.items)) return doc.items;
    if (doc && Array.isArray(doc.materials)) return doc.materials;
    return [];
  };

  // Tra cứu tình trạng nhận hàng thực tế của 1 dòng vật tư trong đề xuất, dựa
  // theo Đơn Mua Hàng (PO) đã tạo cho dòng đó (khớp theo id). poQty là SL hiện
  // tại trên PO (có thể đã bị hạ sau khi "Chốt số lượng thực nhận").
  const getReceivedInfo = (doc: any, itemId: string): { received: number; poQty: number | null } => {
    for (const oid of doc.purchaseOrderIds || []) {
      const po = purchaseOrders.find((o: any) => o.id === oid);
      const it = po?.items?.find((i: any) => i.id === itemId);
      if (it) return { received: it.receivedQty || 0, poQty: it.qty };
    }
    return { received: 0, poQty: null };
  };

  // Tổng số lượng ĐÃ TRẢ NCC của 1 dòng vật tư trên 1 đơn hàng — cộng dồn qua
  // mọi chứng từ Trả Hàng còn hiệu lực (status='confirmed') liên kết tới đơn
  // đó, dùng để giới hạn không cho trả vượt quá số đã nhận thật.
  const getReturnedQty = (orderId: string, itemId: string): number =>
    supplierReturns
      .filter((r: any) => r.purchaseOrderId === orderId && r.status === 'confirmed')
      .reduce((sum: number, r: any) => {
        const it = (r.items || []).find((i: any) => i.id === itemId);
        return sum + (it?.qty || 0);
      }, 0);

  const proposalTotal = (doc: any): number =>
    getDocItems(doc).reduce((s, m) => s + (m.qty || 0) * (m.price || 0), 0);

  const quoteTotal = (q: any): number =>
    (q.items || []).reduce((s: number, m: any) => s + (m.totalPrice || 0), 0);

  // Label trạng thái hiển thị cho bất kỳ doc nào (proposal, ProjectDoc cũ, đơn mua PO)
  const statusText = (doc: any): string => {
    const s = doc?.status;
    if (s && STATUS_LABEL[s as ProposalStatus]) return STATUS_LABEL[s as ProposalStatus];
    if (s === 'confirmed') return 'ĐẶT HÀNG THÀNH CÔNG';
    if (s === 'draft') return 'CHỜ ĐẶT HÀNG';
    if (s === 'active') return 'ĐẶT HÀNG THÀNH CÔNG';
    if (s === 'approved') return 'ĐÃ NHẬN HÀNG';
    if (s === 'rejected' || s === 'archived') return 'HỦY';
    return s || 'ĐỀ XUẤT';
  };

  // Quyền thao tác
  // RÀ SOÁT 2026-09: trước đây canCoordinate() chỉ xét "Loại nhóm"/danh sách người điều phối
  // đã cấu hình — HOÀN TOÀN KHÔNG đọc ô Thêm/Sửa/Xóa của module 'material_coordination' trong
  // Phân Quyền & Vai Trò, nên dù admin tắt hẳn quyền đó cho 1 nhóm, thành viên vẫn điều phối
  // được bình thường (y hệt lỗi "checkbox không có tác dụng" đã sửa ở HR/Kho/Tài Chính). Nay
  // bắt buộc phải ĐỒNG THỜI thỏa logic cũ VÀ có quyền "Sửa" module material_coordination —
  // admin phải chủ động bật quyền này cho nhóm nào thực sự cần điều phối vật tư.
  const canCoordinate = React.useCallback((uid?: string): boolean => {
    if (!uid) return false;
    const legacyAllowed =
      isRoleAdmin(uid) ||
      isRoleAccounting(uid) ||
      isRoleOffice(uid) ||
      isRoleTechnical(uid) ||
      currentUser?.username === 'admin' ||
      // Bất kỳ ai trong danh sách người điều phối vật tư đã cấu hình đều được (không chỉ 1 người).
      getMaterialCoordinators().some(c => c.id === uid);
    if (!legacyAllowed) return false;
    // Admin (role_admin/role_superadmin/"Loại nhóm" = admin) luôn full quyền, không cần xét thêm.
    if (isRoleAdmin(uid)) return true;
    // SỬA 2026-09: bản đầu chỉ xét quyền "Sửa" (edit) — chặn nhầm những nhóm được admin cấp
    // "Thêm" (create=true) nhưng chưa cấp "Sửa" (edit=false), VD nhóm "Tổ trưởng - Tổ phó"
    // (NV011 Hồ Văn Tặng không tạo được Đề Xuất Nhanh dù nhóm có create=true). canCoordinate
    // là 1 cờ dùng chung cho nhiều thao tác điều phối (tạo/sửa đề xuất, chuyển bước Kanban...),
    // nên chỉ cần có MỘT trong hai quyền Thêm/Sửa là đã được coi là "người điều phối".
    return hasModulePermission(uid, 'material_coordination', 'create')
      || hasModulePermission(uid, 'material_coordination', 'edit');
  }, [currentUser]);

  // RÀ SOÁT 2026-09: canCoordinate() ở trên (create HOẶC edit) trước đây còn được dùng để
  // gate luôn các thao tác XÓA thật sự (xóa dòng vật tư, xóa đơn hàng, xóa chứng từ trả
  // hàng) — nghĩa là 1 nhóm chỉ có create=true, delete=false vẫn xóa được, ngược ý định
  // admin. Tách riêng hàm này chỉ dùng cho các thao tác Xóa, xét đúng quyền "delete".
  const canCoordinateDelete = React.useCallback((uid?: string): boolean => {
    if (!uid) return false;
    const legacyAllowed =
      isRoleAdmin(uid) ||
      isRoleAccounting(uid) ||
      isRoleOffice(uid) ||
      isRoleTechnical(uid) ||
      currentUser?.username === 'admin' ||
      getMaterialCoordinators().some(c => c.id === uid);
    if (!legacyAllowed) return false;
    if (isRoleAdmin(uid)) return true;
    return hasModulePermission(uid, 'material_coordination', 'delete');
  }, [currentUser]);

  const canApprove = React.useCallback((uid?: string): boolean => {
    if (!uid) return false;
    if (isRoleAdmin(uid)) return true;
    if (currentUser?.username === 'admin') return true;
    // Bất kỳ ai trong danh sách người xét duyệt vật tư đã cấu hình đều được (không chỉ 1 người).
    return getMaterialApprovers().some(a => a.id === uid);
  }, [currentUser]);

  const isCoordinator = canCoordinate(currentUser?.id);
  const isCoordinatorDelete = canCoordinateDelete(currentUser?.id);
  const isApprover = canApprove(currentUser?.id);
  // Người khởi tạo đề xuất cũng được thao tác nhận hàng
  const canActOnOrder = (prop: any) => {
    if (!currentUser?.id) return false;
    if (isCoordinator) return true;
    if (prop.createdBy === currentUser.id) return true;
    return false;
  };

  // Gửi tin nhắn nhóm chat Dự án
  const sendProjectChat = React.useCallback(async (prop: any, content: string) => {
    // "Đề Xuất Kho" không gắn với dự án thật nào (projectId là sentinel ảo) → bảng
    // conversations có FK ràng buộc project_id phải tồn tại thật, luôn lỗi nếu gọi.
    if (prop.projectId === WAREHOUSE_PROJECT_ID) return;
    try {
      const project = projects.find(pr => pr.id === prop.projectId);
      const conv = await ensureProjectChatGroup(project || { id: prop.projectId, name: prop.projectName });
      // 👥 Thêm người tạo đề xuất (currentUser lúc gửi tin + prop.createdBy — có thể
      // khác nhau nếu ai đó thao tác tiếp đề xuất của người khác) vào nhóm chat dự
      // án — nếu không, người lần đầu tạo đề xuất vật tư sẽ không thấy nhóm chat.
      if (conv) {
        [currentUser?.id, prop.createdBy].filter(Boolean).forEach((mid: string) => addMemberToConversation(conv.id, mid));
      }
      // 📒 Ghi vào NHẬT KÝ dự án (nhóm chat chỉ còn thảo luận); chưa chạy migration → gửi vào nhóm chat như cũ
      const logged = await recordProjectEventFromMessage(content, {
        projectId: prop.projectId, actor: { id: currentUser?.id, name: currentUser?.name || 'Hệ thống' }, objKind: 'material', objName: prop.code,
      });
      if (!logged) await sendGroupChatMessage({
        conversationId: `conv_project_${prop.projectId}`,
        senderId: currentUser?.id || 'system',
        senderName: currentUser?.name || 'Hệ thống',
        senderRole: 'pm' as any,
        content,
        relatedEntity: { type: 'project', id: prop.projectId } as any,
      });
    } catch (e) {
      console.error('Không gửi được tin nhắn nhóm dự án:', e);
    }
  }, [projects, currentUser]);

  // ─── Unified board ───────────────────────────────────────────────────────
  const boardItems: BoardItem[] = React.useMemo(() => {
    const result: BoardItem[] = [];
    proposals.forEach(p => {
      const project = projects.find(pr => pr.id === p.projectId);
      const fallback: Project = {
        id: p.projectId || '',
        code: p.projectName || 'DA',
        name: p.projectName || 'Dự án',
        customerId: '',
        address: '',
        type: 'furniture' as any,
        contractValue: 0,
        startDate: '',
        endDate: '',
        pmId: '',
        status: 'active' as any,
        progress: 0,
      };
      result.push({ key: p.id, kind: 'proposal', project: project || fallback, doc: p });
    });
    return result;
  }, [proposals, projects]);

  // Map tra cứu O(1) theo id đơn mua hàng — dùng trong vòng lặp render thẻ Kanban
  // bên dưới để tránh purchaseOrders.filter() quét lại TOÀN BỘ đơn mua cho MỖI
  // thẻ đề xuất hiển thị, trên MỌI re-render.
  const purchaseOrdersById = React.useMemo(() => new Map(purchaseOrders.map((o: any) => [o.id, o])), [purchaseOrders]);

  // Bọc useMemo vì boardItems có thể vài trăm thẻ và trước đây filteredDocs/stats
  // tính lại (gồm gọi resolveStatus() lặp 7 lần/thẻ) ở MỌI re-render, kể cả khi
  // chỉ gõ tìm kiếm hay mở 1 thẻ chi tiết không liên quan.
  // Mã các đơn mua hàng (PO-…) của từng đề xuất, để tìm đề xuất theo MÃ ĐƠN HÀNG. Gộp 2 nguồn: danh sách đơn ghi trên đề xuất
  // (purchaseOrderIds) và các đơn trỏ ngược về đề xuất (proposalId) — đơn cũ có thể chỉ có 1 trong 2 liên kết.
  const poCodesByProposal = React.useMemo(() => {
    const m = new Map<string, string[]>();
    for (const o of purchaseOrders) {
      if (!o?.proposalId || !o?.id) continue;
      (m.get(o.proposalId) || m.set(o.proposalId, []).get(o.proposalId)!).push(String(o.id));
    }
    return m;
  }, [purchaseOrders]);

  const filteredDocs = React.useMemo(() => boardItems.filter(item => {
    // Mã đơn hàng của đề xuất: danh sách đơn ghi trên đề xuất + các đơn trỏ ngược về đề xuất
    const poCodes = [...((item.doc.purchaseOrderIds as string[] | undefined) || []), ...(poCodesByProposal.get(item.doc.id) || [])];
    const matchesSearch = matchesMaterialSearch(searchTerm, { docName: item.doc.name, docCode: item.doc.code, projName: item.project.name, projCode: item.project.code, poCodes });
    const st = resolveStatus(item);
    const matchesStatus = statusFilter === 'all' || st === statusFilter;
    return matchesSearch && matchesStatus;
  }), [boardItems, searchTerm, statusFilter, poCodesByProposal]);

  const stats = React.useMemo(() => {
    // Chỉ gọi resolveStatus() 1 lần/thẻ thay vì 6 lần filter riêng biệt.
    const counts: Record<ProposalStatus, number> = {
      find_supplier: 0, waiting_approval: 0, waiting_order: 0, ordered: 0, received: 0, cancelled: 0,
    } as Record<ProposalStatus, number>;
    boardItems.forEach(i => {
      const st = resolveStatus(i);
      if (st in counts) counts[st]++;
    });
    return { total: boardItems.length, ...counts };
  }, [boardItems]);

  // ─── Proposal persistence ────────────────────────────────────────────────
  const saveProposal = React.useCallback(async (p: any) => {
    await dbService.materialProposals.save({ ...p, updatedAt: new Date().toISOString() });
    window.dispatchEvent(new CustomEvent('hl-material-proposals-updated'));
  }, []);

  // Cho phép sửa SL/Đơn giá của từng dòng vật tư trong bảng "Danh mục vật tư"
  // khi đề xuất còn ở giai đoạn TÌM NHÀ CUNG CẤP / CHỜ DUYỆT (chưa lên đơn
  // hàng) — đúng lúc dữ liệu (đặc biệt là đơn giá 0đ do NCC chưa báo giá dòng
  // đó) cần được người có trách nhiệm điều chỉnh trước khi đề xuất được DUYỆT.
  // Sau khi đã "Chờ đặt hàng" trở đi, số liệu phải khớp với báo giá đã chọn
  // nên KHÔNG cho sửa tay ở đây nữa (tránh lệch với báo giá NCC đã duyệt).
  const canEditProposalItems = (prop: any): boolean => {
    if (!prop) return false;
    if (prop.status === 'find_supplier') return isCoordinator;
    if (prop.status === 'waiting_approval') return isApprover;
    return false;
  };

  const updateProposalItemField = async (prop: any, itemId: string, field: 'qty' | 'price', rawValue: string) => {
    const value = Math.max(0, Number(rawValue) || 0);
    const items = (prop.items || []).map((it: any) =>
      it.id === itemId ? { ...it, [field]: value, totalPrice: field === 'qty' ? value * (it.price || 0) : (it.qty || 0) * value } : it
    );
    await saveProposal({ ...prop, items });
  };

  // Cho phép XÓA 1 dòng vật tư khỏi đề xuất ở 4 giai đoạn: Tìm nhà cung cấp,
  // Chờ duyệt, Chờ đặt hàng, Đặt hàng thành công (KHÔNG cho ở "Đã nhận hàng"
  // vì lúc đó đã có số liệu nhận hàng thực tế gắn với dòng, xóa sẽ làm sai
  // lệch dữ liệu đã đối soát). Quyền theo đúng người phụ trách từng giai đoạn:
  // coordinator quản lý find_supplier/waiting_order/ordered, approver phê
  // duyệt ở waiting_approval — giống canEditProposalItems ở trên, chỉ mở rộng
  // thêm 2 giai đoạn sau.
  const canDeleteProposalItem = (prop: any): boolean => {
    if (!prop) return false;
    if (prop.status === 'find_supplier') return isCoordinatorDelete;
    if (prop.status === 'waiting_approval') return isApprover;
    if (prop.status === 'waiting_order') return isCoordinatorDelete;
    if (prop.status === 'ordered') return isCoordinatorDelete;
    return false;
  };

  // Xóa 1 dòng vật tư khỏi đề xuất, có cảnh báo trước khi xác nhận. Nếu đề
  // xuất ĐÃ lên Đơn Mua Hàng (purchaseOrderIds), đồng thời gỡ dòng đó khỏi
  // (các) đơn hàng liên quan và tính lại tổng tiền/công nợ — tránh 2 nguồn dữ
  // liệu (đề xuất vs đơn hàng) lệch nhau, vốn sẽ làm sai số tiền phải trả NCC
  // ở Tài Chính - Kế Toán (xem ghi chú tại saveOrderEdit — cùng công thức).
  const deleteProposalItem = (prop: any, itemId: string) => {
    const item = (prop.items || []).find((it: any) => it.id === itemId);
    if (!item) return;
    const linkedOrderIds: string[] = prop.purchaseOrderIds || [];
    const hasOrder = linkedOrderIds.length > 0;

    const doDelete = async () => {
      try {
        const items = (prop.items || []).filter((it: any) => it.id !== itemId);
        await saveProposal({ ...prop, items });

        if (hasOrder) {
          for (const oid of linkedOrderIds) {
            const po = purchaseOrders.find((o: any) => o.id === oid);
            if (!po || !(po.items || []).some((it: any) => it.id === itemId)) continue;
            const poItems = (po.items || []).filter((it: any) => it.id !== itemId);
            const tongTien = poItems.reduce((s: number, it: any) => s + (it.qty || 0) * (it.price || 0), 0);
            const updatedPo = { ...po, items: poItems, tongTien, congNo: tongTien - (po.thanhToanThucTe || 0) };
            await dbService.purchaseOrders.save(updatedPo).catch(() => {});
          }
          loadOrders();
        }
        showNotification(`Đã xóa vật tư "${item.name}" khỏi đề xuất.`, 'Xóa vật tư', 'success');
      } catch (e) {
        showNotification('Có lỗi khi xóa vật tư. Vui lòng thử lại.', 'Lỗi', 'warning');
      }
    };

    const orderWarning = hasOrder
      ? ' Vật tư này ĐÃ LÊN ĐƠN HÀNG — xóa sẽ đồng thời gỡ khỏi (các) đơn hàng liên quan và tính lại tổng tiền/công nợ.'
      : '';
    askConfirmation(
      `Xóa vật tư "${item.name}" (SL: ${item.qty || 0} ${item.unit || ''}) khỏi đề xuất này?${orderWarning} Hành động này không thể hoàn tác.`,
      'Xác nhận xóa vật tư',
      doDelete,
      'Xóa vật tư',
      'Hủy bỏ'
    );
  };

  // ─── Thùng rác: đề xuất bị HỦY (tự xóa sau 30 ngày + khôi phục) ─────────
  const DAYS_TO_AUTO_DELETE = 30;
  const DAY_MS = 24 * 60 * 60 * 1000;

  const cancelledProposals = React.useMemo(() =>
    boardItems.filter(i => i.kind === 'proposal' && resolveStatus(i) === 'cancelled'),
  [boardItems]);

  // Ngày bị HỦY = lần cập nhật cuối khi chuyển sang cancelled
  const cancelledAtMs = (p: any): number => {
    const t = new Date(p.updatedAt || p.createdAt || 0).getTime();
    return isNaN(t) ? 0 : t;
  };
  // Số ngày còn lại trước khi tự xóa (0 = sẽ xóa hôm nay)
  const daysUntilDeletion = (p: any): number => {
    const base = cancelledAtMs(p);
    if (!base) return DAYS_TO_AUTO_DELETE;
    const remain = DAYS_TO_AUTO_DELETE - Math.floor((Date.now() - base) / DAY_MS);
    return Math.max(0, Math.min(DAYS_TO_AUTO_DELETE, remain));
  };

  // Hủy hẳn các đơn mua hàng "treo" của 1 đề xuất SẮP BỊ XÓA vĩnh viễn. Hủy đề xuất không tự hủy đơn;
  // chi phí công trình chỉ bỏ các đơn đó nhờ thấy đề xuất ở trạng thái 'cancelled'. Xóa đề xuất đi
  // thì mất dấu hiệu → đơn quay lại bị tính vào chi phí. Chỉ hủy đơn chắc chắn thừa (xem proposalVoid.ts).
  // Trả về true nếu có thể xóa đề xuất; lỗi đọc dữ liệu → trả false để KHÔNG xóa (an toàn hơn xóa nhầm).
  const voidDanglingOrdersBeforeDelete = async (p: any): Promise<boolean> => {
    try {
      // Đọc MỚI từ server (không dùng state có thể cũ) để chắc đơn chưa kịp bị thanh toán/nhận hàng
      const [orders, liabilities] = await Promise.all([
        dbService.purchaseOrders.list(),
        dbService.accountingLiabilities.list(),
      ]);
      const recorded = new Set<string>();
      (liabilities || []).forEach((l: any) => {
        if (Array.isArray(l?.recordedPurchaseOrderIds)) l.recordedPurchaseOrderIds.forEach((id: string) => recorded.add(id));
      });
      for (const o of ordersToVoidOnProposalDelete(p, orders, recorded)) {
        await dbService.purchaseOrders.save({ ...o, status: 'cancelled' });
      }
      return true;
    } catch (e) {
      console.error('Lỗi hủy đơn treo trước khi xóa đề xuất:', e);
      return false;
    }
  };

  // Tự động xóa các đề xuất HỦY quá 30 ngày (chạy mỗi khi proposals thay đổi)
  const cleanupCancelledProposals = React.useCallback(async () => {
    try {
      const cancelled = proposals.filter(p => p.status === 'cancelled');
      let deleted = 0;
      for (const p of cancelled) {
        const base = cancelledAtMs(p);
        if (base && Date.now() - base > DAYS_TO_AUTO_DELETE * DAY_MS) {
          if (!(await voidDanglingOrdersBeforeDelete(p))) continue; // chưa dọn được đơn → để lần sau, không xóa
          await dbService.materialProposals.delete(p.id).catch(() => {});
          deleted++;
        }
      }
      if (deleted > 0) {
        window.dispatchEvent(new CustomEvent('hl-material-proposals-updated'));
      }
    } catch (e) {
      console.error('Lỗi dọn đề xuất HỦY quá 30 ngày:', e);
    }
  }, [proposals]);

  React.useEffect(() => { cleanupCancelledProposals(); }, [cleanupCancelledProposals]);

  // Tự dọn định kỳ mỗi giờ để các đề xuất HỦY quá 30 ngày bị xóa dù app mở lâu
  React.useEffect(() => {
    const timer = setInterval(() => { cleanupCancelledProposals(); }, 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, [cleanupCancelledProposals]);

  // Nạp Danh mục MUA (autocomplete "Tên vật tư") — giống ConnectedToolsModal.tsx
  React.useEffect(() => {
    const syncCatalog = () => dbService.purchaseProductCatalog.list().then(setPurchaseCatalog).catch(e => console.error(e));
    syncCatalog();
    window.addEventListener('hl-warehouse-data-updated', syncCatalog);
    return () => window.removeEventListener('hl-warehouse-data-updated', syncCatalog);
  }, []);

  // Đóng dropdown Danh mục MUA khi click ra ngoài hoặc bấm Escape
  React.useEffect(() => {
    if (quickPropCatalogOpenIdx === null) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (quickPropCatalogDropdownRef.current && quickPropCatalogDropdownRef.current.contains(t)) return;
      if (quickPropCatalogInputRef.current && (quickPropCatalogInputRef.current === t || quickPropCatalogInputRef.current.contains(t))) return;
      setQuickPropCatalogOpenIdx(null);
      setQuickPropCatalogRect(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setQuickPropCatalogOpenIdx(null); setQuickPropCatalogRect(null); }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [quickPropCatalogOpenIdx]);

  // Chọn 1 sản phẩm từ Danh mục MUA → gán vào dòng đang mở (tên, ĐVT, quy cách, mã, đơn giá)
  const selectQuickPropCatalogItem = (p: any) => {
    const openIdx = quickPropCatalogOpenIdx;
    if (openIdx === null) return;
    setQuickPropItems(prev => prev.map((it, i) => i === openIdx
      ? {
          ...it,
          name: p.tenSanPham,
          unit: p.donViTinh || it.unit,
          spec: p.quyCach || it.spec,
          maSanPham: p.ma_san_pham ?? p.maSanPham ?? '',
          price: p.donGia ?? it.price,
        }
      : it));
    setQuickPropCatalogOpenIdx(null);
    setQuickPropCatalogRect(null);
  };

  // Lọc Danh mục MUA theo từ khóa của dòng đang mở dropdown
  const getQuickPropCatalogFiltered = () => {
    if (quickPropCatalogOpenIdx === null) return [];
    const openRow = quickPropItems[quickPropCatalogOpenIdx];
    const term = (openRow?.name || '').toLowerCase();
    return purchaseCatalog
      .filter(p => !term || String(p.tenSanPham || '').toLowerCase().includes(term))
      .slice(0, 30);
  };

  // ─── Quick Proposal: tạo đề xuất vật tư nhanh ─────────────────────────────
  const addQuickPropItem = () => {
    setQuickPropItems(prev => [...prev, {
      id: `item_${Date.now()}_${prev.length}`,
      name: '', qty: 1, unit: 'cái', spec: '', price: 0, note: '',
    }]);
  };
  const updateQuickPropItem = (idx: number, field: string, value: any) => {
    setQuickPropItems(prev => prev.map((it, i) => i === idx ? { ...it, [field]: value } : it));
  };
  const removeQuickPropItem = (idx: number) => {
    setQuickPropItems(prev => prev.filter((_, i) => i !== idx));
  };
  const submitQuickProposal = async () => {
    // RÀ SOÁT 2026-09: hàm này trước đây KHÔNG kiểm tra quyền điều phối — bất kỳ ai
    // mở được modal (kể cả người bị tắt Thêm/Sửa/Xóa ở module material_coordination)
    // đều tạo được đề xuất mới. Gate cùng điều kiện với các thao tác điều phối khác.
    if (!canCoordinate(currentUser?.id)) {
      showNotification('Bạn không có quyền "Thêm" ở phân hệ Điều Phối Vật Tư.', '⛔ Không đủ quyền', 'warning');
      return;
    }
    // "Đề Xuất Kho": không thuộc dự án thật nào — dùng "dự án ảo" Kho Tổng
    // (board đã có sẵn cơ chế fallback dựng project giả từ projectId/projectName).
    const proj: any = quickPropIsWarehouse
      ? { id: WAREHOUSE_PROJECT_ID, name: WAREHOUSE_PROJECT_NAME, code: 'KHO' }
      : projects.find(p => p.id === quickPropProject);
    if (!proj) { showNotification('Vui lòng chọn dự án.', 'Thiếu dự án', 'warning'); return; }
    const validItems = quickPropItems.filter(it => it.name.trim());
    if (validItems.length === 0) { showNotification('Cần ít nhất 1 vật tư có tên.', 'Thiếu vật tư', 'warning'); return; }
    const now = new Date();
    const codePrefix = `VATTU-${proj.code || proj.name?.slice(0, 6).toUpperCase() || 'DA'}-${now.getFullYear()}`; // số thứ tự do hàm tạo đề xuất cấp
    const creatorId = currentUser?.id || '';
    const creatorName = currentUser?.name || '—';
    try {
      const { created, code } = await createMaterialProposalsFromItems({
        items: validItems,
        code: codePrefix,
        projectId: proj.id,
        projectName: proj.name,
        taskId: quickPropTask || undefined,
        taskName: quickPropTask ? (proj as any).tasks?.find((t: any) => t.id === quickPropTask)?.name || '' : '',
        createdBy: creatorId,
        createdByName: creatorName,
        notes: quickPropNotes,
      });
      // Gửi chat nhóm dự án — "Đề Xuất Kho" không có dự án thật (FK conversations.project_id sẽ lỗi) nên bỏ qua
      if (!quickPropIsWarehouse) {
        try {
          const conv = await ensureProjectChatGroup(proj);
          // 👥 Thêm người tạo đề xuất nhanh vào nhóm chat dự án — nếu chưa từng
          // tham gia dự án này, họ sẽ không thấy nhóm chat dù được nhắc trong tin.
          if (conv && creatorId) addMemberToConversation(conv.id, creatorId);
          // 📒 Ghi vào NHẬT KÝ dự án (nhóm chat chỉ còn thảo luận); chưa chạy migration → gửi vào nhóm chat như cũ
          const quickMsg = MT.nk.deXuatVatTu({ code, project: proj.name, lines: validItems.map(i => `• ${i.name} × ${i.qty} ${i.unit}`) });
          const logged = await recordProjectEventFromMessage(quickMsg, { projectId: proj.id, actor: { id: creatorId, name: creatorName }, objKind: 'material', objName: code });
          if (!logged) await sendGroupChatMessage({
            conversationId: `conv_project_${proj.id}`,
            senderId: creatorId,
            senderName: creatorName,
            senderRole: 'pm' as any,
            content: quickMsg,
            relatedEntity: { type: 'project', id: proj.id } as any,
          });
        } catch (e) { /* ignore */ }
      }
      showNotification(`Đã tạo ${created.length} đề xuất vật tư.`, 'Tạo đề xuất thành công', 'success');
      setQuickPropModal(false);
      setQuickPropProject(''); setQuickPropTask(''); setQuickPropItems([]); setQuickPropNotes(''); setQuickPropIsWarehouse(false);
    } catch (e) {
      showNotification('Lỗi khi tạo đề xuất. Vui lòng thử lại.', 'Lỗi', 'warning');
    }
  };

  // Tính toán bản đề xuất "vừa bước vào" cột `target` — chỉ giữ dữ liệu hợp lệ
  // cho bước đó, xóa sạch dữ liệu của các bước sau (tránh trạng thái lệch).
  const buildResetProposalForColumn = (p: any, target: ProposalStatus): any => {
    // Chỉ giữ thông tin cơ bản của vật tư (tên, sl, đvt, quy cách, mã)
    const baseItems = (p.items || []).map((it: any) => ({
      id: it.id,
      name: it.name,
      qty: it.qty,
      unit: it.unit,
      spec: it.spec,
      note: it.note,
      maSanPham: it.maSanPham,
    }));
    // Vật tư chưa gán NCC/giá (sẽ được báo giá/thiết lập ở các bước sau)
    const blankItems = baseItems.map((it: any) => ({
      ...it, price: 0, totalPrice: 0, supplierId: undefined, supplierName: undefined,
    }));

    const base: any = {
      ...p,
      status: target,
      quotes: [],
      chosenQuoteId: null,
      supplierId: null,
      supplierName: null,
      purchaseOrderIds: [],
      items: blankItems,
    };

    // TÌM NHÀ CUNG CẤP: khởi đầu hoàn toàn trắng — chỉ có danh sách vật tư
    if (target === 'find_supplier') return base;

    // CHỜ DUYỆT: cần giữ báo giá (để gửi xét duyệt), xóa quote được chọn & NCC
    if (target === 'waiting_approval') {
      return { ...base, quotes: p.quotes || [] };
    }

    // CHỜ ĐẶT HÀNG: sau duyệt → áp dụng NCC + giá từ báo giá được chọn vào vật tư
    if (target === 'waiting_order') {
      const quotes = p.quotes || [];
      const chosen = quotes.find((q: any) => q.id === p.chosenQuoteId)
        || (quotes.length ? quotes[0] : null);
      const items = (p.items || []).map((it: any) => {
        const qi = chosen ? (chosen.items || []).find((x: any) => x.id === it.id) : null;
        const price = qi ? qi.price : 0;
        return {
          ...it,
          supplierId: qi?.supplierId || '',
          supplierName: qi?.supplierName || '',
          price,
          totalPrice: price * (it.qty || 0),
        };
      });
      return {
        ...base,
        quotes,
        chosenQuoteId: chosen ? chosen.id : null,
        supplierId: chosen?.supplierId || null,
        supplierName: chosen?.supplierName || null,
        items,
      };
    }

    // ĐẶT HÀNG THÀNH CÔNG / ĐÃ NHẬN HÀNG: giữ nguyên báo giá, NCC, đơn hàng đã có
    return {
      ...base,
      quotes: p.quotes || [],
      chosenQuoteId: p.chosenQuoteId || null,
      supplierId: p.supplierId || null,
      supplierName: p.supplierName || null,
      purchaseOrderIds: p.purchaseOrderIds || [],
      items: (p.items || []).map((it: any) => ({ ...it })),
    };
  };

  // Khôi phục 1 đề xuất đã HỦY về cột đã chọn. CHỦ Ý KHÔNG đụng vào receivedQty
  // của các đơn hàng liên kết — trước đây ép receivedQty về 0 (cột ĐẶT HÀNG
  // THÀNH CÔNG) hoặc về đủ số lượng (cột ĐÃ NHẬN HÀNG), có nguy cơ ghi đè mất
  // dữ liệu nhận hàng từng phần thực tế đã ghi nhận trước khi đề xuất bị hủy.
  const restoreProposal = async (p: any) => {
    const target = restoreTargets[p.id] || 'waiting_order';
    const patched = buildResetProposalForColumn(p, target);
    await saveProposal(patched);
    showNotification(
      `Đã khôi phục đề xuất ${p.code} về cột ${STATUS_LABEL[target]} (đã reset dữ liệu cho bước này).`,
      'Khôi phục thành công',
      'success'
    );
  };

  // Xóa vĩnh viễn 1 đề xuất đã HỦY (không chờ 30 ngày)
  const deleteCancelledNow = (p: any) => {
    askConfirmation(
      `⚠️ Xóa VĨNH VIỄN đề xuất ${p.code} (dự án ${p.projectName}) khỏi hệ thống?\nThao tác này không thể hoàn tác.`,
      "Xác nhận xóa vĩnh viễn",
      async () => {
        // Hủy đơn treo của đề xuất trước, nếu không đọc được dữ liệu thì không xóa
        if (!(await voidDanglingOrdersBeforeDelete(p))) {
          showNotification('Không thể kiểm tra các đơn mua hàng của đề xuất này, vui lòng thử lại.', 'Chưa xóa', 'warning');
          return;
        }
        await dbService.materialProposals.delete(p.id).catch(() => {});
        window.dispatchEvent(new CustomEvent('hl-material-proposals-updated'));
        showNotification(`Đã xóa vĩnh viễn đề xuất ${p.code}.`, 'Đã xóa', 'info');
      },
      "Xóa vĩnh viễn",
      "Trở lại"
    );
  };

  const activeDetail = boardItems.find(item => item.key === selectedDocKey);

  const handleSelectDoc = (key: string) => {
    setSelectedDocKey(key);
    setChosenQuoteId('');
    setItemSupplierDraft({});
  };

  // ─── Quote (TÌM NHÀ CUNG CẤP) ───────────────────────────────────────────
  const openQuoteModal = (prop: any) => {
    const prices: Record<string, number> = {};
    (prop.items || []).forEach((it: any) => { prices[it.id] = it.price || 0; });
    setQuotePrices(prices);
    setQuoteItemSuppliers({});
    setQuoteSupplierId('');
    setEditingQuoteId('');
    setQuoteModal({ open: true, proposalId: prop.id });
  };

  const openEditQuote = (prop: any, quote: any) => {
    const prices: Record<string, number> = {};
    const itemSups: Record<string, string> = {};
    (prop.items || []).forEach((it: any) => {
      const qi = (quote.items || []).find((x: any) => x.id === it.id);
      prices[it.id] = qi ? qi.price : it.price || 0;
      itemSups[it.id] = qi?.supplierId || it.supplierId || '';
    });
    setQuotePrices(prices);
    setQuoteItemSuppliers(itemSups);
    setQuoteSupplierId('');
    setEditingQuoteId(quote.id);
    setQuoteModal({ open: true, proposalId: prop.id });
  };

  const addQuote = async () => {
    // RÀ SOÁT 2026-09: thêm/sửa báo giá NCC cho đề xuất (bước TÌM NHÀ CUNG CẤP) trước
    // đây không kiểm tra quyền điều phối viên.
    if (!canCoordinate(currentUser?.id)) {
      showNotification('Bạn không có quyền thêm/sửa báo giá cho đề xuất vật tư.', '⛔ Không đủ quyền', 'warning');
      return;
    }
    const prop = proposals.find(p => p.id === quoteModal.proposalId);
    if (!prop) return;
    const items = prop.items || [];
    const supplierIds = items.map((it: any) => quoteItemSuppliers[it.id] || '');
    if (supplierIds.some((id: any) => !id)) { showNotification('Vui lòng chọn Nhà Cung Cấp cho TẤT CẢ sản phẩm!', 'Thiếu NCC', 'warning'); return; }
    // Tránh trùng bộ nhà cung cấp đã có báo giá (bỏ qua chính báo giá đang sửa)
    const key = [...new Set(supplierIds)].sort().join(',');
    const dup = (prop.quotes || []).some((q: any) => {
      if (q.id === editingQuoteId) return false;
      const qIds = [...new Set((q.items || []).map((x: any) => x.supplierId).filter(Boolean))].sort().join(',');
      return qIds === key;
    });
    if (dup) { showNotification('Bộ nhà cung cấp này đã có báo giá cho đề xuất.', 'Trùng NCC', 'warning'); return; }
    if (!editingQuoteId && (prop.quotes || []).length >= 3) { showNotification('Tối đa 3 báo giá.', 'Giới hạn', 'warning'); return; }
    const qItems = items.map((it: any) => {
      const sid = quoteItemSuppliers[it.id] || '';
      const sup = suppliers.find((s: any) => s.id === sid);
      const price = quotePrices[it.id] ?? it.price ?? 0;
      return { id: it.id, name: it.name, qty: it.qty, unit: it.unit, spec: it.spec, supplierId: sid, supplierName: sup?.name || '', price, totalPrice: price * (it.qty || 0) };
    });
    const names = [...new Set(qItems.map((q: any) => q.supplierName).filter(Boolean))];
    const supplierName = names.length === 1 ? names[0] : `${names.length} nhà cung cấp`;
    const primarySid = qItems.find((q: any) => q.supplierId)?.supplierId || '';
    const quotes = editingQuoteId
      ? (prop.quotes || []).map((q: any) => q.id === editingQuoteId
          ? { ...q, supplierId: primarySid, supplierName, items: qItems, updatedAt: new Date().toISOString() }
          : q)
      : [...(prop.quotes || []), {
          id: `quote_${Date.now()}`,
          supplierId: primarySid,
          supplierName,
          items: qItems,
          createdAt: new Date().toISOString(),
          createdBy: currentUser?.id || '',
          createdByName: currentUser?.name || '',
        }];
    await saveProposal({ ...prop, quotes });
    setQuoteItemSuppliers({});
    setQuotePrices({});
    setQuoteSupplierId('');
    setEditingQuoteId('');
    showNotification(editingQuoteId ? `Đã cập nhật báo giá (${supplierName}).` : `Đã thêm báo giá (${supplierName}).`, 'Thành công', 'success');
  };

  const addQuickSupplier = async () => {
    const name = quickSupplierName.trim();
    if (!name) { showNotification('Vui lòng nhập tên nhà cung cấp.', 'Thiếu tên', 'warning'); return; }
    const dup = suppliers.find(s => s.name.trim().toLowerCase() === name.toLowerCase());
    const newId = dup ? dup.id : `SUP_${Date.now()}`;
    if (!dup) {
      const newSup: any = {
        id: newId,
        name,
        representative: '',
        phone: '',
        email: '',
        address: '',
        field: 'vật tư',
        bankAccount: '',
        bankName: '',
        note: '',
        debt: 0,
      };
      try { await dbService.suppliers.save(newSup); } catch (e) { /* ignore */ }
      window.dispatchEvent(new CustomEvent('hl-suppliers-updated'));
    }
    setQuoteSupplierId(newId);
    setQuickSupplierName('');
    setShowQuickSupplier(false);
    showNotification(`Đã ${dup ? 'chọn' : 'thêm'} NCC "${name}".`, 'Thành công', 'success');
  };

  // ─── ORDER: edit / delete / print / share ────────────────────────────────
  // html2canvas + jsPDF (dynamic import) — chỉ load khi cần chia sẻ/in PDF.
  // KHÔNG dùng html2pdf.js cho bước chụp+ghép PDF: hàm toContainer() nội bộ
  // của html2pdf.js clone phần tử nguồn vào 1 wrapper riêng rồi gán
  // `container.height = ...` (gán thẳng property, KHÔNG phải `.style.height`)
  // — với <div>, property "height" không tồn tại nên dòng này không có tác
  // dụng gì, khiến container luôn cao 0 và html2canvas chụp ra ảnh trắng hoàn
  // toàn (đã xác minh bằng cách chụp trực tiếp qua html2canvas: ra ảnh đúng,
  // còn qua html2pdf().toCanvas(): ảnh cao 0px). Gọi html2canvas trực tiếp rồi
  // tự ghép ảnh vào PDF bằng jsPDF (tự chia trang nếu nội dung dài hơn 1 trang).
  const loadHtml2Canvas = async () => {
    const mod = await import('html2canvas');
    return (mod as any).default || mod;
  };
  const loadJsPdf = async () => {
    const mod = await import('jspdf');
    return (mod as any).jsPDF || (mod as any).default;
  };

  // Escape HTML để tránh lỗi khi tên/vị trí chứa ký tự đặc biệt
  const esc = (s: any): string => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Tính toán context (bên mua/nhận/điều phối) cho Đơn Mua Hàng
  const resolveOrderCtx = (order: any) => {
    const prop = proposals.find((p: any) => (p.purchaseOrderIds || []).includes(order.id))
      || orderDetailModal.proposal;
    const proj = projects.find((pr: any) => pr.id === (prop?.projectId))
      || orderDetailModal.project;
    const proposerEmp = employees.find((e: any) => e.id === prop?.createdBy);
    // Đề xuất (proposal) KHÔNG có sẵn trường coordinatorId/coordinatorName (chưa từng được
    // set ở bất kỳ đâu khi tạo đề xuất) — "Người điều phối" thực chất là người được CHỈ ĐỊNH
    // trong Quyền Phê Duyệt (loại 'material_coordinator'), lấy qua getMaterialCoordinators().
    const materialCoordinators = getMaterialCoordinators();
    const coordinatorEmp = employees.find((e: any) => e.id === (prop?.coordinatorId || materialCoordinators[0]?.id));
    // Người lập phiếu: order chỉ lưu createdBy (ID nhân viên), không lưu createdByName
    // → phải tra cứu tên thật từ danh sách nhân viên, không hiển thị thẳng mã NV.
    const creatorEmp = employees.find((e: any) => e.id === order.createdBy);
    return {
      companyProfile: businessInfo || {},
      projectName: proj?.name || prop?.projectName || '',
      receiverName: prop?.createdByName || '—',
      receiverPhone: proposerEmp?.phone || '—',
      deliveryAddress: proj?.address || '—',
      creatorName: creatorEmp?.name || order.createdByName || '—',
      // Nhiều người điều phối được cấu hình → liệt kê đủ tên (ngăn cách dấu phẩy) thay vì chỉ 1 người.
      coordinatorName: prop?.coordinatorName || materialCoordinators.map(c => c.name).join(', ') || '—',
      coordinatorPhone: coordinatorEmp?.phone || '—',
    };
  };

  // Sinh HTML tài liệu Đơn Mua Hàng (dùng chung cho preview / in / chia sẻ PDF)
  const buildPurchaseOrderHtml = (order: any, ctx: any) => {
    const cp = ctx.companyProfile || {};
    const rows = (order.items || []).map((it: any, i: number) => `
      <tr>
        <td style="text-align:center">${i + 1}</td>
        <td>${esc(it.name)}</td>
        <td style="text-align:center">${it.qty || 0}</td>
        <td style="text-align:center">${esc(it.unit)}</td>
        <td>${esc(it.spec || '—')}</td>
        <td style="text-align:right;white-space:nowrap">${((it.price || 0).toLocaleString('vi-VN'))} ₫</td>
        <td style="text-align:right;white-space:nowrap">${((it.qty || 0) * (it.price || 0)).toLocaleString('vi-VN')} ₫</td>
      </tr>`).join('');
    const total = order.tongTien || (order.items || []).reduce((s: number, it: any) => s + (it.qty || 0) * (it.price || 0), 0);
    return `<!doctype html><html><head><meta charset="utf-8"><title>Đơn Mua Hàng ${esc(order.id)}</title>
      <style>
        /* Khổ A5 (148 x 210mm) — nhỏ hơn A4 nên toàn bộ cỡ chữ/khoảng cách bên
           dưới được thu gọn theo tỉ lệ so với template gốc A4, không chỉ đổi
           mỗi @page (nếu không nội dung sẽ tràn/vỡ dòng trên khổ giấy nhỏ hơn). */
        @page { size: A5; margin: 10mm 12mm; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        /* .pdf-export-root: khi xuất PDF (html2canvas), nội dung được nhúng
           trực tiếp vào 1 div của trang chính thay vì thẻ <body> thật (xem
           generateOrderPdfBlob) — nhân đôi selector để font/màu gốc vẫn áp
           dụng đúng trong cả 2 trường hợp (in trực tiếp qua <body> và xuất PDF). */
        body, .pdf-export-root { font-family: 'Times New Roman', serif; color: #1a1a1a; font-size: 10px; line-height: 1.45; }
        .page { padding: 0; }
        /* Header dùng table thay vì flex: flex render không ổn định trong
           html2canvas (PDF chia sẻ) khiến 2 cột lệch/đè nhau — table thì luôn
           khớp giữa bản in trình duyệt và PDF xuất ra. */
        table.header { width: 100%; border-collapse: collapse; margin-bottom: 5px; }
        table.header td { vertical-align: top; padding: 0; }
        .company-info { width: 58%; }
        .company-info .name { font-size: 12px; font-weight: bold; margin-bottom: 2px; }
        .company-info .detail { font-size: 9px; color: #333; margin: 1px 0; }
        .center-title { text-align: center; width: 42%; }
        .center-title .country { font-size: 10.5px; font-weight: bold; letter-spacing: 0.3px; }
        .center-title .motto { font-size: 8.5px; font-style: italic; color: #444; }
        .center-title .divider { width: 45px; height: 1px; background: #111; margin: 3px auto; }
        .center-title .doc-title { font-size: 15px; font-weight: bold; letter-spacing: 0.5px; margin-top: 6px; text-transform: uppercase; }
        .center-title .doc-code { font-size: 9.5px; font-weight: bold; margin-top: 2px; }
        .center-title .doc-date { font-size: 8.5px; color: #555; margin-top: 1px; }
        hr { border: none; border-top: 1.5px solid #222; margin: 7px 0; }
        /* Khối "BÊN MUA" / "BÊN BÁN" tách riêng, có viền + thanh tiêu đề nền
           xám — thay cho 2 bảng info gộp chung khó phân biệt trước đây. */
        .party-box { margin: 5px 0; }
        .party-title { background: #e8e8e8; font-weight: bold; font-size: 9.5px; letter-spacing: 0.3px; padding: 2.5px 6px; }
        /* table-layout: fixed để trình duyệt chốt độ rộng cột theo dòng đầu
           tiên, không tính lại theo nội dung — tránh html2canvas (PDF chia
           sẻ) tính sai độ rộng cột khi có dòng dùng colspan (VD: "Dự án"),
           gây đè chữ lên bảng vật tư bên dưới. */
        table.info { width: 100%; border-collapse: collapse; table-layout: fixed; }
        table.info td { vertical-align: top; padding: 2.5px 6px; font-size: 9px; overflow-wrap: break-word; }
        table.info .lbl { font-weight: bold; white-space: nowrap; width: 76px; color: #222; }
        table.info .val { color: #1a1a1a; }
        table.items { width: 100%; border-collapse: collapse; margin-top: 6px; }
        table.items th, table.items td { border: 0.5px solid #000; padding: 3px 4px; font-size: 8.5px; }
        table.items th { background: #e8e8e8; font-weight: bold; text-align: center; }
        table.items td { vertical-align: middle; }
        .total-row { text-align: right; font-weight: bold; font-size: 11px; margin-top: 6px; padding: 4px 0; }
        .total-words { font-size: 9px; color: #333; margin: 3px 0 12px; }
        table.signatures { width: 100%; border-collapse: collapse; margin-top: 26px; text-align: center; font-size: 9px; }
        table.signatures td { vertical-align: top; width: 33.33%; padding: 0; }
        .signatures .sig-title { font-weight: bold; font-size: 9px; }
        .signatures .sig-note { font-size: 8px; color: #666; font-style: italic; margin-top: 3px; }
        .signatures .sig-name { font-weight: bold; margin-top: 26px; font-size: 9px; }
      </style></head><body>
      <div class="page pdf-export-root">
        <table class="header"><tr>
          <td class="company-info">
            <div class="name">${esc(cp.companyName || 'TÊN DOANH NGHIỆP')}</div>
            ${cp.taxCode ? `<div class="detail">MST: ${esc(cp.taxCode)}</div>` : ''}
            ${cp.address ? `<div class="detail">Địa chỉ: ${esc(cp.address)}</div>` : ''}
            ${cp.phone ? `<div class="detail">Điện thoại: ${esc(cp.phone)}</div>` : ''}
          </td>
          <td class="center-title">
            <div class="country">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
            <div class="motto">Độc lập – Tự do – Hạnh phúc</div>
            <div class="divider"></div>
            <div class="doc-title">ĐƠN MUA HÀNG</div>
            <div class="doc-code">Mã: ${esc(order.id)}</div>
            <div class="doc-date">Ngày: ${esc(formatVietnameseDateTime(order.createdAt))}</div>
          </td>
        </tr></table>
        <hr/>
        <div class="party-box">
          <div class="party-title">BÊN MUA (BÊN A)</div>
          <table class="info">
            <tr><td class="lbl">Đơn vị:</td><td class="val" colspan="3">${esc(cp.companyName || '—')}</td></tr>
            <tr><td class="lbl">Người nhận:</td><td class="val">${esc(ctx.receiverName)}</td>
                <td class="lbl">SĐT:</td><td class="val">${esc(ctx.receiverPhone)}</td></tr>
            <tr><td class="lbl">Điều phối:</td><td class="val">${esc(ctx.coordinatorName)}</td>
                <td class="lbl">SĐT:</td><td class="val">${esc(ctx.coordinatorPhone)}</td></tr>
            <tr><td class="lbl">Địa chỉ nhận:</td><td class="val" colspan="3">${esc(ctx.deliveryAddress)}</td></tr>
            <tr><td class="lbl">Dự án:</td><td class="val" colspan="3">${esc(ctx.projectName)}</td></tr>
          </table>
        </div>
        <div class="party-box">
          <div class="party-title">BÊN BÁN (BÊN B)</div>
          <table class="info">
            <tr><td class="lbl">Đơn vị:</td><td class="val" colspan="3">${esc(order.supplierName || '—')}</td></tr>
            ${order.supplierPhone ? `<tr><td class="lbl">Điện thoại:</td><td class="val" colspan="3">${esc(order.supplierPhone)}</td></tr>` : ''}
            ${order.supplierAddress ? `<tr><td class="lbl">Địa chỉ:</td><td class="val" colspan="3">${esc(order.supplierAddress)}</td></tr>` : ''}
          </table>
        </div>
        <table class="items">
          <thead><tr>
            <th style="width:32px">STT</th>
            <th>Tên sản phẩm</th>
            <th style="width:42px">SL</th>
            <th style="width:42px">ĐVT</th>
            <th>Quy cách</th>
            <th style="width:90px;text-align:right">Đơn giá</th>
            <th style="width:100px;text-align:right">Thành tiền</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="total-row">TỔNG CỘNG: ${total.toLocaleString('vi-VN')} ₫</div>
        <div class="total-words">Bằng chữ: ${esc(numberToVietnameseWords(total))}</div>
        <table class="signatures"><tr>
          <td>
            <div class="sig-title">NGƯỜI LẬP PHIẾU</div>
            <div class="sig-note">(Ký, ghi rõ họ tên)</div>
            <div class="sig-name">${esc(ctx.creatorName)}</div>
          </td>
          <td>
            <div class="sig-title">NGƯỜI ĐIỀU PHỐI</div>
            <div class="sig-note">(Ký, ghi rõ họ tên)</div>
            <div class="sig-name">${esc(ctx.coordinatorName)}</div>
          </td>
          <td>
            <div class="sig-title">ĐẠI DIỆN BÊN BÁN</div>
            <div class="sig-note">(Ký, đóng dấu)</div>
          </td>
        </tr></table>
      </div>
      </body></html>`;
  };

  const openOrderEdit = (order: any) => {
    setOrderEditDraft(JSON.parse(JSON.stringify(order || {})));
    setOrderSupplierOpen(false);
    setOrderEditModal({ open: true, order });
  };

  const saveOrderEdit = async () => {
    if (!orderEditDraft) return;
    const items = (orderEditDraft.items || []).map((it: any) => ({ ...it, totalPrice: (it.qty || 0) * (it.price || 0) }));
    const tongTien = items.reduce((s: number, it: any) => s + (it.qty || 0) * (it.price || 0), 0);
    const updated = { ...orderEditDraft, items, tongTien, congNo: tongTien - (orderEditDraft.thanhToanThucTe || 0) };
    await dbService.purchaseOrders.save(updated).catch(() => {});
    loadOrders();
    setOrderEditModal({ open: false, order: null });
    setOrderEditDraft(null);
    setOrderSupplierOpen(false);
    showNotification(`Đã cập nhật đơn hàng ${updated.id}.`, 'Sửa đơn hàng', 'success');
  };

  const deleteOrder = (order: any) => {
    if (!isCoordinatorDelete) {
      showNotification('Bạn không có quyền xóa đơn hàng.', '⛔ Không đủ quyền', 'warning');
      return;
    }
    askConfirmation(
      `Bạn có chắc chắn muốn XÓA đơn hàng ${order.id} không? Hành động này không thể hoàn tác và sẽ gỡ liên kết khỏi đề xuất.`,
      'Xác nhận xóa',
      async () => {
        await dbService.purchaseOrders.delete(order.id).catch(() => {});
        const affected = proposals.filter(p => (p.purchaseOrderIds || []).includes(order.id));
        for (const p of affected) {
          await saveProposal({ ...p, purchaseOrderIds: (p.purchaseOrderIds || []).filter((id: string) => id !== order.id) });
        }
        loadOrders();
        showNotification(`Đã xóa đơn hàng ${order.id}.`, 'Xóa đơn hàng', 'info');
      },
      'Xóa đơn hàng',
      'Trở lại'
    );
  };

  const printOrder = (order: any) => {
    const w = window.open('', '_blank');
    if (!w) { showNotification('Vui lòng cho phép mở popup để in đơn hàng.', 'Không thể in', 'warning'); return; }
    const ctx = resolveOrderCtx(order);
    w.document.write(buildPurchaseOrderHtml(order, ctx));
    w.document.close();
    // Chờ tài liệu render xong rồi mở hộp thoại in
    w.focus();
    setTimeout(() => { try { w.print(); } catch (e) { /* ignore */ } }, 400);
  };

  // Dựng PDF Đơn Mua Hàng thành Blob — dùng chung cho cả "Chia sẻ" và "Tải PDF".
  // TRƯỚC ĐÂY: render trong 1 <iframe> ẩn (srcdoc) rồi chụp bằng html2canvas —
  // tưởng là đúng cách (giống "Xem trước"/"In") nhưng html2canvas không đọc
  // được CSS của 1 document KHÁC (document bên trong iframe) khi được gọi từ
  // window cha, nên toàn bộ style (viền bảng, màu nền tiêu đề cột, canh phải
  // "TỔNG CỘNG", cỡ chữ "ĐƠN MUA HÀNG"...) bị bỏ qua hoàn toàn — PDF xuất ra
  // chỉ còn cấu trúc <table> mặc định của trình duyệt, trông rất khác bản in
  // thật (bản in dùng w.print() ngay trên chính iframe/tab đó nên không lỗi).
  // NAY: dựng nội dung ngay trong 1 <div> ẩn của CHÍNH document đang chạy (như
  // cách xuất PDF phiếu lương ở HumanResourcesManagement.tsx đã dùng ổn định)
  // — html2canvas đọc đúng style vì phần tử thuộc cùng document với nơi gọi nó.
  const generateOrderPdfBlob = async (order: any): Promise<Blob> => {
    const ctx = resolveOrderCtx(order);
    const html = buildPurchaseOrderHtml(order, ctx);

    // Tách riêng <style> và nội dung ".page" từ chuỗi HTML đầy đủ (vốn dựng
    // sẵn cho window.print()) để nhúng vào document chính — không thể gán
    // thẳng cả chuỗi <!doctype html>...<body> vào innerHTML của 1 div vì các
    // thẻ html/head/body sẽ bị trình duyệt bỏ qua khi parse dạng fragment.
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const styleText = parsed.querySelector('style')?.textContent || '';
    const rootEl = parsed.querySelector('.page');
    if (!rootEl) throw new Error('Không dựng được nội dung để xuất PDF.');

    const container = document.createElement('div');
    container.style.position = 'fixed';
    container.style.left = '-99999px';
    container.style.top = '0';
    container.style.width = '559px'; // ~ khổ A5 148mm ở 96dpi
    container.style.background = '#ffffff';
    const styleEl = document.createElement('style');
    styleEl.textContent = styleText;
    container.appendChild(styleEl);
    container.appendChild(rootEl.cloneNode(true));
    document.body.appendChild(container);
    try {
      // Đợi 1 nhịp để trình duyệt layout xong hẳn trước khi chụp
      await new Promise((r) => setTimeout(r, 120));

      // Tự đo chiều cao thật (thay vì để html2canvas tự đoán) rồi truyền thẳng
      // qua option height/windowHeight, cộng thêm chút đệm — nếu không, dòng
      // cuối cùng (tên người ký, có margin-top) đôi khi bị chụp thiếu 1 phần
      // vì html2canvas đo hụt chiều cao ngay sát mép dưới nội dung.
      const fullHeight = Math.ceil(Math.max(
        container.scrollHeight, container.offsetHeight, container.getBoundingClientRect().height
      )) + 20;

      const [html2canvas, JsPdf] = await Promise.all([loadHtml2Canvas(), loadJsPdf()]);
      const canvas = await html2canvas(container, {
        scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff',
        height: fullHeight, windowHeight: fullHeight,
      });

      // Khớp đúng lề với @page trong buildPurchaseOrderHtml (10mm trên/dưới,
      // 12mm trái/phải, khổ A5) để PDF giống hệt bản in, không lệch lề.
      const marginTop = 10, marginSide = 12;
      const pageWidthMm = 148, pageHeightMm = 210;
      const contentWidthMm = pageWidthMm - marginSide * 2;
      const contentHeightMm = pageHeightMm - marginTop * 2;
      // Chiều cao 1 trang, quy đổi ra px của canvas theo đúng tỉ lệ chiều rộng
      // (canvas.width px ứng với contentWidthMm) — dùng để cắt canvas thành
      // nhiều lát, mỗi lát 1 trang PDF khi nội dung dài hơn 1 trang A5.
      const pageHeightPx = (contentHeightMm * canvas.width) / contentWidthMm;

      const pdf = new JsPdf({ unit: 'mm', format: 'a5', orientation: 'portrait' });
      let renderedPx = 0;
      let isFirstPage = true;
      while (renderedPx < canvas.height) {
        const sliceHeightPx = Math.min(pageHeightPx, canvas.height - renderedPx);
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = sliceHeightPx;
        sliceCanvas.getContext('2d')!.drawImage(
          canvas, 0, renderedPx, canvas.width, sliceHeightPx, 0, 0, canvas.width, sliceHeightPx
        );
        const sliceHeightMm = (sliceHeightPx * contentWidthMm) / canvas.width;
        if (!isFirstPage) pdf.addPage();
        pdf.addImage(sliceCanvas.toDataURL('image/jpeg', 0.98), 'JPEG', marginSide, marginTop, contentWidthMm, sliceHeightMm);
        renderedPx += sliceHeightPx;
        isFirstPage = false;
      }
      return pdf.output('blob');
    } finally {
      document.body.removeChild(container);
    }
  };

  // Tải PDF Đơn Mua Hàng thẳng về máy — KHÔNG qua hộp thoại Share của hệ điều
  // hành (Windows Share không có lựa chọn "Lưu về máy" trực tiếp).
  const downloadOrderPdf = async (order: any) => {
    try {
      const blob = await generateOrderPdfBlob(order);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `DonMuaHang_${order.id}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showNotification(`Đã tải "DonMuaHang_${order.id}.pdf" về thư mục Tải xuống — kéo thả file này vào khung chat Zalo để gửi.`, 'Đã tải PDF', 'success');
    } catch (e) {
      showNotification('Không thể tạo file PDF.', 'Lỗi', 'warning');
    }
  };

  // Chia sẻ trực tiếp file PDF Đơn Mua Hàng (thay vì chỉ chia sẻ link)
  const shareOrder = async (order: any) => {
    try {
      const blob = await generateOrderPdfBlob(order);
      const file = new File([blob], `DonMuaHang_${order.id}.pdf`, { type: 'application/pdf' });
      const navAny: any = navigator;
      if (navAny.canShare && navAny.canShare({ files: [file] })) {
        try {
          await navAny.share({ files: [file], title: `Đơn mua hàng ${order.id}`, text: `Đơn mua hàng ${order.id}` });
          return;
        } catch (e) { /* người dùng huỷ → fallback tải về */ }
      }
      // Thiết bị không hỗ trợ chia sẻ file → tải PDF về máy để gửi thủ công
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = file.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showNotification('Đã tải file PDF Đơn Mua Hàng về máy để gửi thủ công.', 'Đã tải PDF', 'info');
    } catch (e) {
      showNotification('Không thể tạo file PDF để chia sẻ.', 'Lỗi', 'warning');
    }
  };

  const removeQuote = async (prop: any, quoteId: string) => {
    await saveProposal({ ...prop, quotes: (prop.quotes || []).filter((q: any) => q.id !== quoteId) });
  };

  const submitForApproval = async (prop: any) => {
    if (!(prop.quotes || []).length) { showNotification('Cần ít nhất 1 báo giá để gửi xét duyệt.', 'Thiếu báo giá', 'warning'); return; }
    const proposer = prop.createdByName || currentUser?.name || '—';
    await saveProposal({ ...prop, status: 'waiting_approval' });
    await sendProjectChat(prop, `📝 Gửi duyệt đề xuất vật tư ${prop.code}\nDự án: ${prop.projectName}\nNgười đề xuất: ${proposer}\n→ Chờ Người xét duyệt duyệt.`);
    showNotification(`Đã gửi đề xuất sang bước CHỜ DUYỆT (${(prop.quotes || []).length} báo giá).`, 'Gửi xét duyệt', 'success');
    setSelectedDocKey(null);
    setIsEditing(false);
  };

  // ─── CHỜ DUYỆT ───────────────────────────────────────────────────────────
  const handleApprove = async (prop: any) => {
    // RÀ SOÁT 2026-09: nút "Duyệt"/"Từ chối" chỉ hiện khi isApprover (xem JSX bên
    // dưới) nhưng bản thân hàm không kiểm tra lại — gate lại ở đây để không có
    // đường vòng nếu sau này ai đó lỡ bỏ điều kiện isApprover && ở JSX.
    if (!isApprover) { showNotification('Bạn không có quyền duyệt đề xuất vật tư.', '⛔ Không đủ quyền', 'warning'); return; }
    const quote = (prop.quotes || []).find((q: any) => q.id === chosenQuoteId);
    if (!quote) { showNotification('Vui lòng chọn 1 báo giá để duyệt.', 'Chưa chọn báo giá', 'warning'); return; }
    const items = (prop.items || []).map((it: any) => {
      const qi = (quote.items || []).find((x: any) => x.id === it.id);
      const price = qi ? qi.price : it.price;
      return { ...it, supplierId: qi?.supplierId || it.supplierId || '', supplierName: qi?.supplierName || it.supplierName || '', price, totalPrice: price * (it.qty || 0) };
    });
    const proposer = prop.createdByName || currentUser?.name || '—';
    const approver = currentUser?.name || '—';
    await saveProposal({
      ...prop,
      status: 'waiting_order',
      chosenQuoteId: quote.id,
      items,
      supplierId: quote.supplierId,
      supplierName: quote.supplierName,
    });
    await sendProjectChat(prop, `✅ Duyệt đề xuất vật tư ${prop.code}\nDự án: ${prop.projectName}\nNgười đề xuất: ${proposer}\nNgười xét duyệt: ${approver}\nBáo giá được chọn: ${quote.supplierName}\n→ Chuyển sang bước CHỜ ĐẶT HÀNG.`);
    showNotification(`Đã duyệt và chuyển sang CHỜ ĐẶT HÀNG với báo giá của ${quote.supplierName}.`, 'Duyệt thành công', 'success');
    setSelectedDocKey(null);
    setIsEditing(false);
  };

  const handleReject = async (prop: any) => {
    if (!isApprover) { showNotification('Bạn không có quyền từ chối đề xuất vật tư.', '⛔ Không đủ quyền', 'warning'); return; }
    const proposer = prop.createdByName || currentUser?.name || '—';
    const approver = currentUser?.name || '—';
    await saveProposal({ ...prop, status: 'find_supplier' });
    await sendProjectChat(prop, `❌ Từ chối đề xuất vật tư ${prop.code}\nDự án: ${prop.projectName}\nNgười đề xuất: ${proposer}\nNgười xét duyệt: ${approver}\n→ Quay lại bước TÌM NHÀ CUNG CẤP.`);
    showNotification('Đã từ chối đề xuất, quay lại TÌM NHÀ CUNG CẤP.', 'Từ chối', 'info');
    setSelectedDocKey(null);
    setIsEditing(false);
  };

  const handleCancel = async (prop: any) => {
    if (!isCoordinator && !isApprover) { showNotification('Bạn không có quyền hủy đề xuất vật tư.', '⛔ Không đủ quyền', 'warning'); return; }
    askConfirmation(
      `Bạn có chắc chắn muốn HỦY đề xuất ${prop.code} không?`,
      "Xác nhận hủy",
      async () => {
        const proposer = prop.createdByName || currentUser?.name || '—';
        await saveProposal({ ...prop, status: 'cancelled' });
        await sendProjectChat(prop, `🗑 Hủy đề xuất vật tư ${prop.code}\nDự án: ${prop.projectName}\nNgười đề xuất: ${proposer}`);
        showNotification(`Đã chuyển đề xuất ${prop.code} vào Thùng rác (tự xóa sau 30 ngày).`, 'Đã hủy', 'info');
        setSelectedDocKey(null);
        setIsEditing(false);
      },
      "Hủy đề xuất",
      "Trở lại"
    );
  };

  // ─── CHỜ ĐẶT HÀNG ────────────────────────────────────────────────────────
  const setItemSupplier = (prop: any, itemId: string, supplierId: string) => {
    setItemSupplierDraft(prev => ({ ...prev, [itemId]: supplierId }));
  };

  const createOrders = async (prop: any) => {
    // Chặn double-submit (xem giải thích isCreatingOrder ở khai báo state) — chốt NGAY khi bấm,
    // trước bất kỳ await nào, nên không phụ thuộc vào prop/purchaseOrderIds (có thể đang stale).
    if (isCreatingOrder) return;
    setIsCreatingOrder(true);
    try {
    const items = prop.items || [];
    if (!items.some((it: any) => it.supplierId || itemSupplierDraft[it.id])) {
      showNotification('Chưa gán nhà cung cấp hoặc chọn "Xuất từ Kho có sẵn" cho sản phẩm nào.', 'Thiếu nguồn vật tư', 'warning');
      return;
    }
    if ((prop.purchaseOrderIds || []).length > 0) {
      showNotification('Đề xuất này đã có đơn hàng, không thể tạo thêm.', 'Đã có đơn hàng', 'warning');
      return;
    }
    const rawEnrichedItems = items.map((it: any) => {
      const sid = it.supplierId || itemSupplierDraft[it.id] || '';
      if (sid === WAREHOUSE_SOURCE_ID) {
        return { ...it, supplierId: WAREHOUSE_SOURCE_ID, supplierName: 'Kho có sẵn', fromWarehouse: true };
      }
      const sup = suppliers.find((s: any) => s.id === sid);
      return { ...it, supplierId: sid, supplierName: sup?.name || it.supplierName || '' };
    });

    // ── Vật tư chọn "Xuất từ Kho có sẵn": kiểm tra tồn kho TRƯỚC (chặn vượt tồn),
    // tự lấy đơn giá nhập từ kho (KHÔNG dùng giá gõ tay), rồi mới trừ tồn kho —
    // KHÔNG tạo Đơn Mua Hàng / không phát sinh công nợ NCC.
    const warehouseItemsRaw = rawEnrichedItems.filter((it: any) => it.supplierId === WAREHOUSE_SOURCE_ID);
    const currentInv: any[] = warehouseItemsRaw.length > 0 ? await dbService.inventory.list() : [];
    const matchInv = (name: string) => currentInv.find((i: any) =>
      i.code?.toLowerCase() === name?.toLowerCase() || i.name?.toLowerCase() === name?.toLowerCase());

    if (warehouseItemsRaw.length > 0) {
      const violations: string[] = [];
      for (const it of warehouseItemsRaw) {
        const matched = matchInv(it.name);
        if (!matched) { violations.push(`${it.name}: không tìm thấy trong kho`); continue; }
        if ((it.qty || 0) > (matched.qty || 0)) {
          violations.push(`${it.name}: đề xuất ${it.qty} ${it.unit}, kho chỉ còn ${matched.qty}`);
        }
      }
      if (violations.length > 0) {
        showNotification(`Vượt tồn kho hoặc không có trong kho:\n${violations.join('\n')}`, 'Không thể xuất kho', 'warning');
        return;
      }
    }

    // Đơn giá của dòng "Xuất từ Kho có sẵn" LUÔN lấy theo đơn giá nhập hiện tại của kho
    // (không dùng giá gõ tay trong đề xuất) — đúng đơn giá thực tế xuất kho.
    const enrichedItems = rawEnrichedItems.map((it: any) => {
      if (it.supplierId !== WAREHOUSE_SOURCE_ID) return it;
      const matched = matchInv(it.name);
      return matched ? { ...it, price: matched.unitPrice || 0 } : it;
    });
    const warehouseItems = enrichedItems.filter((it: any) => it.supplierId === WAREHOUSE_SOURCE_ID);

    let stockDeductedCount = 0;
    if (warehouseItems.length > 0) {
      for (const it of warehouseItems) {
        const matched = matchInv(it.name);
        if (matched) {
          matched.qty = Math.max(0, matched.qty - (it.qty || 0));
          stockDeductedCount++;
          await dbService.inventory.save(matched).catch(() => {});
        }
      }
      if (stockDeductedCount > 0) window.dispatchEvent(new CustomEvent('hl-inventory-updated'));
    }

    // Mỗi sản phẩm còn lại (gán NCC thật) thuộc đúng 1 đơn (gom theo nhà cung cấp) → tối đa 1 đơn / sản phẩm
    const groups: Record<string, any[]> = {};
    enrichedItems.forEach((it: any) => { if (it.supplierId && it.supplierId !== WAREHOUSE_SOURCE_ID) { (groups[it.supplierId] = groups[it.supplierId] || []).push(it); } });
    const createdIds: string[] = [];
    let orderIdx = 0;
    for (const [sid, groupItems] of Object.entries(groups)) {
      const sup = suppliers.find((s: any) => s.id === sid);
      const tongTien = groupItems.reduce((s: number, it: any) => s + (it.qty || 0) * (it.price || 0), 0);
      const order = {
        id: `PO-${Date.now()}-${orderIdx++}`,
        supplierId: sid,
        supplierName: sup?.name || '',
        supplierPhone: sup?.phone || '',
        supplierAddress: sup?.address || '',
        projectId: prop.projectId || '',
        projectName: prop.projectName || '',
        proposalId: prop.id,
        proposalCode: prop.code,
        items: groupItems.map((it: any) => ({
          id: it.id,
          name: it.name,
          qty: it.qty,
          unit: it.unit,
          spec: it.spec || '',
          note: it.note || '',
          price: it.price || 0,
          totalPrice: (it.qty || 0) * (it.price || 0),
        })),
        tongTien,
        thanhToanThucTe: 0,
        congNo: tongTien,
        status: 'confirmed',
        notes: `Từ đề xuất ${prop.code}`,
        createdAt: new Date().toISOString(),
        createdBy: currentUser?.id || '',
      };
      const saved = await dbService.purchaseOrders.create(order);
      createdIds.push(saved.id);
    }

    // Vật tư "Xuất từ Kho có sẵn" cho CÔNG TRÌNH (không phải Đề Xuất Kho): tạo thêm 1
    // "đơn hàng nội bộ" (fromWarehouse=true, congNo=0, đã coi như thanh toán xong) để
    // tổng hợp vào chi phí công trình (tab Đơn Hàng lọc theo dự án) — không phát sinh
    // công nợ NCC vì đây không phải mua hàng từ bên ngoài.
    if (warehouseItems.length > 0 && prop.projectId !== WAREHOUSE_PROJECT_ID) {
      const tongTien = warehouseItems.reduce((s: number, it: any) => s + (it.qty || 0) * (it.price || 0), 0);
      const order = {
        id: `PO-${Date.now()}-${orderIdx++}`,
        supplierId: WAREHOUSE_SOURCE_ID,
        supplierName: 'Kho có sẵn',
        supplierPhone: '',
        supplierAddress: '',
        projectId: prop.projectId || '',
        projectName: prop.projectName || '',
        proposalId: prop.id,
        proposalCode: prop.code,
        fromWarehouse: true,
        items: warehouseItems.map((it: any) => ({
          id: it.id,
          name: it.name,
          qty: it.qty,
          unit: it.unit,
          spec: it.spec || '',
          note: it.note || '',
          price: it.price || 0,
          totalPrice: (it.qty || 0) * (it.price || 0),
          receivedQty: it.qty, // xuất kho = nhận hàng ngay, không có bước chờ giao
        })),
        tongTien,
        thanhToanThucTe: tongTien, // coi như đã "thanh toán" xong — không công nợ
        congNo: 0,
        status: 'completed',
        notes: `Xuất kho cho đề xuất ${prop.code}`,
        createdAt: new Date().toISOString(),
        createdBy: currentUser?.id || '',
      };
      const saved = await dbService.purchaseOrders.create(order);
      createdIds.push(saved.id);
    }

    // Nếu TOÀN BỘ vật tư đều xuất từ kho (không gán NCC thật nào) → coi như đã nhận
    // hàng xong ngay, không cần qua bước "Đặt hàng thành công" (vốn dành cho việc
    // theo dõi PO chờ giao từ NCC thật).
    const allWarehouseOnly = Object.keys(groups).length === 0 && warehouseItems.length > 0;
    await saveProposal({
      ...prop,
      items: enrichedItems,
      purchaseOrderIds: [...(prop.purchaseOrderIds || []), ...createdIds],
      status: allWarehouseOnly ? 'received' : prop.status,
    });
    setItemSupplierDraft({});
    loadOrders();
    const proposer = prop.createdByName || currentUser?.name || '—';
    const coordinator = currentUser?.name || '—';
    const summaryParts: string[] = [];
    if (createdIds.length > 0) summaryParts.push(`${createdIds.length} đơn hàng mua (${createdIds.join(', ')})`);
    if (stockDeductedCount > 0) summaryParts.push(`trừ kho ${stockDeductedCount} mặt hàng`);
    const summary = summaryParts.join(', ') || 'không có thay đổi';
    await sendProjectChat(prop, `🛒 Xử lý đề xuất vật tư ${prop.code}: ${summary}\nDự án: ${prop.projectName}\nNgười đề xuất: ${proposer}\nNgười điều phối: ${coordinator}\n→ ${allWarehouseOnly ? 'Đã nhận hàng (xuất kho).' : 'Chờ Đặt hàng.'}`);
    showNotification(`Đã xử lý đề xuất: ${summary}.`, 'Xử lý đề xuất vật tư', 'success');
    } finally {
      setIsCreatingOrder(false);
    }
  };

  const markOrdered = async (prop: any) => {
    const coordinator = currentUser?.name || '—';
    await saveProposal({ ...prop, status: 'ordered' });
    await sendProjectChat(prop, `🚚 Đặt hàng thành công: đề xuất vật tư ${prop.code}\nDự án: ${prop.projectName}\nNgười điều phối: ${coordinator}\n→ Chờ nhận hàng và ghi nhận công nợ.`);
    showNotification(`Đã chuyển ${prop.code} sang ĐẶT HÀNG THÀNH CÔNG.`, 'Đặt hàng', 'success');
    setSelectedDocKey(null);
    setIsEditing(false);
  };

  // ─── ĐẶT HÀNG THÀNH CÔNG ─────────────────────────────────────────────────
  const changeSupplier = async (prop: any) => {
    await saveProposal({
      ...prop,
      status: 'waiting_order',
      chosenQuoteId: null,
      supplierId: null,
      supplierName: null,
      items: (prop.items || []).map((it: any) => ({ ...it, supplierId: undefined, supplierName: undefined })),
    });
    showNotification('Đã đưa đề xuất về CHỜ ĐẶT HÀNG để chọn lại NCC.', 'Đổi NCC', 'info');
    setSelectedDocKey(null);
    setIsEditing(false);
  };

  // ─── NHẬN HÀNG TỪNG PHẦN (ĐẶT HÀNG THÀNH CÔNG) ──────────────────────
  const openReceiveModal = (prop: any, orderId: string) => {
    const order = purchaseOrders.find((o: any) => o.id === orderId);
    if (!order) return;
    const defaults: Record<string, number> = {};
    (order.items || []).forEach((it: any) => {
      const remain = it.qty - (it.receivedQty || 0);
      if (remain > 0) defaults[it.id] = remain;
    });
    setReceiveQuantities(defaults);
    setReceiveModal({ open: true, order, proposal: prop });
  };

  const handleReceiveOrder = async () => {
    // Chặn double-submit (xem giải thích isReceivingOrder ở khai báo state).
    if (isReceivingOrder) return;
    setIsReceivingOrder(true);
    try {
    const { order, proposal } = receiveModal;
    if (!order || !proposal) return;
    const updatedItems = (order.items || []).map((item: any) => {
      const actualReceive = receiveQuantities[item.id] ?? 0;
      return {
        ...item,
        receivedQty: (item.receivedQty || 0) + actualReceive,
      };
    });
    const allReceived = updatedItems.every((i: any) => (i.receivedQty || 0) >= i.qty);

    // Đơn thuộc "Đề Xuất Kho" (mua hàng nhập kho, không thuộc công trình): nhận
    // hàng = CỘNG vào tồn kho (ngược với luồng xuất kho cho công trình), tự cập
    // nhật đơn giá nhập theo giá của lần nhập mới nhất.
    if (proposal.projectId === WAREHOUSE_PROJECT_ID) {
      const currentInv: any[] = await dbService.inventory.list();
      let addedCount = 0;
      for (const item of order.items || []) {
        const actualReceive = receiveQuantities[item.id] ?? 0;
        if (actualReceive <= 0) continue;
        const matched = currentInv.find((i: any) =>
          i.code?.toLowerCase() === item.name?.toLowerCase() || i.name?.toLowerCase() === item.name?.toLowerCase());
        if (matched) {
          await dbService.inventory.save({ ...matched, qty: (matched.qty || 0) + actualReceive, unitPrice: item.price || matched.unitPrice || 0 }).catch(() => {});
        } else {
          await dbService.inventory.save({
            id: `inv_${Date.now()}_${addedCount}`,
            code: item.name,
            name: item.name,
            unit: item.unit || '',
            qty: actualReceive,
            unitPrice: item.price || 0,
            minAlert: 0,
            location: '',
          }).catch(() => {});
        }
        addedCount++;
      }
      if (addedCount > 0) window.dispatchEvent(new CustomEvent('hl-inventory-updated'));
    }

    await dbService.purchaseOrders.save({
      ...order,
      items: updatedItems,
    });
    loadOrders();
    const allPOsReceived = (proposal.purchaseOrderIds || []).every((oid: string) => {
      if (oid === order.id) return allReceived;
      const otherPO = purchaseOrders.find((o: any) => o.id === oid);
      return otherPO?.items?.every((i: any) => (i.receivedQty || 0) >= i.qty);
    });
    if (allPOsReceived) {
      await saveProposal({ ...proposal, status: 'received' });
    } else {
      await saveProposal({ ...proposal });
    }
    await sendProjectChat(proposal, `📦 Nhận hàng${allReceived ? '' : ' một phần'}: đề xuất vật tư ${proposal.code}\nĐơn hàng: ${order.id}\nNhà cung cấp: ${order.supplierName}\nNgười nhận: ${currentUser?.name || '—'}${allReceived ? '\n→ Đã nhận đủ đơn hàng này.' : '\n→ Còn lại hàng chờ nhận tiếp.'}`);
    showNotification(
      allReceived ? `Đã nhận đủ đơn hàng ${order.id}.` : `Đã nhận một phần đơn hàng ${order.id}. Số lượng còn lại được giữ lại.`,
      'Nhận hàng', 'success'
    );
    setSelectedOrderForReceive(null);
    setReceiveModal({ open: false, order: null, proposal: null });
    setReceiveQuantities({});
    window.dispatchEvent(new CustomEvent('hl-purchase-orders-updated'));
    window.dispatchEvent(new CustomEvent('hl-material-proposals-updated'));
    } finally {
      setIsReceivingOrder(false);
    }
  };

  // Mở modal Trả Hàng NCC — chỉ cho đơn ĐÃ NHẬN ĐỦ. Mặc định số lượng trả = 0
  // (không tự điền, khác nhận hàng) — người dùng chủ động chọn dòng cần trả.
  const openReturnModal = (prop: any, orderId: string) => {
    const order = purchaseOrders.find((o: any) => o.id === orderId);
    if (!order) return;
    setReturnQuantities({});
    setReturnReason('');
    setReturnModal({ open: true, order, proposal: prop });
  };

  // Tạo chứng từ Trả Hàng NCC — chứng từ ĐỘC LẬP, KHÔNG sửa purchase_orders
  // gốc (giữ nguyên receivedQty/items — lịch sử đã nhận không đổi). Khi xác
  // nhận, số tiền trả hàng trở thành khoản "NCC Nợ (trả hàng)", kế toán chủ động
  // chọn đơn hàng để áp dụng ở Tài Chính - Kế Toán (xem applySupplierCredit).
  const handleReturnOrder = async () => {
    const { order, proposal } = returnModal;
    if (!order || !proposal) return;
    const items = (order.items || [])
      .map((it: any) => {
        const qty = returnQuantities[it.id] ?? 0;
        if (qty <= 0) return null;
        return { id: it.id, name: it.name, unit: it.unit, qty, price: it.price || 0, totalPrice: qty * (it.price || 0) };
      })
      .filter(Boolean) as any[];
    if (items.length === 0) {
      showNotification('Vui lòng nhập số lượng cần trả cho ít nhất 1 dòng vật tư.', 'Chưa chọn vật tư', 'warning');
      return;
    }
    const totalAmount = items.reduce((s, it) => s + it.totalPrice, 0);

    const doCreate = async () => {
      try {
        await dbService.supplierReturns.create({
          id: `TH-${Date.now()}-0`,
          purchaseOrderId: order.id,
          proposalId: proposal.id,
          proposalCode: proposal.code,
          projectId: proposal.projectId,
          projectName: proposal.projectName,
          supplierId: order.supplierId,
          supplierName: order.supplierName,
          items,
          totalAmount,
          reason: returnReason.trim(),
          status: 'confirmed',
          appliedAmount: 0,
          applications: [],
          createdBy: currentUser?.id || '',
          createdByName: currentUser?.name || '',
          createdAt: new Date().toISOString(),
        });
        window.dispatchEvent(new CustomEvent('hl-supplier-returns-updated'));
        showNotification(`Đã ghi nhận trả hàng ${totalAmount.toLocaleString('vi-VN')}đ cho NCC ${order.supplierName} — cộng vào khoản NCC Nợ (trả hàng), kế toán áp dụng vào công nợ ở Tài Chính - Kế Toán.`, 'Trả hàng NCC', 'success');
        setReturnModal({ open: false, order: null, proposal: null });
        setReturnQuantities({});
        setReturnReason('');
      } catch (e) {
        showNotification('Có lỗi khi ghi nhận trả hàng. Vui lòng thử lại.', 'Lỗi', 'warning');
      }
    };

    askConfirmation(
      `Ghi nhận trả ${items.length} dòng vật tư (tổng ${totalAmount.toLocaleString('vi-VN')}đ) cho NCC "${order.supplierName}"? Số tiền này sẽ thành khoản NCC Nợ (trả hàng) — KHÔNG sửa đơn hàng gốc. Hành động này không thể hoàn tác (chỉ xoá được khi chưa áp dụng vào công nợ nào).`,
      'Xác nhận trả hàng NCC',
      doCreate,
      'Xác nhận trả hàng',
      'Hủy bỏ'
    );
  };

  // Xoá 1 chứng từ trả hàng — chỉ cho phép khi CHƯA được áp dụng vào công nợ
  // đơn nào (appliedAmount === 0), tránh số dư đã dùng biến mất mà đơn hàng
  // liên quan không được hoàn lại tương ứng.
  const deleteSupplierReturn = (ret: any) => {
    if (!isCoordinatorDelete) {
      showNotification('Bạn không có quyền xóa chứng từ trả hàng.', '⛔ Không đủ quyền', 'warning');
      return;
    }
    if ((ret.appliedAmount || 0) > 0) {
      showNotification('Chứng từ này đã được áp dụng vào công nợ — không thể xoá trực tiếp. Vui lòng liên hệ kế toán để xử lý.', 'Không thể xoá', 'warning');
      return;
    }
    askConfirmation(
      `Xoá chứng từ trả hàng "${ret.id}" (${(ret.totalAmount || 0).toLocaleString('vi-VN')}đ)? Hành động này không thể hoàn tác.`,
      'Xác nhận xoá chứng từ trả hàng',
      async () => {
        await dbService.supplierReturns.delete(ret.id).catch(() => {});
        window.dispatchEvent(new CustomEvent('hl-supplier-returns-updated'));
        showNotification('Đã xoá chứng từ trả hàng.', 'Xoá trả hàng', 'success');
      },
      'Xóa',
      'Hủy bỏ'
    );
  };

  // Chốt số lượng thực nhận cho 1 đơn giao thiếu: hạ vĩnh viễn SL đặt + giá trị
  // đơn về đúng bằng SL đã thực nhận (không chờ giao phần còn thiếu nữa), giúp
  // đơn được coi là "đã nhận đủ" để chuyển đề xuất sang ĐÃ NHẬN HÀNG và đưa đúng
  // giá trị (đã giảm) qua tab Đơn Hàng của Tài Chính - Kế Toán.
  const handleFinalizeShortDelivery = (prop: any, order: any) => {
    const shortItems = (order.items || []).filter((it: any) => (it.receivedQty || 0) < (it.qty || 0));
    if (shortItems.length === 0) return;
    const shortSummary = shortItems.map((it: any) => `${it.name} thiếu ${(it.qty || 0) - (it.receivedQty || 0)}${it.unit ? ' ' + it.unit : ''}`).join(', ');
    askConfirmation(
      `⚠️ Chốt số lượng thực nhận cho đơn ${order.id}?\nCác dòng sau sẽ bị hạ SL đặt về đúng SL đã nhận (không chờ giao thêm):\n${shortSummary}\n\nGiá trị đơn & công nợ sẽ giảm tương ứng. Không thể hoàn tác.`,
      'Xác nhận chốt số lượng',
      async () => {
        const adjustedItems = (order.items || []).map((it: any) => {
          const receivedQty = it.receivedQty || 0;
          return { ...it, qty: receivedQty, receivedQty, totalPrice: receivedQty * (it.price || 0) };
        });
        const newTongTien = adjustedItems.reduce((s: number, it: any) => s + (it.qty || 0) * (it.price || 0), 0);
        const updatedOrder = {
          ...order,
          items: adjustedItems,
          tongTien: newTongTien,
          congNo: Math.max(0, newTongTien - (order.thanhToanThucTe || 0)),
          notes: `${order.notes || ''}${order.notes ? ' | ' : ''}Đã chốt thiếu hàng (${new Date().toLocaleDateString('vi-VN')}): ${shortSummary}`.trim(),
        };
        await dbService.purchaseOrders.save(updatedOrder);
        loadOrders();
        const allPOsReceived = (prop.purchaseOrderIds || []).every((oid: string) => {
          if (oid === order.id) return true;
          const otherPO = purchaseOrders.find((o: any) => o.id === oid);
          return otherPO?.items?.every((i: any) => (i.receivedQty || 0) >= i.qty);
        });
        if (allPOsReceived) {
          await saveProposal({ ...prop, status: 'received' });
        }
        await sendProjectChat(prop, `⚠️ Chốt thiếu hàng: đơn ${order.id}\nNhà cung cấp: ${order.supplierName}\nThiếu: ${shortSummary}\nNgười chốt: ${currentUser?.name || '—'}\n→ Giá trị đơn đã giảm về đúng phần đã nhận, không chờ giao thêm.`);
        showNotification(`Đã chốt số lượng thực nhận cho đơn ${order.id}. Giá trị đơn giảm còn ${newTongTien.toLocaleString('vi-VN')} đ.`, 'Chốt số lượng', 'success');
        window.dispatchEvent(new CustomEvent('hl-purchase-orders-updated'));
        window.dispatchEvent(new CustomEvent('hl-material-proposals-updated'));
      },
      'Chốt số lượng',
      'Hủy bỏ'
    );
  };

  // ─── Columns config (5 cột chính — HỦY nằm ở thùng rác) ─────────────────
  const columns: { id: ProposalStatus; title: string; color: string; borderColor: string; bgColor: string; textColor: string; icon: any }[] = [
    { id: 'find_supplier', title: 'TÌM NHÀ CUNG CẤP', color: 'amber', borderColor: 'border-amber-200/80', bgColor: 'bg-amber-50', textColor: 'text-amber-700', icon: AlertCircle },
    { id: 'waiting_approval', title: 'CHỜ DUYỆT', color: 'sky', borderColor: 'border-sky-200/80', bgColor: 'bg-sky-50', textColor: 'text-sky-700', icon: Clock },
    { id: 'waiting_order', title: 'CHỜ ĐẶT HÀNG', color: 'violet', borderColor: 'border-violet-200/80', bgColor: 'bg-violet-50', textColor: 'text-violet-700', icon: Layers },
    { id: 'ordered', title: 'ĐẶT HÀNG THÀNH CÔNG', color: 'teal', borderColor: 'border-teal-200/80', bgColor: 'bg-teal-50', textColor: 'text-teal-700', icon: TrendingUp },
    { id: 'received', title: 'ĐÃ NHẬN HÀNG', color: 'emerald', borderColor: 'border-emerald-200/80', bgColor: 'bg-emerald-50', textColor: 'text-emerald-700', icon: CheckCircle },
  ];

  // ─── Thanh phân trang dùng chung (cột kanban + thùng rác) ────────────────
  // Dùng lại TablePagination (bản compact cho cột hẹp) để đồng bộ với các màn hình khác.
  const PaginationBar = ({ page, pageSize, onPage, onPageSize, total }: {
    page: number; totalPages?: number; pageSize: number;
    onPage: (p: number) => void; onPageSize: (s: number) => void; total: number;
  }) => (
    <div className="shrink-0 bg-white/60">
      <TablePagination compact total={total} page={page} pageSize={pageSize} onPage={onPage} onPageSize={onPageSize}
        unit="đề xuất" sizes={COL_PAGE_SIZES} testId="material-col-pager" />
    </div>
  );

  return (
    <>
      <div className="space-y-6 animate-fadeIn font-sans pb-12 text-slate-700 print:hidden">
        {/* HEADER */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-xl bg-[#e8efff] text-[#0d47c9]">
                <Boxes className="w-5 h-5" />
              </span>
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900">
                Điều phối cung ứng vật tư
              </h1>
            </div>
            <p className="text-[12px] text-slate-500 hidden sm:block">Quy trình: TÌM NCC → CHỜ DUYỆT → CHỜ ĐẶT HÀNG → ĐẶT HÀNG THÀNH CÔNG → ĐÃ NHẬN HÀNG (đề xuất HỦY vào Thùng rác — tự xóa sau 30 ngày)</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => { setQuickPropIsWarehouse(false); setQuickPropProject(''); setQuickPropItems([{ id: `item_${Date.now()}_0`, name: '', qty: 1, unit: 'cái', spec: '', price: 0, note: '' }]); setQuickPropModal(true); }}
              data-testid="material-quick-proposal"
              style={{ background: '#0d47c9', color: '#ffffff' }}
              className="h-9 inline-flex items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-bold cursor-pointer"
            >
              <Zap className="w-4 h-4" /> Tạo đề xuất nhanh
            </button>
            <button
              type="button"
              title="Đề xuất mua hàng từ NCC để nhập vào Kho (không thuộc công trình nào)"
              onClick={() => { setQuickPropIsWarehouse(true); setQuickPropProject(WAREHOUSE_PROJECT_ID); setQuickPropItems([{ id: `item_${Date.now()}_0`, name: '', qty: 1, unit: 'cái', spec: '', price: 0, note: '' }]); setQuickPropModal(true); }}
              data-testid="material-warehouse-proposal"
              className="h-9 inline-flex items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-bold bg-white border border-[#bcd0ff] text-[#0d47c9] hover:bg-[#f3f7ff] cursor-pointer"
            >
              📦 Đề xuất kho
            </button>
          </div>
        </div>

        {/* BỘ LỌC — ô sáng kiểu LoLo: ô tìm kiếm + trạng thái + nút Hủy (thùng rác) */}
        <div className="flex flex-wrap items-end gap-3 p-4 bg-white border border-slate-200 rounded-2xl" data-testid="material-filters">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-slate-500 font-bold">Tìm kiếm</label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-testid="material-search"
                placeholder="Mã dự án, tên, vật tư, mã đơn hàng…"
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setColPage({}); }}
                className="h-9 w-64 max-w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 text-[13px] text-slate-800 outline-none focus:border-[#0d47c9]"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-slate-500 font-bold">Trạng thái</label>
            <select
              value={statusFilter}
              data-testid="material-status"
              onChange={(e) => { setStatusFilter(e.target.value); setColPage({}); }}
              className="h-9 w-56 max-w-full bg-white border border-slate-200 rounded-xl px-3 text-[13px] text-slate-800 outline-none cursor-pointer focus:border-[#0d47c9]"
            >
              <option value="all">Tất cả</option>
              {(Object.keys(STATUS_LABEL) as ProposalStatus[]).filter(s => s !== 'cancelled').map(s => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            data-testid="material-trash"
            onClick={() => { setRestoreTargets({}); setTrashPage(1); setTrashOpen(true); }}
            className="h-9 inline-flex items-center gap-1.5 bg-white hover:bg-rose-50 border border-rose-300 text-rose-600 rounded-xl px-3 text-[13px] font-bold cursor-pointer"
            title="Xem đề xuất đã HỦY"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Đã hủy</span>
            <span className="min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-black inline-flex items-center justify-center bg-rose-500" style={{ color: '#ffffff' }}>
              {cancelledProposals.length}
            </span>
          </button>
        </div>

        {/* KANBAN BOARD — 5 cột trên 1 hàng */}
        <div className="w-full overflow-x-auto -mx-2 px-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3" style={{ minWidth: '100%' }}>
            {columns.map(col => {
              const colDocs = filteredDocs.filter(item => resolveStatus(item) === col.id);
              const colSize = getColPageSize(col.id);
              const colTotal = colTotalPages(col.id, colDocs.length);
              const colPageClamped = Math.min(getColPage(col.id), colTotal);
              const pagedDocs = colDocs.slice((colPageClamped - 1) * colSize, colPageClamped * colSize);
              return (
                <div key={col.id} className={`flex flex-col min-h-[240px] rounded-2xl bg-white border ${col.borderColor} overflow-hidden relative`}>
                  <div className={`px-3.5 py-3 border-b border-slate-200/80 flex items-center justify-between ${col.bgColor}`}>
                    <div className="flex items-center gap-2">
                      <col.icon className={`w-4.5 h-4.5 ${col.textColor}`} />
                      <h3 className="font-extrabold text-[13px] text-slate-900">{col.title}</h3>
                    </div>
                    <span className={`text-[11px] font-mono font-black px-2.5 py-0.5 rounded-full ${col.textColor} bg-white/80 border border-slate-200/80`}>
                      {colDocs.length}
                    </span>
                  </div>

                  <div className="flex-1 p-3.5 space-y-3.5">
                    {pagedDocs.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500">
                        <Boxes className="w-10 h-10 opacity-15 mb-3 text-slate-600" />
                        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Trống</p>
                        <p className="text-[10px] text-slate-600 mt-1 max-w-[150px]">Không có đề xuất nào ở trạng thái này</p>
                      </div>
                    ) : (
                      pagedDocs.map(item => {
                        const items = getDocItems(item.doc);
                        const materialsCount = items.length;
                        const isSelected = selectedDocKey === item.key;
                        const isProposal = item.kind === 'proposal';
                        const maCount = isProposal ? items.filter((i: any) => i.maSanPham).length : -1;

                        return (
                          <div
                            key={item.key}
                            onClick={() => handleSelectDoc(item.key)}
                            className={`border rounded-xl p-3 cursor-pointer transition-colors space-y-2 relative group overflow-hidden ${
                              isSelected ? 'bg-[#e8efff] border-[#bcd0ff]' : 'bg-white border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px]">
                              <span className={`font-mono font-extrabold px-2 py-0.5 rounded-full border ${
                                col.id === 'received'
                                  ? 'text-emerald-600 bg-emerald-50 border-emerald-200'
                                  : col.id === 'ordered'
                                  ? 'text-teal-600 bg-teal-50 border-teal-200'
                                  : col.id === 'find_supplier'
                                  ? 'text-amber-600 bg-amber-50 border-amber-200'
                                  : 'text-slate-600 bg-slate-50 border-slate-200'
                              } truncate max-w-[130px]`} title={item.doc.code || item.project.name}>
                                {item.doc.code || item.project.code}
                              </span>
                              <span className="font-bold text-slate-600 text-[11px] bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
                                📦 {materialsCount} VT
                              </span>
                            </div>

                            <div>
                              <h4 className={`font-extrabold text-[13px] leading-snug line-clamp-2 ${isSelected ? 'text-[#0d47c9]' : 'text-slate-900'}`}>
                                {item.project.name}
                              </h4>
                              {isProposal && maCount >= 0 && (
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  {maCount}/{items.length} dòng có mã MUA · {item.doc.createdByName || ''}
                                </p>
                              )}
                              {isProposal && (() => {
                                const relatedPOs = (item.doc.purchaseOrderIds || []).map((id: string) => purchaseOrdersById.get(id)).filter(Boolean);
                                const hasShortage = relatedPOs.some((o: any) => (o.items || []).some((it: any) => (it.receivedQty || 0) > 0 && (it.receivedQty || 0) < (it.qty || 0)));
                                if (!hasShortage) return null;
                                return (
                                  <p className="text-[11px] text-amber-700 font-bold mt-0.5 flex items-center gap-1">
                                    ⚠️ Giao thiếu hàng
                                  </p>
                                );
                              })()}
                            </div>

                            <div className="flex items-center justify-end text-[11px] text-slate-500">
                              <span className="font-mono text-slate-500">{formatVietnameseDateTime(item.doc.createdAt)}</span>
                            </div>

                            </div>
                        );
                      })
                    )}
                  </div>

                  <PaginationBar
                    page={colPageClamped}
                    totalPages={colTotal}
                    pageSize={colSize}
                    total={colDocs.length}
                    onPage={(p) => setColPageSafe(col.id, p)}
                    onPageSize={(s) => { setSharedColPageSize(s); setColPage({}); }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* THÙNG RÁC — ĐỀ XUẤT ĐÃ HỦY */}
      {trashOpen && (
        <div className="fixed inset-0 z-[9500] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fade-in" onClick={() => setTrashOpen(false)}>
          <div className="w-full max-w-4xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 bg-white border-b border-slate-200 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-xl bg-[#e8efff] text-[#0d47c9]"><Trash2 className="w-4 h-4" /></span>
                <span className="font-extrabold text-base text-slate-900">Đề xuất đã hủy</span>
                <span className="text-[11px] font-mono font-black text-[#0d47c9] bg-[#e8efff] border border-[#bcd0ff] rounded-full px-2 py-0.5">{cancelledProposals.length}</span>
              </div>
              <button type="button" onClick={() => setTrashOpen(false)} className="p-1.5 hover:bg-slate-100 rounded-full text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4">
              <div className="bg-[#f3f7ff] border border-[#bcd0ff] rounded-xl p-3 mb-4 flex items-start gap-2 text-[12px] text-slate-600">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <p>
                  Các đề xuất bị hủy sẽ <strong>tự động xóa vĩnh viễn sau 30 ngày</strong> kể từ lúc hủy. Bạn có thể khôi phục về một cột trong quy trình hoặc xóa ngay bây giờ.
                </p>
              </div>

              {cancelledProposals.length === 0 ? (
                <div className="h-56 flex flex-col items-center justify-center text-center text-slate-500">
                  <Trash2 className="w-12 h-12 opacity-15 mb-3 text-rose-500" />
                  <p className="text-[13px] font-bold text-slate-600">Thùng rác trống</p>
                  <p className="text-[10.5px] text-slate-500 mt-1">Chưa có đề xuất nào bị hủy</p>
                </div>
              ) : (
                <>
                <div className="space-y-2.5 max-h-[46vh] overflow-y-auto custom-scrollbar pr-1">
                  {cancelledProposals.slice((Math.min(trashPage, getTrashTotalPages()) - 1) * trashPageSize, Math.min(trashPage, getTrashTotalPages()) * trashPageSize).map(item => {
                    const p = item.doc;
                    const days = daysUntilDeletion(p);
                    const itemsCount = (p.items || []).length;
                    const deletedAt = cancelledAtMs(p);
                    const progressPct = deletedAt ? Math.round(((Date.now() - deletedAt) / DAY_MS) * 100) : 0;
                    return (
                      <div key={item.key} className="border border-slate-200 bg-white rounded-xl p-3 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-extrabold text-[11px] text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">{p.code || '—'}</span>
                              <span className="font-extrabold text-[13px] text-slate-900 truncate">{item.project.name}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {itemsCount} vật tư · Hủy lúc {formatVietnameseDateTime(p.updatedAt || p.createdAt)}
                            </div>
                          </div>
                          {/* Đếm ngược tự xóa */}
                          <div className="shrink-0 text-right">
                            <div className="flex items-center gap-1 text-[11px] font-bold text-rose-600">
                              <Clock className="w-3 h-3" />
                              <span>{days} ngày trước khi tự xóa</span>
                            </div>
                            <div className="w-28 h-1.5 bg-rose-100 rounded-full mt-1 overflow-hidden">
                              <div className="h-full bg-rose-500 rounded-full" style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }} />
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                            <span className="font-bold text-slate-500">Khôi phục về:</span>
                            <select
                              value={restoreTargets[p.id] || 'waiting_order'}
                              onChange={(e) => setRestoreTargets(prev => ({ ...prev, [p.id]: e.target.value as ProposalStatus }))}
                              className="h-8 bg-white border border-slate-300 rounded-xl px-2 text-[12px] text-slate-800 outline-none focus:border-[#0d47c9]"
                            >
                              <option value="find_supplier">TÌM NHÀ CUNG CẤP</option>
                              <option value="waiting_approval">CHỜ DUYỆT</option>
                              <option value="waiting_order">CHỜ ĐẶT HÀNG</option>
                              <option value="ordered">ĐẶT HÀNG THÀNH CÔNG</option>
                              <option value="received">ĐÃ NHẬN HÀNG</option>
                            </select>
                          </div>
                          <button
                            type="button"
                            onClick={() => restoreProposal(p)}
                            style={{ color: '#ffffff' }}
                            className="h-8 px-3 bg-[#0d47c9] hover:bg-[#0a3aa8] rounded-xl text-[12px] font-bold flex items-center gap-1 cursor-pointer transition-all"
                          >
                            <RefreshCcw className="w-3 h-3" /> Khôi phục
                          </button>
                          <div className="flex-1" />
                          <button
                            type="button"
                            onClick={() => deleteCancelledNow(p)}
                            className="h-8 px-3 bg-white hover:bg-rose-50 text-rose-600 border border-rose-300 rounded-xl text-[12px] font-bold flex items-center gap-1 cursor-pointer transition-all"
                          >
                            <Trash2 className="w-3 h-3" /> Xóa vĩnh viễn
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <PaginationBar
                  page={Math.min(trashPage, getTrashTotalPages())}
                  totalPages={getTrashTotalPages()}
                  pageSize={trashPageSize}
                  total={cancelledProposals.length}
                  onPage={(p) => setTrashPage(p)}
                  onPageSize={(s) => { setTrashPageSize(s); setTrashPage(1); }}
                />
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DETAIL DRAWER */}
      {selectedDocKey && activeDetail && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex justify-end z-50 animate-fade-in" onClick={() => { setSelectedDocKey(null); setIsEditing(false); setSelectedOrderForReceive(null); setShowRightPane(false); }}>
          <div className="w-full max-w-[1536px] bg-white border-l border-slate-200 h-full flex flex-col text-xs text-slate-800 overflow-hidden" onClick={(e) => e.stopPropagation()}>
            {/* Drawer Header */}
            <div className="p-3 sm:p-4 bg-slate-50 border-b border-slate-200 shrink-0 flex justify-between items-center gap-2">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 sm:w-9 sm:h-9 bg-[#0d47c9] rounded-xl flex items-center justify-center shrink-0">
                  <Boxes style={{ color: '#ffffff' }} className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                    <span className="font-mono font-extrabold text-[10px] text-[#0d47c9] bg-[#e8efff] px-2 py-0.5 rounded border border-[#bcd0ff]">
                      {activeDetail.doc.code || 'MAT-NEW'}
                    </span>
                    <span className={`font-bold text-[9px] sm:text-[9.5px]r px-1.5 sm:px-2 py-0.5 rounded ${
                      resolveStatus(activeDetail) === 'cancelled' ? 'bg-rose-100 text-rose-700 border border-rose-200'
                      : resolveStatus(activeDetail) === 'received' ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                      : 'bg-[#e8efff] text-[#0d47c9] border border-[#bcd0ff]'
                    }`}>
                      {STATUS_LABEL[resolveStatus(activeDetail)]}
                    </span>
                  </div>
                  <h4 className="font-black text-slate-900 text-sm sm:text-base mt-0.5 truncate">{activeDetail.project.name}</h4>
                  <div className="text-slate-500 text-[10px] hidden sm:block">
                    Người tạo: {activeDetail.doc.createdByName || ''} · {formatVietnameseDateTime(activeDetail.doc.createdAt)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {/* Toggle right tools pane — mobile */}
                <button
                  type="button"
                  onClick={() => setShowRightPane(v => !v)}
                  className="lg:hidden p-1.5 bg-[#e8efff] hover:bg-[#d6e2ff] text-[#0d47c9] rounded-xl border border-[#bcd0ff] cursor-pointer transition-all"
                  title={showRightPane ? 'Ẩn công cụ' : 'Hiện công cụ'}
                >
                  {showRightPane ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => { setSelectedDocKey(null); setIsEditing(false); setSelectedOrderForReceive(null); setShowRightPane(false); }}
                  className="p-1.5 px-2 sm:px-3 bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 rounded-xl border border-slate-300 font-bold flex items-center gap-1 cursor-pointer transition-all"
                >
                  <X className="w-4 h-4" />
                  <span className="hidden sm:inline">Đóng</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto flex flex-col lg:flex-row bg-slate-50" id="drawer_scrollable_body">
              {/* Left pane */}
              <div className="flex-1 p-3 sm:p-5 space-y-4 sm:space-y-5 overflow-y-auto h-full border-b lg:border-b-0 lg:border-r border-slate-200" id="drawer_left_pane">
                {/* THÔNG TIN */}
                <div className="bg-white border border-slate-200 p-3 sm:p-5 rounded-2xl space-y-3 sm:space-y-4 shadow-xs">
                  <span className="font-extrabold text-[11.5px] text-[#0d47c9] flex items-center gap-1.5 border-b border-slate-100 pb-2">
                    <FileText className="w-4 h-4" />
                    Thông tin đề xuất
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-slate-700">
                    <div>
                      <span className="text-slate-500 block font-semibold mb-1">Dự án:</span>
                      <div className="bg-slate-50 border border-slate-200 rounded p-1.5 text-[11px] font-semibold">{activeDetail.project.name}</div>
                    </div>
                    <div>
                      <span className="text-slate-500 block font-semibold mb-1">Mã dự án:</span>
                      <div className="bg-slate-50 border border-slate-200 rounded p-1.5 font-mono text-[11px]">{activeDetail.project.code}</div>
                    </div>
                    {activeDetail.kind === 'proposal' && (
                      <>
                        <div>
                          <span className="text-slate-500 block font-semibold mb-1">Công việc liên quan:</span>
                          <div className="bg-slate-50 border border-slate-200 rounded p-1.5 text-[11px]">{activeDetail.doc.taskName || 'Liên quan toàn dự án'}</div>
                        </div>
                        <div>
                          <span className="text-slate-500 block font-semibold mb-1">Người tạo đề xuất:</span>
                          <div className="bg-slate-50 border border-slate-200 rounded p-1.5 text-[11px]">{activeDetail.doc.createdByName || ''}</div>
                        </div>
                        <div>
                          <span className="text-slate-500 block font-semibold mb-1">Nhà cung cấp đã chọn:</span>
                          <div className="bg-slate-50 border border-slate-200 rounded p-1.5 text-[11px] font-bold">{activeDetail.doc.supplierName || '—'}</div>
                        </div>
                        <div>
                          <span className="text-slate-500 block font-semibold mb-1">Ghi chú:</span>
                          <div className="bg-slate-50 border border-slate-200 rounded p-1.5 text-[11px]">{activeDetail.doc.notes || '—'}</div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* THÔNG TIN GIAO NHẬN & ĐIỀU PHỐI */}
                {activeDetail.kind === 'proposal' && (() => {
                  const pd = activeDetail.doc;
                  const pdProject = activeDetail.project;
                  const proposerEmp = employees.find((e: any) => e.id === pd.createdBy);
                  const coordinatorEmp = employees.find((e: any) => e.id === pd.coordinatorId);
                  const fieldBlock = (label: string, value: any, icon?: any) => (
                    <div>
                      <span className="text-slate-500 block font-semibold mb-1">{label}</span>
                      <div className="bg-slate-50 border border-slate-200 rounded p-1.5 text-[11px] font-semibold flex items-center gap-1.5">
                        {icon ? <span className="text-[#0d47c9] shrink-0">{icon}</span> : null}
                        <span className="break-words">{value || '—'}</span>
                      </div>
                    </div>
                  );
                  return (
                    <div className="bg-white border border-slate-200 p-3 sm:p-5 rounded-2xl space-y-3 sm:space-y-4 shadow-xs">
                      <span className="font-extrabold text-[11px] sm:text-[11.5px] text-[#0d47c9] flex items-center gap-1.5 border-b border-slate-100 pb-2">
                        <Truck className="w-4 h-4" />
                        Thông tin giao nhận &amp; điều phối
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 text-slate-700">
                        {fieldBlock('Tên người nhận hàng (người đề xuất)', pd.createdByName)}
                        {fieldBlock('SĐT người đặt hàng', proposerEmp?.phone)}
                        {fieldBlock('Địa chỉ nhận hàng', pdProject?.address, <MapPin className="w-3.5 h-3.5" />)}
                        {fieldBlock('Thông tin người điều phối', pd.coordinatorName)}
                        {fieldBlock('SĐT người điều phối', coordinatorEmp?.phone)}
                      </div>
                    </div>
                  );
                })()}

                {/* BẢNG VẬT TƯ */}
                <div className="bg-white border border-slate-200 p-3 sm:p-5 rounded-2xl space-y-3 shadow-xs">
                  <div className="flex justify-between items-center border-b border-slate-100 pb-2 mb-1">
                    <span className="font-extrabold text-[11px] sm:text-[11.5px] text-[#0d47c9] flex items-center gap-1.5">
                      <Boxes className="w-4 h-4" />
                      Danh mục vật tư
                    </span>
                    <span className="text-[10px] sm:text-[10.5px] font-black text-[#0d47c9]">Tổng: {proposalTotal(activeDetail.doc).toLocaleString('vi-VN')} ₫</span>
                  </div>

                  {/* Mobile: card layout */}
                  <div className="block lg:hidden space-y-2">
                    {getDocItems(activeDetail.doc).length === 0 ? (
                      <p className="p-4 text-center text-slate-500 text-[11px] font-medium">Chưa có vật tư.</p>
                    ) : (
                      getDocItems(activeDetail.doc).map((m: any, idx: number) => {
                        const price = m.price || 0;
                        const total = (m.qty || 0) * price;
                        const { received, poQty } = activeDetail.kind === 'proposal' ? getReceivedInfo(activeDetail.doc, m.id) : { received: 0, poQty: null };
                        const shortage = poQty !== null ? Math.max(0, poQty - received) : null;
                        const canEditRow = activeDetail.kind === 'proposal' && canEditProposalItems(activeDetail.doc);
                        const canDeleteRow = activeDetail.kind === 'proposal' && canDeleteProposalItem(activeDetail.doc);
                        return (
                          <div key={m.id || idx} className="border border-slate-200 rounded-xl p-2.5 bg-slate-50/50">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[9px] font-mono font-bold text-slate-400">{idx + 1}.</span>
                                  <span className="font-semibold text-[11px] text-slate-800 truncate">{m.name}</span>
                                  {canDeleteRow && (
                                    <button
                                      type="button"
                                      onClick={() => deleteProposalItem(activeDetail.doc, m.id)}
                                      className="ml-auto shrink-0 p-1 text-rose-500 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer transition-all"
                                      title="Xóa dòng vật tư này"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                                {m.maSanPham && (
                                  <span className="ml-4 text-[8px] text-emerald-600 bg-emerald-50 border border-emerald-200 rounded px-1 py-0.5 font-bold">Mã: {m.maSanPham}</span>
                                )}
                                <div className="flex items-center gap-2 mt-1 ml-4 text-[9px] text-slate-500">
                                  {canEditRow ? (
                                    <span className="flex items-center gap-1">
                                      SL:
                                      <input
                                        type="number"
                                        min={0}
                                        defaultValue={m.qty}
                                        onBlur={(e) => {
                                          if (Number(e.target.value) !== m.qty) updateProposalItemField(activeDetail.doc, m.id, 'qty', e.target.value);
                                        }}
                                        className="w-12 text-center bg-white border border-[#bcd0ff] rounded px-1 py-0.5 font-mono font-bold text-[#0d47c9] outline-none focus:border-[#0d47c9]"
                                      />
                                    </span>
                                  ) : (
                                    <span>SL: <strong className="text-[#0d47c9] font-mono">{m.qty}</strong></span>
                                  )}
                                  {m.unit}
                                  {m.spec && <span className="italic">· {m.spec}</span>}
                                </div>
                                {poQty !== null && (
                                  <div className="ml-4 text-[9px] mt-0.5">
                                    <span className="text-slate-500">Đã nhận: <strong className="font-mono text-slate-700">{received}</strong></span>
                                    {!!shortage && <span className="ml-2 text-amber-600 font-bold">Còn thiếu: {shortage}</span>}
                                  </div>
                                )}
                                {m.supplierName && <div className="ml-4 text-[9px] text-slate-600 font-bold mt-0.5">NCC: {m.supplierName}</div>}
                              </div>
                              <div className="text-right shrink-0">
                                {canEditRow ? (
                                  <input
                                    type="number"
                                    min={0}
                                    defaultValue={price}
                                    onBlur={(e) => {
                                      if (Number(e.target.value) !== price) updateProposalItemField(activeDetail.doc, m.id, 'price', e.target.value);
                                    }}
                                    className="w-20 text-right bg-white border border-[#bcd0ff] rounded px-1 py-0.5 font-mono text-[10px] text-slate-700 outline-none focus:border-[#0d47c9]"
                                  />
                                ) : (
                                  <div className="text-[10px] font-mono text-slate-500">{price.toLocaleString('vi-VN')} ₫</div>
                                )}
                                <div className="text-[11px] font-mono font-black text-[#0d47c9] mt-0.5">{total.toLocaleString('vi-VN')} ₫</div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Desktop: table layout */}
                  <div className="hidden lg:block overflow-x-auto border border-slate-200 rounded-xl bg-slate-50/50">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 uppercase text-[9px] font-black border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="p-2.5 text-center w-10">STT</th>
                          <th className="p-2.5 min-w-[160px]">Tên sản phẩm</th>
                          <th className="p-2.5 w-14 text-center">SL</th>
                          <th className="p-2.5 w-14 text-center">ĐVT</th>
                          <th className="p-2.5 min-w-[120px]">Quy cách</th>
                          <th className="p-2.5 min-w-[130px]">Nhà Cung Cấp</th>
                          <th className="p-2.5 text-right w-20">Đơn giá</th>
                          <th className="p-2.5 text-right w-24">Thành tiền</th>
                          <th className="p-2.5 text-center w-16">Đã nhận</th>
                          <th className="p-2.5 text-center w-16">Còn thiếu</th>
                          <th className="p-2.5 text-center w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {getDocItems(activeDetail.doc).length === 0 ? (
                          <tr><td colSpan={11} className="p-8 text-center text-slate-600 font-medium">Chưa có vật tư nào trong đề xuất này.</td></tr>
                        ) : (
                          getDocItems(activeDetail.doc).map((m: any, idx: number) => {
                            const price = m.price || 0;
                            const total = (m.qty || 0) * price;
                            const { received, poQty } = activeDetail.kind === 'proposal' ? getReceivedInfo(activeDetail.doc, m.id) : { received: 0, poQty: null };
                            const shortage = poQty !== null ? Math.max(0, poQty - received) : null;
                            const canEditRow = activeDetail.kind === 'proposal' && canEditProposalItems(activeDetail.doc);
                            const canDeleteRow = activeDetail.kind === 'proposal' && canDeleteProposalItem(activeDetail.doc);
                            return (
                              <tr key={m.id || idx} className="hover:bg-slate-50/40">
                                <td className="p-2.5 text-center font-mono font-bold text-slate-600">{idx + 1}</td>
                                <td className="p-2.5 font-semibold text-slate-800">
                                  {m.name}
                                  {m.maSanPham && (
                                    <span className="ml-1.5 text-[8.5px] text-emerald-600 bg-emerald-50 border border-emerald-200 rounded px-1 py-0.5 font-bold">Mã: {m.maSanPham}</span>
                                  )}
                                </td>
                                <td className="p-2.5 text-center font-bold text-[#0d47c9] font-mono">
                                  {canEditRow ? (
                                    <input
                                      type="number"
                                      min={0}
                                      defaultValue={m.qty}
                                      onBlur={(e) => {
                                        if (Number(e.target.value) !== m.qty) updateProposalItemField(activeDetail.doc, m.id, 'qty', e.target.value);
                                      }}
                                      className="w-14 text-center bg-white border border-[#bcd0ff] rounded px-1 py-0.5 font-mono font-bold text-[#0d47c9] outline-none focus:border-[#0d47c9]"
                                    />
                                  ) : m.qty}
                                </td>
                                <td className="p-2.5 text-center text-slate-600 font-medium">{m.unit}</td>
                                <td className="p-2.5 text-slate-500 italic">{m.spec || '—'}</td>
                                <td className="p-2.5 font-bold">{m.supplierName || '—'}</td>
                                <td className="p-2.5 text-right font-mono text-slate-600">
                                  {canEditRow ? (
                                    <input
                                      type="number"
                                      min={0}
                                      defaultValue={price}
                                      onBlur={(e) => {
                                        if (Number(e.target.value) !== price) updateProposalItemField(activeDetail.doc, m.id, 'price', e.target.value);
                                      }}
                                      className="w-20 text-right bg-white border border-[#bcd0ff] rounded px-1 py-0.5 font-mono text-slate-700 outline-none focus:border-[#0d47c9]"
                                    />
                                  ) : `${price.toLocaleString('vi-VN')} ₫`}
                                </td>
                                <td className="p-2.5 text-right font-mono font-black text-[#0d47c9]">{total.toLocaleString('vi-VN')} ₫</td>
                                <td className="p-2.5 text-center font-mono font-bold text-slate-600">{poQty !== null ? received : '—'}</td>
                                <td className={`p-2.5 text-center font-mono font-bold ${shortage ? 'text-amber-600' : 'text-slate-400'}`}>{shortage !== null ? shortage : '—'}</td>
                                <td className="p-2.5 text-center">
                                  {canDeleteRow && (
                                    <button
                                      type="button"
                                      onClick={() => deleteProposalItem(activeDetail.doc, m.id)}
                                      className="p-1 text-rose-500 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer transition-all"
                                      title="Xóa dòng vật tư này"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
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

                {/* ── BÁO GIÁ NHÀ CUNG CẤP ── */}
                {activeDetail.kind === 'proposal' && (() => {
                  const prop = activeDetail.doc;
                  if (prop.status !== 'find_supplier') return null;
                  return (
                    <div className="bg-white border border-slate-200 p-3 sm:p-5 rounded-2xl space-y-3 shadow-xs">
                      <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                        <span className="font-extrabold text-[11.5px] text-amber-600 flex items-center gap-1.5">
                          <Store className="w-4 h-4" /> Báo giá nhà cung cấp ({prop.quotes?.length || 0}/3)
                        </span>
                        {isCoordinator && (
                          <button
                            type="button"
                            onClick={() => openQuoteModal(prop)}
                            style={{ color: '#ffffff' }} className="bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-black px-3 py-1.5 rounded-xl cursor-pointer transition-all"
                          >
                            <Plus className="w-3 h-3 inline mr-1" />Thêm báo giá
                          </button>
                        )}
                      </div>
                      {(!prop.quotes || prop.quotes.length === 0) ? (
                        <p className="text-[11px] text-slate-500 italic bg-slate-50 border border-dashed border-slate-300 rounded-xl p-3">
                          Chưa có báo giá. Nhấn "Thêm báo giá" để tạo tối đa 3 báo giá từ 3 nhà cung cấp khác nhau.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {prop.quotes.map((q: any) => (
                            <div key={q.id} className="border border-slate-200 rounded-xl p-3 bg-amber-50/40">
                              <div className="flex items-center justify-between">
                                <div>
                                  <span className="font-black text-[11px] text-slate-800">🏢 {q.supplierName}</span>
                                  <span className="ml-2 text-[9px] text-slate-500 font-mono">{formatVietnameseDateTime(q.createdAt)}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] font-black text-[#0d47c9]">{quoteTotal(q).toLocaleString('vi-VN')} đ</span>
                                  <button type="button" onClick={() => setQuoteDetailModal({ open: true, quote: q, proposalCode: prop.code })} className="p-1 text-[#0d47c9] hover:bg-[#e8efff] rounded cursor-pointer" title="Xem chi tiết báo giá">
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  {isCoordinator && (
                                    <>
                                      <button type="button" onClick={() => openEditQuote(prop, q)} className="p-1 text-amber-600 hover:bg-amber-50 rounded cursor-pointer" title="Sửa báo giá">
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button type="button" onClick={() => removeQuote(prop, q.id)} className="p-1 text-red-500 hover:bg-red-50 rounded cursor-pointer" title="Xóa báo giá">
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                              <div className="mt-1.5 text-[9.5px] text-slate-600">
                                {(q.items || []).map((it: any, i: number) => (
                                  <div key={i} className="flex justify-between gap-2">
                                    <span>{it.name} × {it.qty} {it.unit}</span>
                                    <span className="font-mono font-bold">{it.price?.toLocaleString('vi-VN')} đ → {it.totalPrice?.toLocaleString('vi-VN')} đ</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* ── XÉT DUYỆT: CHỌN 1 BÁO GIÁ ── */}
                {activeDetail.kind === 'proposal' && (() => {
                  const prop = activeDetail.doc;
                  if (prop.status !== 'waiting_approval') return null;
                  return (
                    <div className="bg-white border border-slate-200 p-3 sm:p-5 rounded-2xl space-y-3 shadow-xs">
                      <span className="font-extrabold text-[11.5px] text-[#0d47c9] flex items-center gap-1.5 border-b border-slate-100 pb-2">
                        <ShieldCheck className="w-4 h-4" /> Xét duyệt — chọn 1 báo giá
                      </span>
                      {(prop.quotes || []).map((q: any) => (
                        <div key={q.id} className="relative">
                          <label
                            className={`flex items-start gap-3 border rounded-xl p-3 cursor-pointer transition-all ${
                              chosenQuoteId === q.id ? 'border-[#0d47c9] bg-[#e8efff] ring-1 ring-[#bcd0ff]' : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`quote-${prop.id}`}
                              checked={chosenQuoteId === q.id}
                              onChange={() => setChosenQuoteId(q.id)}
                              className="mt-0.5 accent-[#0d47c9]"
                            />
                            <div className="flex-1">
                              <div className="flex justify-between">
                                <span className="font-black text-[11px] text-slate-800">🏢 {q.supplierName}</span>
                                <span className="text-[11px] font-black text-[#0d47c9]">{quoteTotal(q).toLocaleString('vi-VN')} đ</span>
                              </div>
                              <div className="mt-1 text-[9.5px] text-slate-600">
                                {(q.items || []).map((it: any, i: number) => (
                                  <div key={i} className="flex justify-between gap-2">
                                    <span>{it.name} × {it.qty} {it.unit}</span>
                                    <span className="font-mono font-bold">{it.price?.toLocaleString('vi-VN')} đ → {it.totalPrice?.toLocaleString('vi-VN')} đ</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </label>
                          <button
                            type="button"
                            onClick={() => setQuoteDetailModal({ open: true, quote: q, proposalCode: prop.code })}
                            className="absolute top-2 right-2 p-1 text-[#0d47c9] hover:bg-[#e8efff] rounded cursor-pointer"
                            title="Xem chi tiết báo giá"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                      {(!prop.quotes || prop.quotes.length === 0) && (
                        <p className="text-[11px] text-slate-500 italic bg-slate-50 border border-dashed border-slate-300 rounded-xl p-3">Đề xuất chưa có báo giá nào.</p>
                      )}
                    </div>
                  );
                })()}

                {/* ── GÁN NCC & TẠO ĐƠN HÀNG (chỉ CHỜ ĐẶT HÀNG) ── */}
                {activeDetail.kind === 'proposal' && (() => {
                  const prop = activeDetail.doc;
                  if (prop.status !== 'waiting_order') return null;
                  const hasOrder = (prop.purchaseOrderIds || []).length > 0;

                  // Áp dụng nhanh 1 NCC cho TOÀN BỘ danh mục vật tư
                  const applySupplierToAll = (sid: string) => {
                    setItemSupplierDraft(prev => {
                      const next = { ...prev };
                      (prop.items || []).forEach((it: any) => { next[it.id] = sid; });
                      return next;
                    });
                  };
                  const clearAllSuppliers = () => {
                    setItemSupplierDraft(prev => {
                      const next = { ...prev };
                      (prop.items || []).forEach((it: any) => { delete next[it.id]; });
                      return next;
                    });
                  };
                  // NCC đang được áp dụng đồng nhất cho mọi dòng (nếu có)
                  const allSids = (prop.items || []).map((it: any) => it.supplierId || itemSupplierDraft[it.id] || '');
                  const uniformSid = allSids.length > 0 && allSids.every((s: string) => s === allSids[0]) ? allSids[0] : '';

                  // "Đề Xuất Kho" (mua hàng nhập kho) không được phép tự chọn "Xuất từ
                  // Kho có sẵn" làm nguồn — kho không thể tự cấp cho chính nó.
                  const isWarehouseDest = prop.projectId === WAREHOUSE_PROJECT_ID;
                  const sourceOptions = [
                    ...(isWarehouseDest ? [] : [{ id: WAREHOUSE_SOURCE_ID, label: '📦 Xuất từ Kho có sẵn' }]),
                    ...suppliers.map((s: any) => ({ id: s.id, label: s.name })),
                  ];
                  const findInvMatch = (name: string) => inventory.find((i: any) =>
                    i.code?.toLowerCase() === name?.toLowerCase() || i.name?.toLowerCase() === name?.toLowerCase());
                  // Chặn tạo đơn nếu có dòng "Xuất từ Kho có sẵn" vượt tồn kho hiện tại
                  const hasStockViolation = (prop.items || []).some((it: any) => {
                    const sid = it.supplierId || itemSupplierDraft[it.id] || '';
                    if (sid !== WAREHOUSE_SOURCE_ID) return false;
                    const matched = findInvMatch(it.name);
                    return !matched || (it.qty || 0) > (matched.qty || 0);
                  });

                  return (
                    <div className="bg-white border border-slate-200 p-3 sm:p-5 rounded-2xl space-y-3 sm:space-y-4 shadow-xs">
                      <span className="font-extrabold text-[11px] sm:text-[11.5px] text-[#0d47c9] flex items-center gap-1.5 border-b border-slate-100 pb-2">
                        <Layers className="w-4 h-4" /> Gán nguồn vật tư & Tạo đơn hàng
                      </span>

                      {/* Áp dụng nhanh 1 nguồn (NCC hoặc Kho có sẵn) cho toàn bộ danh mục */}
                      <div className="border border-[#bcd0ff] bg-[#e8efff] rounded-xl p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-black text-[#0d47c9]">Áp dụng 1 nguồn cho toàn bộ danh mục</span>
                          {uniformSid && (
                            <button
                              type="button"
                              onClick={clearAllSuppliers}
                              className="text-[9px] font-bold text-slate-500 hover:text-rose-500 underline cursor-pointer"
                            >Xóa tất cả</button>
                          )}
                        </div>
                        <SearchableSelect
                          options={sourceOptions}
                          value={uniformSid}
                          onChange={applySupplierToAll}
                          placeholder="-- Chọn NCC hoặc Kho có sẵn --"
                          searchPlaceholder="🔍 Tìm nhà cung cấp..."
                          disabled={!isCoordinator || hasOrder}
                          className="w-full"
                        />
                      </div>

                      <div className="space-y-2">
                        {(prop.items || []).map((it: any, idx: number) => {
                          const currentSid = it.supplierId || itemSupplierDraft[it.id] || '';
                          const isFromKho = currentSid === WAREHOUSE_SOURCE_ID;
                          const invMatch = isFromKho ? findInvMatch(it.name) : null;
                          const overStock = isFromKho && (!invMatch || (it.qty || 0) > (invMatch.qty || 0));
                          return (
                            <div key={it.id || idx} className={`border rounded-xl p-2.5 ${overStock ? 'border-rose-300 bg-rose-50/60' : 'border-slate-200 bg-[#e8efff]/30'}`}>
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex-1 min-w-[150px]">
                                  <span className="text-[11px] font-bold text-slate-800">{it.name}</span>
                                  <span className="ml-1.5 text-[9px] text-slate-500">× {it.qty} {it.unit} · {((it.qty || 0) * (it.price || 0)).toLocaleString('vi-VN')} đ</span>
                                </div>
                                <SearchableSelect
                                  options={sourceOptions}
                                  value={currentSid}
                                  onChange={(sid) => setItemSupplier(prop, it.id, sid)}
                                  placeholder="-- Chọn NCC hoặc Kho có sẵn --"
                                  searchPlaceholder="🔍 Tìm nhà cung cấp..."
                                  disabled={!isCoordinator || hasOrder}
                                  className="min-w-[180px]"
                                />
                              </div>
                              {currentSid && !isFromKho && (
                                <p className="text-[9px] text-[#0d47c9] font-bold mt-1">✔ Đã chọn: {suppliers.find(s => s.id === currentSid)?.name || ''}</p>
                              )}
                              {isFromKho && invMatch && (
                                <p className={`text-[9px] font-bold mt-1 ${overStock ? 'text-rose-600' : 'text-[#0d47c9]'}`}>
                                  ✔ Kho có sẵn — đơn giá nhập: {(invMatch.unitPrice || 0).toLocaleString('vi-VN')}đ · tồn: {invMatch.qty} {invMatch.unit}
                                  {overStock && ` — VƯỢT TỒN KHO (đề xuất ${it.qty}, còn ${invMatch.qty})`}
                                </p>
                              )}
                              {isFromKho && !invMatch && (
                                <p className="text-[9px] text-rose-600 font-bold mt-1">✘ Không tìm thấy "{it.name}" trong kho — không thể xuất.</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {hasOrder ? (
                        <p className="text-[10px] text-slate-500 italic bg-slate-50 border border-slate-200 rounded-xl p-2.5">Đã tạo đơn hàng cho đề xuất này. Các trường đã bị khóa.</p>
                      ) : isCoordinator ? (
                        <>
                          {hasStockViolation && (
                            <p className="text-[10px] text-rose-600 font-bold bg-rose-50 border border-rose-200 rounded-xl p-2.5">⚠ Có dòng vượt tồn kho hoặc không có trong kho — sửa lại nguồn/số lượng trước khi tạo đơn.</p>
                          )}
                          <button
                            type="button"
                            onClick={() => createOrders(prop)}
                            disabled={hasStockViolation || isCreatingOrder}
                            style={{ color: '#ffffff' }} className="w-full h-10 bg-[#0d47c9] hover:bg-[#0a3aa8] disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-[12px] font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                          >
                            <FileText className="w-4 h-4" /> {isCreatingOrder ? 'Đang xử lý...' : 'Tạo đơn hàng / Xuất kho'}
                          </button>
                        </>
                      ) : (
                        <p className="text-[10px] text-slate-500 italic">Chỉ Người điều phối mới được gán nguồn vật tư &amp; tạo đơn hàng.</p>
                      )}
                    </div>
                  );
                })()}

                {/* ── ĐƠN HÀNG ĐÃ TẠO (chọn để nhận hàng) ── */}
                {activeDetail.kind === 'proposal' && (() => {
                  const prop = activeDetail.doc;
                  const relatedOrders = purchaseOrders.filter((o: any) => (prop.purchaseOrderIds || []).includes(o.id));
                  if (relatedOrders.length === 0) return null;
                  const showRadio = prop.status === 'ordered';
                  return (
                    <div className="bg-white border border-slate-200 p-3 sm:p-5 rounded-2xl space-y-3 shadow-xs">
                      <span className="font-extrabold text-[11px] sm:text-[11.5px] text-[#0d47c9] flex items-center gap-1.5 border-b border-slate-100 pb-2">
                        <FileText className="w-4 h-4" /> Đơn hàng đã tạo ({relatedOrders.length})
                      </span>
                      <div className="space-y-2.5">
                        {relatedOrders.map((o: any) => {
                          const totalItems = (o.items || []).length;
                          const receivedItems = (o.items || []).filter((i: any) => (i.receivedQty || 0) > 0).length;
                          const someReceived = (o.items || []).some((i: any) => (i.receivedQty || 0) > 0);
                          const allReceived = (o.items || []).every((i: any) => (i.receivedQty || 0) >= i.qty);
                          return (
                            <div
                              key={o.id}
                              className={`border rounded-xl transition-all ${
                                allReceived
                                  ? 'border-emerald-200 bg-emerald-50/40'
                                  : someReceived
                                  ? 'border-amber-200 bg-amber-50/40'
                                  : showRadio && selectedOrderForReceive === o.id
                                  ? 'border-[#bcd0ff] bg-[#e8efff]/60 ring-1 ring-[#bcd0ff]'
                                  : 'border-slate-200 bg-[#e8efff]/30'
                              }`}
                            >
                              {/* Header row */}
                              <div className={`flex items-center justify-between gap-2 p-3 ${showRadio ? 'pb-2' : ''}`}>
                                <div className="flex items-center gap-2 flex-1 min-w-0">
                                  {showRadio && (
                                    <div
                                      className="shrink-0 cursor-pointer"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedOrderForReceive(selectedOrderForReceive === o.id ? null : o.id);
                                      }}
                                    >
                                      <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all ${
                                        selectedOrderForReceive === o.id ? 'border-[#0d47c9] bg-[#0d47c9]' : 'border-slate-300 bg-white'
                                      }`}>
                                        {selectedOrderForReceive === o.id && (
                                          <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                        )}
                                      </div>
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <span className="font-mono font-black text-[11px] text-[#0d47c9]">{o.id}</span>
                                    <span className="ml-1.5 text-[10px] text-slate-600">· {o.supplierName}</span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {allReceived ? (
                                    <span className="text-[10px] text-emerald-600 font-bold">Đã nhận đủ ({totalItems} mục)</span>
                                  ) : (
                                    <span className="font-mono font-black text-[11px] text-slate-800">
                                      {(o.tongTien || 0).toLocaleString('vi-VN')} đ
                                      {someReceived && (
                                        <span className="text-amber-600 font-bold ml-1">· Đã nhận {receivedItems}/{totalItems}</span>
                                      )}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setOrderDetailModal({ open: true, order: o, proposal: prop, project: activeDetail.project })}
                                    style={{ color: '#ffffff' }} className="bg-[#0d47c9] hover:bg-[#0a3aa8] text-white text-[10px] font-black px-2.5 py-1 rounded-xl flex items-center gap-1 cursor-pointer transition-all"
                                  >
                                    <Eye className="w-3 h-3" /> Xem chi tiết
                                  </button>
                                </div>
                              </div>
                              {/* Cảnh báo giao thiếu hàng + nút Chốt số lượng thực nhận */}
                              {someReceived && !allReceived && isCoordinator && (
                                <div className="px-3 pb-2 flex items-center justify-between gap-2 bg-amber-50/80 border-t border-amber-200/60 py-1.5">
                                  <span className="text-[9.5px] text-amber-700 font-bold flex items-center gap-1">
                                    ⚠️ Đơn giao thiếu hàng — còn thiếu {(o.items || []).reduce((s: number, it: any) => s + Math.max(0, (it.qty || 0) - (it.receivedQty || 0)), 0)} món chưa về
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleFinalizeShortDelivery(prop, o)}
                                    style={{ color: '#ffffff' }} className="bg-amber-600 hover:bg-amber-500 text-white text-[9.5px] font-black px-2 py-1 rounded-xl cursor-pointer transition-all whitespace-nowrap shrink-0"
                                    title="Chốt số lượng thực nhận — không chờ giao phần còn thiếu nữa"
                                  >
                                    Chốt số lượng thực nhận
                                  </button>
                                </div>
                              )}
                              {/* Trả hàng NCC — chỉ khi đơn đã nhận đủ (mô hình sàn TMĐT: KHÔNG sửa
                                  receivedQty/items của đơn gốc, tạo 1 chứng từ độc lập liên kết tới
                                  đơn này — xem openReturnModal/handleReturnOrder). */}
                              {allReceived && isCoordinator && (
                                <div className="px-3 pb-2 flex items-center justify-between gap-2 bg-rose-50/60 border-t border-rose-200/50 py-1.5">
                                  <span className="text-[9.5px] text-rose-700 font-bold flex items-center gap-1">
                                    ↩️ Cần trả lại hàng cho NCC?
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => openReturnModal(prop, o.id)}
                                    style={{ color: '#ffffff' }} className="bg-rose-600 hover:bg-rose-500 text-white text-[9.5px] font-black px-2 py-1 rounded-xl cursor-pointer transition-all whitespace-nowrap shrink-0"
                                    title="Ghi nhận trả hàng cho nhà cung cấp"
                                  >
                                    Trả hàng NCC
                                  </button>
                                </div>
                              )}
                              {/* Danh sách chứng từ Trả Hàng đã tạo cho đơn này (nếu có) */}
                              {(() => {
                                const orderReturns = supplierReturns.filter((r: any) => r.purchaseOrderId === o.id);
                                if (orderReturns.length === 0) return null;
                                // Điền sẵn ô "Tìm kiếm nhanh" ở tab Công Nợ Trả (Tài Chính - Kế Toán)
                                // bằng đúng mã đơn hàng — khớp trực tiếp vào ghi chú dòng chi tiết
                                // liability nên lọc ra đúng NCC (xem FinanceManagement.tsx).
                                const goToLiability = () => {
                                  localStorage.setItem('hl_prefill_liability_search', o.id);
                                  window.dispatchEvent(new CustomEvent('hl-switch-tab', {
                                    detail: { tab: 'finance', financeSubTab: 'cong_no_phai_tra' },
                                  }));
                                };
                                return (
                                  <div className="px-3 pb-2 space-y-1">
                                    <button
                                      type="button"
                                      onClick={goToLiability}
                                      className="text-[9px] text-slate-500 hover:text-rose-600 font-bold flex items-center gap-1 cursor-pointer transition-all underline decoration-dotted underline-offset-2"
                                      title="Mở Công Nợ Trả (Tài Chính - Kế Toán) đã lọc sẵn theo đơn hàng này"
                                    >
                                      <ExternalLink className="w-3 h-3" /> Xem Công Nợ Trả của đơn {o.id}
                                    </button>
                                    {orderReturns.map((r: any) => (
                                      <div key={r.id} className="flex items-center justify-between gap-2 text-[9px] bg-rose-50/50 border border-rose-200/60 rounded-xl px-2 py-1">
                                        <span className="text-rose-700 font-bold truncate">
                                          ↩️ {r.id} · Đã trả {(r.totalAmount || 0).toLocaleString('vi-VN')}đ
                                          {(r.appliedAmount || 0) > 0 && (
                                            <span className="text-slate-500 font-medium"> (đã áp dụng {(r.appliedAmount || 0).toLocaleString('vi-VN')}đ)</span>
                                          )}
                                        </span>
                                        {isCoordinator && (r.appliedAmount || 0) === 0 && (
                                          <button
                                            type="button"
                                            onClick={() => deleteSupplierReturn(r)}
                                            className="text-rose-500 hover:text-rose-600 shrink-0 cursor-pointer"
                                            title="Xoá chứng từ trả hàng"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                );
                              })()}
                              {/* Item summary tags (only for not fully received) */}
                              {!allReceived && (
                                <div className="px-3 pb-3 flex flex-wrap gap-1">
                                  {(o.items || []).map((it: any, idx: number) => {
                                    const remain = it.qty - (it.receivedQty || 0);
                                    return (
                                      <span
                                        key={it.id || idx}
                                        className={`inline-block text-[9px] px-1.5 py-0.5 rounded font-medium border ${
                                          remain <= 0
                                            ? 'bg-emerald-50 text-emerald-600 border-emerald-200 line-through'
                                            : (it.receivedQty || 0) > 0
                                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                                            : 'bg-slate-50 text-slate-600 border-slate-200'
                                        }`}
                                      >
                                        {it.name} ({it.qty}{it.unit ? ' ' + it.unit : ''}
                                        {(it.receivedQty || 0) > 0 && ` còn ${remain}`})
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

              </div>

              {/* Right tools pane — hidden on mobile unless toggled */}
              <div
                className={`${showRightPane ? 'fixed inset-0 z-[56] bg-black/40 lg:bg-transparent lg:relative lg:inset-auto lg:z-auto' : 'hidden'} lg:block lg:w-[280px] shrink-0`}
                onClick={(e) => { if (showRightPane && e.target === e.currentTarget) setShowRightPane(false); }}
              >
                <div className={`${showRightPane ? 'absolute right-0 top-0 h-full w-[85vw] max-w-[320px] shadow-2xl' : ''} lg:relative lg:w-full lg:max-w-none lg:shadow-none p-4 sm:p-5 bg-white lg:bg-white border-l border-slate-200 space-y-4 h-full overflow-y-auto`} id="drawer_right_pane">
                <span className="font-extrabold text-[11px] text-slate-500 block mb-1">
                  CÔNG CỤ ĐIỀU PHỐI
                </span>
{/* ── Status-specific workflow panels ── */}
                  {activeDetail.kind === 'proposal' && (() => {
                    const prop = activeDetail.doc;
                    const st = prop.status as ProposalStatus;

                    if (st === 'find_supplier') {
                      return (
                        <div className="space-y-3 pt-1">
                          <p className="text-[11px] text-slate-500 italic leading-relaxed">Xem &amp; thêm báo giá nhà cung cấp tại nội dung chi tiết bên trái.</p>
                          {isCoordinator && (
                            <div className="flex flex-col gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => submitForApproval(prop)}
                                style={{ color: '#ffffff' }} className="w-full h-10 bg-[#0d47c9] hover:bg-[#0a3aa8] text-white text-[12px] font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                              >
                                <Send className="w-4 h-4" /> Gửi xét duyệt
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancel(prop)}
                                className="w-full h-10 bg-white hover:bg-rose-50 text-rose-600 border border-rose-300 text-[12px] font-bold rounded-xl cursor-pointer transition-all"
                              >
                                Hủy bỏ
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (st === 'waiting_approval') {
                      return (
                        <div className="space-y-3 pt-1">
                          <p className="text-[11px] text-slate-500 italic leading-relaxed">Chọn 1 báo giá để duyệt tại nội dung chi tiết bên trái.</p>
                          {isApprover && (
                            <div className="flex flex-col gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handleApprove(prop)}
                                style={{ color: '#ffffff' }} className="w-full h-10 bg-emerald-600 hover:bg-emerald-500 text-white text-[12px] font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                              >
                                <Check className="w-4 h-4" /> Duyệt
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReject(prop)}
                                className="w-full h-10 bg-white hover:bg-amber-50 text-amber-700 border border-amber-300 text-[12px] font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                              >
                                <RefreshCcw className="w-4 h-4" /> Từ chối
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancel(prop)}
                                className="w-full h-10 bg-white hover:bg-rose-50 text-rose-600 border border-rose-300 text-[12px] font-bold rounded-xl cursor-pointer transition-all"
                              >
                                Hủy bỏ
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (st === 'waiting_order') {
                      return (
                        <div className="space-y-3 pt-1">
                          <span className="font-extrabold text-[11px] text-[#0d47c9] flex items-center gap-1.5">
                            <Layers className="w-4 h-4" /> CHỜ ĐẶT HÀNG — tạo đơn hàng tại chi tiết đề xuất
                          </span>
                          <p className="text-[11px] text-slate-600 bg-[#e8efff] border border-[#bcd0ff] rounded-xl p-3 leading-relaxed">
                            Gán nhà cung cấp &amp; <strong>Tạo đơn hàng</strong> nằm ở phần chi tiết đề xuất (bên trái). Sau khi có đơn hàng, nhấn <strong>Đặt Hàng</strong> bên dưới để chuyển cột.
                          </p>
                          
                          {isCoordinator && (
                            <div className="flex flex-col gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => markOrdered(prop)}
                                disabled={(prop.purchaseOrderIds || []).length === 0}
                                title={(prop.purchaseOrderIds || []).length === 0 ? 'Cần Tạo đơn hàng trước khi Đặt Hàng' : ''}
                                style={{ color: '#ffffff' }} className={`w-full h-10 ${(prop.purchaseOrderIds || []).length === 0 ? 'opacity-50 cursor-not-allowed bg-[#0d47c9]' : 'bg-[#0d47c9] hover:bg-[#0a3aa8] cursor-pointer'} text-white text-[12px] font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all`}
                              >
                                <Check className="w-4 h-4" /> Đặt Hàng
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancel(prop)}
                                className="w-full h-10 bg-white hover:bg-rose-50 text-rose-600 border border-rose-300 text-[12px] font-bold rounded-xl cursor-pointer transition-all"
                              >
                                Hủy bỏ
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (st === 'ordered') {
                      const hasSelectedOrder = selectedOrderForReceive && (prop.purchaseOrderIds || []).includes(selectedOrderForReceive);
                      return (
                        <div className="space-y-3 pt-1">
                          <span className="font-extrabold text-[11px] text-[#0d47c9] flex items-center gap-1.5">
                            <PackageCheck className="w-4 h-4" /> ĐẶT HÀNG THÀNH CÔNG
                          </span>
                          <p className="text-[11px] text-slate-600 bg-[#e8efff] border border-[#bcd0ff] rounded-xl p-3">
                            Đơn hàng đã được đặt. Chọn một đơn hàng trong mục <strong>Đơn hàng đã tạo</strong> bên trái, nhấn <strong>Nhận hàng</strong> khi hàng về và nhập số lượng thực nhận. Dùng <strong>Đổi NCC</strong> nếu cần quay lại chọn nhà cung cấp.
                          </p>

                          {canActOnOrder(prop) && (
                            <div className="flex flex-col gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  if (hasSelectedOrder) openReceiveModal(prop, selectedOrderForReceive);
                                }}
                                disabled={!hasSelectedOrder}
                                title={!hasSelectedOrder ? 'Chọn một đơn hàng trong mục Đơn hàng đã tạo bên trái' : ''}
                                style={{ color: '#ffffff' }} className={`w-full h-10 ${!hasSelectedOrder ? 'opacity-50 cursor-not-allowed bg-emerald-600' : 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer'} text-white text-[12px] font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all`}
                              >
                                <PackageCheck className="w-4 h-4" /> Nhận hàng
                              </button>
                              <button
                                type="button"
                                onClick={() => changeSupplier(prop)}
                                className="w-full h-10 bg-white hover:bg-[#e8efff] text-[#0d47c9] border border-[#bcd0ff] text-[12px] font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                              >
                                <RefreshCcw className="w-4 h-4" /> Đổi NCC
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancel(prop)}
                                className="w-full h-10 bg-white hover:bg-rose-50 text-rose-600 border border-rose-300 text-[12px] font-bold rounded-xl cursor-pointer transition-all"
                              >
                                Hủy bỏ
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (st === 'received') {
                      return (
                        <div className="space-y-3 pt-1">
                          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-center">
                            <span className="text-[11.5px] font-black text-emerald-700">🎉 ĐÃ NHẬN HÀNG HOÀN TẤT</span>
                            <p className="text-[10px] text-emerald-600 mt-1">Tất cả đơn hàng trong đề xuất đã được nhận đủ.</p>
                          </div>
                          {(isCoordinator || isApprover) && (
                            <button
                              type="button"
                              onClick={() => handleCancel(prop)}
                              className="w-full h-10 bg-white hover:bg-rose-50 text-rose-600 border border-rose-300 text-[12px] font-bold rounded-xl cursor-pointer transition-all"
                            >
                              Hủy bỏ
                            </button>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div className="space-y-3 pt-1">
                        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-center">
                          <span className="text-[11.5px] font-black text-rose-700">ĐÃ HỦY</span>
                        </div>
                      </div>
                    );
                  })()}

                <div className="p-3 bg-[#e8efff] border border-[#bcd0ff] rounded-xl">
                  <p className="text-[10px] text-slate-600 leading-relaxed font-medium">
                    💡 <strong>Quy trình:</strong> Sản phẩm có mã Danh mục MUA đi thẳng vào <strong>CHỜ ĐẶT HÀNG</strong>; sản phẩm chưa có mã vào <strong>TÌM NHÀ CUNG CẤP</strong>.
                  </p>
                </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PRINT-ONLY VOUCHER */}
      {activeDetail && (
        <div className="hidden print:block bg-white text-black p-8 text-xs font-serif leading-relaxed max-w-2xl mx-auto" id="corporate_material_proposal_printout">
          <div className="flex justify-between items-start border-b-2 border-black pb-4">
            <div className="text-left font-sans">
              <h3 className="font-bold text-[11px] tracking-wider uppercase">CÔNG TY CỔ PHẦN NỘI THẤT HOÀNG LONG</h3>
              <p className="text-[9px] text-gray-650">Địa chỉ: Số 12 Ba Tháng Hai, Đà Lạt, Lâm Đồng</p>
              <p className="text-[9px] text-gray-650">SĐT: 091.234.5678 | MST: 5801234567</p>
            </div>
            <div className="text-center font-sans">
              <h4 className="font-extrabold text-[10px] tracking-widest uppercase">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</h4>
              <p className="font-bold text-[9px]">Độc lập - Tự do - Hạnh phúc</p>
              <div className="w-24 h-0.5 bg-black mx-auto mt-1"></div>
            </div>
          </div>

          <div className="text-center my-8">
            <h2 className="text-lg font-black tracking-wider uppercase">PHIẾU ĐỀ XUẤT CUNG CẤP VẬT TƯ</h2>
            <p className="font-mono text-[10px] text-gray-500 mt-1">Mã: {activeDetail.doc.code || activeDetail.doc.id}</p>
            <p className="italic text-[10px] text-gray-650">Ngày giờ đề xuất: {formatVietnameseDateTime(activeDetail.doc.createdAt)}</p>
          </div>

          <div className="grid grid-cols-2 gap-y-2 mb-6 text-[11px] font-sans">
            <div><strong>Dự Án:</strong> {activeDetail.project.name} ({activeDetail.project.code})</div>
            <div><strong>Trạng thái:</strong> {STATUS_LABEL[resolveStatus(activeDetail)]}</div>
            <div><strong>Người yêu cầu:</strong> {activeDetail.doc.createdByName || activeDetail.doc.creatorName || 'Bộ phận Kỹ thuật'}</div>
            <div><strong>NCC đã chọn:</strong> {activeDetail.doc.supplierName || activeDetail.doc.supplierName || 'Vãng lai'}</div>
          </div>

          <table className="w-full text-left border-collapse border border-black my-6 font-sans">
            <thead>
              <tr className="bg-gray-100 text-[9px] font-bold border-b border-black">
                <th className="border border-black p-2 text-center w-10">STT</th>
                <th className="border border-black p-2">Tên Vật Tư</th>
                <th className="border border-black p-2 text-center w-16">SL</th>
                <th className="border border-black p-2 text-center w-12">ĐVT</th>
                <th className="border border-black p-2">Nhà Cung Cấp</th>
                <th className="border border-black p-2 text-right w-20">Đơn giá</th>
                <th className="border border-black p-2 text-right w-24">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              {getDocItems(activeDetail.doc).length === 0 ? (
                <tr><td colSpan={7} className="border border-black p-4 text-center">Chưa khai báo vật tư</td></tr>
              ) : (
                getDocItems(activeDetail.doc).map((m: any, idx: number) => {
                  const price = m.price || 0;
                  const total = m.qty * price;
                  return (
                    <tr key={m.id || idx}>
                      <td className="border border-black p-2 text-center font-mono">{idx + 1}</td>
                      <td className="border border-black p-2">
                        <div className="font-bold">{m.name}</div>
                        {m.spec && <div className="text-[9px] text-gray-500 italic">Quy cách: {m.spec}</div>}
                      </td>
                      <td className="border border-black p-2 text-center font-mono font-bold">{m.qty}</td>
                      <td className="border border-black p-2 text-center">{m.unit}</td>
                      <td className="border border-black p-2 font-bold">{m.supplierName || 'Vãng lai'}</td>
                      <td className="border border-black p-2 text-right font-mono">{price.toLocaleString('vi-VN')} đ</td>
                      <td className="border border-black p-2 text-right font-mono font-bold">{total.toLocaleString('vi-VN')} đ</td>
                    </tr>
                  );
                })
              )}
              <tr className="font-bold bg-gray-50">
                <td colSpan={6} className="border border-black p-2 text-right text-[10px]">TỔNG CỘNG GIÁ TRỊ VẬT TƯ:</td>
                <td className="border border-black p-2 text-right font-mono text-xs">{proposalTotal(activeDetail.doc).toLocaleString('vi-VN')} đ</td>
              </tr>
            </tbody>
          </table>

          <div className="grid grid-cols-3 gap-4 text-center mt-12 mb-16 font-sans">
            <div className="space-y-12">
              <strong>NGƯỜI LẬP PHIẾU</strong>
              <p className="italic text-gray-400 text-[9px]">(Ký, ghi rõ họ tên)</p>
              <div className="mt-8 font-bold text-[11px]">{activeDetail.doc.createdByName || activeDetail.doc.creatorName || 'Nhân viên đề xuất'}</div>
            </div>
            <div className="space-y-12">
              <strong>NGƯỜI XÉT DUYỆT</strong>
              <p className="italic text-gray-400 text-[9px]">(Ký, ghi rõ họ tên)</p>
              <div className="mt-8 font-bold text-[11px]">{getMaterialApprovers().map(a => a.name).join(', ') || 'Người xét duyệt'}</div>
            </div>
            <div className="space-y-12">
              <strong>GIÁM ĐỐC PHÊ DUYỆT</strong>
              <p className="italic text-gray-400 text-[9px]">(Ký, đóng dấu)</p>
              <div className="mt-8 font-bold text-[11px]">Ban Giám Đốc</div>
            </div>
          </div>
        </div>
      )}

      {/* Custom Confirmation Dialog */}
      {customConfirm && customConfirm.isOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-start gap-4">
              <div className="p-3 rounded-full bg-amber-100 text-amber-500 shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-2 flex-1">
                <h3 className="text-base font-extrabold text-slate-800">{customConfirm.title}</h3>
                <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">{customConfirm.message}</p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setCustomConfirm(null)}
                className="h-9 px-4 text-xs font-bold text-slate-600 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition cursor-pointer"
              >
                {customConfirm.cancelText || 'Hủy bỏ'}
              </button>
              <button
                type="button"
                onClick={customConfirm.onConfirm}
                style={{ color: '#ffffff' }} className="h-9 px-4 text-xs font-bold bg-[#0d47c9] hover:bg-[#0a3aa8] rounded-xl transition cursor-pointer"
              >
                {customConfirm.confirmText || 'Xác nhận'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Alert Dialog */}
      {customAlert && customAlert.isOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex flex-col items-center text-center space-y-4">
              <div className={`p-3 rounded-full shrink-0 ${
                customAlert.type === 'warning' ? 'bg-amber-50 text-amber-500'
                : customAlert.type === 'info' ? 'bg-[#e8efff] text-[#0d47c9]'
                : 'bg-emerald-50 text-emerald-600'
              }`}>
                {customAlert.type === 'warning' ? (
                  <AlertTriangle className="w-8 h-8" />
                ) : customAlert.type === 'info' ? (
                  <Info className="w-8 h-8" />
                ) : (
                  <CheckCircle className="w-8 h-8" />
                )}
              </div>
              <div className="space-y-2">
                <h3 className="text-base font-extrabold text-slate-800">{customAlert.title}</h3>
                <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">{customAlert.message}</p>
              </div>
              <button
                type="button"
                onClick={() => setCustomAlert(null)}
                style={{ color: '#ffffff' }} className="w-full mt-4 h-10 bg-[#0d47c9] hover:bg-[#0a3aa8] rounded-xl font-bold text-xs transition cursor-pointer"
              >
                Đồng ý
              </button>
            </div>
          </div>
        </div>
      )}

    {/* ORDER EDIT MODAL */}
    {orderEditModal.open && orderEditDraft && (
      <div className="fixed inset-0 z-[9600] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs animate-fade-in" onClick={() => { setOrderEditModal({ open: false, order: null }); setOrderEditDraft(null); }}>
        <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
          <div className="p-3 sm:p-4 bg-white border-b border-slate-200 flex justify-between items-center shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-5 h-5 text-[#0d47c9] shrink-0" />
              <span className="font-extrabold text-xs sm:text-sm text-slate-900 truncate">Sửa đơn hàng {orderEditDraft.id}</span>
            </div>
            <button type="button" onClick={() => { setOrderEditModal({ open: false, order: null }); setOrderEditDraft(null); }} className="p-1.5 hover:bg-slate-100 rounded-full text-slate-500 cursor-pointer transition-all shrink-0">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 relative">
                <label className="block text-slate-500 font-bold text-[11px]">Nhà cung cấp</label>
                <input
                  value={orderEditDraft.supplierName || ''}
                  onChange={(e) => { setOrderEditDraft((p: any) => ({ ...p, supplierName: e.target.value })); setOrderSupplierOpen(true); }}
                  onFocus={() => setOrderSupplierOpen(true)}
                  onBlur={() => setTimeout(() => setOrderSupplierOpen(false), 150)}
                  placeholder="Tìm kiếm nhà cung cấp..."
                  className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs text-slate-800 outline-none focus:border-[#0d47c9]"
                />
                {orderSupplierOpen && (
                  <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-52 overflow-y-auto">
                    {suppliers
                      .filter((s: any) => (s.name || '').toLowerCase().includes((orderEditDraft.supplierName || '').toLowerCase()))
                      .map((s: any) => (
                        <button
                          type="button"
                          key={s.id}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setOrderEditDraft((p: any) => ({ ...p, supplierName: s.name, supplierId: s.id }));
                            setOrderSupplierOpen(false);
                          }}
                          className="w-full text-left px-3 py-2 text-[11px] hover:bg-[#e8efff] text-slate-700 flex items-center gap-2 transition-all"
                        >
                          <Store className="w-3.5 h-3.5 text-slate-400 shrink-0" /> {s.name}
                        </button>
                      ))}
                    {suppliers.filter((s: any) => (s.name || '').toLowerCase().includes((orderEditDraft.supplierName || '').toLowerCase())).length === 0 && (
                      <div className="px-3 py-2 text-[10px] text-slate-400 italic">Không tìm thấy — nhấn Enter để dùng tên tự nhập.</div>
                    )}
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <label className="block text-slate-500 font-bold text-[11px]">Ghi chú</label>
                <input value={orderEditDraft.notes || ''} onChange={(e) => setOrderEditDraft((p: any) => ({ ...p, notes: e.target.value }))} className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs text-slate-800 outline-none focus:border-[#0d47c9]" />
              </div>
            </div>
            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
              {(orderEditDraft.items || []).map((it: any, idx: number) => (
                <div key={it.id || idx} className="p-2.5 space-y-1.5 sm:space-y-0 sm:flex sm:items-center sm:gap-2">
                  <span className="flex-1 text-[11px] font-semibold text-slate-700 block sm:inline">{it.name}</span>
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap sm:flex-nowrap">
                    <div className="flex items-center gap-1">
                      <input
                        type="number" min={0.01} step="0.01" inputMode="decimal"
                        value={it.qty || 0}
                        onChange={(e) => {
                          // Cho phép nhập số lẻ kiểu Việt Nam (dấu phẩy, VD "1,5") — đồng bộ với
                          // ô Số lượng ở "Tạo Đề Xuất Nhanh".
                          const raw = e.target.value.replace(/,/g, '.');
                          const num = parseFloat(raw);
                          const qty = isNaN(num) ? 0 : Math.max(0.01, num);
                          setOrderEditDraft((p: any) => ({ ...p, items: p.items.map((x: any, i: number) => i === idx ? { ...x, qty } : x) }));
                        }}
                        className="w-14 bg-white border border-slate-300 rounded-xl p-1.5 text-[11px] text-right text-slate-800 outline-none"
                      />
                      <span className="text-[9px] text-slate-400">{it.unit}</span>
                    </div>
                    <input type="number" value={it.price || 0} onChange={(e) => setOrderEditDraft((p: any) => ({ ...p, items: p.items.map((x: any, i: number) => i === idx ? { ...x, price: Number(e.target.value) } : x) }))} className="w-20 sm:w-24 bg-white border border-slate-300 rounded-xl p-1.5 text-[11px] text-right text-slate-800 outline-none" />
                    <span className="text-[10px] font-mono font-bold text-[#0d47c9] min-w-[80px] text-right">{((it.qty || 0) * (it.price || 0)).toLocaleString('vi-VN')} ₫</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-between items-center pt-1">
              <span className="text-[11px] text-slate-500">Tổng cộng</span>
              <span className="font-black text-base text-[#0d47c9]">{((orderEditDraft.items || []).reduce((s: number, it: any) => s + (it.qty || 0) * (it.price || 0), 0)).toLocaleString('vi-VN')} đ</span>
            </div>
          </div>
          <div className="p-4 bg-slate-50 border-t border-slate-200 flex gap-2">
            <button type="button" onClick={() => { setOrderEditModal({ open: false, order: null }); setOrderEditDraft(null); }} className="flex-1 bg-white hover:bg-slate-50 border border-slate-300 text-slate-600 font-bold py-2.5 rounded-xl cursor-pointer transition-all">Hủy</button>
            <button type="button" onClick={saveOrderEdit} style={{ color: '#ffffff' }} className="flex-1 bg-[#0d47c9] hover:bg-[#0a3aa8] text-white font-bold py-2.5 rounded-xl cursor-pointer transition-all">Lưu thay đổi</button>
          </div>
        </div>
      </div>
    )}

    {/* ORDER DETAIL MODAL */}
    {orderDetailModal.open && orderDetailModal.order && (() => {
      const od: any = orderDetailModal.order;
      const odCtx = resolveOrderCtx(od);
      const odHtml = buildPurchaseOrderHtml(od, odCtx);
      const canDelete = isCoordinatorDelete && !(orderDetailModal.proposal?.status === 'received');
      return (
        <div className="fixed inset-0 z-[9700] flex items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-xs animate-fade-in" onClick={() => setOrderDetailModal({ open: false, order: null })}>
          <div className="w-full max-w-3xl bg-white sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col h-full sm:h-auto sm:max-h-[94vh]" onClick={(e) => e.stopPropagation()}>
            <div className="p-3 sm:p-4 bg-white border-b border-slate-200 flex justify-between items-center gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-5 h-5 text-[#0d47c9] shrink-0" />
                <span className="font-extrabold text-xs sm:text-sm text-slate-900 truncate">Đơn Hàng {od.id}</span>
              </div>
              <button type="button" onClick={() => setOrderDetailModal({ open: false, order: null })} className="p-1.5 hover:bg-slate-100 rounded-full text-slate-500 cursor-pointer transition-all shrink-0"><X className="w-5 h-5" /></button>
            </div>
            {/* Xem trước PDF Đơn Mua Hàng */}
            <div className="flex-1 overflow-auto bg-slate-300 p-2 sm:p-4" style={{ maxHeight: 'calc(100vh - 140px)' }}>
              <iframe
                title={`DonMuaHang_${od.id}`}
                srcDoc={odHtml}
                className="w-full bg-white shadow-xl mx-auto block"
                style={{ height: '100%', minHeight: '50vh', border: 'none' }}
              />
            </div>
            <div className="p-2 sm:p-4 bg-slate-50 border-t border-slate-200 grid grid-cols-4 gap-1.5 sm:gap-2">
              {canDelete ? (
                <button type="button" onClick={() => { setOrderDetailModal({ open: false, order: null }); deleteOrder(od); }} className="flex-1 bg-rose-50 hover:bg-rose-100 text-rose-600 text-[10px] sm:text-xs font-bold py-2 sm:py-2.5 rounded-xl flex items-center justify-center gap-1 cursor-pointer transition-all"><Trash2 className="w-3.5 h-4" /> <span className="hidden xs:inline">Xóa</span></button>
              ) : (
                <button type="button" disabled className="flex-1 bg-slate-100 text-slate-400 text-[10px] sm:text-xs font-bold py-2 sm:py-2.5 rounded-xl flex items-center justify-center gap-1 cursor-not-allowed"><Trash2 className="w-3.5 h-4" /> <span className="hidden xs:inline">Xóa</span></button>
              )}
              <button type="button" onClick={() => printOrder(od)} className="flex-1 bg-[#e8efff] hover:bg-[#d6e2ff] text-[#0d47c9] text-[10px] sm:text-xs font-bold py-2 sm:py-2.5 rounded-xl flex items-center justify-center gap-1 cursor-pointer transition-all"><Printer className="w-3.5 h-4" /> In</button>
              <button type="button" onClick={() => downloadOrderPdf(od)} className="flex-1 bg-[#e8efff] hover:bg-[#d6e2ff] text-[#0d47c9] text-[10px] sm:text-xs font-bold py-2 sm:py-2.5 rounded-xl flex items-center justify-center gap-1 cursor-pointer transition-all" title="Tải PDF về máy rồi kéo thả vào Zalo để gửi"><Download className="w-3.5 h-4" /> <span className="hidden xs:inline">Tải PDF</span></button>
              <button type="button" onClick={() => { setOrderDetailModal({ open: false, order: null }); shareOrder(od); }} className="flex-1 bg-[#e8efff] hover:bg-[#d6e2ff] text-[#0d47c9] text-[10px] sm:text-xs font-bold py-2 sm:py-2.5 rounded-xl flex items-center justify-center gap-1 cursor-pointer transition-all"><Share2 className="w-3.5 h-4" /> Chia sẻ</button>
            </div>
          </div>
        </div>
      );
    })()}

    {/* QUOTE DETAIL MODAL — Xem chi tiết báo giá */}
    {quoteDetailModal.open && quoteDetailModal.quote && (() => {
      const q = quoteDetailModal.quote;
      const names = [...new Set((q.items || []).map((x: any) => x.supplierName).filter(Boolean))];
      return (
        <div
          className="fixed inset-0 z-[9500] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fade-in"
          onClick={() => setQuoteDetailModal({ open: false, quote: null, proposalCode: '' })}
        >
          <div
            className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 bg-white border-b border-slate-200 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Eye className="w-5 h-5 text-[#0d47c9]" />
                <span className="font-extrabold text-sm text-slate-900">Chi tiết báo giá</span>
                <span className="text-[10px] text-slate-400 font-mono ml-1">{quoteDetailModal.proposalCode}</span>
              </div>
              <button
                type="button"
                onClick={() => setQuoteDetailModal({ open: false, quote: null, proposalCode: '' })}
                className="p-1.5 hover:bg-slate-100 rounded-full text-slate-500 cursor-pointer transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                <span className="font-black text-slate-800">🏢 {q.supplierName}</span>
                <span className="text-slate-500 font-mono">{formatVietnameseDateTime(q.createdAt)}</span>
              </div>
              {names.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {names.map((n: any, i: number) => (
                    <span key={i} className="text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">{n}</span>
                  ))}
                </div>
              )}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-[10.5px]">
                  <thead className="bg-slate-100 text-slate-600 font-bold">
                    <tr>
                      <th className="p-2 text-left">Sản phẩm</th>
                      <th className="p-2 text-center w-16">SL</th>
                      <th className="p-2 text-right w-24">Đơn giá</th>
                      <th className="p-2 text-right w-24">Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(q.items || []).map((it: any, i: number) => (
                      <tr key={i} className="bg-white">
                        <td className="p-2">
                          <div className="font-semibold text-slate-800">{it.name}</div>
                          <div className="text-[8.5px] text-amber-600 font-bold">{it.supplierName || '—'}</div>
                          {it.spec && <div className="text-[8.5px] text-slate-400 italic">{it.spec}</div>}
                        </td>
                        <td className="p-2 text-center font-mono text-slate-700">{it.qty} {it.unit}</td>
                        <td className="p-2 text-right font-mono text-slate-700">{it.price?.toLocaleString('vi-VN')} đ</td>
                        <td className="p-2 text-right font-mono font-black text-[#0d47c9]">{it.totalPrice?.toLocaleString('vi-VN')} đ</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-between items-center bg-[#e8efff] border border-[#bcd0ff] rounded-xl px-3 py-2">
                <span className="text-[10.5px] font-bold text-slate-600">Tổng cộng</span>
                <span className="font-black text-[#0d47c9]">{quoteTotal(q).toLocaleString('vi-VN')} đ</span>
              </div>
            </div>
          </div>
        </div>
      );
    })()}

    {/* RECEIVE ORDER MODAL — Nhận hàng từng phần */}
    {receiveModal.open && receiveModal.order && (() => {
      const order = receiveModal.order;
      const prop = receiveModal.proposal;
      const totalRemain = (order.items || []).reduce((s: number, it: any) => s + Math.max(0, it.qty - (it.receivedQty || 0)), 0);
      return (
        <div
          className="fixed inset-0 z-[9500] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs animate-fade-in"
          onClick={() => { setReceiveModal({ open: false, order: null, proposal: null }); setReceiveQuantities({}); }}
        >
          <div
            className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-4 bg-white border-b border-slate-200 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <PackageCheck className="w-5 h-5 text-[#0d47c9]" />
                <span className="font-extrabold text-sm text-slate-900">Nhận hàng</span>
                <span className="font-mono font-extrabold text-[10px] text-[#0d47c9] bg-white border border-[#bcd0ff] px-2 py-0.5 rounded ml-1">{order.id}</span>
              </div>
              <button
                type="button"
                onClick={() => { setReceiveModal({ open: false, order: null, proposal: null }); setReceiveQuantities({}); }}
                className="p-1.5 hover:bg-[#e8efff] rounded-full text-slate-600 cursor-pointer transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {/* Body */}
            <div className="p-3 sm:p-5 space-y-3 sm:space-y-4 overflow-y-auto flex-1">
              <div className="flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-2">
                  <span className="font-black text-slate-800">🏢 {order.supplierName}</span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500">{(order.tongTien || 0).toLocaleString('vi-VN')} đ</span>
                </div>
                <span className="text-[10px] text-slate-500 font-mono">{formatVietnameseDateTime(order.createdAt)}</span>
              </div>
              {order.supplierPhone && (
                <div className="text-[10px] text-slate-500">📞 {order.supplierPhone}{order.supplierAddress ? ` · ${order.supplierAddress}` : ''}</div>
              )}
              {/* Items table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-[10.5px]">
                  <thead className="bg-slate-100 text-slate-600 font-bold">
                    <tr>
                      <th className="p-2 text-center w-10">STT</th>
                      <th className="p-2 text-left">Tên vật tư</th>
                      <th className="p-2 text-center w-16">SL đặt</th>
                      <th className="p-2 text-center w-16">Đã nhận</th>
                      <th className="p-2 text-center w-24">Nhận lần này</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(order.items || []).length === 0 ? (
                      <tr><td colSpan={5} className="p-6 text-center text-slate-500 text-[11px]">Đơn hàng không có vật tư.</td></tr>
                    ) : (
                      (order.items || []).map((it: any, idx: number) => {
                        const alreadyReceived = it.receivedQty || 0;
                        const remain = it.qty - alreadyReceived;
                        const isDone = remain <= 0;
                        return (
                          <tr key={it.id || idx} className={`bg-white ${isDone ? 'opacity-50' : ''}`}>
                            <td className="p-2 text-center font-mono text-slate-500">{idx + 1}</td>
                            <td className="p-2">
                              <div className="font-semibold text-slate-800">{it.name}</div>
                              {it.spec && <div className="text-[8.5px] text-slate-400 italic">{it.spec}</div>}
                              {it.unit && <span className="text-[8.5px] text-slate-400">ĐVT: {it.unit}</span>}
                            </td>
                            <td className="p-2 text-center font-mono font-bold text-slate-700">{it.qty}</td>
                            <td className="p-2 text-center font-mono text-emerald-600 font-bold">{alreadyReceived > 0 ? alreadyReceived : '—'}</td>
                            <td className="p-2 text-center">
                              {isDone ? (
                                <span className="text-[9px] text-emerald-600 font-bold">✅ Đã đủ</span>
                              ) : (
                                <input
                                  type="number"
                                  min={0}
                                  max={remain}
                                  value={receiveQuantities[it.id] ?? remain}
                                  onChange={(e) => {
                                    const val = Math.max(0, Math.min(remain, Number(e.target.value) || 0));
                                    setReceiveQuantities(prev => ({ ...prev, [it.id]: val }));
                                  }}
                                  className="w-20 text-center border border-slate-300 rounded-xl px-2 py-1 text-[11px] font-mono font-bold outline-none focus:border-[#0d47c9] focus:ring-1 focus:ring-teal-500/30"
                                />
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {/* Summary */}
              <div className="flex justify-between items-center bg-[#e8efff] border border-[#bcd0ff] rounded-xl px-3 py-2 text-[11px]">
                <span className="font-bold text-slate-600">Còn {totalRemain} vật tư chờ nhận</span>
                <span className="text-slate-400">
                  Số lượng nhận lần này: {
                    Object.values(receiveQuantities).reduce((s: number, v) => s + (v as number), 0)
                  } / {totalRemain}
                </span>
              </div>
              {/* Actions */}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => { setReceiveModal({ open: false, order: null, proposal: null }); setReceiveQuantities({}); }}
                  className="px-5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold rounded-xl cursor-pointer transition-all"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={handleReceiveOrder}
                  disabled={isReceivingOrder || Object.values(receiveQuantities).every((v) => (v as number) === 0)}
                  style={{ color: '#ffffff' }} className={`px-5 py-2 ${isReceivingOrder || Object.values(receiveQuantities).every((v) => (v as number) === 0) ? 'opacity-50 cursor-not-allowed bg-emerald-600' : 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer'} text-white text-[11px] font-black rounded-xl flex items-center gap-1.5 transition-all`}
                >
                  <PackageCheck className="w-4 h-4" /> {isReceivingOrder ? 'Đang xử lý...' : 'Nhận hàng'}
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    })()}

    {/* RETURN ORDER MODAL — Trả Hàng NCC (chứng từ độc lập, không sửa PO gốc) */}
    {returnModal.open && returnModal.order && (() => {
      const order = returnModal.order;
      const totalReturning = Object.values(returnQuantities).reduce((s: number, v) => s + (v as number), 0);
      const totalReturnAmount = (order.items || []).reduce((s: number, it: any) => s + (returnQuantities[it.id] ?? 0) * (it.price || 0), 0);
      return (
        <div
          className="fixed inset-0 z-[9500] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs animate-fade-in"
          onClick={() => { setReturnModal({ open: false, order: null, proposal: null }); setReturnQuantities({}); setReturnReason(''); }}
        >
          <div
            className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-4 bg-white border-b border-slate-200 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Undo2 className="w-5 h-5 text-[#0d47c9]" />
                <span className="font-extrabold text-sm text-slate-900">Trả hàng NCC</span>
                <span className="font-mono font-extrabold text-[10px] text-rose-600 bg-white border border-rose-200 px-2 py-0.5 rounded ml-1">{order.id}</span>
              </div>
              <button
                type="button"
                onClick={() => { setReturnModal({ open: false, order: null, proposal: null }); setReturnQuantities({}); setReturnReason(''); }}
                className="p-1.5 hover:bg-rose-100 rounded-full text-slate-600 cursor-pointer transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {/* Body */}
            <div className="p-3 sm:p-5 space-y-3 sm:space-y-4 overflow-y-auto flex-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-black text-slate-800">🏢 {order.supplierName}</span>
                <span className="text-[10px] text-slate-500 font-mono">{formatVietnameseDateTime(order.createdAt)}</span>
              </div>
              <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
                ℹ️ Trả hàng KHÔNG sửa lại đơn hàng gốc — chỉ ghi nhận thành khoản NCC Nợ (trả hàng), kế toán chủ động áp dụng vào công nợ ở Tài Chính - Kế Toán.
              </p>
              {/* Items table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-[10.5px]">
                  <thead className="bg-slate-100 text-slate-600 font-bold">
                    <tr>
                      <th className="p-2 text-center w-10">STT</th>
                      <th className="p-2 text-left">Tên vật tư</th>
                      <th className="p-2 text-center w-16">Đã nhận</th>
                      <th className="p-2 text-center w-16">Đã trả</th>
                      <th className="p-2 text-center w-24">Trả lần này</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(order.items || []).length === 0 ? (
                      <tr><td colSpan={5} className="p-6 text-center text-slate-500 text-[11px]">Đơn hàng không có vật tư.</td></tr>
                    ) : (
                      (order.items || []).map((it: any, idx: number) => {
                        const received = it.receivedQty || 0;
                        const alreadyReturned = getReturnedQty(order.id, it.id);
                        const max = Math.max(0, received - alreadyReturned);
                        return (
                          <tr key={it.id || idx} className={`bg-white ${max <= 0 ? 'opacity-50' : ''}`}>
                            <td className="p-2 text-center font-mono text-slate-500">{idx + 1}</td>
                            <td className="p-2">
                              <div className="font-semibold text-slate-800">{it.name}</div>
                              {it.spec && <div className="text-[8.5px] text-slate-400 italic">{it.spec}</div>}
                              {it.unit && <span className="text-[8.5px] text-slate-400">ĐVT: {it.unit}</span>}
                            </td>
                            <td className="p-2 text-center font-mono font-bold text-slate-700">{received}</td>
                            <td className="p-2 text-center font-mono text-rose-500 font-bold">{alreadyReturned > 0 ? alreadyReturned : '—'}</td>
                            <td className="p-2 text-center">
                              {max <= 0 ? (
                                <span className="text-[9px] text-slate-400 font-bold">Không còn để trả</span>
                              ) : (
                                <input
                                  type="number"
                                  min={0}
                                  max={max}
                                  value={returnQuantities[it.id] ?? 0}
                                  onChange={(e) => {
                                    const val = Math.max(0, Math.min(max, Number(e.target.value) || 0));
                                    setReturnQuantities(prev => ({ ...prev, [it.id]: val }));
                                  }}
                                  className="w-20 text-center border border-slate-300 rounded-xl px-2 py-1 text-[11px] font-mono font-bold outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500/30"
                                />
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {/* Lý do */}
              <div className="space-y-1">
                <label className="block text-slate-500 font-bold text-[11px]">Lý do trả hàng</label>
                <textarea
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  rows={2}
                  placeholder="VD: Hàng lỗi, giao sai quy cách, thừa so với nhu cầu thi công..."
                  className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs text-slate-800 outline-none focus:border-rose-500 resize-none"
                />
              </div>
              {/* Summary */}
              <div className="flex justify-between items-center bg-rose-50 border border-rose-100 rounded-xl px-3 py-2 text-[11px]">
                <span className="font-bold text-slate-600">{totalReturning} vật tư sẽ trả</span>
                <span className="font-mono font-black text-rose-600">{totalReturnAmount.toLocaleString('vi-VN')} đ</span>
              </div>
              {/* Actions */}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => { setReturnModal({ open: false, order: null, proposal: null }); setReturnQuantities({}); setReturnReason(''); }}
                  className="px-5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold rounded-xl cursor-pointer transition-all"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={handleReturnOrder}
                  disabled={totalReturning === 0}
                  style={{ color: '#ffffff' }} className={`px-5 py-2 ${totalReturning === 0 ? 'opacity-50 cursor-not-allowed bg-rose-600' : 'bg-rose-600 hover:bg-rose-500 cursor-pointer'} text-white text-[11px] font-black rounded-xl flex items-center gap-1.5 transition-all`}
                >
                  <Undo2 className="w-4 h-4" /> Xác nhận trả hàng
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    })()}

    {/* QUICK PROPOSAL MODAL — Tạo đề xuất vật tư nhanh */}
    {quickPropModal && (
      <div
        className="fixed inset-0 z-[9800] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs animate-fade-in"
        onClick={() => setQuickPropModal(false)}
      >
        <div
          className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 max-h-[92vh] flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className={`p-4 flex justify-between items-center shrink-0 bg-white border-b border-slate-200`}>
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-xl bg-[#e8efff] text-[#0d47c9]"><Zap className="w-4 h-4" /></span>
              <span className="font-extrabold text-base text-slate-900">{quickPropIsWarehouse ? 'Tạo đề xuất kho (nhập hàng)' : 'Tạo đề xuất vật tư nhanh'}</span>
            </div>
            <button type="button" onClick={() => setQuickPropModal(false)} className="p-1.5 hover:bg-slate-100 rounded-full text-slate-500 cursor-pointer transition-all">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
            {/* Dự án + Công việc */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-slate-500 font-bold text-[10px]">Dự án *</label>
                {quickPropIsWarehouse ? (
                  <div className="w-full bg-[#e8efff] border border-[#bcd0ff] rounded-xl p-2 text-xs text-[#0d47c9] font-bold">
                    📦 Kho Tổng (Nhập hàng) — không thuộc công trình
                  </div>
                ) : (
                  <SearchableSelect
                    options={projects.map(p => ({ id: p.id, label: `${p.code ? p.code + ' — ' : ''}${p.name}` }))}
                    value={quickPropProject}
                    onChange={setQuickPropProject}
                    placeholder="-- Chọn dự án --"
                    searchPlaceholder="🔍 Tìm dự án..."
                    className="w-full"
                  />
                )}
              </div>
              <div className="space-y-1">
                <label className="block text-slate-500 font-bold text-[10px]">Ghi chú</label>
                <input
                  value={quickPropNotes}
                  onChange={(e) => setQuickPropNotes(e.target.value)}
                  placeholder="Ghi chú cho đề xuất..."
                  className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs text-slate-800 outline-none focus:border-[#0d47c9]"
                />
              </div>
            </div>

            {/* Danh mục vật tư */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[11px] text-slate-700">Danh mục vật tư ({quickPropItems.length})</span>
                <button
                  type="button"
                  onClick={addQuickPropItem}
                  className="flex items-center gap-1 text-[10px] font-bold text-[#0d47c9] hover:text-[#0d47c9] cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Thêm vật tư
                </button>
              </div>
              {quickPropItems.length === 0 && (
                <p className="text-[11px] text-slate-400 italic bg-slate-50 border border-dashed border-slate-300 rounded-xl p-3 text-center">
                  Nhấn "Thêm vật tư" để bắt đầu.
                </p>
              )}
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-[34vh] overflow-y-auto">
                {quickPropItems.map((it, idx) => (
                  <div key={it.id} className="p-2.5 space-y-2 bg-white">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono font-bold text-slate-400 w-5 text-center shrink-0">{idx + 1}</span>
                      <input
                        value={it.name}
                        onFocus={(e) => {
                          setQuickPropCatalogOpenIdx(idx);
                          quickPropCatalogInputRef.current = e.currentTarget;
                          const rect = e.currentTarget.getBoundingClientRect();
                          setQuickPropCatalogRect(rect);
                          // Mở LÊN nếu ô nhập nằm ở nửa dưới màn hình để danh sách gợi ý không bị khuất.
                          setQuickPropCatalogOpenUp(rect.bottom > window.innerHeight * 0.6);
                        }}
                        onChange={(e) => {
                          updateQuickPropItem(idx, 'name', e.target.value);
                          // Nhập tay: nếu khớp chính xác tên trong Danh mục MUA thì tự gán mã, ngược lại bỏ mã.
                          const exact = purchaseCatalog.find(p =>
                            String(p.tenSanPham || '').toLowerCase().trim() === e.target.value.toLowerCase().trim());
                          setQuickPropItems(prev => prev.map((row, i) => i === idx
                            ? {
                                ...row,
                                name: e.target.value,
                                maSanPham: exact ? (exact.ma_san_pham ?? exact.maSanPham ?? '') : '',
                                unit: exact ? (exact.donViTinh || row.unit) : row.unit,
                                spec: exact ? (exact.quyCach || row.spec) : row.spec,
                              }
                            : row));
                        }}
                        placeholder="Tên vật tư * (gõ để tìm Danh mục MUA...)"
                        className="flex-1 bg-slate-50 border border-slate-200 rounded-xl p-1.5 text-xs text-slate-800 outline-none focus:border-[#0d47c9]"
                      />
                      <button type="button" onClick={() => removeQuickPropItem(idx)} className="p-1 text-red-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer shrink-0">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 pl-7">
                      <div className="flex items-center gap-1">
                        <input
                          type="number" min={0.01} step="0.01" inputMode="decimal"
                          value={it.qty}
                          onChange={(e) => {
                            // Cho phép nhập số lẻ kiểu Việt Nam (dấu phẩy, VD "1,5") — input
                            // type="number" mặc định chỉ hiểu dấu chấm làm phân cách thập phân.
                            const raw = e.target.value.replace(/,/g, '.');
                            const num = parseFloat(raw);
                            updateQuickPropItem(idx, 'qty', isNaN(num) ? 1 : Math.max(0.01, num));
                          }}
                          className="w-14 bg-white border border-slate-200 rounded p-1 text-[11px] text-center text-slate-800 outline-none focus:border-[#0d47c9]"
                        />
                        <input
                          value={it.unit}
                          onChange={(e) => updateQuickPropItem(idx, 'unit', e.target.value)}
                          className="w-12 bg-white border border-slate-200 rounded p-1 text-[11px] text-center text-slate-800 outline-none focus:border-[#0d47c9]"
                          placeholder="ĐVT"
                        />
                      </div>
                      <input
                        value={it.spec || ''}
                        onChange={(e) => updateQuickPropItem(idx, 'spec', e.target.value)}
                        placeholder="Quy cách"
                        className="flex-1 bg-white border border-slate-200 rounded p-1 text-[11px] text-slate-800 outline-none focus:border-[#0d47c9]"
                      />
                      <input
                        value={(it as any).maSanPham || ''}
                        onChange={(e) => updateQuickPropItem(idx, 'maSanPham', e.target.value)}
                        placeholder="Mã MUA"
                        className="w-20 bg-white border border-slate-200 rounded p-1 text-[11px] text-slate-800 outline-none focus:border-[#0d47c9] font-mono"
                      />
                      {quickPropIsWarehouse && (
                        <input
                          type="number" min={0}
                          value={it.price || 0}
                          onChange={(e) => updateQuickPropItem(idx, 'price', Math.max(0, Number(e.target.value) || 0))}
                          placeholder="Đơn giá"
                          title="Đơn giá nhập kho dự kiến (đ)"
                          className="w-24 bg-white border border-[#bcd0ff] rounded p-1 text-[11px] text-right text-[#0d47c9] font-bold outline-none focus:border-[#0d47c9]"
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          {/* Footer */}
          <div className="p-4 bg-slate-50 border-t border-slate-200 flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setQuickPropModal(false)}
              className="flex-1 bg-white hover:bg-slate-50 border border-slate-300 text-slate-600 font-bold py-2.5 rounded-xl cursor-pointer transition-all text-xs"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={submitQuickProposal}
              className="flex-1 bg-[#0d47c9] hover:bg-[#0a3aa8] font-bold py-2.5 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-all text-xs" style={{ color: '#ffffff' }}
            >
              <Zap className="w-4 h-4" /> Tạo đề xuất
            </button>
          </div>

          {/* Dropdown Danh mục MUA render qua Portal — thoát khỏi container cuộn
              của modal nên không bị khuất / cắt (clip) dù ở dòng cuối cùng. Đặt
              BÊN TRONG modal box (trước dấu đóng có onClick={stopPropagation})
              để click chọn gợi ý không bị bong bóng ra ngoài làm đóng cả modal. */}
          {quickPropCatalogOpenIdx !== null && quickPropCatalogRect && createPortal(
          <div
            ref={quickPropCatalogDropdownRef}
            className={`fixed z-[9900] ${quickPropCatalogOpenUp ? 'mb-1' : 'mt-1'} max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-2xl divide-y divide-slate-100`}
            style={{
              left: quickPropCatalogRect.left,
              width: quickPropCatalogRect.width,
              ...(quickPropCatalogOpenUp
                ? { bottom: window.innerHeight - quickPropCatalogRect.top + 4 }
                : { top: quickPropCatalogRect.bottom + 4 }),
            }}
          >
            {getQuickPropCatalogFiltered().map(p => (
              <button
                key={p.ma_san_pham ?? p.id ?? String(p.tenSanPham)}
                type="button"
                onClick={() => selectQuickPropCatalogItem(p)}
                className="w-full text-left p-2 hover:bg-[#e8efff] text-slate-800 text-[11px] font-medium transition-colors block"
              >
                <div className="font-bold text-[#0d47c9]">{p.tenSanPham}</div>
                <div className="text-slate-500 text-[9.5px]">
                  {p.ma_san_pham || p.maSanPham ? `Mã: ${p.ma_san_pham || p.maSanPham} · ` : ''}{p.donViTinh || ''} · {p.quyCach || ''}
                </div>
              </button>
            ))}
            {getQuickPropCatalogFiltered().length === 0 && (
              <div className="p-2 text-slate-400 text-[10.5px] text-center">Không tìm thấy trong Danh mục MUA</div>
            )}
            {purchaseCatalog.length === 0 && (
              <div className="p-2 text-slate-400 text-[10.5px] text-center">Danh mục MUA trống</div>
            )}
          </div>,
          document.body
        )}
        </div>
      </div>
    )}

    {/* QUOTE MODAL — Thêm báo giá nhà cung cấp */}
    {quoteModal.open && (
      <div
        className="fixed inset-0 z-[9500] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fade-in"
        onClick={() => { setQuoteModal({ open: false, proposalId: '' }); setEditingQuoteId(''); }}
      >
        <div
          className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="p-4 bg-white border-b border-slate-200 flex justify-between items-center">
            <div className="flex items-center gap-2">
              <Store className="w-5 h-5 text-[#0d47c9]" />
              <span className="font-extrabold text-sm text-slate-900">{editingQuoteId ? 'Sửa báo giá nhà cung cấp' : 'Thêm báo giá nhà cung cấp'}</span>
            </div>
            <button
              type="button"
              onClick={() => { setQuoteModal({ open: false, proposalId: '' }); setEditingQuoteId(''); }}
              className="p-1.5 hover:bg-slate-100 rounded-full text-slate-500 cursor-pointer transition-all"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {(() => {
            const prop = proposals.find((p: any) => p.id === quoteModal.proposalId);
            if (!prop) return null;
            return (
              <div className="p-5 space-y-4">
                {/* Quick add supplier */}
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-bold text-[10.5px]">Chọn NCC cho từng sản phẩm *</span>
                  <button
                    type="button"
                    onClick={() => setShowQuickSupplier((v) => !v)}
                    className="text-[10px] text-[#0d47c9] hover:text-[#0a3aa8] hover:underline font-semibold cursor-pointer"
                  >
                    + Thêm NCC nhanh
                  </button>
                </div>
                {showQuickSupplier && (
                  <div className="flex gap-2">
                    <input
                      value={quickSupplierName}
                      onChange={(e) => setQuickSupplierName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !isImeComposing(e)) addQuickSupplier(); }}
                      placeholder="Tên nhà cung cấp mới..."
                      className="flex-1 bg-white border border-slate-300 rounded-xl p-1.5 text-xs text-slate-800 outline-none focus:border-[#0d47c9]"
                    />
                    <button
                      type="button"
                      onClick={addQuickSupplier}
                      style={{ color: '#ffffff' }} className="px-2.5 py-1.5 bg-[#0d47c9] hover:bg-[#0a3aa8] text-white rounded-xl text-[11px] font-bold cursor-pointer transition-all"
                    >
                      Lưu
                    </button>
                  </div>
                )}

                {/* Per-item: supplier + price */}
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
                  {(prop.items || []).map((it: any, idx: number) => {
                    const sid = quoteItemSuppliers[it.id] || '';
                    return (
                      <div key={it.id || idx} className="p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex-1 text-[11px] font-semibold text-slate-700">{it.name}</span>
                          <span className="text-[10px] text-slate-400 w-16 text-right">{it.qty} {it.unit}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <SearchableSelect
                            options={suppliers.map((s: any) => ({ id: s.id, label: s.name }))}
                            value={sid}
                            onChange={(selId) => setQuoteItemSuppliers((prev: Record<string, string>) => ({ ...prev, [it.id]: selId }))}
                            placeholder="-- Chọn NCC --"
                            searchPlaceholder="🔍 Tìm nhà cung cấp..."
                            className="flex-1"
                          />
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              value={quotePrices[it.id] ?? it.price ?? 0}
                              onChange={(e) => setQuotePrices((prev: Record<string, number>) => ({ ...prev, [it.id]: Number(e.target.value) }))}
                              className="w-24 bg-white border border-slate-300 rounded-xl p-1.5 text-xs text-right text-slate-800 outline-none focus:border-[#0d47c9]"
                            />
                            <span className="text-[10px] text-slate-400">đ</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Actions */}
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => { setQuoteModal({ open: false, proposalId: '' }); setEditingQuoteId(''); }}
                    className="flex-1 bg-white hover:bg-slate-50 border border-slate-300 text-slate-600 font-bold py-2.5 rounded-xl cursor-pointer transition-all"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={addQuote}
                    style={{ color: '#ffffff' }} className="flex-1 bg-[#0d47c9] hover:bg-[#0a3aa8] text-white font-black py-2.5 rounded-xl cursor-pointer transition-all"
                  >
                    {editingQuoteId ? 'Cập nhật báo giá' : 'Thêm báo giá'}
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    )}

    </>
  );
}

// Helper to convert number to Vietnamese text
function numberToVietnameseWords(num: number): string {
  if (num === 0) return 'Không đồng';
  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];
  const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];

  function readGroup(group: number): string {
    let result = '';
    const hundreds = Math.floor(group / 100);
    const tens = Math.floor((group % 100) / 10);
    const ones = group % 10;
    if (hundreds > 0) result += digits[hundreds] + ' trăm ';
    else if (tens > 0 || ones > 0) result += 'không trăm ';
    if (tens > 1) {
      result += digits[tens] + ' mươi ';
      if (ones === 1) result += 'mốt';
      else if (ones === 5) result += 'lăm';
      else if (ones > 0) result += digits[ones];
    } else if (tens === 1) {
      result += 'mười ';
      if (ones === 5) result += 'lăm';
      else if (ones > 0) result += digits[ones];
    } else if (ones > 0) {
      result += 'lẻ ' + digits[ones];
    }
    return result.trim();
  }

  let str = '';
  let groupIdx = 0;
  let remaining = num;
  while (remaining > 0) {
    const group = remaining % 1000;
    if (group > 0) str = readGroup(group) + ' ' + units[groupIdx] + ' ' + str;
    remaining = Math.floor(remaining / 1000);
    groupIdx++;
  }
  str = str.trim().replace(/\s+/g, ' ');
  if (str.toLowerCase().startsWith('không trăm lẻ')) str = str.substring(13).trim();
  else if (str.toLowerCase().startsWith('không trăm')) str = str.substring(10).trim();
  return str.charAt(0).toUpperCase() + str.slice(1) + ' đồng';
}

// Helper to format Date with time nicely
function formatVietnameseDateTime(dateStr: string | undefined): string {
  if (!dateStr) return 'N/A';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const pad = (n: number) => n.toString().padStart(2, '0');
    const day = pad(d.getDate());
    const month = pad(d.getMonth() + 1);
    const year = d.getFullYear();
    const hours = pad(d.getHours());
    const minutes = pad(d.getMinutes());
    const hasTime = dateStr.includes('T') || dateStr.includes(':');
    return hasTime ? `${hours}:${minutes} - ${day}/${month}/${year}` : `${day}/${month}/${year}`;
  } catch (e) {
    return dateStr;
  }
}
