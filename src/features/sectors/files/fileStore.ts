/** Đọc/ghi bảng `sector_files` và kho tệp riêng tư `project-files` (migration 20261209). */
import { getSupabase, getCurrentCompanyId } from '../../../lib/supabase';
import { MAX_FILE_BYTES, contentTypeOf, type SectorFile } from './model';

export type NewFile = Pick<SectorFile, 'scope' | 'projectId' | 'sectorKey' | 'title' | 'note' | 'docType' | 'uploadedById' | 'uploadedByName'>;

export interface FileStore {
  /** `scope: 'project'` không kèm projectId = hồ sơ của mọi dự án trong công ty (để đếm ở danh sách dự án) */
  list(filter: { scope: 'project'; projectId?: string } | { scope: 'library' }): Promise<SectorFile[]>;
  upload(file: File, info: NewFile): Promise<void>;
  /** Đường dẫn tạm (1 giờ). Có `downloadName` thì trình duyệt tải về thay vì mở. */
  url(path: string, downloadName?: string): Promise<string>;
  remove(file: SectorFile): Promise<void>;
}

const BUCKET = 'project-files';
const TABLE = 'sector_files';

const client = () => {
  const supabase = getSupabase();
  const companyId = getCurrentCompanyId();
  if (!supabase || !companyId) throw new Error('Chưa kết nối máy chủ. Đăng nhập lại rồi thử.');
  return { supabase, companyId };
};

/** Lỗi "chưa chạy SQL" đổi thành câu dễ hiểu */
const fail = (action: string, message: string): never => {
  if (/doc_type/i.test(message)) {
    throw new Error('Cột "Loại hồ sơ" chưa được bật trên máy chủ (chưa chạy SQL 20261216_sector_files_doc_type).');
  }
  if (/sector_files|bucket not found/i.test(message) && /not find|does not exist|not found|schema cache/i.test(message)) {
    throw new Error('Chức năng hồ sơ chưa được bật trên máy chủ (chưa chạy SQL 20261209_sector_files).');
  }
  throw new Error(`${action} không được: ${message}`);
};

export const defaultFileStore: FileStore = {
  async list(filter) {
    const { supabase, companyId } = client();
    let query = supabase.from(TABLE).select('*').eq('company_id', companyId).eq('scope', filter.scope);
    if (filter.scope === 'project' && filter.projectId) query = query.eq('project_id', filter.projectId);
    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) fail('Tải danh sách', error.message);
    return (data || []).map((r: any) => ({
      id: r.id, scope: r.scope, projectId: r.project_id || undefined, sectorKey: r.sector_key || undefined,
      title: r.title || '', note: r.note || undefined, docType: r.doc_type || undefined, fileName: r.file_name, path: r.path, size: Number(r.size) || 0,
      mime: r.mime || undefined, uploadedById: r.uploaded_by_id || undefined, uploadedByName: r.uploaded_by_name || undefined,
      createdAt: r.created_at,
    }));
  },

  async upload(file, info) {
    if (file.size > MAX_FILE_BYTES) throw new Error('Tệp lớn hơn 20 MB.');
    const { supabase, companyId } = client();
    const id = `sf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
    // Tên trong kho chỉ gồm ký tự an toàn; tên gốc tiếng Việt lưu ở cột file_name
    const path = `${companyId}/${info.scope}/${(info.projectId || 'chung').replace(/[^a-zA-Z0-9_-]/g, '_')}/${id}.${ext}`;
    const stored = await supabase.storage.from(BUCKET).upload(path, file, { contentType: contentTypeOf(file.name) || file.type || 'application/octet-stream', upsert: false });
    if (stored.error) fail('Tải tệp lên', stored.error.message);
    const { error } = await supabase.from(TABLE).insert({
      company_id: companyId, id, scope: info.scope, project_id: info.projectId || null, sector_key: info.sectorKey || null,
      title: info.title, note: info.note || null, file_name: file.name, path, size: file.size, mime: file.type || null,
      uploaded_by_id: info.uploadedById || null, uploaded_by_name: info.uploadedByName || null,
      ...(info.docType ? { doc_type: info.docType } : {}),   // chỉ gửi khi có, để hồ sơ dự án không phụ thuộc cột mới
    });
    if (error) {
      await supabase.storage.from(BUCKET).remove([path]);   // không để tệp mồ côi
      fail('Lưu hồ sơ', error.message);
    }
  },

  async url(path, downloadName) {
    const { supabase } = client();
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600, downloadName ? { download: downloadName } : undefined);
    if (error || !data) fail('Mở tệp', error?.message || 'không có đường dẫn');
    return data!.signedUrl;
  },

  async remove(file) {
    const { supabase, companyId } = client();
    const { error } = await supabase.from(TABLE).delete().eq('company_id', companyId).eq('id', file.id);
    if (error) fail('Xóa', error.message);
    await supabase.storage.from(BUCKET).remove([file.path]);   // dòng đã xóa; còn sót tệp cũng không ai thấy
  },
};
