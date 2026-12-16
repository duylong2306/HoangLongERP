/**
 * DANH SÁCH HỒ SƠ THEO DỰ ÁN (lĩnh vực tự tạo): mỗi dự án một dòng kèm số hồ sơ; mở rộng ra thấy 3 nhóm
 * Báo giá · Hợp đồng (kèm phụ lục) · Hồ sơ pháp lý, mỗi dòng có nút thao tác. Có bộ lọc và phân trang theo dự án.
 * Cách đếm: mỗi báo giá = 1; mỗi báo giá ĐÃ DUYỆT sinh 1 hợp đồng, phụ lục đếm trong nhóm hợp đồng; mỗi tệp pháp lý = 1.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, FileSignature, FileText, Plus, Scale, type LucideIcon } from 'lucide-react';
import MiniLoader from '../../components/MiniLoader';
import TablePagination, { type usePagination } from '../../components/TablePagination';
import { contractFinalValue } from '../../lib/projectContract';
import type { ArchivedQuote, Customer, Project } from '../../types';
import { appendicesOf, currentContractValue, mainQuotes } from './appendix';
import { formatNumber } from './engines/money';
import type { FileStore } from './files/fileStore';
import { searchKey, type SectorFile } from './files/model';
import { FileRow, PickFile } from './files/shared';
import type { CustomSector } from './model';
import type { QuoteStore } from './quoteStore';
import { BUILTIN_SECTORS } from './registry';
import { BTN, BTN_PRIMARY, CARD } from './SectorWizard';
import { templatesFor, type SectorDocument } from './templates/model';

export type DossierStatus = 'all' | 'quote_wait' | 'contract_wait' | 'signed' | 'empty';
export interface DossierFilters { query: string; status: DossierStatus; type: 'all' | 'quote' | 'contract' | 'legal'; sector: string; sort: 'name' | 'recent' }
export const DEFAULT_FILTERS: DossierFilters = { query: '', status: 'all', type: 'all', sector: '', sort: 'name' };

const STATUS: [DossierStatus, string][] = [['all', 'Tất cả'], ['quote_wait', 'Chờ duyệt báo giá'], ['contract_wait', 'Chờ duyệt hợp đồng'], ['signed', 'Đã duyệt hợp đồng'], ['empty', 'Chưa có hồ sơ']];
const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9]';
// Icon phân biệt 3 loại hồ sơ, dùng chung cho nhãn đếm và tiêu đề nhóm
const TYPE_ICON: Record<string, LucideIcon> = { 'Báo giá': FileText, 'Hợp đồng': FileSignature, 'Hồ sơ pháp lý': Scale };
const TypeIcon = ({ type, className = 'w-3.5 h-3.5' }: { type: string; className?: string }) => {
  const Icon = TYPE_ICON[type];
  return <Icon aria-hidden="true" className={`${className} shrink-0`} />;
};
const money = (n: number) => `${formatNumber(n)} đ`;
const Badge = ({ tone, icon, children }: { tone: 'blue' | 'green' | 'amber'; icon?: string; children: React.ReactNode }) => (
  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold ${tone === 'blue' ? 'border-[#bcd0ff] bg-[#e8efff] text-[#0d47c9]' : tone === 'green' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>{icon && <TypeIcon type={icon} className="w-3 h-3" />}{children}</span>
);

interface Dossier {
  project: Project;
  sector: CustomSector;
  customer: string;
  quotes: ArchivedQuote[];     // báo giá chính, mới nhất trước
  all: ArchivedQuote[];        // cả phụ lục
  legacy: ArchivedQuote[];     // hồ sơ lập ở lĩnh vực cứng gốc (chỉ xem)
  files: SectorFile[];
  written: SectorDocument[];   // hồ sơ pháp lý soạn từ mẫu
}

const contractsOf = (d: Dossier) => d.quotes.filter(q => q.isApproved || q.contractApproved);
const countOf = (d: Dossier) => d.quotes.length + contractsOf(d).length + (d.all.length - d.quotes.length) + d.files.length + d.written.length + d.legacy.length;
const hasStatus = (d: Dossier, s: DossierStatus) => {
  if (s === 'all') return true;
  if (s === 'empty') return countOf(d) === 0;
  if (s === 'quote_wait') return d.quotes.some(q => !q.isApproved && !q.contractApproved);
  if (s === 'signed') return d.quotes.some(q => q.contractApproved);
  // Chờ duyệt hợp đồng: hợp đồng gốc chưa duyệt, hoặc phụ lục đang chờ của hợp đồng đã duyệt
  return contractsOf(d).some(q => !q.contractApproved || appendicesOf(d.all, q.id).some(a => !a.contractApproved));
};

interface Props {
  projects: Project[];
  sectors: CustomSector[];
  customers: Customer[];
  store: QuoteStore;
  fileStore: FileStore;
  currentUser?: { id: string; name: string };
  canManageFiles: boolean;
  canOpenLegacy: (key: keyof typeof BUILTIN_SECTORS) => boolean;
  filters: DossierFilters;
  onFilters: (f: DossierFilters) => void;
  projectFilter: string;                 // chỉ xem 1 dự án ('' = tất cả)
  onProjectFilter: (id: string) => void;
  expanded: Record<string, boolean>;
  onToggle: (id: string, open: boolean) => void;
  pager: ReturnType<typeof usePagination>;
  version: number;                       // đổi số → tải lại (sau khi lưu phụ lục)
  onNewQuote: (p: Project, s: CustomSector) => void;
  onOpenQuote: (q: ArchivedQuote) => void;
  onPrint: (q: ArchivedQuote) => void;
  onOpenContract: (q: ArchivedQuote) => void;
  onAddAppendix: (parent: ArchivedQuote) => void;
  onEditAppendix: (parent: ArchivedQuote, appendix: ArchivedQuote) => void;
  appendixPanel: (parent: ArchivedQuote) => React.ReactNode;   // form phụ lục đang mở (nếu có)
  onManageFiles: (projectId: string) => void;
  docs: SectorDocument[];                 // mẫu + hồ sơ soạn từ mẫu
  docsError: string;
  onNewDoc: (p: Project, template: SectorDocument) => void;
  onOpenDoc: (doc: SectorDocument) => void;
  onRemoveDoc: (doc: SectorDocument) => void;
}

export default function ProjectDossierList(props: Props) {
  const { projects, sectors, customers, store, fileStore, currentUser, filters, onFilters, projectFilter, expanded, pager, version } = props;
  const [data, setData] = useState<{ quotes: ArchivedQuote[]; files: SectorFile[] } | null>(null);
  const [error, setError] = useState('');
  const [fileError, setFileError] = useState('');
  const [busy, setBusy] = useState(false);
  // Mảng `sectors` được tạo mới mỗi lần App vẽ lại → theo dõi bằng chuỗi mã để không tải lại liên tục
  const keys = sectors.flatMap(s => [s.key as string, ...(s.legacyKey ? [s.legacyKey] : [])]).join('|');

  const loadFiles = useCallback(async () => {
    try { setFileError(''); return await fileStore.list({ scope: 'project' }); }
    catch (e: any) { setFileError(e?.message || 'Không tải được hồ sơ pháp lý.'); return [] as SectorFile[]; }
  }, [fileStore]);

  const load = useCallback(async () => {
    setError('');
    try {
      const unique = [...new Set(keys.split('|').filter(Boolean))];
      const [lists, files] = await Promise.all([Promise.all(unique.map(k => store.list(k))), loadFiles()]);
      setData({ quotes: [...new Map(lists.flat().map(q => [q.id, q])).values()], files });   // mỗi hồ sơ chỉ tính một lần
    } catch (e: any) {
      setError(e?.message || 'Không tải được báo giá.');
    }
  }, [keys, store, loadFiles]);
  useEffect(() => { load(); }, [load, version]);

  if (error) {
    return (
      <div className={CARD}>
        <p role="alert" className="text-sm font-bold text-red-700">{error}</p>
        <button type="button" className={`${BTN} mt-3`} onClick={load}>Tải lại</button>
      </div>
    );
  }
  if (!data) return <div className={CARD}><MiniLoader label="Đang tải" /></div>;

  const newest = (a: ArchivedQuote, b: ArchivedQuote) => String(b.createdAt).localeCompare(String(a.createdAt));
  const dossiers: Dossier[] = projects.flatMap(project => {
    const sector = sectors.find(s => s.key === project.type);
    if (!sector) return [];
    const mine = data.quotes.filter(q => q.projectId === project.id);
    const all = mine.filter(q => q.sector === sector.key).sort(newest);
    return [{
      project, sector, all, quotes: mainQuotes(all),
      legacy: sector.legacyKey ? mine.filter(q => q.sector === sector.legacyKey).sort(newest) : [],
      customer: customers.find(c => c.id === project.customerId)?.name || all[0]?.customerName || '',
      files: data.files.filter(f => f.projectId === project.id),
      written: props.docs.filter(x => x.kind === 'project' && x.projectId === project.id),
    }];
  });

  const words = searchKey(filters.query.trim());
  const narrowed = dossiers.filter(d =>
    (!projectFilter || d.project.id === projectFilter) &&
    (!filters.sector || d.sector.key === filters.sector) &&
    (filters.type === 'all' || (filters.type === 'quote' ? d.quotes.length : filters.type === 'contract' ? contractsOf(d).length : d.files.length + d.written.length) > 0) &&
    (!words || searchKey([d.project.name, d.customer, ...d.all.map(q => q.code), ...d.files.map(f => f.fileName), ...d.written.map(x => x.name)].join(' ')).includes(words)));
  const lastActivity = (d: Dossier) => [...d.all.map(q => q.updatedAt || q.createdAt), ...d.files.map(f => f.createdAt), ...d.written.map(x => x.updatedAt)].map(String).sort().pop() || '';
  const shown = narrowed.filter(d => hasStatus(d, filters.status))
    .sort((a, b) => (filters.sort === 'recent' ? lastActivity(b).localeCompare(lastActivity(a)) : 0) || a.project.name.localeCompare(b.project.name, 'vi'));

  const set = (changes: Partial<DossierFilters>) => { pager.reset(); onFilters({ ...filters, ...changes }); };
  const filtered = !!projectFilter || JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);
  const upload = async (projectId: string, file: File) => {
    setBusy(true);
    try {
      await fileStore.upload(file, { scope: 'project', projectId, title: '', uploadedById: currentUser?.id, uploadedByName: currentUser?.name });
      const files = await loadFiles();
      setData(d => d && { ...d, files });
    } catch (e: any) { setFileError(e?.message || 'Không tải tệp lên được.'); } finally { setBusy(false); }
  };
  const remove = async (file: SectorFile) => {
    if (!window.confirm(`Xóa tệp "${file.fileName}"?`)) return;
    try { await fileStore.remove(file); setData(d => d && { ...d, files: d.files.filter(f => f.id !== file.id) }); }
    catch (e: any) { setFileError(e?.message || 'Không xóa được tệp.'); }
  };

  const group = (title: string, count: number, action?: React.ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
      <h4 className="flex items-center gap-1.5 text-xs font-black text-[#0d47c9]"><TypeIcon type={title} />{title} ({count})</h4>{action}
    </div>
  );
  const ROW = 'flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2';
  const empty = (text: string) => <p className="text-xs text-slate-500">{text}</p>;

  return (
    <div className="space-y-3">
      <div className={`${CARD} space-y-2`}>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <input className={INPUT} aria-label="Tìm hồ sơ dự án" placeholder="Tìm dự án, khách, mã hồ sơ..." value={filters.query} onChange={e => set({ query: e.target.value })} />
          <select className={INPUT} aria-label="Lọc theo loại hồ sơ" value={filters.type} onChange={e => set({ type: e.target.value as DossierFilters['type'] })}>
            <option value="all">Mọi loại hồ sơ</option><option value="quote">Có báo giá</option><option value="contract">Có hợp đồng</option><option value="legal">Có hồ sơ pháp lý</option>
          </select>
          {sectors.length > 1 && (
            <select className={INPUT} aria-label="Lọc theo lĩnh vực" value={filters.sector} onChange={e => set({ sector: e.target.value })}>
              <option value="">Mọi lĩnh vực</option>{sectors.map(s => <option key={s.key} value={s.key}>{s.name}</option>)}
            </select>
          )}
          <select className={INPUT} aria-label="Sắp xếp" value={filters.sort} onChange={e => set({ sort: e.target.value as DossierFilters['sort'] })}>
            <option value="name">Theo tên dự án</option><option value="recent">Mới cập nhật trước</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {STATUS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filters.status === key} className={filters.status === key ? BTN_PRIMARY : BTN} onClick={() => set({ status: key })}>
              {label} ({narrowed.filter(d => hasStatus(d, key)).length})
            </button>
          ))}
          {filtered && <button type="button" className={BTN} onClick={() => { set(DEFAULT_FILTERS); props.onProjectFilter(''); }}>Đặt lại</button>}
          {busy && <MiniLoader label="Đang tải lên" />}
        </div>
      </div>
      {fileError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{fileError}</p>}

      <div className={`${CARD} space-y-2`}>
        {shown.length === 0 && <p className="text-sm text-slate-500">Không có dự án nào khớp bộ lọc.</p>}
        {pager.slice(shown).map(d => {
          const id = d.project.id;
          const open = expanded[id] ?? id === projectFilter;
          const contracts = contractsOf(d);
          const appendixCount = d.all.length - d.quotes.length;
          return (
            <section key={id} aria-label={d.project.name} className="rounded-xl border border-slate-200">
              <button type="button" aria-expanded={open} onClick={() => props.onToggle(id, !open)}
                className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-left cursor-pointer hover:bg-[#e8efff]/50 rounded-xl">
                <span className="flex items-center gap-2 min-w-0">
                  {open ? <ChevronDown className="w-4 h-4 shrink-0 text-[#0d47c9]" /> : <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" />}
                  <span className="text-sm font-black">{d.project.name}</span>
                  <span className="text-xs text-slate-500">{d.customer}{sectors.length > 1 ? ` · ${d.sector.name}` : ''}</span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {countOf(d) === 0 && <span className="text-xs text-slate-500">Chưa có hồ sơ</span>}
                  {d.quotes.length + d.legacy.length > 0 && <Badge tone="blue" icon="Báo giá">Báo giá {d.quotes.length + d.legacy.length}</Badge>}
                  {contracts.length + appendixCount > 0 && <Badge tone={d.quotes.some(q => q.contractApproved) ? 'green' : 'amber'} icon="Hợp đồng">Hợp đồng {contracts.length + appendixCount}</Badge>}
                  {d.files.length + d.written.length > 0 && <Badge tone="blue" icon="Hồ sơ pháp lý">Pháp lý {d.files.length + d.written.length}</Badge>}
                </span>
              </button>

              {open && (
                <div className="space-y-2 border-t border-slate-200 bg-slate-50 px-3 pb-3">
                  {group('Báo giá', d.quotes.length + d.legacy.length, d.sector.methods.length
                    ? <button type="button" className={BTN_PRIMARY} onClick={() => props.onNewQuote(d.project, d.sector)}><Plus className="w-3.5 h-3.5" /> Lập báo giá</button>
                    : <span className="text-xs font-bold text-amber-700">Lĩnh vực này chưa chọn cách tính nào; vào "Sửa lĩnh vực" để chọn.</span>)}
                  {d.quotes.length + d.legacy.length === 0 && empty('Dự án chưa có báo giá.')}
                  {d.quotes.map(q => (
                    <div key={q.id} className={ROW}>
                      <div><p className="text-sm font-bold">{q.code}</p><p className="text-xs text-slate-500">{q.date}{q.creatorName ? ` · ${q.creatorName}` : ''}</p></div>
                      <div className="flex flex-wrap items-center gap-2">
                        {q.config?.vatIncluded && <span className="text-xs text-slate-500">Đã gồm VAT</span>}
                        <span className="text-sm font-black">{money(q.totalAmount || 0)}</span>
                        <Badge tone={q.contractApproved || q.isApproved ? 'green' : 'amber'}>{q.contractApproved || q.isApproved ? 'Đã duyệt báo giá' : 'Chờ duyệt'}</Badge>
                        <button type="button" className={BTN} onClick={() => props.onOpenQuote(q)}>Mở</button>
                        <button type="button" className={BTN} onClick={() => props.onPrint(q)}>Bản in</button>
                      </div>
                    </div>
                  ))}
                  {d.sector.legacyKey && d.legacy.length > 0 && (
                    <div role="region" aria-label="Hồ sơ lập ở lĩnh vực cũ" className="space-y-2">
                      <p className="text-xs text-slate-500">Lập ở lĩnh vực cũ ({BUILTIN_SECTORS[d.sector.legacyKey].name}): giữ nguyên số liệu, xem và in ở màn hồ sơ cũ.</p>
                      {d.legacy.map(q => (
                        <div key={q.id} className={ROW}>
                          <div><p className="text-sm font-bold">{q.code}</p><p className="text-xs text-slate-500">{q.date}{q.creatorName ? ` · ${q.creatorName}` : ''}</p></div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-black">{money(contractFinalValue(q))}</span>
                            <span className="text-xs text-slate-500">{q.contractApproved ? 'Đã duyệt hợp đồng' : q.isApproved ? 'Đã duyệt báo giá' : 'Chờ duyệt'}</span>
                            <button type="button" className={BTN} disabled={!props.canOpenLegacy(d.sector.legacyKey!)} title={props.canOpenLegacy(d.sector.legacyKey!) ? undefined : 'Bạn chưa được cấp quyền xem hồ sơ lĩnh vực cũ'}
                              onClick={() => window.dispatchEvent(new CustomEvent('hl-switch-tab', { detail: { tab: BUILTIN_SECTORS[d.sector.legacyKey!].quoteTab, quotesSubTab: 'archive', projectId: id, docType: q.contractApproved ? 'contract' : 'quote' } }))}>
                              Mở ở màn cũ</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {group('Hợp đồng', contracts.length + appendixCount)}
                  {contracts.length === 0 && appendixCount === 0 && empty('Duyệt báo giá để hệ thống tạo hợp đồng.')}
                  {d.quotes.filter(q => contracts.includes(q) || appendicesOf(d.all, q.id).length > 0).map(q => (
                    <div key={q.id} className="space-y-2">
                      <div className={ROW}>
                        <div><p className="text-sm font-bold">Hợp đồng của {q.code}</p>
                          {q.contractApproved && <p className="text-xs text-slate-500">Giá trị hợp đồng hiện tại (gốc + phụ lục đã duyệt): <strong className="text-slate-900">{money(currentContractValue(q, d.all))}</strong></p>}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-black">{money(contractFinalValue(q))}</span>
                          <Badge tone={q.contractApproved ? 'green' : 'amber'}>{q.contractApproved ? 'Đã duyệt hợp đồng' : q.isApproved ? 'Chờ duyệt hợp đồng' : 'Chờ duyệt báo giá'}</Badge>
                          {q.isApproved && <button type="button" className={BTN} onClick={() => props.onOpenContract(q)}>Mở hợp đồng</button>}
                          {q.contractApproved && <button type="button" className={BTN} onClick={() => props.onAddAppendix(q)}><Plus className="w-3.5 h-3.5" /> Thêm phụ lục</button>}
                        </div>
                      </div>
                      {appendicesOf(d.all, q.id).map(a => (
                        <div key={a.id} className={`${ROW} ml-4`}>
                          <div><p className="text-sm font-bold">Phụ lục {String(a.config!.appendix!.no).padStart(2, '0')} · {a.code}</p>
                            <p className="text-xs text-slate-500">{a.config!.appendix!.content.length > 80 ? `${a.config!.appendix!.content.slice(0, 80)}…` : a.config!.appendix!.content}</p></div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`text-sm font-black ${(a.totalAmount || 0) < 0 ? 'text-red-700' : ''}`}>{(a.totalAmount || 0) < 0 ? '− ' : '+ '}{money(Math.abs(a.totalAmount || 0))}</span>
                            <Badge tone={a.contractApproved ? 'green' : 'amber'}>{a.contractApproved ? 'Đã duyệt' : 'Chờ duyệt'}</Badge>
                            {!a.contractApproved && <button type="button" className={BTN} onClick={() => props.onEditAppendix(q, a)}>Sửa</button>}
                            <button type="button" className={BTN} onClick={() => props.onOpenContract(a)}>Mở phụ lục</button>
                          </div>
                        </div>
                      ))}
                      {props.appendixPanel(q)}
                    </div>
                  ))}

                  {group('Hồ sơ pháp lý', d.files.length + d.written.length, (
                    <div className="flex flex-wrap gap-2">
                      {templatesFor(props.docs, 'legal', d.sector.key).length > 0 && (
                        <select aria-label={`Tạo hồ sơ từ mẫu cho ${d.project.name}`} className="rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-bold text-slate-600 cursor-pointer" value=""
                          onChange={e => { const t = props.docs.find(x => x.id === e.target.value); if (t) props.onNewDoc(d.project, t); }}>
                          <option value="">+ Tạo từ mẫu</option>
                          {templatesFor(props.docs, 'legal', d.sector.key).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      )}
                      <button type="button" className={BTN} onClick={() => props.onManageFiles(id)}>Theo danh mục cần lưu</button>
                      <PickFile label="Tải lên" disabled={busy} onPick={f => upload(id, f)} />
                    </div>
                  ))}
                  {d.files.length + d.written.length === 0 && empty('Chưa có hồ sơ nào.')}
                  {props.docsError && <p className="text-xs font-bold text-amber-700">{props.docsError}</p>}
                  {d.written.map(x => (
                    <div key={x.id} className={ROW}>
                      <div><p className="text-sm font-bold">{x.name}</p><p className="text-xs text-slate-500">Soạn từ mẫu{x.createdByName ? ` · ${x.createdByName}` : ''}</p></div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={BTN} onClick={() => props.onOpenDoc(x)}>Mở</button>
                        {(props.canManageFiles || (!!currentUser && x.createdById === currentUser.id)) && (
                          <button type="button" className={BTN} aria-label={`Xóa hồ sơ ${x.name}`} onClick={() => { if (window.confirm(`Xóa hồ sơ "${x.name}"?`)) props.onRemoveDoc(x); }}>Xóa</button>
                        )}
                      </div>
                    </div>
                  ))}
                  {d.files.length > 0 && (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-3">
                      {d.files.map(f => (
                        <FileRow key={f.id} file={f} store={fileStore} onError={setFileError} onDelete={() => remove(f)}
                          canDelete={props.canManageFiles || (!!currentUser && f.uploadedById === currentUser.id)} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
        {shown.length > 0 && <TablePagination {...pager.props(shown.length)} unit="dự án" testId="dossier-pager" />}
      </div>
    </div>
  );
}
