/**
 * HỒ SƠ DỰ ÁN của lĩnh vực tự tạo, 4 tab: Báo giá · Hợp đồng · Hồ sơ pháp lý · Thư viện biểu mẫu.
 * Tab báo giá: chọn dự án → lập / sửa / lưu (cách tính Đơn giá) → duyệt → hợp đồng.
 * Người duyệt theo Phân Quyền → Quyền Phê Duyệt (Báo Giá, Hợp Đồng), giống 3 lĩnh vực cũ.
 * Bản in báo giá xem ở QuotePrintView. Lĩnh vực mới KHÔNG dùng nghiệm thu, thanh lý (lưu tệp ở Hồ sơ pháp lý).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, FileText, Plus, Trash2 } from 'lucide-react';
import MiniLoader from '../../components/MiniLoader';
import { contractFinalValue } from '../../lib/projectContract';
import ContractView from './ContractView';
import ProjectFiles from './files/ProjectFiles';
import TemplateLibrary from './files/TemplateLibrary';
import { templateRights, type TemplateRights } from './access';
import { defaultFileStore, type FileStore } from './files/fileStore';
import QuotePrintView from './QuotePrintView';
import CompositionParts from './CompositionParts';
import TakeoffMeasures from './TakeoffMeasures';
import MoneyInput from './MoneyInput';
import TermsEditor from './TermsEditor';
import { appendicesOf, buildAppendixRecord, currentContractValue, isAppendix, mainQuotes, validateAppendix, type AppendixDirection } from './appendix';
import { formatNumber } from './engines/money';
import { applyChange, assertUnchanged, defaultQuoteStore, type QuoteStore } from './quoteStore';
import type { ArchivedQuote, Customer, Project } from '../../types';
import type { CustomSector } from './model';
import { BUILTIN_SECTORS, type BuiltinSectorKey } from './registry';
import { BTN, BTN_PRIMARY, CARD } from './SectorWizard';
import { lineTotal, quoteTotals, toNumber, type UnitLine } from './engines/unitPrice';
import { buildQuoteRecord, draftFromQuote, defaultHeSo, emptyQuote, newCompositionLine, newTakeoffLine, newLine, reprice, validateQuote, type QuoteDraft } from './quoteModel';

const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9] disabled:bg-slate-50';
const NUM = `${INPUT} text-right`;
const money = (n: number) => `${formatNumber(n)} đ`;

export type OfficeTab = 'quote' | 'contract' | 'legal' | 'library';
const TABS: [OfficeTab, string][] = [['quote', 'Báo giá'], ['contract', 'Hợp đồng'], ['legal', 'Hồ sơ pháp lý'], ['library', 'Thư viện biểu mẫu']];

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
}

export default function QuoteOffice({ projects, sectors, customers, currentUser, preselectedProjectId, canApproveQuote = false, canApproveContract = false, store = defaultQuoteStore, initialTab = 'quote', canManageFiles = false, fileStore = defaultFileStore, canOpenLegacy = () => true, onlySector, templatePerms, openRequest, onRequestHandled }: Props) {
  const [projectId, setProjectId] = useState(preselectedProjectId || '');
  const [tab, setTab] = useState<OfficeTab>(initialTab);
  const [templateQuery, setTemplateQuery] = useState('');   // "Lấy mẫu" mở thư viện với sẵn tên hồ sơ
  useEffect(() => { setTab(initialTab); }, [initialTab, preselectedProjectId]);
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

  const project = projects.find(p => p.id === projectId);
  const sector = sectors.find(s => s.key === project?.type);
  const sectorKey = sector?.key;
  const legacyKey = sector?.legacyKey;

  // Đi từ một dự án khác sang (bấm "Báo giá" trên thẻ): đổi theo, trừ khi đang soạn dở
  useEffect(() => {
    if (preselectedProjectId && !dirty.current) { setProjectId(preselectedProjectId); setDraft(null); setContractId(''); setPrintId(''); }
  }, [preselectedProjectId]);

  const handledRef = useRef(onRequestHandled);   // giữ bản mới nhất, tránh chạy lại hiệu ứng mỗi lần App vẽ lại
  handledRef.current = onRequestHandled;
  /* Xử lý yêu cầu mở tài liệu (giống Menu Hồ Sơ Dự Án của lĩnh vực cũ): mỗi lần bấm đều tải lại danh sách rồi mở
   * báo giá MỚI NHẤT của dự án. Chờ tới khi ô chọn dự án đã chuyển sang đúng dự án được bấm. */
  useEffect(() => {
    if (!openRequest) return;
    if (!sectorKey || !projectId || (preselectedProjectId && projectId !== preselectedProjectId)) return;
    const doc = openRequest.doc;
    if (doc === 'legal') { setTab('legal'); handledRef.current?.(); return; }
    let alive = true;
    (async () => {
      try {
        const fresh = (await store.list(sectorKey)).filter(q => q.projectId === projectId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        if (!alive) return;
        // Có thay đổi chưa lưu thì hỏi trước khi bỏ
        if (dirty.current && !window.confirm('Bỏ các thay đổi chưa lưu?')) { handledRef.current?.(); return; }
        dirty.current = false;
        setQuotes(fresh);
        setTab(doc === 'contract' ? 'contract' : 'quote'); setDraft(null); setErrors([]); setContractId(''); setPrintId('');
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
  const patch = (changes: Partial<QuoteDraft>) => { dirty.current = true; setErrors([]); setDraft(d => (d ? reprice({ ...d, ...changes }) : d)); };
  const patchLine = (id: string, changes: Partial<UnitLine>) => patch({ lines: draft!.lines.map(l => (l.id === id ? { ...l, ...changes } : l)) });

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
    if (!appendixForm || !quotes) return;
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
      const no = existing ? existing.config!.appendix!.no : Math.max(0, ...appendicesOf(quotes, parent.id).map(a => a.config!.appendix!.no)) + 1;
      await store.save(buildAppendixRecord(freshParent, { direction: appendixForm.direction, amount, content: appendixForm.content, reason: appendixForm.reason }, { existing, no, user: currentUser }));
      setAppendixForm(null);
      setMessage(existing ? 'Đã lưu phụ lục.' : 'Đã thêm phụ lục. Mở phụ lục để duyệt; duyệt xong mới tính vào Công Nợ Thu.');
      await reload();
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
  const methodMissing = sector && !byUnit && !byParts && !byTakeoff;
  const hasParts = !!draft?.lines.some(l => l.parts);
  /* Nhân bản hạng mục: chép cả cấu thành, cấp mã mới */
  const duplicate = (l: UnitLine) => {
    const copy: UnitLine = { ...l, id: newLine(draft!.lines.length).id, parts: l.parts?.map((x, i) => ({ ...x, id: `${x.id}_b${draft!.lines.length}_${i}` })),
      takeoff: l.takeoff && { ...l.takeoff, measures: l.takeoff.measures.map((x, i) => ({ ...x, id: `${x.id}_b${draft!.lines.length}_${i}` })) } };
    patch({ lines: draft!.lines.flatMap(x => (x.id === l.id ? [x, copy] : [x])) });
  };
  const contractQuote = quotes?.find(x => x.id === contractId);
  const contractParent = contractQuote?.config?.appendix ? quotes?.find(x => x.id === contractQuote.config!.appendix!.parentId) : undefined;
  const printQuote = quotes?.find(x => x.id === printId);

  return (
    <div className="lolo-ui space-y-3 text-slate-900">
      <div className={`${CARD} flex flex-wrap items-end justify-between gap-3`}>
        <div className="flex items-center gap-3">
          <FileText className="w-5 h-5 text-[#0d47c9]" />
          <div>
            <h2 className="text-base font-black">{onlySector ? `Hồ Sơ ${onlySector.name}` : 'Hồ sơ dự án lĩnh vực mới'}</h2>
            <p className="text-xs text-slate-500">Báo giá → hợp đồng, hồ sơ pháp lý của dự án và biểu mẫu dùng chung.</p>
          </div>
        </div>
        <div className="w-full sm:w-96">
          <label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="quote_project">Dự án</label>
          <select id="quote_project" className={INPUT} value={projectId} disabled={!!draft || !!contractId || !!printId} onChange={e => { setProjectId(e.target.value); setMessage(''); }}>
            <option value="">-- Chọn dự án --</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name} ({sectors.find(s => s.key === p.type)?.name})</option>)}
          </select>
        </div>
      </div>

      <div role="tablist" className="flex flex-wrap gap-2">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? BTN_PRIMARY : BTN}
            onClick={() => { if (key === 'library') setTemplateQuery(''); if (key !== 'contract') setContractId(''); setTab(key); }}>{label}</button>
        ))}
      </div>

      {tab === 'library' ? (
        <TemplateLibrary onlySector={onlySector?.key} sectors={sectors} store={fileStore} currentUser={currentUser} rights={templatePerms || templateRights(canManageFiles)} initialQuery={templateQuery} />
      ) : tab === 'legal' && project && sector ? (
        <ProjectFiles key={project.id} projectId={project.id} requiredDocs={sector.docs} store={fileStore} currentUser={currentUser} canManage={canManageFiles}
          onFindTemplate={name => { setTemplateQuery(name); setTab('library'); }} />
      ) : (<>
      {message && <p role="status" className="rounded-xl border border-[#bcd0ff] bg-[#e8efff] px-4 py-2 text-sm font-bold text-[#0d47c9]">{message}</p>}

      {!project || !sector ? (
        <div className={`${CARD} text-center text-sm text-slate-500`}>
          {!projects.length ? 'Chưa có dự án nào thuộc lĩnh vực mới mà bạn được xem hồ sơ.'
            : projectId && !project ? 'Bạn chưa được cấp quyền xem hồ sơ của lĩnh vực này.'
            : tab === 'legal' ? 'Chọn dự án để xem hồ sơ pháp lý.' : tab === 'contract' ? 'Chọn dự án để xem hợp đồng.' : 'Chọn dự án để xem và lập báo giá.'}
        </div>
      ) : tab === 'contract' ? (
        contractQuote ? (
          <ContractView
          key={contractQuote.id}
          quote={contractQuote}
          sectorName={sector.name}
          template={sector.contractTemplate}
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
          onBack={() => setContractId('')}
        />
        ) : loadError ? (
          <div className={CARD}><p role="alert" className="text-sm font-bold text-red-700">{loadError}</p><button type="button" className={`${BTN} mt-3`} onClick={reload}>Tải lại</button></div>
        ) : !quotes ? (
          <div className={CARD}><MiniLoader label="Đang tải" /></div>
        ) : (
          /* Danh sách hợp đồng của dự án: mỗi báo giá ĐÃ DUYỆT có một hợp đồng, tự sinh từ báo giá + mẫu của lĩnh vực */
          <div className={`${CARD} space-y-2`}>
            <p className="text-sm font-bold">Hợp đồng của dự án</p>
            <p className="text-xs text-slate-500">Hợp đồng tự sinh từ báo giá đã duyệt theo mẫu của lĩnh vực; mở ra để xem, sửa và duyệt.</p>
            {mainQuotes(quotes).length === 0 && <p className="text-sm text-slate-500">Dự án chưa có báo giá nên chưa có hợp đồng.</p>}
            {mainQuotes(quotes).map(q => {
              const appendices = appendicesOf(quotes, q.id);
              return (
                <div key={q.id} className="space-y-2 rounded-xl border border-slate-200 px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold">Hợp đồng của {q.code}</p>
                      <p className="text-xs text-slate-500">{q.date}{q.creatorName ? ` · ${q.creatorName}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-black">{money(contractFinalValue(q))}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${q.contractApproved ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
                        {q.contractApproved ? 'Đã duyệt hợp đồng' : q.isApproved ? 'Chờ duyệt hợp đồng' : 'Chờ duyệt báo giá'}
                      </span>
                      {q.isApproved
                        ? <button type="button" className={BTN_PRIMARY} onClick={() => { setMessage(''); setContractId(q.id); }}>Mở hợp đồng</button>
                        : <span className="text-xs text-slate-500">Duyệt báo giá trước để tạo hợp đồng</span>}
                    </div>
                  </div>

                  {/* Phụ lục: chỉ thêm được khi hợp đồng gốc đã duyệt; chỉ phụ lục ĐÃ DUYỆT mới tính vào Công Nợ Thu */}
                  {appendices.map(a => (
                    <div key={a.id} className="ml-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                      <div>
                        <p className="text-sm font-bold">Phụ lục {String(a.config!.appendix!.no).padStart(2, '0')} · {a.code}</p>
                        <p className="text-xs text-slate-500">{a.config!.appendix!.content.length > 80 ? `${a.config!.appendix!.content.slice(0, 80)}…` : a.config!.appendix!.content}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`text-sm font-black ${(a.totalAmount || 0) < 0 ? 'text-red-700' : ''}`}>{(a.totalAmount || 0) < 0 ? '− ' : '+ '}{money(Math.abs(a.totalAmount || 0))}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${a.contractApproved ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
                          {a.contractApproved ? 'Đã duyệt' : 'Chờ duyệt'}
                        </span>
                        {!a.contractApproved && (
                          <button type="button" className={BTN} onClick={() => {
                            setAppendixErrors([]);
                            setAppendixForm({ parent: q, existing: a, direction: a.config!.appendix!.direction, amount: String(Math.abs(a.totalAmount || 0)), content: a.config!.appendix!.content, reason: a.config!.appendix!.reason || '' });
                          }}>Sửa</button>
                        )}
                        <button type="button" className={BTN} onClick={() => { setMessage(''); setContractId(a.id); }}>Mở phụ lục</button>
                      </div>
                    </div>
                  ))}
                  {q.contractApproved && (
                    <div className="ml-4 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">Giá trị hợp đồng hiện tại (gốc + phụ lục đã duyệt): <strong className="text-slate-900">{money(currentContractValue(q, quotes))}</strong></p>
                      <button type="button" className={BTN} onClick={() => { setAppendixErrors([]); setAppendixForm({ parent: q, direction: 'increase', amount: '', content: '', reason: '' }); }}>
                        <Plus className="w-3.5 h-3.5" /> Thêm phụ lục
                      </button>
                    </div>
                  )}
                  {appendixForm?.parent.id === q.id && (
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
                </div>
              );
            })}
          </div>
        )
      ) : printQuote ? (
        <QuotePrintView quote={printQuote} sectorName={sector.name} template={sector.quoteTemplate} store={store} onBack={() => setPrintId('')} />
      ) : draft && totals ? (
        <div className={`${CARD} space-y-3`}>
          <p className="text-sm font-bold">{draft.existing ? draft.existing.code : 'Báo giá mới'} · {project.name}
            {locked && <span className="ml-2 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] text-emerald-700">Đã duyệt, chỉ xem</span>}
          </p>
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
                {draft.lines.map((l, i) => (
                  <React.Fragment key={l.id}>
                    <tr>
                      <td className="p-1"><input className={INPUT} aria-label={`Hạng mục dòng ${i + 1}`} value={l.name} disabled={locked} onChange={e => patchLine(l.id, { name: e.target.value })} /></td>
                      <td className="p-1"><input className={INPUT} aria-label={`Đơn vị dòng ${i + 1}`} value={l.unit} disabled={locked} onChange={e => patchLine(l.id, { unit: e.target.value })} /></td>
                      {l.takeoff
                        ? <td className="p-1 text-right whitespace-nowrap" data-testid={`qty-${i + 1}`}>{formatNumber(toNumber(l.qty))}</td>
                        : <td className="p-1"><input className={NUM} inputMode="decimal" aria-label={`Số lượng dòng ${i + 1}`} value={l.qty} disabled={locked} onChange={e => patchLine(l.id, { qty: e.target.value })} /></td>}
                      {l.parts || l.takeoff ? (<>
                        <td className="p-1 text-xs font-bold text-[#0d47c9]" colSpan={2}>{l.parts ? 'Theo cấu thành' : 'Theo bóc khối lượng'}</td>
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
                    {l.takeoff && (
                      <tr><td colSpan={8} className="p-1 pb-3">
                        <TakeoffMeasures row={i + 1} value={l.takeoff} disabled={locked} onChange={takeoff => patchLine(l.id, { takeoff })} />
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">Thành tiền = số lượng × dài × rộng/cao × đơn giá. Để trống kích thước thì không nhân.</p>
          {!locked && (
            <div className="flex flex-wrap gap-2">
              {(byUnit || (!byParts && !byTakeoff)) && <button type="button" className={BTN} onClick={() => patch({ lines: [...draft.lines, newLine(draft.lines.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm dòng</button>}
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
              <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => { const id = draft.existing!.id; open(null); setTab('contract'); setContractId(id); }}>Hợp đồng</button>
            )}
            <button type="button" className={BTN} disabled={busy} onClick={close}>Đóng</button>
            {!locked && <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={save}>Lưu báo giá</button>}
          </div>
        </div>
      ) : loadError ? (
        <div className={CARD}>
          <p role="alert" className="text-sm font-bold text-red-700">{loadError}</p>
          <button type="button" className={`${BTN} mt-3`} onClick={reload}>Tải lại</button>
        </div>
      ) : !quotes ? (
        <div className={CARD}><MiniLoader label="Đang tải" /></div>
      ) : (
        <div className={`${CARD} space-y-2`}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold">Báo giá của dự án</p>
            {!methodMissing && <button type="button" className={BTN_PRIMARY} onClick={() => open(emptyQuote(sector))}><Plus className="w-3.5 h-3.5" /> Lập báo giá</button>}
          </div>
          {methodMissing && <p className="text-sm font-bold text-amber-700">Lĩnh vực này chưa chọn cách tính nào; vào "Sửa lĩnh vực" để chọn.</p>}
          {mainQuotes(quotes).length === 0 && legacyQuotes.length === 0 && <p className="text-sm text-slate-500">Dự án chưa có báo giá.</p>}
          {mainQuotes(quotes).map(q => (
            <div key={q.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2">
              <div>
                <p className="text-sm font-bold">{q.code}</p>
                <p className="text-xs text-slate-500">{q.date}{q.creatorName ? ` · ${q.creatorName}` : ''}</p>
              </div>
              <div className="flex items-center gap-3">
                {q.config?.vatIncluded && <span className="text-xs text-slate-500">Đã gồm VAT</span>}
                <span className="text-sm font-black">{money(q.totalAmount || 0)}</span>
                <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${q.contractApproved || q.isApproved ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
                  {q.contractApproved ? 'Đã duyệt hợp đồng' : q.isApproved ? 'Đã duyệt báo giá' : 'Chờ duyệt'}
                </span>
                <button type="button" className={BTN} onClick={() => open(draftFromQuote(q))}>Mở</button>
                <button type="button" className={BTN} onClick={() => { setMessage(''); setPrintId(q.id); }}>Bản in</button>
                {q.isApproved && <button type="button" className={BTN} onClick={() => { setMessage(''); setTab('contract'); setContractId(q.id); }}>Hợp đồng</button>}
              </div>
            </div>
          ))}
          {legacyKey && legacyQuotes.length > 0 && (
            <section aria-label="Hồ sơ lập ở lĩnh vực cũ" className="space-y-2 border-t border-slate-200 pt-3">
              <p className="text-sm font-bold">Hồ sơ lập ở lĩnh vực cũ ({BUILTIN_SECTORS[legacyKey].name})</p>
              <p className="text-xs text-slate-500">Giữ nguyên số liệu. Xem, in báo giá và hợp đồng ở màn hồ sơ cũ.</p>
              {legacyQuotes.map(q => (
                <div key={q.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <div>
                    <p className="text-sm font-bold">{q.code}</p>
                    <p className="text-xs text-slate-500">{q.date}{q.creatorName ? ` · ${q.creatorName}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-black">{money(contractFinalValue(q))}</span>
                    <span className="text-xs text-slate-500">{q.contractApproved ? 'Đã duyệt hợp đồng' : q.isApproved ? 'Đã duyệt báo giá' : 'Chờ duyệt'}</span>
                    <button type="button" className={BTN} disabled={!canOpenLegacy(legacyKey)} title={canOpenLegacy(legacyKey) ? undefined : 'Bạn chưa được cấp quyền xem hồ sơ lĩnh vực cũ'}
                      onClick={() => window.dispatchEvent(new CustomEvent('hl-switch-tab', { detail: { tab: BUILTIN_SECTORS[legacyKey].quoteTab, quotesSubTab: 'archive', projectId, docType: q.contractApproved ? 'contract' : 'quote' } }))}>
                      Mở ở màn cũ</button>
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
      </>)}
    </div>
  );
}
