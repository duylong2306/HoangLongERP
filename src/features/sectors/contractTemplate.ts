/**
 * MẪU HỢP ĐỒNG chung cho lĩnh vực tự tạo. Không gắn thông tin của công ty nào:
 * thiếu dữ liệu thì để "……" cho người soạn tự điền trong trình sửa.
 */
import { docSoTiengViet } from '../../components/QuotationTableSheet';
import type { ArchivedQuote, QuoteItem } from '../../types';
import { exact, formatNumber } from './engines/money';

export interface BusinessParty {
  companyName?: string; address?: string; phone?: string; email?: string; taxCode?: string; bankInfo?: string; representative?: string;
}

const BLANK = '……………………';
/** Dữ liệu người dùng nhập được chèn vào HTML nên phải thoát ký tự đặc biệt */
export const esc = (value?: string | number) => String(value ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const or = (value?: string) => (value?.trim() ? esc(value) : BLANK);
const vnd = formatNumber;

/** Đọc số tiền bằng chữ, KỂ CẢ phần lẻ (hàm dùng chung docSoTiengViet bỏ phần lẻ) */
export function amountInWords(n: number): string {
  const [int, dec] = exact(n).toString().split('.');
  const words = docSoTiengViet(Number(int));
  if (!dec) return words;
  const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const base = Number(int) === 0 ? 'Không đồng' : words;
  return `${base.replace(/ đồng$/, '')} phẩy ${[...dec].map(d => digits[Number(d)]).join(' ')} đồng`;
}

/**
 * "Dấu vân tay" của những gì hợp đồng lấy từ báo giá. Lưu cùng bản hợp đồng; báo giá đổi sau đó
 * thì dấu này lệch → bản hợp đồng đã soạn bị coi là cũ, không cho duyệt.
 */
export const contractBasis = (q: ArchivedQuote): string => JSON.stringify([
  (q.items || []).map((it: QuoteItem) => [it.productName, it.unit || '', it.qty, it.width || 0, it.height || 0, it.unitPrice || 0, ...(it.takeoff?.section ? [it.takeoff.section] : [])]),
  q.totalAmount || 0,
  q.config?.discountPercent || 0,
  q.config?.vatPercent || 0,
  !!q.config?.vatIncluded,
  q.projectName || '', q.customerName || '', q.customerPhone || '', q.customerAddress || '',
]);

const CELL = 'padding:6px;border:1px solid #000';

/** Bảng khối lượng + các dòng tiền; tổng phải bằng đúng `totalAmount` của báo giá (Kế toán cộng số này) */
export function priceTable(q: ArchivedQuote): string {
  const items: QuoteItem[] = q.items || [];
  const subtotal = exact(items.reduce((sum, it) => sum + (it.totalPrice || 0), 0));
  const discount = exact(subtotal * (q.config?.discountPercent || 0) / 100);
  const total = q.totalAmount || 0;
  const vat = exact(total - (subtotal - discount));
  const size = (it: QuoteItem) => [it.width, it.height].filter(Boolean).map(n => formatNumber(n!)).join(' × ');
  const row = (label: string, value: string, bold = false) =>
    `<tr><td colspan="6" style="${CELL};text-align:right${bold ? ';font-weight:bold' : ''}">${label}</td><td style="${CELL};text-align:right${bold ? ';font-weight:bold' : ''}">${value}</td></tr>`;

  // Bóc khối lượng: các hạng mục liền nhau cùng một phần có dòng tên phần kèm cộng phần (không in dòng đo)
  const sectionOf = (it?: QuoteItem) => it?.takeoff?.section || '';
  const sectionRow = (i: number) => {
    const name = sectionOf(items[i]);
    if (!name || name === sectionOf(items[i - 1])) return '';
    let sum = 0;
    for (let j = i; j < items.length && sectionOf(items[j]) === name; j++) sum += items[j].totalPrice || 0;
    return `<tr><td colspan="6" style="${CELL};font-weight:bold">${esc(name)}</td><td style="${CELL};text-align:right;font-weight:bold">${vnd(exact(sum))}</td></tr>`;
  };

  return `<table style="width:100%;border-collapse:collapse">
<thead><tr>${['STT', 'Hạng mục', 'ĐVT', 'Số lượng', 'Kích thước', 'Đơn giá (đ)', 'Thành tiền (đ)'].map(h => `<th style="${CELL}">${h}</th>`).join('')}</tr></thead>
<tbody>
${items.map((it, i) => `${sectionRow(i)}<tr><td style="${CELL};text-align:center">${i + 1}</td><td style="${CELL}">${esc(it.productName)}</td><td style="${CELL};text-align:center">${esc(it.unit)}</td><td style="${CELL};text-align:center">${esc(it.qty == null ? '' : formatNumber(it.qty))}</td><td style="${CELL};text-align:center">${esc(size(it))}</td><td style="${CELL};text-align:right">${vnd(it.unitPrice || 0)}</td><td style="${CELL};text-align:right">${vnd(it.totalPrice || 0)}</td></tr>`).join('\n')}
${discount || vat ? row('Cộng hạng mục', vnd(subtotal)) : ''}
${discount ? row(`Chiết khấu ${q.config?.discountPercent}%`, `- ${vnd(discount)}`) : ''}
${vat ? row(`Thuế VAT ${q.config?.vatPercent}%`, vnd(vat)) : ''}
${row('Tổng cộng', vnd(total), true)}
</tbody></table>`;
}

export function buildContractHtml(q: ArchivedQuote, business: BusinessParty | null, sectorName: string, today = new Date()): string {
  const total = q.totalAmount || 0;
  const party = (title: string, name: string | undefined, rows: [string, string | undefined][]) =>
    `<p><strong>${title}: ${or(name)}</strong></p><ul>${rows.map(([k, v]) => `<li>${k}: ${or(v)}</li>`).join('')}</ul>`;
  const vatNote = q.config?.vatIncluded ? ' Giá trên đã bao gồm thuế giá trị gia tăng (VAT).' : '';

  return `<h3 style="text-align:center"><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong></h3>
<p style="text-align:center"><strong>Độc lập - Tự do - Hạnh phúc</strong></p>
<h2 style="text-align:center"><strong>HỢP ĐỒNG KINH TẾ</strong></h2>
<p style="text-align:center"><em>Số: ${esc(q.code?.replace(/^BG/, 'HĐ'))}</em></p>
<p><strong>CÔNG TRÌNH:</strong> ${or(q.projectName)}</p>
<p><strong>LĨNH VỰC:</strong> ${esc(sectorName)}</p>
<p>Hôm nay, ngày ${today.getDate()} tháng ${today.getMonth() + 1} năm ${today.getFullYear()}, chúng tôi gồm có:</p>
${party('BÊN A (Khách hàng)', q.customerName, [['Địa chỉ', q.customerAddress], ['Điện thoại', q.customerPhone], ['Mã số thuế', undefined], ['Đại diện', undefined]])}
${party('BÊN B (Đơn vị thực hiện)', business?.companyName, [['Địa chỉ', business?.address], ['Điện thoại', business?.phone], ['Mã số thuế', business?.taxCode], ['Tài khoản', business?.bankInfo], ['Đại diện', business?.representative]])}
<p>Hai bên thống nhất ký hợp đồng với các điều khoản sau:</p>
<p><strong>ĐIỀU 1: NỘI DUNG VÀ KHỐI LƯỢNG</strong></p>
${priceTable(q)}
<p><strong>ĐIỀU 2: GIÁ TRỊ HỢP ĐỒNG</strong><br />Tổng giá trị: <strong>${vnd(total)}</strong> đồng (bằng chữ: <em>${amountInWords(total)}</em>).${vatNote}</p>
<p><strong>ĐIỀU 3: THANH TOÁN</strong><br />Tạm ứng ……% sau khi ký hợp đồng; phần còn lại thanh toán sau khi nghiệm thu, bàn giao.</p>
<p><strong>ĐIỀU 4: THỜI GIAN THỰC HIỆN</strong><br />Từ ngày …/…/…… đến ngày …/…/…….</p>
<p><strong>ĐIỀU 5: BẢO HÀNH</strong><br />Thời gian bảo hành …… tháng kể từ ngày nghiệm thu.</p>
<p><strong>ĐIỀU 6: ĐIỀU KHOẢN CHUNG</strong><br />Hai bên cam kết thực hiện đúng hợp đồng. Mọi thay đổi phải được hai bên thỏa thuận bằng văn bản. Hợp đồng lập thành 02 bản, mỗi bên giữ 01 bản có giá trị như nhau.</p>
<table style="width:100%;border:0"><tbody><tr><td style="vertical-align:top;text-align:center;border:0"><strong>ĐẠI DIỆN BÊN A</strong><br /><br /><br /><br /></td><td style="vertical-align:top;text-align:center;border:0"><strong>ĐẠI DIỆN BÊN B</strong><br /><br /><br /><br /></td></tr></tbody></table>`;
}
