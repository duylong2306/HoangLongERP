/**
 * MẪU HỢP ĐỒNG chung cho lĩnh vực tự tạo. Không gắn thông tin của công ty nào:
 * thiếu dữ liệu thì để "……" cho người soạn tự điền trong trình sửa.
 */
import { docSoTiengViet } from '../../components/QuotationTableSheet';
import type { ArchivedQuote, QuoteItem } from '../../types';
import { exact, formatNumber } from './engines/money';
import { LEGACY_ALIASES, LEGACY_BLANK_VARIABLES, VARIABLE_PATTERN } from './contractVariables';
import { executionText, paymentAmounts, paymentListHtml, termsBasis, viDate } from './terms';
import { toNumber } from './engines/unitPrice';
import { sheetDetails } from './engines/sheet';

export { CONTRACT_VARIABLES, unknownVariables } from './contractVariables';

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
  (q.items || []).map((it: QuoteItem) => [it.productName, it.unit || '', it.qty, it.width || 0, it.height || 0, it.unitPrice || 0, ...(it.takeoff?.section ? [it.takeoff.section] : []), ...(it.sheet ? [sheetDetails(it.sheet)] : [])]),
  q.totalAmount || 0,
  q.config?.discountPercent || 0,
  q.config?.vatPercent || 0,
  !!q.config?.vatIncluded,
  q.projectName || '', q.customerName || '', q.customerPhone || '', q.customerAddress || '',
  ...termsBasis(q.config?.terms),   // điều khoản đổi sau khi soạn hợp đồng cũng làm bản đã soạn bị coi là cũ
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
${items.map((it, i) => `${sectionRow(i)}<tr><td style="${CELL};text-align:center">${i + 1}</td><td style="${CELL}">${esc(it.productName)}${it.sheet && sheetDetails(it.sheet) ? `<br /><span style="font-size:0.9em">${esc(sheetDetails(it.sheet))}</span>` : ''}</td><td style="${CELL};text-align:center">${esc(it.unit)}</td><td style="${CELL};text-align:center">${esc(it.qty == null ? '' : formatNumber(it.qty))}</td><td style="${CELL};text-align:center">${esc(size(it))}</td><td style="${CELL};text-align:right">${vnd(it.unitPrice || 0)}</td><td style="${CELL};text-align:right">${vnd(it.totalPrice || 0)}</td></tr>`).join('\n')}
${discount || vat ? row('Cộng hạng mục', vnd(subtotal)) : ''}
${discount ? row(`Chiết khấu ${q.config?.discountPercent}%`, `- ${vnd(discount)}`) : ''}
${vat ? row(`Thuế VAT ${q.config?.vatPercent}%`, vnd(vat)) : ''}
${row('Tổng cộng', vnd(total), true)}
</tbody></table>`;
}

/** Khối ký tên hai bên, có tên người đại diện (Hồ Sơ cũ cũng luôn in khối này dưới hợp đồng) */
const SIGNATURE_BLOCK = '<table style="width:100%;border:0"><tbody><tr><td style="vertical-align:top;text-align:center;border:0"><strong>ĐẠI DIỆN BÊN A</strong><br /><em>(Ký và ghi rõ họ tên)</em><br /><br /><br /><br />{{DAI_DIEN_KHACH_HANG}}</td><td style="vertical-align:top;text-align:center;border:0"><strong>ĐẠI DIỆN BÊN B</strong><br /><em>(Ký, đóng dấu và ghi rõ họ tên)</em><br /><br /><br /><br />{{DAI_DIEN_CONG_TY}}</td></tr></tbody></table>';

/** Mẫu hợp đồng chung. Cũng là mẫu được chèn sẵn khi admin bấm "Chèn mẫu có sẵn để sửa" */
export const DEFAULT_CONTRACT_TEMPLATE = `<h3 style="text-align:center"><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong></h3>
<p style="text-align:center"><strong>Độc lập - Tự do - Hạnh phúc</strong></p>
<h2 style="text-align:center"><strong>HỢP ĐỒNG KINH TẾ</strong></h2>
<p style="text-align:center"><em>Số: {{SO_HOP_DONG}}</em></p>
<p><strong>CÔNG TRÌNH:</strong> {{CONG_TRINH}}</p>
<p><strong>LĨNH VỰC:</strong> {{LINH_VUC}}</p>
<p>Hôm nay, ngày {{NGAY}} tháng {{THANG}} năm {{NAM}}, chúng tôi gồm có:</p>
<p><strong>BÊN A (Khách hàng): {{TEN_KHACH_HANG}}</strong></p><ul><li>Địa chỉ: {{DIA_CHI_KHACH_HANG}}</li><li>Điện thoại: {{DIEN_THOAI_KHACH_HANG}}</li><li>Mã số thuế: ……………………</li><li>Đại diện: ……………………</li></ul>
<p><strong>BÊN B (Đơn vị thực hiện): {{TEN_CONG_TY}}</strong></p><ul><li>Địa chỉ: {{DIA_CHI_CONG_TY}}</li><li>Điện thoại: {{DIEN_THOAI_CONG_TY}}</li><li>Mã số thuế: {{MST_CONG_TY}}</li><li>Tài khoản: {{STK_CONG_TY}}</li><li>Đại diện: {{DAI_DIEN_CONG_TY}}</li></ul>
<p>Hai bên thống nhất ký hợp đồng với các điều khoản sau:</p>
<p><strong>ĐIỀU 1: NỘI DUNG VÀ KHỐI LƯỢNG</strong></p>
{{BANG_GIA}}
<p><strong>ĐIỀU 2: GIÁ TRỊ HỢP ĐỒNG</strong><br />Tổng giá trị: <strong>{{TONG_CONG}}</strong> đồng (bằng chữ: <em>{{TONG_CONG_CHU}}</em>).{{GHI_CHU_VAT}}</p>
<p><strong>ĐIỀU 3: THANH TOÁN</strong></p>
{{TIEN_DO_THANH_TOAN}}
<p><strong>ĐIỀU 4: THỜI GIAN THỰC HIỆN</strong><br />{{THOI_GIAN_THUC_HIEN}}</p>
<p><strong>ĐIỀU 5: BẢO HÀNH</strong><br />{{BAO_HANH}}</p>
<p><strong>ĐIỀU 6: ĐIỀU KHOẢN CHUNG</strong><br />Hai bên cam kết thực hiện đúng hợp đồng. Mọi thay đổi phải được hai bên thỏa thuận bằng văn bản. Hợp đồng lập thành 02 bản, mỗi bên giữ 01 bản có giá trị như nhau.</p>
${SIGNATURE_BLOCK}`;

/** Giá trị của từng biến cho một báo giá cụ thể */
export function contractValues(q: ArchivedQuote, business: BusinessParty | null, sectorName: string, today = new Date()): Record<string, string> {
  const total = q.totalAmount || 0;
  const t = q.config?.terms;
  const first = t?.payments[0];
  const firstAmount = first ? paymentAmounts(total, t!.payments)[0] : 0;
  const values: Record<string, string> = {
    SO_HOP_DONG: esc(q.code?.replace(/^BG/, 'HĐ')),
    NGAY: String(today.getDate()), THANG: String(today.getMonth() + 1), NAM: String(today.getFullYear()),
    CONG_TRINH: or(q.projectName), LINH_VUC: esc(sectorName),
    TEN_KHACH_HANG: or(q.customerName), DIA_CHI_KHACH_HANG: or(q.customerAddress), DIEN_THOAI_KHACH_HANG: or(q.customerPhone),
    TEN_CONG_TY: or(business?.companyName), DIA_CHI_CONG_TY: or(business?.address), DIEN_THOAI_CONG_TY: or(business?.phone),
    EMAIL_CONG_TY: or(business?.email), MST_CONG_TY: or(business?.taxCode), STK_CONG_TY: or(business?.bankInfo), DAI_DIEN_CONG_TY: or(business?.representative),
    BANG_GIA: priceTable(q),
    TONG_CONG: vnd(total), TONG_CONG_CHU: amountInWords(total),
    GHI_CHU_VAT: q.config?.vatIncluded ? ' Giá trên đã bao gồm thuế giá trị gia tăng (VAT).' : '',
    // Chưa có đợt nào: giữ câu chung để người soạn tự điền
    TIEN_DO_THANH_TOAN: paymentListHtml(t, total) || '<p>Tạm ứng ……% sau khi ký hợp đồng; phần còn lại thanh toán sau khi nghiệm thu, bàn giao.</p>',
    TY_LE_TAM_UNG: first ? esc(formatNumber(toNumber(first.percent))) : BLANK,
    SO_TIEN_TAM_UNG: first ? vnd(firstAmount) : BLANK,
    THOI_GIAN_THUC_HIEN: esc(executionText(t)) || 'Từ ngày …/…/…… đến ngày …/…/…….',
    NGAY_KHOI_CONG: t?.startDate ? esc(viDate(t.startDate)) : BLANK,
    NGAY_HOAN_THANH: t?.endDate ? esc(viDate(t.endDate)) : BLANK,
    BAO_HANH: esc(t?.warranty.trim()) || 'Thời gian bảo hành …… tháng kể từ ngày nghiệm thu.',
    HIEU_LUC_BAO_GIA: t?.validDays.trim() ? esc(t.validDays.trim()) : BLANK,
    // Biến kế thừa từ Hồ Sơ cũ
    HANG_MUC: or(q.items?.[0]?.productName),
    DIA_DIEM: or(q.customerAddress),
    'NGAY_KY_HĐ': `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`,
    MST_KHACH_HANG: or(q.config?.customerTaxCode),
    // Như Hồ Sơ cũ: chưa có người đại diện thì lấy tên khách hàng
    DAI_DIEN_KHACH_HANG: or(q.config?.customerRepresentative || q.customerName),
    EMAIL_KHACH_HANG: or(q.config?.customerEmail),
    SO_TIEN_CONG_LAI: first ? vnd(exact(total - firstAmount)) : BLANK,
  };
  // Biến cũ trùng nghĩa → dùng chung giá trị; biến cũ không có dữ liệu → để trống cho người soạn điền
  Object.entries(LEGACY_ALIASES).forEach(([old, current]) => { values[old] = values[current]; });
  LEGACY_BLANK_VARIABLES.forEach(name => { values[name] = BLANK; });
  return values;
}

/** Thay {{BIEN}} trong mẫu bằng số liệu. Biến lạ giữ nguyên để người soạn thấy và sửa */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(VARIABLE_PATTERN, (whole, name: string) => (name in values ? values[name] : whole));
}

/** Dựng hợp đồng: dùng mẫu riêng của lĩnh vực nếu có, không thì mẫu chung ở trên */
export function buildContractHtml(q: ArchivedQuote, business: BusinessParty | null, sectorName: string, today = new Date(), template?: string): string {
  const custom = !!template?.trim();
  // Mẫu riêng / mẫu kế thừa từ Hồ Sơ cũ thường không có khối ký tên (Hồ Sơ cũ tự in bên dưới) → thêm vào cho đủ
  const body = custom && !/ĐẠI DIỆN BÊN A/i.test(template!) ? `${template}${SIGNATURE_BLOCK}` : custom ? template! : DEFAULT_CONTRACT_TEMPLATE;
  return fillTemplate(body, contractValues(q, business, sectorName, today));
}
