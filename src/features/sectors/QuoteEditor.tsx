/**
 * MÀN SOẠN BÁO GIÁ của lĩnh vực tự tạo: đầu trang (dự án, khách, trạng thái) → hạng mục → điều khoản và tổng tiền
 * → thanh thao tác bám đáy. Chỉ lo hiển thị; tính tiền, lưu, duyệt nằm ở QuoteOffice và quoteModel.
 */
import React from 'react';
import { ArrowLeft, Copy, Plus, Trash2 } from 'lucide-react';
import type { Customer, Project } from '../../types';
import MiniLoader from '../../components/MiniLoader';
import CompositionParts from './CompositionParts';
import SheetInputs from './SheetInputs';
import TakeoffBoard from './TakeoffBoard';
import TermsEditor from './TermsEditor';
import MoneyInput from './MoneyInput';
import { formatNumber } from './engines/money';
import { lineTotal, toNumber, type UnitLine } from './engines/unitPrice';
import { defaultHeSo, newCompositionLine, newLine, newSheetLine, newTakeoffLine, type QuoteDraft } from './quoteModel';
import type { CustomSector } from './model';
import type { TemplateShelf } from './takeoffTemplates';
import { BTN, BTN_BACK, BTN_PRIMARY, CARD } from './SectorWizard';

const INPUT = 'w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#e8efff] disabled:bg-slate-50 disabled:text-slate-600';
const NUM = `${INPUT} text-right`;
const LABEL = 'block text-[11px] font-bold text-slate-500 mb-1';
const ICON = 'inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-[#e8efff] hover:text-[#0d47c9] cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed';
const ADD = 'inline-flex items-center gap-1.5 rounded-xl border border-dashed border-[#bcd0ff] bg-white px-3.5 py-2 text-xs font-bold text-[#0d47c9] hover:bg-[#e8efff] cursor-pointer';
// Lưới dòng nhập tay: màn rộng xếp một hàng thẳng cột, màn hẹp xuống hai cột
const ROW = 'grid grid-cols-2 gap-2 lg:grid-cols-[minmax(0,1fr)_80px_90px_80px_80px_130px_140px_72px] lg:items-center';
const money = (n: number) => `${formatNumber(n)} đ`;

export interface QuoteEditorProps {
  draft: QuoteDraft;
  sector: CustomSector;
  project: Project;
  customer?: Customer;
  locked: boolean;
  totals: { subtotal: number; discount: number; vat: number; total: number };
  errors: string[];
  busy: boolean;
  dirty: boolean;
  canApproveQuote: boolean;
  shelf: TemplateShelf;
  patch: (changes: Partial<QuoteDraft>) => void;
  patchLine: (id: string, changes: Partial<UnitLine>) => void;
  duplicate: (line: UnitLine) => void;
  save: () => void;
  close: () => void;
  setApproval: (approve: boolean) => void;
  onPrint: () => void;
  onContract: () => void;
}

export default function QuoteEditor(p: QuoteEditorProps) {
  const { draft, sector, project, customer, locked, totals, errors, busy, dirty, patch, patchLine } = p;
  const byUnit = sector.methods.includes('unit');
  const byParts = sector.methods.includes('composition');
  const byTakeoff = sector.methods.includes('takeoff');
  const bySheet = sector.methods.includes('sheet');
  const rows = draft.lines.filter(l => !l.takeoff);
  const manual = rows.some(l => !l.sheet);
  // Toàn dòng nhập tay thì dùng chung một hàng tiêu đề cột; lẫn với bảng tính thì mỗi dòng tự mang nhãn
  const shared = rows.every(l => !l.parts && !l.sheet);
  const rowLabel = `${LABEL} ${shared ? 'lg:hidden' : ''}`;
  const approved = !!draft.existing?.isApproved;

  const actions = (line: UnitLine, n: number) => !locked && (
    <div className="ml-auto flex justify-end gap-1">
      <button type="button" className={ICON} aria-label={`Nhân bản dòng ${n}`} title="Nhân bản hạng mục" onClick={() => p.duplicate(line)}><Copy className="w-4 h-4" /></button>
      <button type="button" className={ICON} aria-label={`Xóa dòng ${n}`} title="Xóa hạng mục" disabled={draft.lines.length === 1}
        onClick={() => patch({ lines: draft.lines.filter(x => x.id !== line.id) })}><Trash2 className="w-4 h-4" /></button>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-3`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-black text-slate-900">{draft.existing ? draft.existing.code : 'Báo giá mới'} · {project.name}</h2>
            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${locked ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
              {locked ? 'Đã duyệt, chỉ xem' : draft.existing ? 'Chờ duyệt' : 'Chưa lưu'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {customer && <><b className="text-slate-700">{customer.name}</b>{customer.phone ? ` · ${customer.phone}` : ''} · </>}{sector.name}
          </p>
        </div>
        <button type="button" className={BTN_BACK} disabled={busy} onClick={p.close}><ArrowLeft size={14} /> Đóng</button>
      </div>

      <section aria-label="Hạng mục báo giá" className={`${CARD} space-y-3`}>
        <p className="text-sm font-black text-slate-900">Hạng mục <span className="ml-1 rounded-full bg-[#e8efff] px-2 py-0.5 text-[11px] text-[#0d47c9]">{draft.lines.length}</span></p>

        {shared && rows.length > 0 && (
          <div className={`${ROW} hidden! lg:grid! px-3 text-[11px] font-bold text-slate-500`} aria-hidden="true">
            <span className="pl-9">Hạng mục</span><span>Đơn vị</span><span className="text-right">Số lượng</span><span className="text-right">Dài</span>
            <span className="text-right">Rộng/Cao</span><span className="text-right">Đơn giá</span><span className="text-right">Thành tiền</span><span />
          </div>
        )}

        {draft.lines.map((l, i) => {
          if (l.takeoff) return null;
          const n = i + 1;
          const computed = !!(l.parts || l.sheet);   // đơn giá do máy tính
          const badge = <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#e8efff] text-xs font-black text-[#0d47c9]">{n}</span>;
          const name = <input className={`${INPUT} font-bold`} placeholder="Tên hạng mục" aria-label={`Hạng mục dòng ${n}`} value={l.name} disabled={locked} onChange={e => patchLine(l.id, { name: e.target.value })} />;
          const unit = <input className={INPUT} placeholder="ĐVT" aria-label={`Đơn vị dòng ${n}`} value={l.unit} disabled={locked} onChange={e => patchLine(l.id, { unit: e.target.value })} />;
          const amount = <p className="text-right text-sm font-black text-[#0d47c9] whitespace-nowrap">{money(lineTotal(l))}</p>;
          return (
            <div key={l.id} className="rounded-2xl border border-slate-200 p-3 space-y-3">
              {computed ? (
                <div className="flex flex-wrap items-center gap-2">
                  {badge}
                  <div className="min-w-48 flex-1">{name}</div>
                  <div className="w-20">{unit}</div>
                  <p className="text-xs text-slate-500 whitespace-nowrap">
                    <span data-testid={l.sheet ? `qty-${n}` : undefined} className="font-bold text-slate-700">{formatNumber(toNumber(l.qty))}</span> × <span data-testid={`unit-price-${n}`} className="font-bold text-slate-700">{money(toNumber(l.unitPrice))}</span>
                  </p>
                  <div className="ml-auto min-w-32">{amount}</div>
                  {actions(l, n)}
                </div>
              ) : (
                <div className={ROW}>
                  <div className="col-span-2 flex items-center gap-2 lg:col-span-1">{badge}{name}</div>
                  <label className="block"><span className={rowLabel}>Đơn vị</span>{unit}</label>
                  <label className="block"><span className={rowLabel}>Số lượng</span>
                    <input className={NUM} inputMode="decimal" aria-label={`Số lượng dòng ${n}`} value={l.qty} disabled={locked} onChange={e => patchLine(l.id, { qty: e.target.value })} /></label>
                  {([['length', 'Dài', 'Dài'], ['width', 'Rộng', 'Rộng/Cao']] as const).map(([key, aria, label]) => (
                    <label key={key} className="block"><span className={rowLabel}>{label}</span>
                      <input className={NUM} inputMode="decimal" aria-label={`${aria} dòng ${n}`} value={l[key]} disabled={locked} onChange={e => patchLine(l.id, { [key]: e.target.value })} /></label>
                  ))}
                  <label className="block"><span className={rowLabel}>Đơn giá</span>
                    <MoneyInput className={NUM} aria-label={`Đơn giá dòng ${n}`} value={l.unitPrice} disabled={locked} onChange={unitPrice => patchLine(l.id, { unitPrice })} /></label>
                  <div className={`self-end pb-2 ${shared ? 'lg:self-center lg:pb-0' : ''}`}>{amount}</div>
                  <div className={`self-end ${shared ? 'lg:self-center' : 'pb-1'}`}>{actions(l, n)}</div>
                </div>
              )}
              {l.parts && <CompositionParts row={n} parts={l.parts} defaultWastage={sector.rates.wastage} disabled={locked} onChange={parts => patchLine(l.id, { parts })} />}
              {l.sheet && <SheetInputs row={n} value={l.sheet} disabled={locked} onChange={sheet => patchLine(l.id, { sheet })} />}
            </div>
          );
        })}

        {manual && <p className="text-[11px] text-slate-400">Dòng nhập tay: thành tiền = số lượng × dài × rộng/cao × đơn giá. Để trống kích thước thì không nhân.</p>}

        {draft.lines.some(l => l.takeoff) && (
          <TakeoffBoard lines={draft.lines} disabled={locked} defaultHeSo={defaultHeSo(sector)} sectorKey={sector.key} shelf={p.shelf}
            title={draft.existing?.code || project.name} onChange={lines => patch({ lines })} onDuplicate={p.duplicate} />
        )}

        {!locked && (
          <div className="flex flex-wrap gap-2">
            {bySheet && (sector.sheets && sector.sheets.length > 1 ? (
              <select aria-label="Thêm dòng theo công thức" className={ADD} value=""
                onChange={e => { const chosen = sector.sheets!.find(x => x.id === e.target.value); if (chosen) patch({ lines: [...draft.lines, newSheetLine(sector, draft.lines.length, chosen)] }); }}>
                <option value="">+ Thêm dòng theo công thức…</option>{sector.sheets.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            ) : <button type="button" className={ADD} onClick={() => patch({ lines: [...draft.lines, newSheetLine(sector, draft.lines.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm dòng bảng tính</button>)}
            {(byUnit || (!byParts && !byTakeoff && !bySheet)) && <button type="button" className={ADD} onClick={() => patch({ lines: [...draft.lines, newLine(draft.lines.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm dòng</button>}
            {byParts && <button type="button" className={ADD} onClick={() => patch({ lines: [...draft.lines, newCompositionLine(sector.rates.wastage, draft.lines.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm hạng mục cấu thành</button>}
            {byTakeoff && <button type="button" className={ADD} onClick={() => patch({ lines: [...draft.lines, newTakeoffLine([...draft.lines].reverse().find(x => x.takeoff)?.takeoff?.section, defaultHeSo(sector), draft.lines.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm hạng mục bóc khối lượng</button>}
          </div>
        )}

        {draft.lines.some(l => l.parts) && (
          <div className="rounded-2xl bg-slate-50 p-3">
            <div className="grid grid-cols-3 gap-2 sm:max-w-md">
              {([['labor', 'Nhân công %'], ['general', 'Chi phí chung %'], ['profit', 'Lợi nhuận %']] as const).map(([key, label]) => (
                <div key={key}><label className={LABEL} htmlFor={`quote_${key}`}>{label}</label>
                  <input id={`quote_${key}`} className={NUM} inputMode="decimal" disabled={locked} value={draft.rates?.[key] ?? '0'}
                    onChange={e => patch({ rates: { labor: '0', general: '0', profit: '0', ...draft.rates, [key]: e.target.value } })} /></div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">Đơn giá = giá gốc cộng ba tỷ lệ trên. Bản in gửi khách không hiện cấu thành và các tỷ lệ này.</p>
          </div>
        )}
      </section>

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Điều khoản điền sẵn theo mặc định của lĩnh vực; sửa riêng từng báo giá. In vào báo giá và tự điền vào hợp đồng. */}
        <section className={`${CARD} space-y-3`}>
          <p className="text-sm font-black text-slate-900">Điều khoản & tiến độ thanh toán</p>
          <TermsEditor value={draft.terms} disabled={locked} total={totals.total} withDates idPrefix="quote_terms" onChange={terms => patch({ terms })} />
          <div><label className={LABEL} htmlFor="quote_notes">Ghi chú (có in trên báo giá)</label>
            <textarea id="quote_notes" rows={3} className={INPUT} value={draft.notes} disabled={locked} onChange={e => patch({ notes: e.target.value })} /></div>
        </section>

        <aside aria-label="Tổng tiền" className={`${CARD} space-y-3 xl:sticky xl:top-3`}>
          <p className="text-sm font-black text-slate-900">Tổng tiền</p>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={LABEL} htmlFor="quote_discount">Chiết khấu %</label>
              <input id="quote_discount" className={NUM} inputMode="decimal" value={draft.discount} disabled={locked} onChange={e => patch({ discount: e.target.value })} /></div>
            <div><label className={LABEL} htmlFor="quote_vat">VAT %</label>
              <input id="quote_vat" className={NUM} inputMode="decimal" value={draft.vatIncluded ? '0' : draft.vat} disabled={locked || draft.vatIncluded} onChange={e => patch({ vat: e.target.value })} /></div>
          </div>
          <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
            <input type="checkbox" className="h-4 w-4 accent-[#0d47c9]" checked={!!draft.vatIncluded} disabled={locked} onChange={e => patch({ vatIncluded: e.target.checked })} />
            Giá đã bao gồm VAT (không tính thêm VAT)
          </label>
          <dl className="grid grid-cols-2 gap-y-1.5 border-t border-slate-100 pt-3 text-sm text-slate-600">
            <dt>Cộng hạng mục</dt><dd className="text-right text-slate-900">{money(totals.subtotal)}</dd>
            <dt>Chiết khấu</dt><dd className="text-right text-slate-900">− {money(totals.discount)}</dd>
            <dt>VAT</dt><dd className="text-right text-slate-900">{draft.vatIncluded ? 'Đã gồm trong giá' : money(totals.vat)}</dd>
          </dl>
          <div className="rounded-xl bg-[#e8efff] border border-[#bcd0ff] px-3 py-2.5">
            <p className="text-[11px] font-bold text-[#0d47c9]">Tổng cộng</p>
            <p className="text-right text-xl font-black text-[#0d47c9]" data-testid="quote-total">{money(totals.total)}</p>
          </div>
        </aside>
      </div>

      {errors.length > 0 && (
        <ul role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{errors.map(e => <li key={e}>{e}</li>)}</ul>
      )}

      {/* Thanh thao tác bám đáy: luôn thấy tổng tiền và nút lưu dù báo giá dài. Điện thoại cuộn cả trang nên thanh nằm cuối trang. */}
      <div className="md:sticky md:bottom-0 z-30 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#bcd0ff] bg-white/95 px-4 py-3 shadow-lg">
        <p className="text-xs font-bold text-slate-500">Tổng cộng <span className="ml-1 text-lg font-black text-[#0d47c9]">{money(totals.total)}</span></p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {busy && <MiniLoader label="Đang lưu" />}
          {draft.existing && !locked && p.canApproveQuote && (
            <button type="button" className={BTN} disabled={busy || dirty} title={dirty ? 'Lưu báo giá trước khi duyệt' : undefined} onClick={() => p.setApproval(true)}>Duyệt báo giá</button>
          )}
          {/* Bản in lấy từ bản ĐÃ LƯU, nên còn sửa dở thì khóa */}
          {draft.existing && <button type="button" className={BTN} disabled={busy || dirty} title={dirty ? 'Lưu báo giá trước khi in' : undefined} onClick={p.onPrint}>Bản in</button>}
          {approved && !draft.existing!.contractApproved && p.canApproveQuote && (
            <button type="button" className={BTN} disabled={busy} onClick={() => p.setApproval(false)}>Hủy duyệt báo giá</button>
          )}
          {approved && <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={p.onContract}>Hợp đồng</button>}
          {!locked && <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={p.save}>Lưu báo giá</button>}
        </div>
      </div>
    </div>
  );
}
