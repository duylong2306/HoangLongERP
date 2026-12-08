/** Chuyển đổi giữa báo giá đang soạn và bản ghi `archived_quotes` (sector = mã lĩnh vực tự tạo). */
import type { ArchivedQuote, Customer, Project, QuoteItem } from '../../types';
import type { CustomSector } from './model';
import { lineTotal, quoteTotals, toNumber, type UnitLine } from './engines/unitPrice';

export interface QuoteDraft {
  lines: UnitLine[];
  discount: string;   // %
  vat: string;        // %
  vatIncluded?: boolean; // đơn giá đã gồm VAT → không cộng thêm (hợp đồng làm sau cũng đọc cờ này)
  notes: string;
  existing?: ArchivedQuote;   // đang sửa bản đã lưu: giữ nguyên các trường khác của nó
}

export const newLine = (n = 0): UnitLine => ({ id: `ql_${Date.now()}_${n}_${Math.floor(Math.random() * 1000)}`, name: '', unit: '', qty: '1', length: '', width: '', unitPrice: '' });

export const emptyQuote = (sector: CustomSector): QuoteDraft => ({
  lines: [newLine()],
  discount: String(sector.rates.discount || 0),
  vat: String(sector.rates.vat || 0),
  notes: '',
});

const show = (n?: number) => (n ? String(n) : '');

export const draftFromQuote = (q: ArchivedQuote): QuoteDraft => ({
  lines: (q.items || []).map((it: QuoteItem) => ({
    id: it.id, name: it.productName, unit: it.unit || '', qty: String(it.qty ?? ''),
    length: show(it.width), width: show(it.height), unitPrice: String(it.unitPrice ?? ''),
  })),
  discount: String(q.config?.discountPercent ?? 0),
  vat: String(q.config?.vatPercent ?? 0),
  vatIncluded: !!q.config?.vatIncluded,
  notes: q.notes || '',
  existing: q,
});

/** Trả về danh sách lỗi (rỗng = lưu được) */
export function validateQuote(d: QuoteDraft): string[] {
  const errors: string[] = [];
  if (d.lines.length === 0) errors.push('Báo giá cần ít nhất một dòng.');
  d.lines.forEach((l, i) => {
    const row = `Dòng ${i + 1}`;
    if (!l.name.trim()) errors.push(`${row}: chưa có tên hạng mục.`);
    if (toNumber(l.qty) <= 0) errors.push(`${row}: số lượng phải lớn hơn 0.`);
    if ([l.length, l.width, l.unitPrice].some(v => toNumber(v) < 0)) errors.push(`${row}: kích thước và đơn giá không được âm.`);
  });
  if ([d.discount, d.vatIncluded ? '0' : d.vat].some(v => toNumber(v) < 0 || toNumber(v) > 100)) errors.push('Chiết khấu và VAT phải từ 0 đến 100%.');
  return errors;
}

export function buildQuoteRecord(
  d: QuoteDraft,
  ctx: { sector: CustomSector; project: Project; customer?: Customer; user?: { id: string; name: string }; now?: Date },
): ArchivedQuote {
  const { sector, project, customer, user, now = new Date() } = ctx;
  const old = d.existing;
  const discount = toNumber(d.discount);
  const vatIncluded = !!d.vatIncluded;
  const vat = vatIncluded ? 0 : toNumber(d.vat);   // đã gồm VAT thì lưu 0% để nơi khác không cộng lần nữa
  return {
    ...old,
    id: old?.id ?? `aq_${sector.key}_${now.getTime()}`,
    code: old?.code ?? `BG-${sector.abbr}-${now.getFullYear()}-${String(now.getTime()).slice(-6)}`,
    sector: sector.key as ArchivedQuote['sector'],   // mã `lv_...`
    projectId: project.id,
    projectName: project.name,
    customerId: project.customerId,
    customerName: customer?.name,
    customerPhone: customer?.phone,
    customerAddress: customer?.address,
    items: d.lines.map(l => ({
      id: l.id, productGroup: 'custom', pricingMethod: 'quick', productName: l.name.trim(), unit: l.unit.trim(),
      qty: toNumber(l.qty), width: toNumber(l.length) || undefined, height: toNumber(l.width) || undefined,
      unitPrice: toNumber(l.unitPrice), totalPrice: lineTotal(l),
    })),
    config: { ...old?.config, discountPercent: discount, vatPercent: vat, vatIncluded, accessoryPercent: 0, laborPercent: 0, generalPercent: 0, profitPercent: 0, wastagePercent: 0 },
    totalAmount: quoteTotals(d.lines, discount, vat, vatIncluded).total,
    notes: d.notes.trim(),
    status: old?.status ?? 'draft',
    date: old?.date ?? now.toISOString().slice(0, 10),
    createdAt: old?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    creatorId: old?.creatorId ?? user?.id,
    creatorName: old?.creatorName ?? user?.name,
  };
}
