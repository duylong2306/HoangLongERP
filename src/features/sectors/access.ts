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
