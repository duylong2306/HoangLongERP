/**
 * HỢP ĐỒNG của một báo giá đã duyệt (lĩnh vực tự tạo): xem, sửa bản in, duyệt / hủy duyệt, in, xuất Word.
 * Duyệt hợp đồng = giá trị báo giá được tính vào hợp đồng của dự án và Công Nợ Thu.
 */
import React, { useEffect, useState } from 'react';
import MiniLoader from '../../components/MiniLoader';
import RichTextEditor from '../../components/RichTextEditor';
import { sanitizeHTML } from '../../lib/sanitize';
import { exportHtmlToWord } from '../../lib/wordExport';
import type { ArchivedQuote } from '../../types';
import { formatNumber } from './engines/money';
import { buildContractHtml, contractBasis, type BusinessParty } from './contractTemplate';
import { printHtml } from './printHtml';
import { ArrowLeft } from 'lucide-react';
import { BTN, BTN_BACK, BTN_PRIMARY, CARD } from './SectorWizard';
import { applyChange, type QuoteStore } from './quoteStore';
import { BUILTIN_SECTORS, type BuiltinSectorKey } from './registry';
import { buildAppendixHtml } from './appendix';

interface Props {
  quote: ArchivedQuote;
  sectorName: string;
  template?: string;          // mẫu hợp đồng riêng của lĩnh vực (trống = kế thừa lĩnh vực gốc, hoặc mẫu chung)
  legacyKey?: BuiltinSectorKey;   // lĩnh vực cứng gốc mà lĩnh vực này sao chép từ
  otherApproved: number;      // số hợp đồng KHÁC của dự án đã duyệt
  /** Có = đang xem PHỤ LỤC của hợp đồng này (dùng mẫu phụ lục thay vì mẫu hợp đồng) */
  parent?: ArchivedQuote;
  priorTotal?: number;        // giá trị hợp đồng ngay trước phụ lục (để in "giá trị sau điều chỉnh")
  blockUnapprove?: string;    // có lý do thì không cho hủy duyệt (vd hợp đồng còn phụ lục đã duyệt)
  canApprove: boolean;
  approverName?: string;
  store: QuoteStore;
  onChanged: (next: ArchivedQuote) => void;
  onBack: () => void;
}

export default function ContractView({ quote, sectorName, template, legacyKey, otherApproved, parent, priorTotal = 0, blockUnapprove, canApprove, approverName, store, onChanged, onBack }: Props) {
  const [business, setBusiness] = useState<BusinessParty | null | undefined>(undefined);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState<string | null>(null);   // HTML đang sửa
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Không lấy được thông tin công ty thì KHÔNG dựng hợp đồng (tránh duyệt bản bỏ trống bên B)
  useEffect(() => {
    store.getBusiness().then(setBusiness).catch((e: any) => setLoadError(e?.message || 'Không tải được thông tin doanh nghiệp.'));
  }, [store]);

  // Chưa có mẫu riêng mà lĩnh vực sao chép từ lĩnh vực cứng → kế thừa mẫu hợp đồng công ty đã lưu ở Hồ Sơ cũ
  const inheriting = !parent && !template?.trim() && !!legacyKey && !!store.getLegacyContractTemplate;
  const [inherited, setInherited] = useState<string | undefined>(undefined);   // undefined = đang tải
  useEffect(() => {
    if (!inheriting) return;
    let alive = true;
    store.getLegacyContractTemplate!(legacyKey!).then(t => alive && setInherited(t)).catch(() => alive && setInherited(''));
    return () => { alive = false; };
  }, [inheriting, legacyKey, store]);
  const effectiveTemplate = template?.trim() ? template : inherited;
  const usingInherited = inheriting && !!inherited;

  const approved = !!quote.contractApproved;
  const basis = contractBasis(quote);
  // Bản đã soạn nhưng báo giá đã đổi sau đó
  const outdated = !approved && !!quote.contractHtml && quote.config?.contractBasis !== basis;
  // Đang kế thừa thì phải chờ tải xong mẫu cũ, tránh dựng bằng mẫu chung rồi đổi giữa chừng
  const ready = !!quote.contractHtml || (business !== undefined && (!inheriting || inherited !== undefined));
  const label = parent ? 'phụ lục' : 'hợp đồng';
  const html = quote.contractHtml || (ready
    ? (parent ? buildAppendixHtml(quote, parent, priorTotal, business!, sectorName) : buildContractHtml(quote, business!, sectorName, new Date(), effectiveTemplate))
    : '');

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await action(); } catch (e: any) { setError(e?.message || 'Không lưu được. Thử lại sau.'); } finally { setBusy(false); }
  };

  const change = async (changes: Partial<ArchivedQuote>) => {
    const next = await applyChange(store, quote, changes);
    onChanged(next);
    return next;
  };
  const withHtml = (contractHtml: string, extra: Record<string, unknown> = {}) =>
    ({ contractHtml, config: { ...quote.config!, contractBasis: basis, ...extra } });

  const saveText = () => run(async () => { await change(withHtml(editing!)); setEditing(null); });

  const restore = () => {
    if (!window.confirm('Bỏ phần đã sửa và tạo lại hợp đồng từ mẫu theo báo giá hiện tại?')) return;
    run(async () => { await change({ contractHtml: '' }); });
  };

  // Phụ lục chỉ duyệt được khi hợp đồng gốc đang được duyệt, nếu không Công Nợ Thu sẽ cộng phụ lục mà không có hợp đồng
  const PARENT_NOT_APPROVED = 'Hợp đồng gốc chưa được duyệt: duyệt hợp đồng gốc trước rồi mới duyệt phụ lục.';
  const blockApprove = quote.config?.appendix && !parent?.contractApproved ? PARENT_NOT_APPROVED : undefined;

  const approve = () => {
    if (blockApprove) { setError(blockApprove); return; }
    // Hợp đồng phải dương; phụ lục có thể tăng (dương) hoặc giảm (âm) nhưng không được bằng 0
    if (parent ? !(quote.totalAmount) : (quote.totalAmount || 0) <= 0) { setError(`Giá trị phải khác 0 mới duyệt được ${label}.`); return; }
    const extraNote = !parent && otherApproved ? `\nDự án đã có ${otherApproved} hợp đồng được duyệt, giá trị này sẽ CỘNG THÊM.` : '';
    const what = parent ? `Duyệt phụ lục ${(quote.totalAmount || 0) < 0 ? 'giảm' : 'tăng'} ${formatNumber(Math.abs(quote.totalAmount || 0))} đ? Số này sẽ ${(quote.totalAmount || 0) < 0 ? 'TRỪ khỏi' : 'CỘNG vào'} giá trị hợp đồng ở Công Nợ Thu.`
      : `Duyệt hợp đồng ${formatNumber(quote.totalAmount || 0)} đ? Số này sẽ tính vào Công Nợ Thu.`;
    if (!window.confirm(`${what}${extraNote}`)) return;
    run(async () => {
      // Kiểm tra lại với dữ liệu mới nhất: người khác có thể vừa hủy duyệt hợp đồng gốc
      if (parent) {
        const fresh = (await store.list(quote.sector as string)).find(q => q.id === parent.id);
        if (!fresh?.contractApproved) throw new Error(PARENT_NOT_APPROVED);
      }
      const next = await change({
        ...withHtml(html, { contractApprovedBy: approverName, contractApprovedAt: new Date().toLocaleString('vi-VN') }),
        contractApproved: true,
      });
      try { await store.ensureReceivable(next, sectorName); } catch {
        throw new Error('Đã duyệt hợp đồng nhưng CHƯA ghi được dòng Công Nợ Thu. Hãy hủy duyệt rồi duyệt lại.');
      }
    });
  };

  const unapprove = () => {
    if (!window.confirm(`Hủy duyệt ${label}? Giá trị này sẽ không còn tính vào Công Nợ Thu cho tới khi duyệt lại.`)) return;
    run(async () => { await change({ contractApproved: false }); });
  };

  return (
    <div className={`${CARD} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold">{parent ? 'Phụ lục' : 'Hợp đồng của'} {quote.code}
          <span className={`ml-2 rounded-full border px-2 py-0.5 text-[11px] ${approved ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
            {approved ? 'Đã duyệt' : 'Chờ duyệt'}
          </span>
        </p>
        <button type="button" className={BTN_BACK} disabled={busy || editing !== null} onClick={onBack}><ArrowLeft size={14} /> Quay lại</button>
      </div>

      {usingInherited && !quote.contractHtml && <p className="rounded-xl border border-[#bcd0ff] bg-[#e8efff] px-4 py-2 text-sm font-bold text-[#0d47c9]">Hợp đồng dựng từ mẫu của Hồ Sơ {BUILTIN_SECTORS[legacyKey!].name} (kế thừa). Soạn mẫu riêng ở Sửa lĩnh vực → bước 5.</p>}
      {outdated && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-700">Báo giá đã đổi sau khi soạn hợp đồng này. Bấm "Tạo lại từ mẫu" trước khi sửa hoặc duyệt.</p>}
      {(error || loadError) && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{error || loadError}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {editing !== null ? (
          <>
            <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={saveText}>Lưu bản sửa</button>
            <button type="button" className={BTN} disabled={busy} onClick={() => setEditing(null)}>Bỏ sửa</button>
          </>
        ) : (
          <>
            {!approved && canApprove && <button type="button" className={BTN_PRIMARY} disabled={busy || !ready || outdated || !!blockApprove} title={blockApprove} onClick={approve}>Duyệt {label}</button>}
            {approved && canApprove && <button type="button" className={BTN} disabled={busy || !!blockUnapprove} title={blockUnapprove} onClick={unapprove}>Hủy duyệt {label}</button>}
            {!approved && <button type="button" className={BTN} disabled={busy || !ready || outdated} onClick={() => setEditing(html)}>Sửa nội dung</button>}
            {!approved && quote.contractHtml && <button type="button" className={BTN} disabled={busy || business === undefined} onClick={restore}>Tạo lại từ mẫu</button>}
            <button type="button" className={BTN} disabled={!ready || outdated} onClick={() => printHtml(sanitizeHTML(html))}>In</button>
            <button type="button" className={BTN} disabled={!ready || outdated} onClick={() => run(() => exportHtmlToWord(sanitizeHTML(html), `${parent ? 'PhuLuc' : 'HopDong'}_${quote.code}`))}>Xuất Word</button>
          </>
        )}
        {busy && <MiniLoader label="Đang xử lý" />}
        {!canApprove && !approved && <span className="text-xs text-slate-500">Bạn không phải người duyệt Hợp Đồng.</span>}
        {!approved && canApprove && blockApprove && <span className="text-xs font-bold text-amber-700">{blockApprove}</span>}
        {approved && blockUnapprove && <span className="text-xs text-slate-500">{blockUnapprove}</span>}
      </div>

      {editing !== null ? (
        <RichTextEditor value={editing} onChange={setEditing} />
      ) : !ready ? (
        !loadError && <MiniLoader label="Đang tải" />
      ) : (
        <div data-testid="contract-body" className="mx-auto max-w-3xl overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-8 [&_ul]:list-disc [&_ul]:pl-5"
          style={{ fontFamily: '"Times New Roman", Times, serif', color: '#000' }}
          dangerouslySetInnerHTML={{ __html: sanitizeHTML(html) }} />
      )}
    </div>
  );
}
