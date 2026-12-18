/** Xem trước bản in báo giá, in (hoặc lưu PDF) và xuất Word. */
import React, { useEffect, useState } from 'react';
import MiniLoader from '../../components/MiniLoader';
import { sanitizeHTML } from '../../lib/sanitize';
import { exportHtmlToWord } from '../../lib/wordExport';
import type { ArchivedQuote } from '../../types';
import type { BusinessParty } from './contractTemplate';
import { printHtml } from './printHtml';
import { buildQuoteHtml } from './quoteTemplate';
import type { QuoteStore } from './quoteStore';
import { ArrowLeft } from 'lucide-react';
import { BTN, BTN_BACK, BTN_PRIMARY, CARD } from './SectorWizard';

interface Props {
  quote: ArchivedQuote;
  sectorName: string;
  template?: string;   // mẫu bản in riêng của lĩnh vực (trống = mẫu chung)
  store: QuoteStore;
  onBack: () => void;
}

export default function QuotePrintView({ quote, sectorName, template, store, onBack }: Props) {
  const [business, setBusiness] = useState<BusinessParty | null | undefined>(undefined);
  const [error, setError] = useState('');

  // Không lấy được thông tin công ty thì không in (tránh gửi khách bản thiếu tên công ty)
  useEffect(() => {
    store.getBusiness().then(setBusiness).catch((e: any) => setError(e?.message || 'Không tải được thông tin doanh nghiệp.'));
  }, [store]);

  const html = business === undefined ? '' : sanitizeHTML(buildQuoteHtml(quote, business, sectorName, template));
  const word = () => exportHtmlToWord(html, `BaoGia_${quote.code}`).catch((e: any) => setError(e?.message || 'Không xuất được file Word.'));

  return (
    <div className={`${CARD} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold">Bản in {quote.code}
          {!quote.isApproved && <span className="ml-2 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700">Chưa duyệt</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN_PRIMARY} disabled={!html} onClick={() => printHtml(html)}>In / Lưu PDF</button>
          <button type="button" className={BTN} disabled={!html} onClick={word}>Xuất Word</button>
          <button type="button" className={BTN_BACK} onClick={onBack}><ArrowLeft size={14} /> Quay lại</button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{error}</p>}
      {!html ? (
        !error && <MiniLoader label="Đang tải" />
      ) : (
        <div data-testid="quote-body" className="mx-auto max-w-3xl overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-8"
          style={{ fontFamily: '"Times New Roman", Times, serif', color: '#000' }}
          dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </div>
  );
}
