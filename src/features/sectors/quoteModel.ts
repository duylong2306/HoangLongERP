/** Chuyển đổi giữa báo giá đang soạn và bản ghi `archived_quotes` (sector = mã lĩnh vực tự tạo). */
import type { ArchivedQuote, Customer, Project, QuoteItem } from '../../types';
import type { CustomSector } from './model';
import { compositionUnitPrice, newPart, type CompRates } from './engines/composition';
import { newMeasure, takeoffQty, takeoffUnitPrice } from './engines/takeoff';
import { blankSheet, sheetAmounts, type SectorSheet } from './engines/sheet';
import { lineTotal, quoteTotals, toNumber, type UnitLine } from './engines/unitPrice';
import { emptyTerms, isEmptyTerms, termsFromDefault, validateTerms, type QuoteTerms } from './terms';

export interface QuoteDraft {
  lines: UnitLine[];
  discount: string;   // %
  vat: string;        // %
  vatIncluded?: boolean; // đơn giá đã gồm VAT → không cộng thêm (hợp đồng làm sau cũng đọc cờ này)
  notes: string;
  rates?: CompRates;   // tỷ lệ cho các hạng mục Cấu thành
  terms: QuoteTerms;   // điều khoản & tiến độ thanh toán
  existing?: ArchivedQuote;   // đang sửa bản đã lưu: giữ nguyên các trường khác của nó
}

export const newLine = (n = 0): UnitLine => ({ id: `ql_${Date.now()}_${n}_${Math.floor(Math.random() * 1000)}`, name: '', unit: '', qty: '1', length: '', width: '', unitPrice: '' });

export const newCompositionLine = (wastage = 0, n = 0): UnitLine => ({ ...newLine(n), unitPrice: '0', parts: [newPart(wastage)] });

const NO_RATES: CompRates = { labor: '0', general: '0', profit: '0' };

/** Hạng mục bóc khối lượng mới; mặc định nằm cùng phần với hạng mục bóc khối lượng trước đó */
export const newTakeoffLine = (section = '', heSo = '1', n = 0): UnitLine => ({
  ...newLine(n), qty: '0', unitPrice: '0', takeoff: { section, vatTu: '', nhanCong: '', heSo, measures: [newMeasure()] },
});

/** Dòng theo bảng tính của lĩnh vực: chép luôn công thức hiện tại vào dòng để sửa bảng tính sau này không đổi giá cũ */
export const newSheetLine = (sector: CustomSector, n = 0, chosen?: SectorSheet): UnitLine => {
  const sheet = chosen || sector.sheets?.[0] || blankSheet();
  const columns = sheet.columns.map(c => ({ ...c }));
  return { ...newLine(n), unit: sheet.unit || '', unitPrice: '0', sheet: { columns, values: Object.fromEntries(columns.filter(c => c.value).map(c => [c.id, c.value!])) } };
};

/** Hệ số mặc định: sao chép từ Xây dựng thì 1,1 như màn cũ */
export const defaultHeSo = (sector: CustomSector): string => (sector.legacyKey === 'construction' ? '1.1' : '1');

/** Khối lượng một hạng mục bóc tách; hạng mục lấy khối lượng nơi khác thì tính nơi đó trước (chặn vòng lặp) */
function boardQty(line: UnitLine, lines: UnitLine[], seen: string[] = []): number {
  const t = line.takeoff!;
  if (!t.from) return takeoffQty(t);
  const source = lines.find(x => x.id === t.from && x.takeoff);
  if (!source || seen.includes(line.id)) return 0;
  return takeoffQty(t, boardQty(source, lines, [...seen, line.id]));
}

/** Tính lại khối lượng, đơn giá của các hạng mục do máy tính (gọi sau mỗi lần sửa) */
export function reprice(d: QuoteDraft): QuoteDraft {
  return {
    ...d,
    lines: d.lines.map(l => {
      if (l.parts) return { ...l, length: '', width: '', unitPrice: String(compositionUnitPrice(l.parts, d.rates ?? NO_RATES)) };
      if (l.takeoff) return { ...l, length: '', width: '', qty: String(boardQty(l, d.lines)), unitPrice: String(takeoffUnitPrice(l.takeoff)) };
      if (l.sheet) {
        const amounts = sheetAmounts(l.sheet);
        return { ...l, length: '', width: '', qty: String(amounts.qty), unitPrice: String(amounts.unitPrice) };
      }
      return l;
    }),
  };
}

/** Dòng đầu tiên theo cách tính của lĩnh vực: ưu tiên Đơn giá, rồi Cấu thành, rồi Bóc khối lượng */
export const emptyQuote = (sector: CustomSector): QuoteDraft => ({
  lines: [sector.methods.includes('sheet') ? newSheetLine(sector)
    : sector.methods.includes('unit') ? newLine()
    : sector.methods.includes('composition') ? newCompositionLine(sector.rates.wastage)
    : sector.methods.includes('takeoff') ? newTakeoffLine('', defaultHeSo(sector))
    : newLine()],
  rates: { labor: String(sector.rates.labor || 0), general: String(sector.rates.general || 0), profit: String(sector.rates.profit || 0) },
  discount: String(sector.rates.discount || 0),
  vat: String(sector.rates.vat || 0),
  notes: '',
  terms: termsFromDefault(sector.terms),   // điền sẵn theo điều khoản mặc định của lĩnh vực
});

const show = (n?: number) => (n ? String(n) : '');

export const draftFromQuote = (q: ArchivedQuote): QuoteDraft => ({
  lines: (q.items || []).map((it: QuoteItem) => ({
    id: it.id, name: it.productName, unit: it.unit || '', qty: String(it.qty ?? ''),
    length: show(it.width), width: show(it.height), unitPrice: String(it.unitPrice ?? ''),
    ...(it.parts?.length ? { parts: it.parts.map(x => ({ ...x })) } : {}),
    ...(it.sheet ? { sheet: { columns: it.sheet.columns.map(c => ({ ...c })), values: { ...it.sheet.values } } } : {}),
    ...(it.takeoff ? { takeoff: { ...it.takeoff, measures: it.takeoff.measures.map(x => ({ ...x })) } } : {}),
  })),
  rates: { labor: String(q.config?.laborPercent ?? 0), general: String(q.config?.generalPercent ?? 0), profit: String(q.config?.profitPercent ?? 0) },
  discount: String(q.config?.discountPercent ?? 0),
  vat: String(q.config?.vatPercent ?? 0),
  vatIncluded: !!q.config?.vatIncluded,
  notes: q.notes || '',
  // Báo giá lập trước khi có tính năng này: để trống, không tự điền mặc định vào bản cũ
  terms: q.config?.terms ? { ...emptyTerms(), ...q.config.terms, payments: q.config.terms.payments.map(p => ({ ...p })) } : emptyTerms(),
  existing: q,
});

/** Trả về danh sách lỗi (rỗng = lưu được) */
export function validateQuote(d: QuoteDraft): string[] {
  const errors: string[] = [];
  if (d.lines.length === 0) errors.push('Báo giá cần ít nhất một dòng.');
  d.lines.forEach((l, i) => {
    const row = `Dòng ${i + 1}`;
    if (!l.name.trim()) errors.push(`${row}: chưa có tên hạng mục.`);
    if (toNumber(l.qty) <= 0) errors.push(l.takeoff ? `${row}: khối lượng bóc tách phải lớn hơn 0.` : `${row}: số lượng phải lớn hơn 0.`);
    if (l.takeoff && [l.takeoff.vatTu, l.takeoff.nhanCong, l.takeoff.heSo].some(v => toNumber(v) < 0)) errors.push(`${row}: đơn giá vật tư, nhân công và hệ số không được âm.`);
    if ([l.length, l.width, l.unitPrice].some(v => toNumber(v) < 0)) errors.push(`${row}: kích thước và đơn giá không được âm.`);
    const sheetError = l.sheet && sheetAmounts(l.sheet).error;
    if (sheetError) errors.push(`${row}: công thức lỗi. ${sheetError}`);
    l.parts?.forEach((x, j) => {
      const sub = `${row}, cấu thành ${j + 1}`;
      if (!x.name.trim()) errors.push(`${sub}: chưa có tên.`);
      if (toNumber(x.qty) <= 0) errors.push(`${sub}: số lượng phải lớn hơn 0.`);
      if (toNumber(x.price) < 0) errors.push(`${sub}: đơn giá không được âm.`);
      if (toNumber(x.wastage) < 0 || toNumber(x.wastage) > 100) errors.push(`${sub}: hao hụt phải từ 0 đến 100%.`);
    });
  });
  if (d.lines.some(l => l.parts) && Object.values(d.rates ?? {}).some(v => toNumber(v) < 0 || toNumber(v) > 100)) errors.push('Nhân công, chi phí chung, lợi nhuận phải từ 0 đến 100%.');
  if ([d.discount, d.vatIncluded ? '0' : d.vat].some(v => toNumber(v) < 0 || toNumber(v) > 100)) errors.push('Chiết khấu và VAT phải từ 0 đến 100%.');
  errors.push(...validateTerms(d.terms ?? emptyTerms()));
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
  // Tỷ lệ chỉ lưu khi có hạng mục Cấu thành (để mở lại tính đúng như lúc lập)
  const rate = (v?: string) => (d.lines.some(l => l.parts) ? toNumber(v) : 0);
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
      id: l.id, productGroup: 'custom', pricingMethod: l.parts || l.takeoff || l.sheet ? 'detail' : 'quick', sheet: l.sheet, takeoff: l.takeoff && { ...l.takeoff, section: l.takeoff.section.trim() }, parts: l.parts?.map(x => ({ ...x, name: x.name.trim(), unit: x.unit.trim() })), productName: l.name.trim(), unit: l.unit.trim(),
      qty: toNumber(l.qty), width: toNumber(l.length) || undefined, height: toNumber(l.width) || undefined,
      unitPrice: toNumber(l.unitPrice), totalPrice: lineTotal(l),
    })),
    config: { ...old?.config, customerRepresentative: customer?.representative?.trim() || old?.config?.customerRepresentative, customerTaxCode: customer?.taxOrIdNumber?.trim() || old?.config?.customerTaxCode, customerEmail: customer?.email?.trim() || old?.config?.customerEmail, discountPercent: discount, vatPercent: vat, vatIncluded, accessoryPercent: 0, laborPercent: rate(d.rates?.labor), generalPercent: rate(d.rates?.general), profitPercent: rate(d.rates?.profit), wastagePercent: 0,
      // Điều khoản trống thì không lưu (để báo giá cũ mở ra lưu lại không bị đổi)
      terms: isEmptyTerms(d.terms) ? undefined : d.terms },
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
