/**
 * CÁCH TÍNH "CẤU THÀNH": một hạng mục gồm nhiều dòng (vật tư, phụ kiện, công thợ). Toàn hàm thuần.
 *  - Mỗi dòng: số lượng × đơn giá × (1 + hao hụt%). Hao hụt đặt riêng từng dòng (công thợ để 0).
 *  - Giá gốc = tổng các dòng. Đơn giá hạng mục = giá gốc × (1 + nhân công% + chi phí chung% + lợi nhuận%).
 *  - Các tỷ lệ CỘNG trên giá gốc (không nhân chồng), giống màn Cơ khí và Nội thất cũ.
 *  - KHÔNG làm tròn đơn giá và giá gốc (xem money.ts).
 */
import { exact } from './money';
import { toNumber } from './unitPrice';

export interface CompPart {
  id: string;
  name: string;
  unit: string;
  qty: string;       // giữ dạng chữ đang gõ
  price: string;
  wastage: string;   // %
}

export interface CompRates { labor: string; general: string; profit: string }

export const newPart = (wastage = 0, n = 0): CompPart => ({
  id: `cp_${Date.now()}_${n}_${Math.floor(Math.random() * 1000)}`, name: '', unit: '', qty: '1', price: '', wastage: String(wastage || 0),
});

export const partTotal = (p: CompPart): number => exact(toNumber(p.qty) * toNumber(p.price) * (100 + toNumber(p.wastage)) / 100);

/** Giá gốc của MỘT đơn vị hạng mục */
export const primeCost = (parts: CompPart[]): number => exact(parts.reduce((sum, p) => sum + partTotal(p), 0));

export const compositionUnitPrice = (parts: CompPart[], r: CompRates): number =>
  exact(primeCost(parts) * (100 + toNumber(r.labor) + toNumber(r.general) + toNumber(r.profit)) / 100);
