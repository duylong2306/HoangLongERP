/**
 * Dữ liệu và quy tắc kiểm tra của LĨNH VỰC TỰ TẠO. Toàn hàm thuần (không đụng giao diện, không gọi mạng).
 */
import type { KanbanColumn } from '../../lib/kanbanLogic';
import { BUILTIN_SECTORS, type BuiltinSectorKey } from './registry';
import { unknownVariables } from './contractVariables';
import { emptyTerms, validateTerms, type QuoteTerms } from './terms';
import { validateSheets, type SectorSheet } from './engines/sheet';

export type CalcMethod = 'unit' | 'composition' | 'takeoff' | 'sheet';

export const CALC_METHODS: { key: CalcMethod; name: string; desc: string }[] = [
  { key: 'unit', name: 'Đơn giá', desc: 'Số lượng × kích thước × đơn giá' },
  { key: 'composition', name: 'Cấu thành', desc: 'Vật tư + hao hụt + tỷ lệ chi phí' },
  { key: 'takeoff', name: 'Bóc khối lượng', desc: 'Phần → Hạng mục → Dòng đo' },
  { key: 'sheet', name: 'Bảng tính tự tạo', desc: 'Cột và công thức riêng của công ty' },
];

export const RATE_FIELDS = [
  { key: 'wastage', name: 'Hao hụt %' },
  { key: 'labor', name: 'Nhân công %' },
  { key: 'general', name: 'Chi phí chung %' },
  { key: 'profit', name: 'Lợi nhuận %' },
  { key: 'discount', name: 'Chiết khấu %' },
  { key: 'vat', name: 'VAT %' },
] as const;

export type SectorRates = Record<(typeof RATE_FIELDS)[number]['key'], number>;

export interface CustomSector {
  key: string;                    // lv_... — không bao giờ đổi sau khi tạo
  name: string;
  abbr: string;                   // ký hiệu viết tắt, dùng cho mã dự án / báo giá sau này
  methods: CalcMethod[];
  rates: SectorRates;
  sheets?: SectorSheet[];         // các công thức của cách tính "Bảng tính tự tạo"
  legacyKey?: BuiltinSectorKey;   // sao chép từ lĩnh vực cũ nào (dùng khi chuyển dữ liệu)
  terms?: QuoteTerms;             // điều khoản & đợt thanh toán MẶC ĐỊNH, điền sẵn vào báo giá mới
  contractTemplate?: string;      // mẫu hợp đồng riêng (HTML có biến {{...}}); trống = dùng mẫu chung
  quoteTemplate?: string;         // mẫu bản in báo giá riêng (HTML có biến {{...}}); trống = dùng mẫu chung
  active: boolean;
}

/** Bản nháp trong trình khởi tạo: chưa có key nghĩa là lĩnh vực mới. */
export type SectorDraft = Omit<CustomSector, 'key'> & { key?: string; columns: KanbanColumn[] };

/** Ký hiệu đã dùng cho 3 lĩnh vực cũ (xem lib/projectId.ts) */
const RESERVED_ABBR = ['XD', 'NT', 'CK'];

export const newColumnId = (n = 0): string => `col_custom_${Date.now()}_${n}_${Math.floor(Math.random() * 1000)}`;

export const newColumn = (name = '', n = 0): KanbanColumn => ({
  id: newColumnId(n),
  name,
  color: 'bg-slate-700',
  iconColor: 'text-slate-400',
  automation: { type: 'none', statusSet: 'processing', textStyleStyleBold: true, textStyleStyleColor: '' },
});

/** 3 cột gợi ý cho lĩnh vực tạo từ đầu. */
export const starterColumns = (): KanbanColumn[] => {
  const done = newColumn('HOÀN THÀNH', 2);
  done.automation = { ...done.automation!, type: 'auto_complete', statusSet: 'completed' };
  return [newColumn('TIẾP NHẬN', 0), newColumn('ĐANG LÀM', 1), done];
};

export const emptyDraft = (): SectorDraft => ({
  name: '',
  abbr: '',
  methods: ['unit'],
  rates: { wastage: 0, labor: 0, general: 0, profit: 0, discount: 0, vat: 0 },
  terms: emptyTerms(),
  active: true,
  columns: starterColumns(),
});

/**
 * Sao chép cột của lĩnh vực cũ: GIỮ NGUYÊN mã cột và cấu hình tự động. Nhờ vậy khi chuyển dữ liệu,
 * vị trí thẻ dự án và công việc không phải đổi (kế hoạch mục 3).
 */
export const copyColumns = (columns: KanbanColumn[]): KanbanColumn[] => JSON.parse(JSON.stringify(columns));

export const newSectorKey = (): string => `lv_${Date.now().toString(36)}`;

/** Gợi ý ký hiệu từ chữ cái đầu của tên: "Rèm cửa" → "RC". */
export const suggestAbbr = (name: string): string =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'D')
    .split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0]).join('').toUpperCase().slice(0, 4);

const same = (a: string, b: string) => a.trim().toLocaleLowerCase('vi') === b.trim().toLocaleLowerCase('vi');

/** Trả về danh sách lỗi (rỗng = lưu được). `others` là mọi lĩnh vực tự tạo đang có. */
export function validateDraft(d: SectorDraft, others: CustomSector[]): string[] {
  const errors: string[] = [];
  const rest = others.filter(s => s.key !== d.key);
  const name = d.name.trim();

  if (!name) errors.push('Chưa đặt tên lĩnh vực.');
  else if ([...Object.values(BUILTIN_SECTORS), ...rest].some(s => same(s.name, name))) errors.push('Tên lĩnh vực đã có.');

  if (!/^[A-Z0-9]{2,4}$/.test(d.abbr)) errors.push('Ký hiệu gồm 2–4 chữ in hoa hoặc số.');
  else if (RESERVED_ABBR.includes(d.abbr) || rest.some(s => s.abbr === d.abbr)) errors.push('Ký hiệu đã được dùng.');

  if (d.columns.length === 0) errors.push('Cần ít nhất một cột Kanban.');
  else if (d.columns.some(c => !c.name.trim())) errors.push('Có cột Kanban chưa đặt tên.');
  else if (d.columns.some((c, i) => d.columns.findIndex(o => same(o.name, c.name)) !== i)) errors.push('Có hai cột Kanban trùng tên.');

  if (d.methods.length === 0) errors.push('Chọn ít nhất một cách tính báo giá.');
  if (Object.values(d.rates).some(v => !Number.isFinite(v) || v < 0 || v > 100)) errors.push('Tỷ lệ phải từ 0 đến 100.');

  if (d.methods.includes('sheet') && d.sheets) errors.push(...validateSheets(d.sheets).map(e => `Bảng tính: ${e}`));

  // Điều khoản mặc định và mẫu hợp đồng
  if (d.terms) errors.push(...validateTerms(d.terms).map(e => `Điều khoản mặc định: ${e}`));
  const bad = unknownVariables(d.contractTemplate || '');
  if (bad.length) errors.push(`Mẫu hợp đồng có biến không đúng: ${bad.map(b => `{{${b}}}`).join(', ')}.`);
  const badQuote = unknownVariables(d.quoteTemplate || '', 'quote');
  if (badQuote.length) errors.push(`Mẫu bản in báo giá có biến không đúng: ${badQuote.map(b => `{{${b}}}`).join(', ')}.`);

  return errors;
}
