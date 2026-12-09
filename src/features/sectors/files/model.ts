/** Kiểu dữ liệu và hàm thuần cho hồ sơ pháp lý / thư viện biểu mẫu. */
export interface SectorFile {
  id: string;
  scope: 'project' | 'library';
  projectId?: string;
  sectorKey?: string;   // mẫu thư viện của riêng một lĩnh vực
  title: string;        // tên hồ sơ cần lưu / tên biểu mẫu; '' = hồ sơ khác
  note?: string;
  fileName: string;
  path: string;
  size: number;
  mime?: string;
  uploadedById?: string;
  uploadedByName?: string;
  createdAt: string;
}

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Bỏ dấu để tìm "hop dong" ra "Hợp đồng" */
export const searchKey = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();

export const matches = (file: SectorFile, query: string) =>
  searchKey(`${file.title} ${file.fileName} ${file.note || ''}`).includes(searchKey(query.trim()));

/** Xem nhanh được ngay trên trình duyệt: ảnh và PDF. Loại khác phải tải về. */
export const previewKind = (fileName: string): 'image' | 'pdf' | null => {
  if (/\.(png|jpe?g|gif|webp)$/i.test(fileName)) return 'image';
  return /\.pdf$/i.test(fileName) ? 'pdf' : null;
};

export interface FileVersions { key: string; current: SectorFile; older: SectorFile[] }

/** Gom các bản cùng tên: bản mới nhất là bản đang dùng, còn lại là bản cũ (không xóa khi thay) */
export function groupVersions(files: SectorFile[], keyOf: (f: SectorFile) => string): FileVersions[] {
  const groups = new Map<string, SectorFile[]>();
  [...files].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).forEach(f => {
    const key = keyOf(f);
    groups.set(key, [...(groups.get(key) || []), f]);
  });
  return [...groups].map(([key, [current, ...older]]) => ({ key, current, older }));
}
