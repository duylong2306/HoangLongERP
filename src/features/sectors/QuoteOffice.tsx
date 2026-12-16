/**
 * HỒ SƠ DỰ ÁN của lĩnh vực tự tạo: danh sách dự án kèm hồ sơ (ProjectDossierList); bấm vào từng hồ sơ
 * để mở trình sửa báo giá, bản in, hợp đồng / phụ lục. Thư viện biểu mẫu mở bằng nút ở góc trên.
 * Người duyệt theo Phân Quyền → Quyền Phê Duyệt (Báo Giá, Hợp Đồng), giống 3 lĩnh vực cũ.
 * Lĩnh vực mới KHÔNG dùng nghiệm thu, thanh lý (lưu tệp ở Hồ sơ pháp lý).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, FileText, Plus, Trash2 } from 'lucide-react';
import MiniLoader from '../../components/MiniLoader';
import ContractView from './ContractView';
import ProjectFiles from './files/ProjectFiles';
import FormsHub from './templates/FormsHub';
import TemplateEditor from './templates/TemplateEditor';
import { defaultDocStore, newDocId, saveDocument, type DocStore } from './templates/docStore';
import { defaultTemplate, fillForProject, sectorSettingTemplate, templatesFor, type DocType, type SectorDocument } from './templates/model';
import { templateRights, type TemplateRights } from './access';
import { defaultFileStore, type FileStore } from './files/fileStore';
import QuotePrintView from './QuotePrintView';
import CompositionParts from './CompositionParts';
import TakeoffBoard from './TakeoffBoard';
import SheetInputs from './SheetInputs';
import SheetManager from './SheetManager';
import { validateSheets, type SectorSheet } from './engines/sheet';
import { defaultShelf, type TemplateShelf } from './takeoffTemplates';
import MoneyInput from './MoneyInput';
import TermsEditor from './TermsEditor';
import ProjectDossierList, { DEFAULT_FILTERS } from './ProjectDossierList';
import { usePagination } from '../../components/TablePagination';
import { appendicesOf, buildAppendixRecord, currentContractValue, mainQuotes, validateAppendix, type AppendixDirection } from './appendix';
import { formatNumber } from './engines/money';
import { applyChange, assertUnchanged, defaultQuoteStore, type QuoteStore } from './quoteStore';
import type { ArchivedQuote, Customer, Project } from '../../types';
import type { CustomSector } from './model';
import type { BuiltinSectorKey } from './registry';
import { BTN, BTN_PRIMARY, CARD } from './SectorWizard';
import { lineTotal, quoteTotals, toNumber, type UnitLine } from './engines/unitPrice';
import { buildQuoteRecord, draftFromQuote, defaultHeSo, emptyQuote, newCompositionLine, newTakeoffLine, newLine, newSheetLine, reprice, validateQuote, type QuoteDraft } from './quoteModel';

const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9] disabled:bg-slate-50';
const NUM = `${INPUT} text-right`;
const money = (n: number) => `${formatNumber(n)} đ`;

/** Màn mở đầu: 'quote' = danh sách dự án, 'legal' = hồ sơ pháp lý của dự án được chọn sẵn */
export type OfficeTab = 'quote' | 'legal' | 'library';
type View = 'list' | 'legal' | 'library';
const startView = (tab: OfficeTab, projectId?: string): View => (tab === 'library' ? 'library' : tab === 'legal' && projectId ? 'legal' : 'list');

interface Props {
  projects: Project[];        // chỉ dự án thuộc lĩnh vực người dùng được xem báo giá
  sectors: CustomSector[];
  customers: Customer[];
  currentUser?: { id: string; name: string };
  preselectedProjectId?: string;
  canApproveQuote?: boolean;
  canApproveContract?: boolean;
  store?: QuoteStore;
  initialTab?: OfficeTab;
  canManageFiles?: boolean;   // quản trị: sửa thư viện, xóa tệp của người khác
  fileStore?: FileStore;
  templatePerms?: TemplateRights;   // quyền quản lý biểu mẫu; bỏ trống = theo canManageFiles
  canOpenLegacy?: (key: BuiltinSectorKey) => boolean;   // người dùng có được xem màn hồ sơ cũ không
  onlySector?: CustomSector;   // mở từ mục "Hồ Sơ <lĩnh vực>" trong Thư Viện
  /** Bấm nút Báo Giá / Hợp Đồng / Hồ Sơ Pháp Lý trên thẻ dự án hoặc trong công việc: mở thẳng tài liệu của báo giá mới nhất */
  openRequest?: { doc: string | null } | null;
  onRequestHandled?: () => void;
  docStore?: DocStore;   // mẫu soạn thảo và hồ sơ soạn từ mẫu
  shelf?: TemplateShelf;   // mẫu bóc tách dùng lại
  /** Có = người dùng được sửa bảng tính (cột + công thức) của lĩnh vực */
  onSaveSheet?: (sector: CustomSector) => Promise<void>;
}

export default function QuoteOffice({ projects, sectors, customers, currentUser, preselectedProjectId, canApproveQuote = false, canApproveContract = false, store = defaultQuoteStore, initialTab = 'quote', canManageFiles = false, fileStore = defaultFileStore, canOpenLegacy = () => true, onlySector, templatePerms, openRequest, onRequestHandled, docStore = defaultDocStore, shelf = defaultShelf, onSaveSheet }: Props) {
  const [projectId, setProjectId] = useState(preselectedProjectId || '');
  const [view, setView] = useState<View>(startView(initialTab, preselectedProjectId));
  useEffect(() => { setView(startView(initialTab, preselectedProjectId)); }, [initialTab, preselectedProjectId]);
  const [projectFilter, setProjectFilter] = useState(preselectedProjectId || '');   // ô "Dự án": chỉ xem 1 dự án
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});   // dự án nào đang mở rộng
  const [version, setVersion] = useState(0);   // đổi số → danh sách tải lại
  const [quotes, setQuotes] = useState<ArchivedQuote[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [legacyQuotes, setLegacyQuotes] = useState<ArchivedQuote[]>([]);   // lập ở lĩnh vực cũ, chỉ xem
  const [draft, setDraft] = useState<QuoteDraft | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [contractId, setContractId] = useState('');   // đang mở hợp đồng của báo giá nào
  const [printId, setPrintId] = useState('');         // đang xem bản in của báo giá nào
  // Form thêm / sửa phụ lục (tab Hợp đồng): parent = hợp đồng gốc, existing = phụ lục chưa duyệt đang sửa
  const [appendixForm, setAppendixForm] = useState<null | { parent: ArchivedQuote; existing?: ArchivedQuote; direction: AppendixDirection; amount: string; content: string; reason: string }>(null);
  const [appendixErrors, setAppendixErrors] = useState<string[]>([]);
  const dirty = useRef(false);
  const [docs, setDocs] = useState<SectorDocument[]>([]);   // mẫu soạn thảo + hồ sơ soạn từ mẫu
  const [docsError, setDocsError] = useState('');
  const [sheetForm, setSheetForm] = useState<{ sector: CustomSector; sheets: SectorSheet[] } | null>(null);   // đang sửa bảng tính
  const [sheetError, setSheetError] = useState('');
  const [legalDoc, setLegalDoc] = useState<SectorDocument | null>(null);   // hồ sơ pháp lý đang soạn
  const [templateId, setTemplateId] = useState('');                        // mẫu được chọn khi xem bản in / hợp đồng
  const pager = usePagination(10);   // phân trang theo dự án (mặc định 10 dòng)

  const project = projects.find(p => p.id === projectId);
  const sector = sectors.find(s => s.key === project?.type);
  const sectorKey = sector?.key;
  const legacyKey = sector?.legacyKey;

  // Đi từ một dự án khác sang (bấm "Báo giá" trên thẻ): đổi theo, trừ khi đang soạn dở
  useEffect(() => {
    if (preselectedProjectId && !dirty.current) { setProjectId(preselectedProjectId); setProjectFilter(preselectedProjectId); setDraft(null); setContractId(''); setPrintId(''); }
  }, [preselectedProjectId]);

  const handledRef = useRef(onRequestHandled);   // giữ bản mới nhất, tránh chạy lại hiệu ứng mỗi lần App vẽ lại
  handledRef.current = onRequestHandled;
  /* Xử lý yêu cầu mở tài liệu (giống Menu Hồ Sơ Dự Án của lĩnh vực cũ): mỗi lần bấm đều tải lại danh sách rồi mở
   * báo giá MỚI NHẤT của dự án. Chờ tới khi ô chọn dự án đã chuyển sang đúng dự án được bấm. */
  useEffect(() => {
    if (!openRequest) return;
    if (!sectorKey || !projectId || (preselectedProjectId && projectId !== preselectedProjectId)) return;
    const doc = openRequest.doc;
    if (doc === 'legal') { setView('legal'); handledRef.current?.(); return; }
    let alive = true;
    (async () => {
      try {
        const fresh = (await store.list(sectorKey)).filter(q => q.projectId === projectId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        if (!alive) return;
        // Có thay đổi chưa lưu thì hỏi trước khi bỏ
        if (dirty.current && !window.confirm('Bỏ các thay đổi chưa lưu?')) { handledRef.current?.(); return; }
        dirty.current = false;
        setQuotes(fresh);
        setView('list'); setDraft(null); setErrors([]); setContractId(''); setPrintId('');
        const latest = mainQuotes(fresh)[0];   // phụ lục không tính là "báo giá mới nhất"
        if (doc === 'contract') {
          if (!latest) setMessage('Dự án chưa có báo giá nên chưa có hợp đồng.');
          else if (!latest.isApproved) setMessage('Báo giá mới nhất chưa được duyệt nên chưa mở được hợp đồng.');
          else { setMessage(''); setContractId(latest.id); }
        } else if (doc === 'quote' && latest) { setMessage(''); setDraft(draftFromQuote(latest)); }
        else setMessage(doc === 'quote' ? 'Dự án chưa có báo giá. Bấm "Lập báo giá" để bắt đầu.' : '');
      } catch (e: any) {
        if (alive) setLoadError(e?.message || 'Không tải được báo giá.');
      } finally { if (alive) handledRef.current?.(); }
    })();
    return () => { alive = false; };
  }, [openRequest, sectorKey, projectId, preselectedProjectId, store]);

  // Chưa chạy SQL hoặc lỗi mạng: vẫn làm báo giá / hợp đồng bằng mẫu cũ, chỉ báo ở nơi cần mẫu
  const reloadDocs = useCallback(async () => {
    try { setDocsError(''); setDocs(await docStore.list()); }
    catch (e: any) { setDocs([]); setDocsError(e?.message || 'Không tải được mẫu.'); }
  }, [docStore]);
  useEffect(() => { if (view === 'list') reloadDocs(); }, [view, reloadDocs]);   // quay lại từ thư viện thì tải lại

  const reload = useCallback(async () => {
    if (!sectorKey || !projectId) { setQuotes(null); return; }
    setLoadError('');
    setQuotes(null);
    setLegacyQuotes([]);
    try {
      const mine = (list: ArchivedQuote[]) => list.filter(q => q.projectId === projectId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const [all, old] = await Promise.all([store.list(sectorKey), legacyKey ? store.list(legacyKey) : Promise.resolve([] as ArchivedQuote[])]);
      setLegacyQuotes(mine(old));
      setQuotes(mine(all));
    } catch (e: any) {
      setLoadError(e?.message || 'Không tải được báo giá.');
    }
  }, [store, sectorKey, legacyKey, projectId]);

  useEffect(() => { reload(); }, [reload]);

  const open = (next: QuoteDraft | null) => { dirty.current = false; setErrors([]); setMessage(''); setDraft(next); };
  const close = () => {
    if (dirty.current && !window.confirm('Bỏ các thay đổi chưa lưu?')) return;
    open(null);
  };
  /* Mở một hồ sơ từ danh sách: ghi nhớ dự án đang thao tác rồi tải báo giá của dự án đó */
  const focus = (id: string) => {
    setExpanded(e => ({ ...e, [id]: true }));
    setMessage('');
    if (id === projectId) reload(); else setProjectId(id);
  };
  const patch = (changes: Partial<QuoteDraft>) => { dirty.current = true; setErrors([]); setDraft(d => (d ? reprice({ ...d, ...changes }) : d)); };
  const patchLine = (id: string, changes: Partial<UnitLine>) => patch({ lines: draft!.lines.map(l => (l.id === id ? { ...l, ...changes } : l)) });

  const saveSheet = async () => {
    if (!sheetForm || !onSaveSheet) return;
    const found = validateSheets(sheetForm.sheets);
    if (found.length) { setSheetError(found.join(' ')); return; }
    setBusy(true);
    try {
      const methods = sheetForm.sector.methods.includes('sheet') ? sheetForm.sector.methods : [...sheetForm.sector.methods, 'sheet' as const];
      await onSaveSheet({ ...sheetForm.sector, sheets: sheetForm.sheets, methods });
      setSheetForm(null);
      setMessage('Đã lưu bảng tính. Báo giá mới sẽ dùng bảng này; báo giá cũ giữ nguyên.');
    } catch (e: any) {
      setSheetError(e?.message || 'Không lưu được bảng tính.');
    } finally { setBusy(false); }
  };

  const save = async () => {
    if (!draft || !project || !sector) return;
    const found = validateQuote(draft);
    if (found.length) { setErrors(found); return; }
    setBusy(true);
    try {
      // Sửa bản cũ: không được ghi đè lên bản người khác vừa duyệt / sửa
      if (draft.existing) await assertUnchanged(store, draft.existing);
      await store.save(buildQuoteRecord(draft, { sector, project, customer: customers.find(c => c.id === project.customerId), user: currentUser }));
      open(null);
      setMessage('Đã lưu báo giá.');
      await reload();
    } catch (e: any) {
      setErrors([e?.message || 'Không lưu được báo giá.']);
    } finally { setBusy(false); }
  };

  /* Lưu phụ lục (mới hoặc sửa phụ lục chưa duyệt). Phụ lục là bản ghi riêng nên không đụng hợp đồng gốc. */
  const saveAppendix = async () => {
    if (!appendixForm) return;
    const amount = toNumber(appendixForm.amount);
    const found = validateAppendix({ amount, content: appendixForm.content });
    if (found.length) { setAppendixErrors(found); return; }
    setBusy(true);
    try {
      const { parent, existing } = appendixForm;
      // Sửa phụ lục: không ghi đè bản người khác vừa duyệt / sửa; hợp đồng gốc cũng phải còn đang duyệt
      if (existing) await assertUnchanged(store, existing);
      const freshParent = await assertUnchanged(store, parent);
      if (!freshParent.contractApproved) throw new Error('Hợp đồng gốc chưa được duyệt nên chưa lập được phụ lục.');
      const no = existing ? existing.config!.appendix!.no : Math.max(0, ...appendicesOf(await store.list(parent.sector as string), parent.id).map(a => a.config!.appendix!.no)) + 1;
      await store.save(buildAppendixRecord(freshParent, { direction: appendixForm.direction, amount, content: appendixForm.content, reason: appendixForm.reason }, { existing, no, user: currentUser }));
      setAppendixForm(null);
      setMessage(existing ? 'Đã lưu phụ lục.' : 'Đã thêm phụ lục. Mở phụ lục để duyệt; duyệt xong mới tính vào Công Nợ Thu.');
      setVersion(v => v + 1);
    } catch (e: any) {
      setAppendixErrors([e?.message || 'Không lưu được phụ lục.']);
    } finally { setBusy(false); }
  };

  /* Duyệt / hủy duyệt báo giá đang mở (chỉ khi không còn thay đổi chưa lưu) */
  const setApproval = async (approve: boolean) => {
    const viewed = draft?.existing;
    if (!viewed) return;
    if (approve && (viewed.totalAmount || 0) <= 0) { setErrors(['Tổng tiền phải lớn hơn 0 mới duyệt được.']); return; }
    if (!window.confirm(approve ? 'Duyệt báo giá này? Sau khi duyệt sẽ không sửa được.' : 'Hủy duyệt để sửa lại báo giá?')) return;
    setBusy(true);
    setErrors([]);
    try {
      const next = await applyChange(store, viewed, approve
        ? { isApproved: true, approvedAt: new Date().toLocaleString('vi-VN'), approvedBy: currentUser?.name }
        : { isApproved: false });
      open(draftFromQuote(next));
      setMessage(approve ? 'Đã duyệt báo giá.' : 'Đã hủy duyệt báo giá.');
      await reload();
    } catch (e: any) {
      setErrors([e?.message || 'Không lưu được. Thử lại sau.']);
    } finally { setBusy(false); }
  };

  // Báo giá đã duyệt thì chỉ xem
  const locked = !!(draft?.existing?.isApproved || draft?.existing?.contractApproved);
  const totals = draft && quoteTotals(draft.lines, toNumber(draft.discount), toNumber(draft.vat), draft.vatIncluded);
  const byUnit = !!sector?.methods.includes('unit');
  const byParts = !!sector?.methods.includes('composition');
  const byTakeoff = !!sector?.methods.includes('takeoff');
  const bySheet = !!sector?.methods.includes('sheet');
  const methodMissing = sector && !byUnit && !byParts && !byTakeoff && !bySheet;
  const hasParts = !!draft?.lines.some(l => l.parts);
  /* Nhân bản hạng mục: chép cả cấu thành, cấp mã mới */
  const duplicate = (l: UnitLine) => {
    const copy: UnitLine = { ...l, id: newLine(draft!.lines.length).id, parts: l.parts?.map((x, i) => ({ ...x, id: `${x.id}_b${draft!.lines.length}_${i}` })),
      takeoff: l.takeoff && { ...l.takeoff, measures: l.takeoff.measures.map((x, i) => ({ ...x, id: `${x.id}_b${draft!.lines.length}_${i}` })) } };
    patch({ lines: draft!.lines.flatMap(x => (x.id === l.id ? [x, copy] : [x])) });
  };
  /* Mẫu dùng cho bản in / hợp đồng: mẫu được chọn → mẫu mặc định trong thư viện → mẫu cũ trong cài đặt lĩnh vực */
  const templateOf = (type: DocType) =>
    (templatesFor(docs, type, sectorKey).find(d => d.id === templateId) || defaultTemplate(docs, type, sectorKey))?.html || sectorSettingTemplate(sector, type) || undefined;
  const templatePicker = (type: DocType) => {
    const list = templatesFor(docs, type, sectorKey);
    if (!list.length) return null;
    return (
      <label className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-600">Mẫu
        <select className="rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm" value={templateId || defaultTemplate(docs, type, sectorKey)?.id || ''} onChange={e => setTemplateId(e.target.value)}>
          {!defaultTemplate(docs, type, sectorKey) && <option value="">{sectorSettingTemplate(sector, type) ? 'Mẫu trong cài đặt lĩnh vực' : 'Mẫu chung của hệ thống'}</option>}
          {list.map(d => <option key={d.id} value={d.id}>{d.name}{d.isDefault ? ' (mặc định)' : ''}</option>)}
        </select>
      </label>
    );
  };

  /* Tạo hồ sơ pháp lý của dự án từ mẫu: điền sẵn số liệu rồi mở trình soạn thảo */
  const newLegalDoc = async (p: Project, template: SectorDocument) => {
    setMessage('');
    try {
      const s = sectors.find(x => x.key === p.type)!;
      const [business, list] = await Promise.all([store.getBusiness(), store.list(s.key)]);
      const now = new Date().toISOString();
      setLegalDoc({
        id: newDocId(), kind: 'project', docType: 'legal', sectorKey: s.key, projectId: p.id, name: template.name,
        html: fillForProject(template.html, { project: p, customer: customers.find(c => c.id === p.customerId), sectorName: s.name, business, quotes: list }),
        createdById: currentUser?.id, createdByName: currentUser?.name, createdAt: now, updatedAt: now,
      });
    } catch (e: any) { setMessage(e?.message || 'Không tạo được hồ sơ từ mẫu.'); }
  };

  const contractQuote = quotes?.find(x => x.id === contractId);
  const contractParent = contractQuote?.config?.appendix ? quotes?.find(x => x.id === contractQuote.config!.appendix!.parentId) : undefined;
  const printQuote = quotes?.find(x => x.id === printId);
  const busyView = !!(draft || contractId || printId || legalDoc || sheetForm);   // đang mở một hồ sơ (ẩn bộ lọc dự án)

  return (
    <div className="lolo-ui space-y-3 text-slate-900">
      <div className={`${CARD} flex flex-wrap items-end justify-between gap-3`}>
        <div className="flex items-center gap-3">
          <FileText className="w-5 h-5 text-[#0d47c9]" />
          <div>
            <h2 className="text-base font-black">{onlySector ? `Hồ Sơ ${onlySector.name}` : 'Hồ sơ dự án lĩnh vực mới'}</h2>
            <p className="text-xs text-slate-500">Báo giá → hợp đồng, phụ lục và hồ sơ pháp lý theo từng dự án.</p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
          {view !== 'list'
            ? <button type="button" className={BTN} onClick={() => setView('list')}>Quay lại danh sách</button>
            : !busyView && (
              <div className="w-full sm:w-72">
                <label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="quote_project">Dự án</label>
                <select id="quote_project" className={INPUT} value={projectFilter} onChange={e => { pager.reset(); setProjectFilter(e.target.value); setProjectId(e.target.value); setExpanded({}); setMessage(''); }}>
                  <option value="">-- Tất cả dự án --</option>
                  {projects.map(p => <option key={p.id} value={p.id}>{p.name} ({sectors.find(s => s.key === p.type)?.name})</option>)}
                </select>
              </div>
            )}
          {onSaveSheet && view === 'list' && !busyView && (onlySector || (sectors.length === 1 ? sectors[0] : undefined)) && (
            <button type="button" className={BTN} onClick={() => { const s = onlySector || sectors[0]; setSheetError(''); setSheetForm({ sector: s, sheets: s.sheets || [] }); }}>Bảng tính</button>
          )}
          {view !== 'library' && !busyView && <button type="button" className={BTN} onClick={() => setView('library')}>Thư viện biểu mẫu</button>}
        </div>
      </div>

      {sheetForm ? (
        <div className="space-y-2">
          <div className={`${CARD} flex flex-wrap items-center justify-between gap-2`}>
            <p className="text-sm font-black">Bảng tính · {sheetForm.sector.name}</p>
            <div className="flex gap-2">
              <button type="button" className={BTN} disabled={busy} onClick={() => { if (JSON.stringify(sheetForm.sheets) === JSON.stringify(sheetForm.sector.sheets || []) || window.confirm('Bỏ các thay đổi chưa lưu?')) setSheetForm(null); }}>Đóng</button>
              <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={saveSheet}>Lưu bảng tính</button>
            </div>
          </div>
          {sheetError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{sheetError}</p>}
          <SheetManager sheets={sheetForm.sheets} onChange={sheets => { setSheetError(''); setSheetForm({ ...sheetForm, sheets }); }} />
        </div>
      ) : legalDoc ? (
        <TemplateEditor key={legalDoc.id} doc={legalDoc} onClose={() => { setLegalDoc(null); setVersion(v => v + 1); }}
          onSave={async d => { await saveDocument(docStore, d, docs); await reloadDocs(); }} />
      ) : view === 'library' ? (
        <FormsHub onlySector={onlySector?.key} sectors={sectors} docStore={docStore} currentUser={currentUser}
          rights={templatePerms || templateRights(canManageFiles)} projects={projects} customers={customers} />
      ) : view === 'legal' && project && sector ? (
        <>
          <p className="text-sm font-bold">Hồ sơ pháp lý · {project.name}</p>
          <ProjectFiles key={project.id} projectId={project.id} store={fileStore} currentUser={currentUser} canManage={canManageFiles} />
        </>
      ) : (<>
      {message && <p role="status" className="rounded-xl border border-[#bcd0ff] bg-[#e8efff] px-4 py-2 text-sm font-bold text-[#0d47c9]">{message}</p>}

      {!projects.length || (projectId && !project) ? (
        <div className={`${CARD} text-center text-sm text-slate-500`}>
          {!projects.length ? 'Chưa có dự án nào thuộc lĩnh vực mới mà bạn được xem hồ sơ.' : 'Bạn chưa được cấp quyền xem hồ sơ của lĩnh vực này.'}
        </div>
      ) : draft && totals && project && sector ? (
        <div className={`${CARD} space-y-3`}>
          <p className="text-sm font-bold">{draft.existing ? draft.existing.code : 'Báo giá mới'} · {project.name}
            {locked && <span className="ml-2 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] text-emerald-700">Đã duyệt, chỉ xem</span>}
          </p>
          {draft.lines.some(l => !l.takeoff) && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="p-1">Hạng mục</th><th className="p-1 w-24">Đơn vị</th><th className="p-1 w-24">Số lượng</th>
                  <th className="p-1 w-24">Dài</th><th className="p-1 w-24">Rộng/Cao</th><th className="p-1 w-36">Đơn giá</th>
                  <th className="p-1 w-36 text-right">Thành tiền</th><th className="p-1 w-24" />
                </tr>
              </thead>
              <tbody>
                {draft.lines.map((l, i) => !l.takeoff && (
                  <React.Fragment key={l.id}>
                    <tr>
                      <td className="p-1"><input className={INPUT} aria-label={`Hạng mục dòng ${i + 1}`} value={l.name} disabled={locked} onChange={e => patchLine(l.id, { name: e.target.value })} /></td>
                      <td className="p-1"><input className={INPUT} aria-label={`Đơn vị dòng ${i + 1}`} value={l.unit} disabled={locked} onChange={e => patchLine(l.id, { unit: e.target.value })} /></td>
                      {l.sheet
                        ? <td className="p-1 text-right whitespace-nowrap" data-testid={`qty-${i + 1}`}>{formatNumber(toNumber(l.qty))}</td>
                        : <td className="p-1"><input className={NUM} inputMode="decimal" aria-label={`Số lượng dòng ${i + 1}`} value={l.qty} disabled={locked} onChange={e => patchLine(l.id, { qty: e.target.value })} /></td>}
                      {l.parts || l.sheet ? (<>
                        <td className="p-1 text-xs font-bold text-[#0d47c9]" colSpan={2}>{l.parts ? 'Theo cấu thành' : 'Theo bảng tính'}</td>
                        <td className="p-1 text-right whitespace-nowrap" data-testid={`unit-price-${i + 1}`}>{money(toNumber(l.unitPrice))}</td>
                      </>) : (<>
                        {([['length', 'Dài'], ['width', 'Rộng']] as const).map(([key, label]) => (
                          <td key={key} className="p-1"><input className={NUM} inputMode="decimal" aria-label={`${label} dòng ${i + 1}`} value={l[key]} disabled={locked} onChange={e => patchLine(l.id, { [key]: e.target.value })} /></td>
                        ))}
                        <td className="p-1"><MoneyInput className={NUM} aria-label={`Đơn giá dòng ${i + 1}`} value={l.unitPrice} disabled={locked} onChange={unitPrice => patchLine(l.id, { unitPrice })} /></td>
                      </>)}
                      <td className="p-1 text-right font-bold whitespace-nowrap">{money(lineTotal(l))}</td>
                      <td className="p-1">
                        {!locked && <div className="flex gap-1">
                          <button type="button" className={BTN} aria-label={`Nhân bản dòng ${i + 1}`} title="Nhân bản hạng mục" onClick={() => duplicate(l)}><Copy className="w-3.5 h-3.5" /></button>
                          <button type="button" className={BTN} aria-label={`Xóa dòng ${i + 1}`} disabled={draft.lines.length === 1}
                            onClick={() => patch({ lines: draft.lines.filter(x => x.id !== l.id) })}><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>}
                      </td>
                    </tr>
                    {l.parts && (
                      <tr><td colSpan={8} className="p-1 pb-3">
                        <CompositionParts row={i + 1} parts={l.parts} defaultWastage={sector.rates.wastage} disabled={locked} onChange={parts => patchLine(l.id, { parts })} />
                      </td></tr>
                    )}
                    {l.sheet && (
                      <tr><td colSpan={8} className="p-1 pb-3">
                        <SheetInputs row={i + 1} value={l.sheet} disabled={locked} onChange={sheet => patchLine(l.id, { sheet })} />
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          )}
          {draft.lines.some(l => !l.takeoff && !l.sheet) && <p className="text-xs text-slate-500">Thành tiền = số lượng × dài × rộng/cao × đơn giá. Để trống kích thước thì không nhân.</p>}
          {draft.lines.some(l => l.takeoff) && (
            <TakeoffBoard lines={draft.lines} disabled={locked} defaultHeSo={defaultHeSo(sector)} sectorKey={sector.key} shelf={shelf}
              title={draft.existing?.code || project.name} onChange={lines => patch({ lines })} onDuplicate={duplicate} />
          )}
          {!locked && (
            <div className="flex flex-wrap gap-2">
              {bySheet && (sector.sheets && sector.sheets.length > 1 ? (
                <select aria-label="Thêm dòng theo công thức" className="rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-bold text-slate-600" value=""
                  onChange={e => { const chosen = sector.sheets!.find(x => x.id === e.target.value); if (chosen) patch({ lines: [...draft.lines, newSheetLine(sector, draft.lines.length, chosen)] }); }}>
                  <option value="">+ Thêm dòng theo công thức…</option>{sector.sheets.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              ) : <button type="button" className={BTN} onClick={() => patch({ lines: [...draft.lines, newSheetLine(sector, draft.lines.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm dòng bảng tính</button>)}
              {(byUnit || (!byParts && !byTakeoff && !bySheet)) && <button type="button" className={BTN} onClick={() => patch({ lines: [...draft.lines, newLine(draft.lines.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm dòng</button>}
              {byParts && <button type="button" className={BTN} onClick={() => patch({ lines: [...draft.lines, newCompositionLine(sector.rates.wastage, draft.lines.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm hạng mục cấu thành</button>}
              {byTakeoff && <button type="button" className={BTN} onClick={() => patch({ lines: [...draft.lines, newTakeoffLine([...draft.lines].reverse().find(x => x.takeoff)?.takeoff?.section, defaultHeSo(sector), draft.lines.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm hạng mục bóc khối lượng</button>}
            </div>
          )}
          {hasParts && (
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="grid grid-cols-3 gap-2 sm:max-w-md">
                {([['labor', 'Nhân công %'], ['general', 'Chi phí chung %'], ['profit', 'Lợi nhuận %']] as const).map(([key, label]) => (
                  <div key={key}><label className="block text-xs font-bold text-slate-600 mb-1" htmlFor={`quote_${key}`}>{label}</label>
                    <input id={`quote_${key}`} className={NUM} inputMode="decimal" disabled={locked} value={draft.rates?.[key] ?? '0'}
                      onChange={e => patch({ rates: { labor: '0', general: '0', profit: '0', ...draft.rates, [key]: e.target.value } })} /></div>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">Đơn giá = giá gốc cộng ba tỷ lệ trên. Bản in gửi khách không hiện cấu thành và các tỷ lệ này.</p>
            </div>
          )}

          {/* Điều khoản điền sẵn theo mặc định của lĩnh vực; sửa riêng từng báo giá. In vào báo giá và tự điền vào hợp đồng. */}
          <div className="rounded-xl border border-slate-200 p-3">
            <p className="mb-2 text-sm font-bold">Điều khoản & tiến độ thanh toán</p>
            <TermsEditor value={draft.terms} disabled={locked} total={totals.total} withDates idPrefix="quote_terms" onChange={terms => patch({ terms })} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div><label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="quote_discount">Chiết khấu %</label>
                  <input id="quote_discount" className={NUM} inputMode="decimal" value={draft.discount} disabled={locked} onChange={e => patch({ discount: e.target.value })} /></div>
                <div><label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="quote_vat">VAT %</label>
                  <input id="quote_vat" className={NUM} inputMode="decimal" value={draft.vatIncluded ? '0' : draft.vat} disabled={locked || draft.vatIncluded} onChange={e => patch({ vat: e.target.value })} /></div>
              </div>
              <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
                <input type="checkbox" className="h-4 w-4 accent-[#0d47c9]" checked={!!draft.vatIncluded} disabled={locked} onChange={e => patch({ vatIncluded: e.target.checked })} />
                Giá đã bao gồm VAT (không tính thêm VAT)
              </label>
              <div><label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="quote_notes">Ghi chú (có in trên báo giá: thanh toán, hiệu lực...)</label>
                <textarea id="quote_notes" rows={3} className={INPUT} value={draft.notes} disabled={locked} onChange={e => patch({ notes: e.target.value })} /></div>
            </div>
            <dl className="grid grid-cols-2 content-start gap-y-1 rounded-xl border border-[#bcd0ff] bg-[#e8efff] p-3 text-sm">
              <dt>Cộng hạng mục</dt><dd className="text-right">{money(totals.subtotal)}</dd>
              <dt>Chiết khấu</dt><dd className="text-right">− {money(totals.discount)}</dd>
              <dt>VAT</dt><dd className="text-right">{draft.vatIncluded ? 'Đã gồm trong giá' : money(totals.vat)}</dd>
              <dt className="font-black text-[#0d47c9]">Tổng cộng</dt><dd className="text-right font-black text-[#0d47c9]" data-testid="quote-total">{money(totals.total)}</dd>
            </dl>
          </div>

          {errors.length > 0 && (
            <ul role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{errors.map(e => <li key={e}>{e}</li>)}</ul>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {busy && <MiniLoader label="Đang lưu" />}
            {draft.existing && !locked && canApproveQuote && (
              <button type="button" className={BTN} disabled={busy || dirty.current} title={dirty.current ? 'Lưu báo giá trước khi duyệt' : undefined} onClick={() => setApproval(true)}>Duyệt báo giá</button>
            )}
            {/* Bản in lấy từ bản ĐÃ LƯU, nên còn sửa dở thì khóa */}
            {draft.existing && (
              <button type="button" className={BTN} disabled={busy || dirty.current} title={dirty.current ? 'Lưu báo giá trước khi in' : undefined}
                onClick={() => { const id = draft.existing!.id; open(null); setPrintId(id); }}>Bản in</button>
            )}
            {draft.existing?.isApproved && !draft.existing.contractApproved && canApproveQuote && (
              <button type="button" className={BTN} disabled={busy} onClick={() => setApproval(false)}>Hủy duyệt báo giá</button>
            )}
            {draft.existing?.isApproved && (
              <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => { const id = draft.existing!.id; open(null); setContractId(id); }}>Hợp đồng</button>
            )}
            <button type="button" className={BTN} disabled={busy} onClick={close}>Đóng</button>
            {!locked && <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={save}>Lưu báo giá</button>}
          </div>
        </div>
      ) : busyView ? (
        loadError ? (
          <div className={CARD}>
            <p role="alert" className="text-sm font-bold text-red-700">{loadError}</p>
            <button type="button" className={`${BTN} mt-3`} onClick={reload}>Tải lại</button>
            <button type="button" className={`${BTN} mt-3 ml-2`} onClick={() => { setContractId(''); setPrintId(''); }}>Quay lại</button>
          </div>
        ) : printQuote && sector ? (
          <>
            {templatePicker('quote')}
            <QuotePrintView quote={printQuote} sectorName={sector.name} template={templateOf('quote')} store={store} onBack={() => { setPrintId(''); setTemplateId(''); }} />
          </>
        ) : contractQuote && sector ? (
          <>
          {!contractParent && !contractQuote.contractHtml && templatePicker('contract')}
          <ContractView
          key={contractQuote.id}
          quote={contractQuote}
          sectorName={sector.name}
          template={templateOf('contract')}
          legacyKey={sector.legacyKey}
          // Kế toán cộng cả hợp đồng cũ, nên cảnh báo cũng phải đếm
          otherApproved={[...quotes!, ...legacyQuotes].filter(x => x.id !== contractQuote.id && x.contractApproved).length}
          // Phụ lục: dùng mẫu phụ lục; giá trị trước phụ lục = hợp đồng gốc + các phụ lục khác đã duyệt
          parent={contractParent}
          priorTotal={contractParent ? currentContractValue(contractParent, quotes!.filter(x => x.id !== contractQuote.id)) : 0}
          blockUnapprove={!contractParent && appendicesOf(quotes!, contractQuote.id).some(a => a.contractApproved) ? 'Hợp đồng còn phụ lục đã duyệt: hủy duyệt các phụ lục trước.' : undefined}
          canApprove={canApproveContract}
          approverName={currentUser?.name}
          store={store}
          // Thay tại chỗ, không tải lại danh sách (để màn hợp đồng không bị đóng giữa chừng)
          onChanged={next => setQuotes(list => list && list.map(x => (x.id === next.id ? next : x)))}
          onBack={() => { setContractId(''); setTemplateId(''); }}
        />
          </>
        ) : <div className={CARD}><MiniLoader label="Đang tải" /></div>
      ) : (
        <ProjectDossierList
          projects={projects} sectors={sectors} customers={customers} store={store} fileStore={fileStore} currentUser={currentUser}
          canManageFiles={canManageFiles} canOpenLegacy={canOpenLegacy} filters={filters} onFilters={setFilters}
          projectFilter={projectFilter} onProjectFilter={id => { setProjectFilter(id); setProjectId(id); }}
          expanded={expanded} onToggle={(id, next) => setExpanded(e => ({ ...e, [id]: next }))} pager={pager} version={version}
          onNewQuote={(p, s) => { focus(p.id); open(emptyQuote(s)); }}
          onOpenQuote={q => { focus(q.projectId!); open(draftFromQuote(q)); }}
          onPrint={q => { focus(q.projectId!); setPrintId(q.id); }}
          onOpenContract={q => { focus(q.projectId!); setContractId(q.id); }}
          onAddAppendix={parent => { setMessage(''); setAppendixErrors([]); setAppendixForm({ parent, direction: 'increase', amount: '', content: '', reason: '' }); }}
          onEditAppendix={(parent, a) => { setMessage(''); setAppendixErrors([]); setAppendixForm({ parent, existing: a, direction: a.config!.appendix!.direction, amount: String(Math.abs(a.totalAmount || 0)), content: a.config!.appendix!.content, reason: a.config!.appendix!.reason || '' }); }}
          docs={docs} docsError={docsError}
          onNewDoc={newLegalDoc} onOpenDoc={setLegalDoc}
          onRemoveDoc={async d => { try { await docStore.remove(d); await reloadDocs(); } catch (e: any) { setMessage(e?.message || 'Không xóa được.'); } }}
          appendixPanel={q => appendixForm?.parent.id === q.id && (
                    <div className="ml-4 space-y-2 rounded-xl border border-[#bcd0ff] bg-[#e8efff]/40 p-3">
                      <p className="text-sm font-bold">{appendixForm.existing ? `Sửa ${appendixForm.existing.code}` : 'Phụ lục mới'}</p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div><label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="appendix_direction">Loại điều chỉnh</label>
                          <select id="appendix_direction" className={INPUT} value={appendixForm.direction} onChange={e => setAppendixForm({ ...appendixForm, direction: e.target.value as AppendixDirection })}>
                            <option value="increase">Tăng giá trị hợp đồng</option>
                            <option value="decrease">Giảm giá trị hợp đồng</option>
                          </select></div>
                        <div><label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="appendix_amount">Giá trị điều chỉnh (đ)</label>
                          <MoneyInput id="appendix_amount" className={NUM} value={appendixForm.amount} onChange={amount => setAppendixForm({ ...appendixForm, amount })} /></div>
                      </div>
                      <div><label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="appendix_content">Nội dung điều chỉnh</label>
                        <textarea id="appendix_content" rows={3} className={INPUT} value={appendixForm.content} onChange={e => setAppendixForm({ ...appendixForm, content: e.target.value })} /></div>
                      <div><label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="appendix_reason">Lý do (không bắt buộc)</label>
                        <input id="appendix_reason" className={INPUT} value={appendixForm.reason} onChange={e => setAppendixForm({ ...appendixForm, reason: e.target.value })} /></div>
                      {appendixErrors.length > 0 && <ul role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{appendixErrors.map(e => <li key={e}>{e}</li>)}</ul>}
                      <div className="flex justify-end gap-2">
                        <button type="button" className={BTN} disabled={busy} onClick={() => setAppendixForm(null)}>Hủy</button>
                        <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={saveAppendix}>Lưu phụ lục</button>
                      </div>
                    </div>
          )}
        />
      )}
      </>)}
    </div>
  );
}
