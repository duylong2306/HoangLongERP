/**
 * Trình khởi tạo / sửa lĩnh vực: 5 bước. Chỉ ghi vào CSDL khi bấm "Lưu lĩnh vực" ở bước cuối.
 * Giao diện theo chuẩn LoLo (class `lolo-ui` ở DemoOffice để không bị lớp giao diện cũ đè màu).
 */
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import MiniLoader from '../../components/MiniLoader';
import RichTextEditor from '../../components/RichTextEditor';
import { getDefaultColumns } from '../../lib/kanbanLogic';
import { BUILTIN_SECTORS, BUILTIN_SECTOR_KEYS } from './registry';
import {
  CALC_METHODS, RATE_FIELDS, SUGGESTED_DOCS, copyColumns, newColumn, starterColumns, suggestAbbr, validateDraft,
  type CustomSector, type SectorDraft,
} from './model';
import { isBuiltinSource, saveDraft, type SectorStore } from './store';
import TermsEditor from './TermsEditor';
import { CONTRACT_VARIABLES, DEFAULT_CONTRACT_TEMPLATE } from './contractTemplate';
import { QUOTE_VARIABLES } from './contractVariables';
import { DEFAULT_QUOTE_TEMPLATE } from './quoteTemplate';
import { emptyTerms, isEmptyTerms } from './terms';
import { loadLegacyContractTemplate } from './legacyContract';

/** Mẫu chỉ có thẻ trống (<p><br></p>) coi như chưa soạn */
const hasText = (html?: string) => !!html && html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0;

export const BTN = 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:border-[#bcd0ff] hover:bg-[#e8efff] hover:text-[#0d47c9] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
export const BTN_PRIMARY = 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 py-2 rounded-xl border border-[#0d47c9] bg-[#0d47c9] text-xs font-bold text-white hover:bg-[#0a3aa8] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
export const CARD = 'bg-white border border-slate-200 rounded-2xl p-4';
const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9]';
const LABEL = 'block text-xs font-bold text-slate-600 mb-1';

const STEPS = ['Thông tin', 'Cột Kanban', 'Báo giá', 'Hồ sơ', 'Điều khoản & hợp đồng', 'Xem lại'];

interface Props {
  store: SectorStore;
  initial: SectorDraft;
  existing: CustomSector[];
  onDone: (savedKey?: string) => void;   // không có mã = đã hủy
  isColumnInUse?: (columnId: string) => boolean;
  onDirty?: () => void;   // người dùng vừa sửa gì đó
}

export default function SectorWizard({ store, initial, existing, onDone, onDirty, isColumnInUse }: Props) {
  const [draft, setDraft] = useState<SectorDraft>(initial);
  const [step, setStep] = useState(0);
  const [copyFrom, setCopyFrom] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const isNew = !initial.key;

  const patch = (changes: Partial<SectorDraft>) => { setDraft(d => ({ ...d, ...changes })); setErrors([]); onDirty?.(); };

  /* Đổi nguồn sao chép → thay bộ cột của bản nháp */
  const changeSource = async (source: string) => {
    setCopyFrom(source);
    setNote('');
    if (!isBuiltinSource(source)) { patch({ columns: starterColumns(), legacyKey: undefined }); return; }
    setBusy(true);
    try {
      const saved = await store.getColumns(source);
      if (!saved?.length) setNote('Không thấy cột đã lưu của lĩnh vực này, đang dùng bộ cột mặc định. Kiểm tra lại ở bước 2.');
      patch({ columns: copyColumns(saved?.length ? saved : getDefaultColumns()), legacyKey: source });
    } catch {
      setNote('Không tải được cột để sao chép. Thử chọn lại.');
      setCopyFrom('');
    } finally { setBusy(false); }
  };

  const moveColumn = (i: number, by: number) => {
    const columns = [...draft.columns];
    const [col] = columns.splice(i, 1);
    columns.splice(i + by, 0, col);
    patch({ columns });
  };

  /* Lấy mẫu hợp đồng công ty đã lưu ở Hồ Sơ cũ (lĩnh vực gốc) vào ô soạn để sửa riêng cho lĩnh vực này */
  const pullLegacyTemplate = async () => {
    if (!draft.legacyKey) return;
    setBusy(true);
    setNote('');
    try {
      const html = await loadLegacyContractTemplate(draft.legacyKey);
      if (html) patch({ contractTemplate: html });
      else setNote(`Hồ Sơ ${BUILTIN_SECTORS[draft.legacyKey].name} chưa lưu mẫu hợp đồng riêng, nên chưa có gì để lấy. Dùng "Chèn mẫu có sẵn để sửa".`);
    } finally { setBusy(false); }
  };

  const submit = async () => {
    // Điều khoản trống / mẫu hợp đồng chỉ có thẻ trống thì không lưu (để lĩnh vực dùng mẫu chung)
    const clean: SectorDraft = { ...draft, terms: isEmptyTerms(draft.terms) ? undefined : draft.terms, contractTemplate: hasText(draft.contractTemplate) ? draft.contractTemplate : undefined, quoteTemplate: hasText(draft.quoteTemplate) ? draft.quoteTemplate : undefined };
    const found = validateDraft(clean, existing);
    if (found.length) { setErrors(found); return; }
    setDraft(clean);   // giữ cùng một đối tượng để saveDraft nhớ được mã lĩnh vực khi lưu dở
    setBusy(true);
    setErrors([]);
    try {
      const saved = await saveDraft(store, clean);
      onDone(saved.key);
    } catch (e: any) {
      setErrors([e?.message || 'Không lưu được lĩnh vực.']);
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {STEPS.map((name, i) => (
          <button key={name} type="button" aria-current={i === step ? 'step' : undefined} className={i === step ? BTN_PRIMARY : BTN} onClick={() => setStep(i)}>
            {i + 1}. {name}
          </button>
        ))}
      </div>

      <div className={CARD}>
        {step === 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL} htmlFor="sector_name">Tên lĩnh vực</label>
              <input id="sector_name" className={INPUT} value={draft.name} placeholder="Ví dụ: Rèm cửa, Cảnh quan"
                onChange={e => patch({
                  name: e.target.value,
                  // Ký hiệu tự gợi ý theo tên cho tới khi người dùng tự sửa
                  abbr: draft.abbr === suggestAbbr(draft.name) ? suggestAbbr(e.target.value) : draft.abbr,
                })} />
            </div>
            <div>
              <label className={LABEL} htmlFor="sector_abbr">Ký hiệu viết tắt</label>
              <input id="sector_abbr" className={INPUT} value={draft.abbr} maxLength={4} placeholder="RC"
                onChange={e => patch({ abbr: e.target.value.toUpperCase() })} />
            </div>
            {isNew && (
              <div className="sm:col-span-2">
                <label className={LABEL} htmlFor="sector_copy">Bắt đầu từ</label>
                <select id="sector_copy" className={INPUT} value={copyFrom} disabled={busy} onChange={e => changeSource(e.target.value)}>
                  <option value="">Tạo mới từ đầu</option>
                  {BUILTIN_SECTOR_KEYS.map(k => <option key={k} value={k}>Sao chép cột Kanban từ {BUILTIN_SECTORS[k].name}</option>)}
                </select>
                <p className="mt-1 text-xs text-slate-500">Sao chép giữ nguyên cột và quy trình tự động, thuận tiện khi chuyển dữ liệu sau này.</p>
                {note && <p className="mt-1 text-xs font-bold text-amber-700">{note}</p>}
              </div>
            )}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-2">
            {draft.columns.map((c, i) => (
              <div key={c.id} className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-xs font-bold text-slate-500">{i + 1}</span>
                <input className={INPUT} aria-label={`Tên cột ${i + 1}`} value={c.name}
                  onChange={e => patch({ columns: draft.columns.map(o => (o.id === c.id ? { ...o, name: e.target.value } : o)) })} />
                <button type="button" className={BTN} title="Đưa lên" aria-label={`Đưa cột ${i + 1} lên`} disabled={i === 0} onClick={() => moveColumn(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></button>
                <button type="button" className={BTN} title="Đưa xuống" aria-label={`Đưa cột ${i + 1} xuống`} disabled={i === draft.columns.length - 1} onClick={() => moveColumn(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></button>
                {/* Xóa cột đang có dự án sẽ làm thẻ rơi về cột đầu nên chặn */}
                <button type="button" className={BTN} title={isColumnInUse?.(c.id) ? 'Cột đang có dự án, chuyển dự án sang cột khác trước' : 'Xóa cột'} aria-label={`Xóa cột ${i + 1}`}
                  disabled={draft.columns.length === 1 || !!isColumnInUse?.(c.id)}
                  onClick={() => patch({ columns: draft.columns.filter(o => o.id !== c.id) })}><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
            <button type="button" className={BTN} onClick={() => patch({ columns: [...draft.columns, newColumn('', draft.columns.length)] })}>
              <Plus className="w-3.5 h-3.5" /> Thêm cột
            </button>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-3">
              {CALC_METHODS.map(m => (
                <label key={m.key} className="flex gap-2 rounded-xl border border-slate-200 p-3 cursor-pointer">
                  <input type="checkbox" checked={draft.methods.includes(m.key)}
                    onChange={e => patch({ methods: e.target.checked ? [...draft.methods, m.key] : draft.methods.filter(x => x !== m.key) })} />
                  <span><b className="text-sm">{m.name}</b><span className="block text-xs text-slate-500">{m.desc}</span></span>
                </label>
              ))}
            </div>
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
              {RATE_FIELDS.map(f => (
                <div key={f.key}>
                  <label className={LABEL} htmlFor={`rate_${f.key}`}>{f.name}</label>
                  <input id={`rate_${f.key}`} type="number" min={0} max={100} step="any" className={INPUT} value={draft.rates[f.key]}
                    onChange={e => patch({ rates: { ...draft.rates, [f.key]: Number(e.target.value) } })} />
                </div>
              ))}
            </div>
            {/* Tỷ lệ ở đây chỉ là giá trị điền sẵn, từng báo giá vẫn sửa được. */}
            <p className="text-xs text-slate-500">Các tỷ lệ này được điền sẵn khi lập báo giá; trên từng báo giá vẫn sửa được.</p>
          </div>
        )}

        {step === 3 && (
          <div>
            <p className="text-sm font-bold mb-2">Mỗi dự án của lĩnh vực này cần lưu những hồ sơ nào?</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {/* Gồm cả hồ sơ đã lưu trước đó không nằm trong gợi ý, để không bị mất khi sửa */}
              {[...new Set([...SUGGESTED_DOCS, ...draft.docs])].map(name => (
                <label key={name} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={draft.docs.includes(name)}
                    onChange={e => patch({ docs: e.target.checked ? [...draft.docs, name] : draft.docs.filter(x => x !== name) })} />
                  {name}
                </label>
              ))}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-bold mb-1">Điều khoản & tiến độ thanh toán mặc định</p>
              <p className="mb-2 text-xs text-slate-500">Điền sẵn vào mỗi báo giá mới của lĩnh vực này; từng báo giá vẫn sửa được. In vào báo giá và tự điền vào hợp đồng.</p>
              <TermsEditor value={draft.terms ?? emptyTerms()} idPrefix="sector_terms" onChange={terms => patch({ terms })} />
            </div>

            <div className="border-t border-slate-200 pt-3">
              <p className="text-sm font-bold mb-1">Mẫu hợp đồng</p>
              {!hasText(draft.contractTemplate) ? (
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">
                    {draft.legacyKey
                      ? `Đang kế thừa mẫu hợp đồng của Hồ Sơ ${BUILTIN_SECTORS[draft.legacyKey].name} (nếu công ty đã lưu mẫu ở đó, chưa có thì dùng mẫu chung của hệ thống). Muốn sửa riêng cho lĩnh vực này, lấy mẫu về rồi sửa.`
                      : 'Đang dùng mẫu hợp đồng chung của hệ thống. Muốn có hợp đồng riêng cho lĩnh vực này, chèn mẫu có sẵn rồi sửa theo ý.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {draft.legacyKey && <button type="button" className={BTN} disabled={busy} onClick={pullLegacyTemplate}>Lấy mẫu từ Hồ Sơ {BUILTIN_SECTORS[draft.legacyKey].name} để sửa</button>}
                    <button type="button" className={BTN} onClick={() => patch({ contractTemplate: DEFAULT_CONTRACT_TEMPLATE })}>Chèn mẫu có sẵn để sửa</button>
                  </div>
                  {note && <p className="text-xs font-bold text-amber-700">{note}</p>}
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">Viết <b>{'{{TEN_BIEN}}'}</b> ở chỗ cần điền số liệu; khi lập hợp đồng hệ thống tự thay bằng dữ liệu thật. Bấm vào chỗ cần chèn trong mẫu, rồi bấm tên biến bên dưới.</p>
                  <RichTextEditor value={draft.contractTemplate || ''} onChange={html => patch({ contractTemplate: html })} editorHeightClassName="min-h-[320px] max-h-[520px]" />
                  <div className="flex flex-wrap gap-1.5" aria-label="Các biến có thể chèn">
                    {CONTRACT_VARIABLES.map(v => (
                      // onMouseDown + preventDefault để ô soạn thảo không mất con trỏ khi bấm
                      <button key={v.name} type="button" title={v.desc} className="rounded-lg border border-[#bcd0ff] bg-[#e8efff] px-2 py-1 text-[11px] font-bold text-[#0d47c9] hover:bg-[#d8e5ff]"
                        onMouseDown={e => { e.preventDefault(); document.execCommand('insertText', false, `{{${v.name}}}`); }}>
                        {`{{${v.name}}}`}
                      </button>
                    ))}
                  </div>
                  <button type="button" className={BTN} onClick={() => { if (window.confirm('Bỏ mẫu riêng và dùng lại mẫu chung của hệ thống?')) patch({ contractTemplate: undefined }); }}>Dùng lại mẫu chung</button>
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 pt-3">
              <p className="text-sm font-bold mb-1">Mẫu bản in báo giá</p>
              {!hasText(draft.quoteTemplate) ? (
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">Đang dùng mẫu bản in báo giá chung của hệ thống. Muốn bản in riêng cho lĩnh vực này, chèn mẫu có sẵn rồi sửa theo ý.</p>
                  <button type="button" className={BTN} onClick={() => patch({ quoteTemplate: DEFAULT_QUOTE_TEMPLATE })}>Chèn mẫu bản in có sẵn để sửa</button>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">Cách dùng giống mẫu hợp đồng: viết <b>{'{{TEN_BIEN}}'}</b> hoặc bấm tên biến bên dưới để chèn. Các biến bắt đầu bằng KHOI_ là cả khối dựng sẵn (chỉ in dòng có dữ liệu).</p>
                  <RichTextEditor value={draft.quoteTemplate || ''} onChange={html => patch({ quoteTemplate: html })} editorHeightClassName="min-h-[260px] max-h-[460px]" />
                  <div className="flex flex-wrap gap-1.5" aria-label="Các biến chèn được vào mẫu bản in báo giá">
                    {QUOTE_VARIABLES.map(v => (
                      <button key={v.name} type="button" title={v.desc} className="rounded-lg border border-[#bcd0ff] bg-[#e8efff] px-2 py-1 text-[11px] font-bold text-[#0d47c9] hover:bg-[#d8e5ff]"
                        onMouseDown={e => { e.preventDefault(); document.execCommand('insertText', false, `{{${v.name}}}`); }}>
                        {`{{${v.name}}}`}
                      </button>
                    ))}
                  </div>
                  <button type="button" className={BTN} onClick={() => { if (window.confirm('Bỏ mẫu bản in riêng và dùng lại mẫu chung của hệ thống?')) patch({ quoteTemplate: undefined }); }}>Dùng lại mẫu bản in chung</button>
                </div>
              )}
            </div>
          </div>
        )}

        {step === 5 && (
          <dl className="grid gap-2 text-sm sm:grid-cols-[160px_1fr]">
            <dt className="font-bold text-slate-500">Tên lĩnh vực</dt><dd>{draft.name || '(chưa đặt tên)'} ({draft.abbr || '—'})</dd>
            <dt className="font-bold text-slate-500">Cột Kanban</dt><dd>{draft.columns.map(c => c.name || '(trống)').join(' → ')}</dd>
            <dt className="font-bold text-slate-500">Cách tính</dt><dd>{CALC_METHODS.filter(m => draft.methods.includes(m.key)).map(m => m.name).join(', ') || '—'}</dd>
            <dt className="font-bold text-slate-500">Hồ sơ cần lưu</dt><dd>{draft.docs.join(', ') || 'Không yêu cầu'}</dd>
            <dt className="font-bold text-slate-500">Đợt thanh toán</dt><dd>{draft.terms?.payments.length ? draft.terms.payments.map(p => `${p.label || '(chưa đặt tên)'} ${p.percent}%`).join(' → ') : 'Chưa đặt'}</dd>
            <dt className="font-bold text-slate-500">Mẫu bản in báo giá</dt><dd>{hasText(draft.quoteTemplate) ? 'Mẫu riêng của lĩnh vực' : 'Mẫu chung của hệ thống'}</dd>
            <dt className="font-bold text-slate-500">Mẫu hợp đồng</dt><dd>{hasText(draft.contractTemplate) ? 'Mẫu riêng của lĩnh vực' : draft.legacyKey ? `Kế thừa mẫu Hồ Sơ ${BUILTIN_SECTORS[draft.legacyKey].name}` : 'Mẫu chung của hệ thống'}</dd>
            {draft.legacyKey && (<><dt className="font-bold text-slate-500">Sao chép từ</dt><dd>{BUILTIN_SECTORS[draft.legacyKey].name}</dd></>)}
          </dl>
        )}
      </div>

      {errors.length > 0 && (
        <ul role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">
          {errors.map(e => <li key={e}>{e}</li>)}
        </ul>
      )}

      <div className="flex items-center justify-between gap-2">
        <button type="button" className={BTN} disabled={busy} onClick={() => onDone()}>Hủy</button>
        <div className="flex items-center gap-2">
          {busy && <MiniLoader label="Đang xử lý" />}
          {step > 0 && <button type="button" className={BTN} onClick={() => setStep(step - 1)}>Quay lại</button>}
          {step < STEPS.length - 1
            ? <button type="button" className={BTN_PRIMARY} onClick={() => setStep(step + 1)}>Tiếp tục</button>
            : <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={submit}>Lưu lĩnh vực</button>}
        </div>
      </div>
    </div>
  );
}
