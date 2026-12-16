/** Đọc/ghi bảng `sector_documents` (migration 20261217): mẫu soạn thảo và hồ sơ soạn từ mẫu. */
import { getSupabase, getCurrentCompanyId } from '../../../lib/supabase';
import type { SectorDocument } from './model';

export interface DocStore {
  list(): Promise<SectorDocument[]>;
  save(doc: SectorDocument): Promise<void>;
  remove(doc: SectorDocument): Promise<void>;
}

const TABLE = 'sector_documents';

const client = () => {
  const supabase = getSupabase();
  const companyId = getCurrentCompanyId();
  if (!supabase || !companyId) throw new Error('Chưa kết nối máy chủ. Đăng nhập lại rồi thử.');
  return { supabase, companyId };
};

const fail = (action: string, message: string): never => {
  if (/sector_documents/i.test(message) && /not find|does not exist|not found|schema cache/i.test(message)) {
    throw new Error('Phần soạn mẫu chưa được bật trên máy chủ (chưa chạy SQL 20261217_sector_documents).');
  }
  throw new Error(`${action} không được: ${message}`);
};

export const defaultDocStore: DocStore = {
  async list() {
    const { supabase, companyId } = client();
    const { data, error } = await supabase.from(TABLE).select('*').eq('company_id', companyId).order('created_at', { ascending: false });
    if (error) fail('Tải mẫu', error.message);
    return (data || []).map((r: any) => ({
      id: r.id, kind: r.kind, docType: r.doc_type, sectorKey: r.sector_key || undefined, projectId: r.project_id || undefined,
      name: r.name || '', html: r.html || '', isDefault: !!r.is_default,
      createdById: r.created_by_id || undefined, createdByName: r.created_by_name || undefined, createdAt: r.created_at, updatedAt: r.updated_at,
    }));
  },
  async save(d) {
    const { supabase, companyId } = client();
    const { error } = await supabase.from(TABLE).upsert({
      company_id: companyId, id: d.id, kind: d.kind, doc_type: d.docType, sector_key: d.sectorKey || null, project_id: d.projectId || null,
      name: d.name, html: d.html, is_default: !!d.isDefault, created_by_id: d.createdById || null, created_by_name: d.createdByName || null,
      created_at: d.createdAt, updated_at: d.updatedAt,
    }, { onConflict: 'company_id,id' });
    if (error) fail('Lưu', error.message);
  },
  async remove(d) {
    const { supabase, companyId } = client();
    const { error } = await supabase.from(TABLE).delete().eq('company_id', companyId).eq('id', d.id);
    if (error) fail('Xóa', error.message);
  },
};

export const newDocId = () => `sd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

/** Lưu mẫu; nếu đặt làm mặc định thì bỏ mặc định ở các mẫu cùng loại, cùng lĩnh vực */
export async function saveDocument(store: DocStore, doc: SectorDocument, all: SectorDocument[]): Promise<void> {
  await store.save(doc);
  if (doc.kind !== 'template' || !doc.isDefault) return;
  const others = all.filter(d => d.id !== doc.id && d.kind === 'template' && d.isDefault && d.docType === doc.docType && (d.sectorKey || '') === (doc.sectorKey || ''));
  for (const d of others) await store.save({ ...d, isDefault: false });
}
