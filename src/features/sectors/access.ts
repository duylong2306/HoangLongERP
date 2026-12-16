/**
 * QUYỀN XEM lĩnh vực tự tạo, cấp theo nhóm ở màn Phân Quyền Và Vai Trò (giống 3 lĩnh vực cũ).
 * Khác một điểm: phải tick RIÊNG từng lĩnh vực, không kế thừa từ quyền "Phòng Dự Án" — nhờ vậy tạo lĩnh vực
 * mới không tự mở cho nhóm nào. Quản trị luôn thấy và là người duy nhất tạo/sửa lĩnh vực.
 */
import type { CustomSector } from './model';

/** Mã phân hệ lưu trong quyền của nhóm, vd `projects_lv_abc` */
export const sectorPermissionCode = (sectorKey: string): string => `projects_${sectorKey}`;

/** App đổi mã quyền sang dạng tab (gạch ngang) trước khi so */
const tabForm = (sectorKey: string) => sectorPermissionCode(sectorKey).replace(/_/g, '-');

export const canViewSector = (sectorKey: string, allowedTabs: readonly string[], isManager: boolean): boolean =>
  isManager || allowedTabs.includes(tabForm(sectorKey));

/** Có quyền ít nhất một lĩnh vực tự tạo — xét từ quyền, không cần đợi tải xong danh sách lĩnh vực */
export const hasAnySectorPermission = (allowedTabs: readonly string[]): boolean =>
  allowedTabs.some(t => t.startsWith('projects-lv-'));

export const visibleSectors = (sectors: CustomSector[], allowedTabs: readonly string[], isManager: boolean): CustomSector[] =>
  sectors.filter(s => canViewSector(s.key, allowedTabs, isManager));

/* Báo giá cấp RIÊNG với bảng dự án (giống 3 lĩnh vực cũ: quyền hồ sơ tách khỏi quyền dự án).
 * Tick "Xem" = xem, lập và sửa báo giá chưa duyệt. */
export const quotePermissionCode = (sectorKey: string): string => `quotes_${sectorKey}`;

export const canQuoteSector = (sectorKey: string, allowedTabs: readonly string[], isManager: boolean): boolean =>
  isManager || allowedTabs.includes(quotePermissionCode(sectorKey).replace(/_/g, '-'));

export const hasAnyQuotePermission = (allowedTabs: readonly string[]): boolean =>
  allowedTabs.some(t => t.startsWith('quotes-lv-'));

/* BẢNG TÍNH BÁO GIÁ (cột + công thức): quản trị, hoặc nhóm được tick Thêm / Sửa ở dòng "Bảng tính báo giá" */
export const CALC_SHEET_CODE = 'calc_sheets';
export const canEditSheets = (isManager: boolean, has: (action: 'create' | 'edit') => boolean = () => false): boolean =>
  isManager || has('create') || has('edit');

/* BIỂU MẪU HỒ SƠ: ai đăng nhập cũng xem và tải được; chỉ việc QUẢN LÝ mới cấp quyền theo nhóm.
 * Quản trị có đủ quyền; nhóm khác cần tick Thêm / Sửa / Xóa ở dòng "Biểu Mẫu Hồ Sơ" màn Phân Quyền. */
export const FORM_TEMPLATE_CODE = 'form_templates';

export interface TemplateRights { add: boolean; update: boolean; remove: boolean }

export const templateRights = (isManager: boolean, has: (action: 'create' | 'edit' | 'delete') => boolean = () => false): TemplateRights => ({
  add: isManager || has('create'),       // thêm biểu mẫu mới
  update: isManager || has('edit'),      // tải bản mới thay bản đang dùng
  remove: isManager || has('delete'),    // xóa hẳn tệp
});
