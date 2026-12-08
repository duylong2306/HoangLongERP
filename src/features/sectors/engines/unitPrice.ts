/**
 * CÁCH TÍNH "ĐƠN GIÁ": số lượng × dài × rộng/cao × đơn giá. Toàn hàm thuần.
 * Quy tắc:
 *  - Kích thước để trống (hoặc 0) coi là 1, tức không nhân. Dài × rộng làm tròn 3 số lẻ (giống màn Cơ khí).
 *  - Thành tiền từng dòng, chiết khấu và VAT làm tròn đến đồng.
 *  - VAT tính trên số tiền SAU chiết khấu.
 *  - "Giá đã bao gồm VAT": đơn giá đã có thuế nên KHÔNG cộng thêm VAT.
 */
export interface UnitLine {
  id: string;
  name: string;
  unit: string;
  qty: string;        // giữ dạng chữ đang gõ (cho phép "2,5")
  length: string;
  width: string;
  unitPrice: string;
}

/** Đọc số người dùng gõ: nhận dấu phẩy thập phân; trống hoặc sai thì 0 */
export const toNumber = (raw: string | number | null | undefined): number => {
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? '').trim().replace(/,/g, '.'));
  return Number.isFinite(n) ? n : 0;
};

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Phần kích thước của dòng (m, m² ...) */
export const lineMeasure = (line: Pick<UnitLine, 'length' | 'width'>): number =>
  round3((toNumber(line.length) || 1) * (toNumber(line.width) || 1));

export const lineTotal = (line: UnitLine): number =>
  Math.round(toNumber(line.qty) * lineMeasure(line) * toNumber(line.unitPrice));

export interface QuoteTotals { subtotal: number; discount: number; vat: number; total: number }

export function quoteTotals(lines: UnitLine[], discountPercent: number, vatPercent: number, vatIncluded = false): QuoteTotals {
  const subtotal = lines.reduce((sum, l) => sum + lineTotal(l), 0);
  const discount = Math.round(subtotal * discountPercent / 100);
  const vat = vatIncluded ? 0 : Math.round((subtotal - discount) * vatPercent / 100);
  return { subtotal, discount, vat, total: subtotal - discount + vat };
}
