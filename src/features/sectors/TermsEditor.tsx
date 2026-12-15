/**
 * Ô nhập ĐIỀU KHOẢN & TIẾN ĐỘ THANH TOÁN. Dùng ở 2 nơi:
 *  - Trình sửa lĩnh vực (điều khoản mặc định, không có ngày, không có số tiền)
 *  - Báo giá (có ngày khởi công / hoàn thành và hiện số tiền từng đợt theo tổng cộng)
 */
import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatNumber } from './engines/money';
import { toNumber } from './engines/unitPrice';
import { newStage, paymentAmounts, presetStages, totalPercent, type QuoteTerms } from './terms';
import { BTN } from './SectorWizard';

const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9] disabled:bg-slate-50';
const LABEL = 'block text-xs font-bold text-slate-600 mb-1';

interface Props {
  value: QuoteTerms;
  onChange: (next: QuoteTerms) => void;
  disabled?: boolean;
  /** Có tổng cộng thì hiện số tiền từng đợt; có withDates thì hiện thêm 2 ô ngày dự kiến (dùng trong báo giá) */
  total?: number;
  withDates?: boolean;
  idPrefix?: string;
}

export default function TermsEditor({ value, onChange, disabled, total, withDates, idPrefix = 'terms' }: Props) {
  const set = (changes: Partial<QuoteTerms>) => onChange({ ...value, ...changes });
  const setStage = (id: string, changes: Partial<QuoteTerms['payments'][number]>) =>
    set({ payments: value.payments.map(p => (p.id === id ? { ...p, ...changes } : p)) });
  const sum = totalPercent(value.payments);
  const amounts = total !== undefined ? paymentAmounts(total, value.payments) : [];
  const full = Math.abs(sum - 100) < 1e-9;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label className={LABEL} htmlFor={`${idPrefix}_duration`}>Thời gian thực hiện</label>
          <input id={`${idPrefix}_duration`} className={INPUT} value={value.duration} disabled={disabled} placeholder="Ví dụ: 45 ngày kể từ ngày ký hợp đồng"
            onChange={e => set({ duration: e.target.value })} />
        </div>
        <div>
          <label className={LABEL} htmlFor={`${idPrefix}_valid`}>Hiệu lực báo giá (ngày)</label>
          <input id={`${idPrefix}_valid`} className={INPUT} inputMode="numeric" value={value.validDays} disabled={disabled} placeholder="Ví dụ: 15"
            onChange={e => set({ validDays: e.target.value.replace(/\D/g, '') })} />
        </div>
        {withDates && (<>
          <div>
            <label className={LABEL} htmlFor={`${idPrefix}_start`}>Ngày khởi công dự kiến</label>
            <input id={`${idPrefix}_start`} type="date" className={INPUT} value={value.startDate} disabled={disabled} onChange={e => set({ startDate: e.target.value })} />
          </div>
          <div>
            <label className={LABEL} htmlFor={`${idPrefix}_end`}>Ngày hoàn thành dự kiến</label>
            <input id={`${idPrefix}_end`} type="date" className={INPUT} value={value.endDate} disabled={disabled} onChange={e => set({ endDate: e.target.value })} />
          </div>
        </>)}
        <div className={withDates ? '' : 'sm:col-span-3'}>
          <label className={LABEL} htmlFor={`${idPrefix}_warranty`}>Bảo hành</label>
          <input id={`${idPrefix}_warranty`} className={INPUT} value={value.warranty} disabled={disabled} placeholder="Ví dụ: 12 tháng kể từ ngày nghiệm thu"
            onChange={e => set({ warranty: e.target.value })} />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-600">Tiến độ thanh toán</p>
          {value.payments.length > 0 && (
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${full ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
              Tổng {formatNumber(sum)}%{full ? '' : ' — cần đủ 100%'}
            </span>
          )}
        </div>
        {value.payments.map((p, i) => (
          <div key={p.id} className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-xs font-bold text-slate-500">Đợt {i + 1}</span>
            <input className={INPUT} aria-label={`Tên đợt thanh toán ${i + 1}`} value={p.label} disabled={disabled} placeholder="Ví dụ: Tạm ứng sau khi ký hợp đồng"
              onChange={e => setStage(p.id, { label: e.target.value })} />
            <div className="relative w-24 shrink-0">
              <input className={`${INPUT} pr-7 text-right`} inputMode="decimal" aria-label={`Tỷ lệ đợt thanh toán ${i + 1}`} value={p.percent} disabled={disabled}
                onChange={e => setStage(p.id, { percent: e.target.value.replace(/[^\d.,]/g, '') })} />
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-500">%</span>
            </div>
            {total !== undefined && (
              <span className="hidden w-36 shrink-0 text-right text-sm font-bold sm:block" data-testid={`stage-amount-${i + 1}`}>
                {toNumber(p.percent) > 0 ? `${formatNumber(amounts[i])} đ` : '—'}
              </span>
            )}
            {!disabled && (
              <button type="button" className={BTN} aria-label={`Xóa đợt thanh toán ${i + 1}`} onClick={() => set({ payments: value.payments.filter(x => x.id !== p.id) })}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
        {!disabled && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN} onClick={() => set({ payments: [...value.payments, newStage('', '', value.payments.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm đợt</button>
            {value.payments.length === 0 && <button type="button" className={BTN} onClick={() => set({ payments: presetStages() })}>Tạo sẵn 2 đợt 50% – 50%</button>}
          </div>
        )}
        {value.payments.length === 0 && <p className="text-xs text-slate-500">Chưa chia đợt thì hợp đồng để trống phần thanh toán cho người soạn tự điền.</p>}
      </div>
    </div>
  );
}
