/**
 * BẢN IN BÁO GIÁ của lĩnh vực tự tạo, dựng thẳng từ báo giá đã lưu (không lưu bản in riêng, nên luôn khớp số liệu).
 * Giống hợp đồng: mỗi lĩnh vực có thể có MẪU RIÊNG (CustomSector.quoteTemplate, soạn ở Sửa lĩnh vực → bước 5),
 * viết biến {{...}} để hệ thống điền số liệu. Chưa có mẫu riêng thì dùng DEFAULT_QUOTE_TEMPLATE bên dưới.
 * Điều khoản (hiệu lực, thời gian, bảo hành, các đợt thanh toán) lấy từ phần "Điều khoản & tiến độ thanh toán" của báo giá.
 */
import type { ArchivedQuote } from '../../types';
import { amountInWords, contractValues, esc, fillTemplate, type BusinessParty } from './contractTemplate';
import { termsHtml, viDate } from './terms';

/** Mẫu chung. Cũng là mẫu được chèn sẵn khi admin bấm "Chèn mẫu bản in có sẵn để sửa" */
export const DEFAULT_QUOTE_TEMPLATE = `{{KHOI_CONG_TY}}
<hr />
<h2 style="text-align:center;margin-bottom:4px"><strong>BẢNG BÁO GIÁ</strong></h2>
<p style="text-align:center;margin-top:0"><em>Số: {{SO_BAO_GIA}} · Ngày {{NGAY_BAO_GIA}}</em></p>
{{KHOI_KHACH_HANG}}
{{BANG_GIA}}
<p>Bằng chữ: <em>{{TONG_CONG_CHU}}</em>.</p>
{{KHOI_VAT}}
{{DIEU_KHOAN}}
{{GHI_CHU}}
{{KHOI_KY_TEN}}`;

/** Các biến riêng của bản in báo giá (cộng với biến chung của hợp đồng) */
function quoteValues(q: ArchivedQuote, business: BusinessParty | null, sectorName: string): Record<string, string> {
  // Chỉ in dòng nào công ty / khách đã khai, không in dòng trống
  const lines = (rows: [string, string | undefined][]) =>
    rows.filter(([, v]) => v?.trim()).map(([k, v]) => `${k}: ${esc(v)}`).join('<br />');
  const total = q.totalAmount || 0;
  return {
    ...contractValues(q, business, sectorName),
    SO_BAO_GIA: esc(q.code),
    NGAY_BAO_GIA: esc(viDate(q.date)),
    NGUOI_LAP: esc(q.creatorName),
    KHOI_CONG_TY: `<h3 style="margin-bottom:4px"><strong>${esc(business?.companyName)}</strong></h3>\n<p style="margin-top:0">${lines([['Địa chỉ', business?.address], ['Mã số thuế', business?.taxCode], ['Điện thoại', business?.phone], ['Email', business?.email], ['Tài khoản', business?.bankInfo]])}</p>`,
    KHOI_KHACH_HANG: `<p>${lines([['Khách hàng', q.customerName], ['Địa chỉ', q.customerAddress], ['Điện thoại', q.customerPhone], ['Công trình', q.projectName], ['Lĩnh vực', sectorName]])}</p>`,
    TONG_CONG_CHU: amountInWords(total),
    KHOI_VAT: q.config?.vatIncluded ? '<p><strong>Giá trên đã bao gồm thuế giá trị gia tăng (VAT).</strong></p>' : '',
    DIEU_KHOAN: termsHtml(q.config?.terms, total),
    GHI_CHU: q.notes?.trim() ? `<p><strong>Ghi chú:</strong><br />${esc(q.notes).replace(/\r?\n/g, '<br />')}</p>` : '',
    KHOI_KY_TEN: `<table style="width:100%;border:0;margin-top:24px"><tbody><tr><td style="vertical-align:top;text-align:center;border:0;width:50%"><strong>KHÁCH HÀNG</strong><br /><br /><br /><br /></td><td style="vertical-align:top;text-align:center;border:0"><strong>ĐƠN VỊ BÁO GIÁ</strong><br /><br /><br /><br />${esc(q.creatorName)}</td></tr></tbody></table>`,
  };
}

export function buildQuoteHtml(q: ArchivedQuote, business: BusinessParty | null, sectorName: string, template?: string): string {
  return fillTemplate(template?.trim() ? template : DEFAULT_QUOTE_TEMPLATE, quoteValues(q, business, sectorName));
}
