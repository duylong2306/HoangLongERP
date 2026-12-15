/**
 * BẢN IN BÁO GIÁ của lĩnh vực tự tạo, dựng thẳng từ báo giá đã lưu (không sửa tay, nên luôn khớp số liệu).
 * Điều khoản (hiệu lực, thời gian, bảo hành, các đợt thanh toán) lấy từ phần "Điều khoản & tiến độ thanh toán" của báo giá; ghi chú tự do vẫn ở ô "Ghi chú".
 */
import type { ArchivedQuote } from '../../types';
import { amountInWords, esc, priceTable, type BusinessParty } from './contractTemplate';
import { termsHtml } from './terms';

/** "2026-12-08" → "08/12/2026" */
const viDate = (value?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value || '';
};

export function buildQuoteHtml(q: ArchivedQuote, business: BusinessParty | null, sectorName: string): string {
  // Chỉ in dòng nào công ty / khách đã khai, không in dòng trống
  const lines = (rows: [string, string | undefined][]) =>
    rows.filter(([, v]) => v?.trim()).map(([k, v]) => `${k}: ${esc(v)}`).join('<br />');
  const total = q.totalAmount || 0;

  return `<h3 style="margin-bottom:4px"><strong>${esc(business?.companyName)}</strong></h3>
<p style="margin-top:0">${lines([['Địa chỉ', business?.address], ['Mã số thuế', business?.taxCode], ['Điện thoại', business?.phone], ['Email', business?.email], ['Tài khoản', business?.bankInfo]])}</p>
<hr />
<h2 style="text-align:center;margin-bottom:4px"><strong>BẢNG BÁO GIÁ</strong></h2>
<p style="text-align:center;margin-top:0"><em>Số: ${esc(q.code)} · Ngày ${esc(viDate(q.date))}</em></p>
<p>${lines([['Khách hàng', q.customerName], ['Địa chỉ', q.customerAddress], ['Điện thoại', q.customerPhone], ['Công trình', q.projectName], ['Lĩnh vực', sectorName]])}</p>
${priceTable(q)}
<p>Bằng chữ: <em>${amountInWords(total)}</em>.</p>
${q.config?.vatIncluded ? '<p><strong>Giá trên đã bao gồm thuế giá trị gia tăng (VAT).</strong></p>' : ''}
${termsHtml(q.config?.terms, total)}
${q.notes?.trim() ? `<p><strong>Ghi chú:</strong><br />${esc(q.notes).replace(/\r?\n/g, '<br />')}</p>` : ''}
<table style="width:100%;border:0;margin-top:24px"><tbody><tr><td style="vertical-align:top;text-align:center;border:0;width:50%"><strong>KHÁCH HÀNG</strong><br /><br /><br /><br /></td><td style="vertical-align:top;text-align:center;border:0"><strong>ĐƠN VỊ BÁO GIÁ</strong><br /><br /><br /><br />${esc(q.creatorName)}</td></tr></tbody></table>`;
}
