/** Mẫu soạn thảo và hồ sơ soạn từ mẫu: kiểu dữ liệu, cách chọn mẫu, nhóm biến để chèn, điền biến cho hồ sơ pháp lý. */
import type { ArchivedQuote, Customer, Project } from '../../../types';
import { contractValues, DEFAULT_CONTRACT_TEMPLATE, fillTemplate, type BusinessParty } from '../contractTemplate';
import { CONTRACT_VARIABLES, QUOTE_EXTRA_VARIABLES, QUOTE_VARIABLES } from '../contractVariables';
import { mainQuotes } from '../appendix';
import { DEFAULT_QUOTE_TEMPLATE } from '../quoteTemplate';
import type { CustomSector } from '../model';
import { searchKey } from '../files/model';

export type DocType = 'quote' | 'contract' | 'legal';
export const DOC_TYPE_LABEL: Record<DocType, string> = { quote: 'Báo giá', contract: 'Hợp đồng', legal: 'Pháp lý' };

export interface SectorDocument {
  id: string;
  kind: 'template' | 'project';
  docType: DocType;
  sectorKey?: string;     // trống = dùng cho mọi lĩnh vực
  projectId?: string;
  name: string;
  html: string;
  isDefault?: boolean;
  createdById?: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

/** Mẫu dùng được cho một lĩnh vực: mẫu mặc định đứng đầu, mẫu riêng của lĩnh vực trước mẫu dùng chung */
export function templatesFor(docs: SectorDocument[], docType: DocType, sectorKey?: string): SectorDocument[] {
  return docs
    .filter(d => d.kind === 'template' && d.docType === docType && (!d.sectorKey || d.sectorKey === sectorKey))
    .sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault) || Number(!!b.sectorKey) - Number(!!a.sectorKey) || a.name.localeCompare(b.name, 'vi'));
}
export const defaultTemplate = (docs: SectorDocument[], docType: DocType, sectorKey?: string) =>
  templatesFor(docs, docType, sectorKey).find(d => d.isDefault);

/** Mẫu đã soạn ở "Sửa lĩnh vực" trước đây, vẫn dùng khi thư viện chưa đặt mẫu mặc định */
export const sectorSettingTemplate = (sector: CustomSector | undefined, docType: DocType): string =>
  (docType === 'quote' ? sector?.quoteTemplate : docType === 'contract' ? sector?.contractTemplate : '') || '';

const LEGAL_STARTER = `<h3 style="text-align:center"><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong></h3>
<p style="text-align:center"><strong>Độc lập - Tự do - Hạnh phúc</strong></p>
<h3 style="text-align:center"><strong>BIÊN BẢN NGHIỆM THU</strong></h3>
<p><em>Hôm nay, ngày {{NGAY}} tháng {{THANG}} năm {{NAM}}, tại công trình {{CONG_TRINH}}, chúng tôi gồm:</em></p>
<p><strong>BÊN A (Khách hàng):</strong> {{TEN_KHACH_HANG}}<br />Địa chỉ: {{DIA_CHI_KHACH_HANG}}<br />Điện thoại: {{DIEN_THOAI_KHACH_HANG}}</p>
<p><strong>BÊN B (Đơn vị thực hiện):</strong> {{TEN_CONG_TY}}<br />Địa chỉ: {{DIA_CHI_CONG_TY}}<br />Người đại diện: {{DAI_DIEN_CONG_TY}}</p>
<p>Hai bên xác nhận công việc đã hoàn thành theo Hợp đồng số {{SO_HOP_DONG}}.</p>
<table style="width:100%;border:0"><tbody><tr><td style="text-align:center;border:0"><strong>ĐẠI DIỆN BÊN A</strong><br /><br /><br /><br />{{DAI_DIEN_KHACH_HANG}}</td><td style="text-align:center;border:0"><strong>ĐẠI DIỆN BÊN B</strong><br /><br /><br /><br />{{DAI_DIEN_CONG_TY}}</td></tr></tbody></table>`;

/** Nội dung khởi đầu khi soạn mẫu mới */
export const starterHtml = (docType: DocType): string =>
  docType === 'quote' ? DEFAULT_QUOTE_TEMPLATE : docType === 'contract' ? DEFAULT_CONTRACT_TEMPLATE : LEGAL_STARTER;

/** Biến chèn được, gom nhóm cho cột bên phải trình soạn thảo */
export function variableGroups(docType: DocType): { title: string; items: { name: string; desc: string }[] }[] {
  const all = docType === 'quote' ? QUOTE_VARIABLES : CONTRACT_VARIABLES;
  const blocks = new Set(QUOTE_EXTRA_VARIABLES.map(v => v.name));
  const groupOf = (name: string) => (blocks.has(name) ? 'Khối báo giá'
    : /KHACH_HANG/.test(name) ? 'Khách hàng'
    : /CONG_TY/.test(name) ? 'Công ty'
    : /TONG|TIEN|BANG_GIA|VAT|TAM_UNG/.test(name) ? 'Tiền và thanh toán'
    : 'Dự án và thời gian');
  return ['Khối báo giá', 'Khách hàng', 'Công ty', 'Dự án và thời gian', 'Tiền và thanh toán']
    .map(title => ({ title, items: all.filter(v => groupOf(v.name) === title) }))
    .filter(g => g.items.length);
}

/**
 * Tìm biến GẦN ĐÚNG trong cột biến: không phân biệt dấu, gõ từ theo thứ tự nào cũng được, chấp nhận thiếu chữ
 * ("khch" ra "khách") và viết tắt chữ đầu ("mst" ra "Mã số thuế"). Gõ tên nhóm thì hiện cả nhóm.
 */
export function searchVariables(groups: ReturnType<typeof variableGroups>, query: string) {
  const typed = searchKey(query).split(/[^a-z0-9]+/).filter(Boolean);
  if (!typed.length) return groups;
  const inOrder = (part: string, word: string) => { let i = 0; for (const c of word) if (c === part[i]) i++; return i === part.length; };
  const hit = (text: string) => {
    const words = searchKey(text).split(/[^a-z0-9]+/).filter(Boolean);
    const initials = words.map(w => w[0]).join('');
    return typed.every(t => words.some(w => w.includes(t) || (t.length >= 3 && w[0] === t[0] && inOrder(t, w))) || (t.length >= 2 && initials.includes(t)));
  };
  return groups.map(g => ({ ...g, items: g.items.filter(v => hit(`${v.desc} ${v.name} ${g.title}`)) })).filter(g => g.items.length);
}

const BLANK = '……………………';
const MONEY_VARIABLES = ['SO_HOP_DONG', 'BANG_GIA', 'TONG_CONG', 'TONG_CONG_CHU', 'SO_TIEN_CONG_LAI'];

/**
 * Điền biến cho hồ sơ của một dự án. Số liệu tiền lấy từ hợp đồng mới nhất đã duyệt (không có thì báo giá mới nhất);
 * dự án chưa có báo giá thì các ô tiền để "……" cho người soạn tự điền.
 */
export function fillForProject(
  html: string,
  ctx: { project?: Project; customer?: Customer; sectorName: string; business: BusinessParty | null; quotes: ArchivedQuote[]; today?: Date },
): string {
  const { project, customer, sectorName, business, quotes, today = new Date() } = ctx;
  const mine = mainQuotes(quotes).filter(q => q.projectId === project?.id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const source = mine.find(q => q.contractApproved) || mine.find(q => q.isApproved) || mine[0];
  const quote = {
    ...(source || { code: '', items: [], totalAmount: 0, config: {} }),
    projectName: project?.name, customerName: customer?.name, customerPhone: customer?.phone, customerAddress: customer?.address,
  } as unknown as ArchivedQuote;
  const values = contractValues(quote, business, sectorName, today);
  if (!source) MONEY_VARIABLES.forEach(name => { values[name] = BLANK; });
  return fillTemplate(html, values);
}
