/**
 * DANH SÁCH LĨNH VỰC DÙNG CHUNG — nơi duy nhất trả lời "dự án thuộc lĩnh vực này thì dùng bảng/tab nào".
 * Kế hoạch: docs/ke-hoach-linh-vuc-tuy-tao.md (bước C2).
 *
 * Hai quy tắc:
 *  1. Ba lĩnh vực cũ, dự án 'general' và dự án không có loại: giữ ĐÚNG hành vi trước đây.
 *  2. Mã lạ (lĩnh vực công ty tự tạo, ví dụ `lv_...`) KHÔNG BAO GIỜ được ngầm coi là Nội thất / Xây dựng /
 *     Cơ khí — nếu không sau khi chuyển đổi sẽ mở nhầm bảng, in nhầm mẫu mà không báo lỗi.
 */

export type BuiltinSectorKey = 'construction' | 'furniture' | 'mechanical';

export interface SectorDef {
  key: BuiltinSectorKey;
  name: string;
  /** Tab bảng Kanban dự án */
  projectTab: string;
  /** Tab hồ sơ báo giá. Lưu ý: Nội thất dùng tab 'quotes' (tên có từ trước) */
  quoteTab: string;
}

export const BUILTIN_SECTORS: Record<BuiltinSectorKey, SectorDef> = {
  construction: { key: 'construction', name: 'Xây dựng', projectTab: 'projects-construction', quoteTab: 'quotes-construction' },
  furniture: { key: 'furniture', name: 'Nội thất', projectTab: 'projects-furniture', quoteTab: 'quotes' },
  mechanical: { key: 'mechanical', name: 'Cơ khí', projectTab: 'projects-mechanical', quoteTab: 'quotes-mechanical' },
};

export const BUILTIN_SECTOR_KEYS = Object.keys(BUILTIN_SECTORS) as BuiltinSectorKey[];

/** Tab dành cho lĩnh vực tự tạo — màn hình sẽ làm ở bước "Phòng Dự Án Demo"; hiện chưa có dự án nào loại này. */
export const CUSTOM_PROJECT_TAB = 'projects-demo';
export const CUSTOM_QUOTE_TAB = 'quotes-demo';
export const FORM_TEMPLATE_TAB = 'form-templates';   // Thư Viện → Biểu Mẫu Hồ Sơ

export const isBuiltinSector = (type?: string | null): type is BuiltinSectorKey =>
  !!type && Object.prototype.hasOwnProperty.call(BUILTIN_SECTORS, type);

/** Có loại, khác 'general', và không phải 3 lĩnh vực cũ → lĩnh vực tự tạo. */
export const isCustomSector = (type?: string | null): boolean =>
  !!type && type !== 'general' && !isBuiltinSector(type);

/**
 * Lĩnh vực cũ tương ứng với loại dự án. Dự án 'general' / trống nhận `whenUnset` (mỗi màn cũ có mặc định riêng).
 * Lĩnh vực tự tạo → null, nơi gọi phải tự xử lý.
 */
export const builtinSectorKey = (type: string | null | undefined, whenUnset: BuiltinSectorKey): BuiltinSectorKey | null =>
  isCustomSector(type) ? null : isBuiltinSector(type) ? type : whenUnset;

/** Tab bảng Kanban của dự án ('general' / trống nằm chung bảng Xây dựng). */
export const projectTabOfType = (type?: string | null): string => {
  const key = builtinSectorKey(type, 'construction');
  return key ? BUILTIN_SECTORS[key].projectTab : CUSTOM_PROJECT_TAB;
};

/** Tab hồ sơ báo giá của dự án ('general' / trống mở hồ sơ Nội thất). */
export const quoteTabOfType = (type?: string | null): string => {
  const key = builtinSectorKey(type, 'furniture');
  return key ? BUILTIN_SECTORS[key].quoteTab : CUSTOM_QUOTE_TAB;
};

/** Mã lĩnh vực dùng để lọc hồ sơ báo giá của dự án; lĩnh vực tự tạo giữ nguyên mã của nó. */
export const quoteSectorOfType = (type?: string | null): string =>
  builtinSectorKey(type, 'furniture') ?? (type as string);
