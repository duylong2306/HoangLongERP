/**
 * PHỤ LỤC HỢP ĐỒNG của lĩnh vực tự tạo.
 *
 * Phụ lục là một bản ghi báo giá riêng (cùng dự án, cùng lĩnh vực) đánh dấu bằng `config.appendix`:
 *  - `totalAmount` = giá trị điều chỉnh, DƯƠNG khi tăng, ÂM khi giảm.
 *  - Duyệt phụ lục = đặt `contractApproved`, giống duyệt hợp đồng.
 * Kế toán (Công Nợ Thu), bảng dự án và Phòng Giám Đốc đều cộng giá trị của MỌI bản ghi có contractApproved
 * cùng dự án, nên phụ lục tự được cộng/trừ khi duyệt và tự bỏ ra khi hủy duyệt — không cần sửa phía Kế toán.
 */
import type { ArchivedQuote } from '../../types';
import { contractFinalValue } from '../../lib/projectContract';
import { amountInWords, contractValues, esc, fillTemplate, type BusinessParty } from './contractTemplate';
import { formatNumber } from './engines/money';

export type AppendixDirection = 'increase' | 'decrease';

export const isAppendix = (q?: Pick<ArchivedQuote, 'config'> | null): boolean => !!q?.config?.appendix;

/** Báo giá/hợp đồng chính (không tính phụ lục) */
export const mainQuotes = (list: ArchivedQuote[]): ArchivedQuote[] => list.filter(q => !isAppendix(q));

/** Các phụ lục của một hợp đồng gốc, theo số thứ tự */
export const appendicesOf = (list: ArchivedQuote[], parentId: string): ArchivedQuote[] =>
  list.filter(q => q.config?.appendix?.parentId === parentId).sort((a, b) => (a.config!.appendix!.no - b.config!.appendix!.no));

/** Giá trị hợp đồng hiện tại = hợp đồng gốc + các phụ lục ĐÃ DUYỆT (chỉ khi hợp đồng gốc đã duyệt) */
export function currentContractValue(parent: ArchivedQuote, list: ArchivedQuote[]): number {
  if (!parent.contractApproved) return 0;
  return contractFinalValue(parent) + appendicesOf(list, parent.id).filter(a => a.contractApproved).reduce((s, a) => s + (a.totalAmount || 0), 0);
}

export interface AppendixInput { direction: AppendixDirection; amount: number; content: string; reason: string }

export function validateAppendix(i: { amount: number; content: string }): string[] {
  const errors: string[] = [];
  if (!(i.amount > 0)) errors.push('Nhập giá trị điều chỉnh lớn hơn 0.');
  if (!i.content.trim()) errors.push('Nhập nội dung điều chỉnh.');
  return errors;
}

/** Dựng bản ghi phụ lục (tạo mới, hoặc sửa phụ lục chưa duyệt khi có `existing`) */
export function buildAppendixRecord(
  parent: ArchivedQuote, input: AppendixInput,
  ctx: { existing?: ArchivedQuote; no: number; user?: { id: string; name: string }; now?: Date },
): ArchivedQuote {
  const { existing, no, user, now = new Date() } = ctx;
  const signed = input.direction === 'decrease' ? -input.amount : input.amount;
  return {
    ...existing,
    id: existing?.id ?? `aq_${parent.sector}_${now.getTime()}`,
    code: existing?.code ?? `${parent.code}-PL${String(no).padStart(2, '0')}`,
    sector: parent.sector,
    projectId: parent.projectId, projectName: parent.projectName,
    customerId: parent.customerId, customerName: parent.customerName,
    customerPhone: parent.customerPhone, customerAddress: parent.customerAddress,
    items: [],
    config: {
      customerRepresentative: parent.config?.customerRepresentative, customerTaxCode: parent.config?.customerTaxCode, customerEmail: parent.config?.customerEmail,
      appendix: { parentId: parent.id, parentCode: parent.code, no, direction: input.direction, content: input.content.trim(), reason: input.reason.trim() || undefined },
    } as ArchivedQuote['config'],
    totalAmount: signed,
    status: 'draft',
    isApproved: true,            // phụ lục không qua bước duyệt báo giá; chỉ duyệt như hợp đồng
    contractHtml: '',            // sửa nội dung thì dựng lại từ mẫu
    date: existing?.date ?? now.toISOString().slice(0, 10),
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    creatorId: existing?.creatorId ?? user?.id,
    creatorName: existing?.creatorName ?? user?.name,
  } as ArchivedQuote;
}

/** Mẫu bản in phụ lục (cố định, dùng chung các lĩnh vực; muốn sửa chữ thì bấm "Sửa nội dung" từng phụ lục) */
export const APPENDIX_TEMPLATE = `<h3 style="text-align:center"><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong></h3>
<p style="text-align:center"><strong>Độc lập - Tự do - Hạnh phúc</strong></p>
<h3 style="text-align:center"><strong>PHỤ LỤC HỢP ĐỒNG SỐ {{SO_PHU_LUC}}</strong></h3>
<p style="text-align:center"><em>(Kèm theo Hợp đồng số {{SO_HOP_DONG_GOC}})</em></p>
<p><em>Hôm nay, ngày {{NGAY}} tháng {{THANG}} năm {{NAM}}, chúng tôi gồm:</em></p>
<p><strong>BÊN A (Khách hàng): {{TEN_KHACH_HANG}}</strong><br />Địa chỉ: {{DIA_CHI_KHACH_HANG}}<br />Điện thoại: {{DIEN_THOAI_KHACH_HANG}}</p>
<p><strong>BÊN B (Nhà thầu): {{TEN_CONG_TY}}</strong><br />Địa chỉ: {{DIA_CHI_CONG_TY}}<br />Điện thoại: {{DIEN_THOAI_CONG_TY}}</p>
<p>Căn cứ Hợp đồng số {{SO_HOP_DONG_GOC}} của công trình <strong>{{CONG_TRINH}}</strong>, hai bên thống nhất ký phụ lục với nội dung sau:</p>
<p><strong>Điều 1. Nội dung điều chỉnh</strong></p>
<p>{{NOI_DUNG_DIEU_CHINH}}</p>
{{LY_DO_DIEU_CHINH}}
<p><strong>Điều 2. Giá trị điều chỉnh</strong></p>
<p>Giá trị hợp đồng {{TANG_GIAM}} <strong>{{GIA_TRI_PHU_LUC}}</strong> đồng (bằng chữ: {{GIA_TRI_PHU_LUC_CHU}}).</p>
<p>Giá trị hợp đồng sau điều chỉnh: <strong>{{GIA_TRI_SAU_DIEU_CHINH}}</strong> đồng.</p>
<p><strong>Điều 3. Hiệu lực</strong></p>
<p>Phụ lục là một phần không tách rời của Hợp đồng số {{SO_HOP_DONG_GOC}}. Các nội dung khác của hợp đồng giữ nguyên. Phụ lục được lập thành 02 bản, mỗi bên giữ 01 bản có giá trị như nhau.</p>
<table style="width:100%;border:0"><tbody><tr><td style="vertical-align:top;text-align:center;border:0"><strong>ĐẠI DIỆN BÊN A</strong><br /><em>(Ký và ghi rõ họ tên)</em><br /><br /><br /><br />{{DAI_DIEN_KHACH_HANG}}</td><td style="vertical-align:top;text-align:center;border:0"><strong>ĐẠI DIỆN BÊN B</strong><br /><em>(Ký, đóng dấu và ghi rõ họ tên)</em><br /><br /><br /><br />{{DAI_DIEN_CONG_TY}}</td></tr></tbody></table>`;

/**
 * Dựng bản in phụ lục. `priorTotal` = giá trị hợp đồng ngay TRƯỚC phụ lục này
 * (hợp đồng gốc + các phụ lục khác đã duyệt) để in "giá trị sau điều chỉnh".
 */
export function buildAppendixHtml(q: ArchivedQuote, parent: ArchivedQuote, priorTotal: number, business: BusinessParty | null, sectorName: string, today = new Date()): string {
  const info = q.config!.appendix!;
  const amount = Math.abs(q.totalAmount || 0);
  const values: Record<string, string> = {
    ...contractValues(q, business, sectorName, today),
    SO_PHU_LUC: esc(`${String(info.no).padStart(2, '0')}`),
    SO_HOP_DONG_GOC: esc(parent.code?.replace(/^BG/, 'HĐ')),
    NOI_DUNG_DIEU_CHINH: esc(info.content).replace(/\n/g, '<br />'),
    LY_DO_DIEU_CHINH: info.reason ? `<p>Lý do: ${esc(info.reason)}</p>` : '',
    TANG_GIAM: info.direction === 'decrease' ? 'giảm' : 'tăng',
    GIA_TRI_PHU_LUC: formatNumber(amount),
    GIA_TRI_PHU_LUC_CHU: amountInWords(amount),
    GIA_TRI_SAU_DIEU_CHINH: formatNumber(priorTotal + (q.totalAmount || 0)),
  };
  return fillTemplate(APPENDIX_TEMPLATE, values);
}
