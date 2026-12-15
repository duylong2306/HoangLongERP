/** Kiểu dữ liệu và hàm thuần cho hồ sơ pháp lý / thư viện biểu mẫu. */
export interface SectorFile {
  id: string;
  scope: 'project' | 'library';
  projectId?: string;
  sectorKey?: string;   // mẫu thư viện của riêng một lĩnh vực
  title: string;        // tên hồ sơ cần lưu / tên biểu mẫu; '' = hồ sơ khác
  note?: string;
  docType?: string;     // loại hồ sơ (Hợp đồng, Biên bản...), chỉ dùng ở thư viện biểu mẫu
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

/* ───── Biểu mẫu hồ sơ: chỉ nhận loại tệp xem trước được ngay trong ứng dụng ───── */

export const DEFAULT_DOC_TYPES = ['Hợp đồng', 'Biên bản', 'Pháp lý', 'Bản vẽ', 'Khác'];

/** Đuôi tệp được nhận → kiểu nội dung gửi lên kho (thiếu kiểu này thì PDF bị tải về thay vì hiển thị) */
const LIBRARY_TYPES: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
export const LIBRARY_ACCEPT = Object.keys(LIBRARY_TYPES).map(e => `.${e}`).join(',');

export const fileExt = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '').toLowerCase();
export const contentTypeOf = (name: string) => LIBRARY_TYPES[fileExt(name)];

export type PreviewKind = 'pdf' | 'image' | 'docx' | 'xlsx';

export const libraryPreviewKind = (fileName: string): PreviewKind | null => {
  const ext = fileExt(fileName);
  if (ext === 'docx' || ext === 'xlsx') return ext;
  return previewKind(fileName);
};

/** Vài byte đầu phải đúng với đuôi tệp: chặn tệp đổi tên (vd .doc đổi thành .docx) vì sẽ không xem trước được */
const SIGNATURES: Record<string, (b: number[]) => boolean> = {
  pdf: b => String.fromCharCode(...b.slice(0, 4)) === '%PDF',
  png: b => b[0] === 0x89 && String.fromCharCode(...b.slice(1, 4)) === 'PNG',
  jpg: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  webp: b => String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP',
  // docx và xlsx đều là tệp nén ZIP
  docx: b => b[0] === 0x50 && b[1] === 0x4b,
  xlsx: b => b[0] === 0x50 && b[1] === 0x4b,
};
SIGNATURES.jpeg = SIGNATURES.jpg;

const headBytes = (file: File) => new Promise<number[]>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(Array.from(new Uint8Array(reader.result as ArrayBuffer)));
  reader.onerror = () => reject(reader.error);
  reader.readAsArrayBuffer(file.slice(0, 12));
});

/** Trả về câu báo lỗi, hoặc null nếu tệp dùng được */
export async function checkLibraryFile(file: File): Promise<string | null> {
  const ext = fileExt(file.name);
  if (ext === 'doc' || ext === 'xls') return `"${file.name}": định dạng cũ, không xem trước được. Mở bằng Word/Excel rồi lưu lại thành .${ext}x.`;
  if (!LIBRARY_TYPES[ext]) return `"${file.name}": chỉ nhận PDF, ảnh (JPG, PNG, WEBP), Word (.docx) và Excel (.xlsx).`;
  if (file.size === 0) return `"${file.name}" là tệp rỗng.`;
  if (file.size > MAX_FILE_BYTES) return `"${file.name}" lớn hơn 20 MB.`;
  if (!SIGNATURES[ext](await headBytes(file))) return `"${file.name}": nội dung không đúng định dạng .${ext} (tệp hỏng hoặc bị đổi đuôi).`;
  return null;
}
