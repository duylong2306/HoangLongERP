/**
 * BIỂU MẪU HỒ SƠ, 2 ngăn: "Mẫu soạn thảo" (soạn trên LoLo, chèn biến, nhiều mẫu mỗi loại, có mẫu mặc định)
 * và "Tệp tải lên" (bản vẽ, tài liệu không soạn được trên LoLo).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, FileSignature, FileText, Plus, Scale, Trash2 } from 'lucide-react';
import MiniLoader from '../../../components/MiniLoader';
import type { Customer, Project } from '../../../types';
import type { TemplateRights } from '../access';
import { buildQuoteHtml } from '../quoteTemplate';
import TemplateLibrary from '../files/TemplateLibrary';
import type { FileStore } from '../files/fileStore';
import type { CustomSector } from '../model';
import { BTN, BTN_PRIMARY, CARD } from '../SectorWizard';
import { defaultDocStore, newDocId, saveDocument, type DocStore } from './docStore';
import { DOC_TYPE_LABEL, fillForProject, sectorSettingTemplate, starterHtml, type DocType, type SectorDocument } from './model';
import TemplateEditor from './TemplateEditor';

const ICON = { quote: FileText, contract: FileSignature, legal: Scale };
const TYPES: DocType[] = ['quote', 'contract', 'legal'];

interface Props {
  sectors: CustomSector[];
  onlySector?: string;
  fileStore: FileStore;
  docStore?: DocStore;
  currentUser?: { id: string; name: string };
  rights: TemplateRights;
  initialQuery?: string;               // có từ khóa (bấm "Lấy mẫu") thì mở thẳng ngăn Tệp tải lên
  projects?: Project[];                // để xem thử mẫu theo dữ liệu dự án
  customers?: Customer[];
}

export default function FormsHub({ sectors, onlySector, fileStore, docStore = defaultDocStore, currentUser, rights, initialQuery, projects = [], customers = [] }: Props) {
  const [tab, setTab] = useState<'write' | 'files'>(initialQuery ? 'files' : 'write');
  const [docs, setDocs] = useState<SectorDocument[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<SectorDocument | null>(null);
  const [previewProject, setPreviewProject] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);   // khối lĩnh vực đang thu gọn

  const reload = useCallback(async () => {
    setError('');
    try { setDocs((await docStore.list()).filter(d => d.kind === 'template')); }
    catch (e: any) { setDocs([]); setError(e?.message || 'Không tải được mẫu.'); }
  }, [docStore]);
  useEffect(() => { reload(); }, [reload]);

  const inScope = sectors.filter(s => !onlySector || s.key === onlySector);
  const shown = (docs || []).filter(d => !onlySector || !d.sectorKey || d.sectorKey === onlySector);
  const create = (docType: DocType, from?: Partial<SectorDocument>) => {
    const now = new Date().toISOString();
    setEditing({
      id: newDocId(), kind: 'template', docType, sectorKey: onlySector, name: '', html: starterHtml(docType),
      createdById: currentUser?.id, createdByName: currentUser?.name, createdAt: now, updatedAt: now, ...from,
    });
  };
  const act = async (action: () => Promise<void>) => {
    try { setError(''); await action(); await reload(); } catch (e: any) { setError(e?.message || 'Không lưu được.'); }
  };

  if (editing) {
    const project = projects.find(p => p.id === previewProject) || projects.find(p => !editing.sectorKey || p.type === editing.sectorKey) || projects[0];
    const sector = sectors.find(s => s.key === (project?.type || editing.sectorKey));
    // Xem thử: hồ sơ pháp lý / hợp đồng điền theo dự án; báo giá dùng bộ dựng bản in
    const preview = (html: string) => {
      const customer = customers.find(c => c.id === project?.customerId);
      if (editing.docType === 'quote') {
        return buildQuoteHtml({ code: 'BG-XEM-THU', date: new Date().toISOString().slice(0, 10), items: [], totalAmount: 0, config: {}, projectName: project?.name, customerName: customer?.name, customerPhone: customer?.phone, customerAddress: customer?.address } as any, null, sector?.name || '', html);
      }
      return fillForProject(html, { project, customer, sectorName: sector?.name || '', business: null, quotes: [] });
    };
    return (
      <TemplateEditor doc={editing} sectors={onlySector ? undefined : sectors} preview={preview}
        previewNote={projects.length > 0 && (
          <label className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-600">Xem theo dự án
            <select className="rounded-xl border border-slate-300 px-2 py-1.5 text-sm" value={project?.id || ''} onChange={e => setPreviewProject(e.target.value)}>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        onSave={async d => { await saveDocument(docStore, d, docs || []); await reload(); }}
        onClose={() => setEditing(null)} />
    );
  }

  const tabButton = (key: 'write' | 'files', label: string) => (
    <button type="button" role="tab" aria-selected={tab === key} className={tab === key ? BTN_PRIMARY : BTN} onClick={() => setTab(key)}>{label}</button>
  );
  /* Mẫu đã soạn ở "Sửa lĩnh vực" trước đây: hiện để không mất, bấm Sửa sẽ chép vào thư viện */
  const oldSettings = inScope.flatMap(s => (['quote', 'contract'] as DocType[]).flatMap(t =>
    sectorSettingTemplate(s, t) && !(docs || []).some(d => d.docType === t && d.sectorKey === s.key) ? [{ sector: s, docType: t, html: sectorSettingTemplate(s, t) }] : []));

  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-2">{tabButton('write', `Mẫu soạn thảo${docs ? ` (${shown.length})` : ''}`)}{tabButton('files', 'Tệp tải lên')}</div>
      {tab === 'files' ? (
        <TemplateLibrary onlySector={onlySector} sectors={sectors} store={fileStore} currentUser={currentUser} rights={rights} initialQuery={initialQuery} />
      ) : !docs ? (
        <div className={CARD}><MiniLoader label="Đang tải" /></div>
      ) : (
        <>
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{error}</p>}
          {/* Mỗi lĩnh vực một khối (3 cột theo loại mẫu); khối cuối là mẫu dùng chung cho mọi lĩnh vực */}
          {[...inScope.map(s => ({ key: s.key, name: s.name })), { key: '', name: 'Dùng chung mọi lĩnh vực' }].map(group => {
            const mine = shown.filter(d => (inScope.some(s => s.key === d.sectorKey) ? d.sectorKey : '') === group.key);
            const oldMine = oldSettings.filter(o => o.sector.key === group.key);
            const closed = collapsed.includes(group.key);
            return (
              <section key={group.key || 'chung'} aria-label={group.name} className={`${CARD} space-y-3`}>
                <button type="button" className="flex w-full items-center gap-2 text-left cursor-pointer" aria-expanded={!closed}
                  onClick={() => setCollapsed(list => (closed ? list.filter(k => k !== group.key) : [...list, group.key]))}>
                  {closed ? <ChevronRight aria-hidden="true" className="w-4 h-4 text-slate-400" /> : <ChevronDown aria-hidden="true" className="w-4 h-4 text-slate-400" />}
                  <span className="text-base font-black">{group.name}</span>
                  <span className="rounded-full border border-[#bcd0ff] bg-[#e8efff] px-2 py-0.5 text-[11px] font-bold text-[#0d47c9]">{mine.length + oldMine.length} mẫu</span>
                </button>
                {!closed && (
                  <div className="grid items-start gap-3 lg:grid-cols-3">
                    {TYPES.map(type => {
                      const Icon = ICON[type];
                      const list = mine.filter(d => d.docType === type).sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault) || a.name.localeCompare(b.name, 'vi'));
                      const old = oldMine.filter(o => o.docType === type);
                      return (
                        <div key={type} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-1.5 text-sm font-black"><Icon aria-hidden="true" className="w-4 h-4 text-[#0d47c9]" />{DOC_TYPE_LABEL[type]} ({list.length + old.length})</h3>
                            {rights.add && (
                              <button type="button" className={BTN} aria-label={`Soạn mẫu ${DOC_TYPE_LABEL[type].toLowerCase()} cho ${group.name}`}
                                onClick={() => create(type, { sectorKey: group.key || undefined })}><Plus className="w-3.5 h-3.5" /> Soạn mẫu</button>
                            )}
                          </div>
                          {list.length + old.length === 0 && <p className="px-1 text-xs text-slate-500">{type === 'legal' ? 'Chưa có mẫu nào.' : 'Chưa có mẫu riêng.'}</p>}
                          {list.map(d => (
                            <div key={d.id} className="space-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                              <div>
                                <p className="text-sm font-bold">{d.name}{d.isDefault && <span className="ml-2 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700">Mặc định</span>}</p>
                                {d.createdByName && <p className="text-xs text-slate-500">{d.createdByName}</p>}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {rights.update && <button type="button" className={BTN} onClick={() => setEditing(d)}>Sửa</button>}
                                {rights.add && <button type="button" className={BTN} onClick={() => create(type, { html: d.html, name: `${d.name} (bản sao)`, sectorKey: d.sectorKey })}><Copy className="w-3.5 h-3.5" /> Nhân bản</button>}
                                {rights.update && !d.isDefault && <button type="button" className={BTN} onClick={() => act(() => saveDocument(docStore, { ...d, isDefault: true }, docs))}>Đặt mặc định</button>}
                                {rights.remove && <button type="button" className={BTN} aria-label={`Xóa mẫu ${d.name}`} onClick={() => { if (window.confirm(`Xóa mẫu "${d.name}"?`)) act(() => docStore.remove(d)); }}><Trash2 className="w-3.5 h-3.5" /></button>}
                              </div>
                            </div>
                          ))}
                          {old.map(o => (
                            <div key={type} className="space-y-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                              <div><p className="text-sm font-bold">Mẫu đã soạn trong cài đặt lĩnh vực</p><p className="text-xs text-slate-500">Đang được dùng khi chưa đặt mẫu mặc định</p></div>
                              {rights.add && <button type="button" className={BTN} onClick={() => create(type, { html: o.html, name: `Mẫu ${DOC_TYPE_LABEL[type].toLowerCase()} ${o.sector.name}`, sectorKey: o.sector.key, isDefault: true })}>Sửa</button>}
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
