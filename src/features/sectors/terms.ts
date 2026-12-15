/**
 * ĐIỀU KHOẢN & TIẾN ĐỘ THANH TOÁN của báo giá / hợp đồng lĩnh vực tự tạo. Toàn hàm thuần.
 *
 * - Mỗi lĩnh vực đặt điều khoản MẶC ĐỊNH (CustomSector.terms); báo giá mới được điền sẵn và sửa riêng từng báo giá
 *   (lưu ở ArchivedQuote.config.terms).
 * - Báo giá in ra và hợp đồng đều đọc đúng bản điều khoản này, nên số liệu hai nơi luôn khớp.
 * - Các đợt thanh toán tính theo % của TỔNG CỘNG báo giá; đợt cuối nhận phần còn lại để cộng đủ đúng tổng.
 */
import type { QuoteConfig } from '../../types';
import { exact, formatNumber } from './engines/money';
import { toNumber } from './engines/unitPrice';

export type QuoteTerms = NonNullable<QuoteConfig['terms']>;
export type PaymentStage = QuoteTerms['payments'][number];

export const newStage = (label = '', percent = '', n = 0): PaymentStage =>
  ({ id: `pay_${Date.now()}_${n}_${Math.floor(Math.random() * 1000)}`, label, percent });

export const emptyTerms = (): QuoteTerms => ({ duration: '', warranty: '', validDays: '', startDate: '', endDate: '', payments: [] });

/** Gợi ý nhanh khi chưa có đợt nào: tạm ứng một nửa, nửa còn lại sau nghiệm thu */
export const presetStages = (): PaymentStage[] => [newStage('Tạm ứng sau khi ký hợp đồng', '50', 0), newStage('Thanh toán sau khi nghiệm thu, bàn giao', '50', 1)];

/** Điều khoản mặc định của lĩnh vực → bản điều khoản cho báo giá mới (cấp mã đợt mới, không dùng chung tham chiếu) */
export const termsFromDefault = (base?: QuoteTerms): QuoteTerms => ({
  ...emptyTerms(),
  ...base,
  startDate: '',
  endDate: '',   // ngày dự kiến là của riêng từng báo giá, không đặt mặc định
  payments: (base?.payments || []).map((p, i) => newStage(p.label, p.percent, i)),
});

/** Không có gì để lưu (để báo giá cũ mở ra rồi lưu lại không bị gắn thêm điều khoản trống) */
export const isEmptyTerms = (t?: QuoteTerms): boolean =>
  !t || (!t.duration.trim() && !t.warranty.trim() && !t.validDays.trim() && !t.startDate && !t.endDate && t.payments.length === 0);

/** Trả về danh sách lỗi (rỗng = hợp lệ) */
export function validateTerms(t: QuoteTerms): string[] {
  const errors: string[] = [];
  if (t.validDays.trim() && (!Number.isInteger(toNumber(t.validDays)) || toNumber(t.validDays) < 1 || toNumber(t.validDays) > 365)) {
    errors.push('Hiệu lực báo giá phải là số ngày từ 1 đến 365.');
  }
  if (t.startDate && t.endDate && t.endDate < t.startDate) errors.push('Ngày hoàn thành phải sau hoặc cùng ngày khởi công.');
  if (t.payments.length) {
    t.payments.forEach((p, i) => {
      if (!p.label.trim()) errors.push(`Đợt thanh toán ${i + 1}: chưa có tên đợt.`);
      if (toNumber(p.percent) <= 0 || toNumber(p.percent) > 100) errors.push(`Đợt thanh toán ${i + 1}: tỷ lệ phải lớn hơn 0 và không quá 100%.`);
    });
    const sum = totalPercent(t.payments);
    if (Math.abs(sum - 100) > 1e-9) errors.push(`Các đợt thanh toán cộng lại phải đủ 100% (hiện là ${formatNumber(sum)}%).`);
  }
  return errors;
}

export const totalPercent = (payments: PaymentStage[]): number => exact(payments.reduce((s, p) => s + toNumber(p.percent), 0));

/** Số tiền từng đợt. Đợt cuối = tổng trừ các đợt trước, nên cộng lại luôn đúng bằng tổng */
export function paymentAmounts(total: number, payments: PaymentStage[]): number[] {
  let paid = 0;
  return payments.map((p, i) => {
    const amount = i === payments.length - 1 ? exact(total - paid) : exact(total * toNumber(p.percent) / 100);
    paid = exact(paid + amount);
    return amount;
  });
}

/** "2026-12-08" → "08/12/2026" */
export const viDate = (value?: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value || '';
};

const esc = (value?: string | number) => String(value ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Danh sách các đợt thanh toán (HTML). Rỗng nếu chưa có đợt nào */
export function paymentListHtml(t: QuoteTerms | undefined, total: number): string {
  if (!t?.payments.length) return '';
  const amounts = paymentAmounts(total, t.payments);
  return `<ul>${t.payments.map((p, i) => `<li>Đợt ${i + 1}: ${esc(p.label)} — ${esc(formatNumber(toNumber(p.percent)))}% = <strong>${formatNumber(amounts[i])}</strong> đồng.</li>`).join('')}</ul>`;
}

/** Khối "điều khoản" in dưới bảng giá của báo giá. Rỗng nếu báo giá không có điều khoản nào */
export function termsHtml(t: QuoteTerms | undefined, total: number): string {
  if (isEmptyTerms(t) || !t) return '';
  const rows: string[] = [];
  if (t.validDays.trim()) rows.push(`<li>Hiệu lực báo giá: ${esc(t.validDays.trim())} ngày kể từ ngày báo giá.</li>`);
  if (t.startDate || t.endDate || t.duration.trim()) rows.push(`<li>Thời gian thực hiện: ${esc(executionText(t))}</li>`);
  if (t.warranty.trim()) rows.push(`<li>Bảo hành: ${esc(t.warranty.trim())}</li>`);
  const pay = paymentListHtml(t, total);
  return `<p><strong>Điều khoản:</strong></p>${rows.length ? `<ul>${rows.join('')}</ul>` : ''}${pay ? `<p><strong>Tiến độ thanh toán:</strong></p>${pay}` : ''}`;
}

/** Câu "thời gian thực hiện": ưu tiên ngày cụ thể, kèm phần chữ nếu có */
export function executionText(t?: QuoteTerms): string {
  if (!t) return '';
  const range = t.startDate || t.endDate ? `Từ ngày ${t.startDate ? viDate(t.startDate) : '…/…/……'} đến ngày ${t.endDate ? viDate(t.endDate) : '…/…/……'}` : '';
  const text = t.duration.trim();
  return range && text ? `${range} (${text})` : range || text;
}

/** Phần của điều khoản cần đưa vào "dấu vân tay" hợp đồng; không có điều khoản thì không thêm gì (hợp đồng cũ không bị coi là lỗi thời) */
export const termsBasis = (t?: QuoteTerms): unknown[] => (isEmptyTerms(t) || !t ? [] : [[t.duration, t.warranty, t.validDays, t.startDate, t.endDate, t.payments.map(p => [p.label, p.percent])]]);
