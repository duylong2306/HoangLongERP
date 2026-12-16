/**
 * CÁCH TÍNH "ĐƠN GIÁ": số lượng × dài × rộng/cao × đơn giá. Toàn hàm thuần.
 * Quy tắc:
 *  - Kích thước để trống (hoặc 0) coi là 1, tức không nhân.
 *  - KHÔNG làm tròn kích thước, thành tiền, chiết khấu, VAT (xem money.ts).
 *  - VAT tính trên số tiền SAU chiết khấu.
 *  - "Giá đã bao gồm VAT": đơn giá đã có thuế nên KHÔNG cộng thêm VAT.
 */
import type { CompPart } from './composition';
import type { TakeoffData } from './takeoff';
import type { SheetData } from './sheet';
import { exact } from './money';

export interface UnitLine {
  id: string;
  name: string;
  unit: string;
  qty: string;        // giữ dạng chữ đang gõ (cho phép "2,5")
  length: string;
  width: string;
  unitPrice: string;
  /** Có `parts` = hạng mục tính theo CẤU THÀNH: `unitPrice` do máy tính từ các dòng này, không gõ tay */
  parts?: CompPart[];
  /** Có `takeoff` = hạng mục BÓC KHỐI LƯỢNG: `qty` và `unitPrice` do máy tính */
  takeoff?: TakeoffData;
  /** Có `sheet` = hạng mục theo BẢNG TÍNH TỰ TẠO (giữ bản công thức lúc lập): `qty` và `unitPrice` do máy tính */
  sheet?: SheetData;
}

/** Đọc số người dùng gõ: nhận dấu phẩy thập phân; trống hoặc sai thì 0 */
export const toNumber = (raw: string | number | null | undefined): number => {
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? '').trim().replace(/,/g, '.'));
  return Number.isFinite(n) ? n : 0;
};

/** Phần kích thước của dòng (m, m² ...) */
export const lineMeasure = (line: Pick<UnitLine, 'length' | 'width'>): number =>
  exact((toNumber(line.length) || 1) * (toNumber(line.width) || 1));

export const lineTotal = (line: UnitLine): number =>
  exact(toNumber(line.qty) * lineMeasure(line) * toNumber(line.unitPrice));

export interface QuoteTotals { subtotal: number; discount: number; vat: number; total: number }

export function quoteTotals(lines: UnitLine[], discountPercent: number, vatPercent: number, vatIncluded = false): QuoteTotals {
  const subtotal = exact(lines.reduce((sum, l) => sum + lineTotal(l), 0));
  const discount = exact(subtotal * discountPercent / 100);
  const vat = vatIncluded ? 0 : exact((subtotal - discount) * vatPercent / 100);
  return { subtotal, discount, vat, total: exact(subtotal - discount + vat) };
}
