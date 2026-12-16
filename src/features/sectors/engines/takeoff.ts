/**
 * CÁCH TÍNH "BÓC KHỐI LƯỢNG": Phần → Hạng mục → Dòng đo. Toàn hàm thuần.
 * Công thức theo màn Xây dựng (lib/takeoffCalc.ts):
 *   KL dòng đo   = Số BP × Dài × Rộng × Cao × S.Phụ   (ô trống thì bỏ qua; cho phép số ÂM để trừ cửa, ô trống)
 *   KL hạng mục  = tổng KL các dòng đo
 *   Đơn giá      = (Vật tư + Nhân công) × Hệ số
 * Khác màn cũ: KHÔNG làm tròn ở bất kỳ bước nào (xem money.ts), nên không dùng lại computeTakeoff.
 */
import { exact } from './money';
import { toNumber } from './unitPrice';

export interface MeasureRow {
  id: string;
  name: string;      // vị trí / diễn giải: "trục 2", "trừ cửa"
  soBP: string;
  dai: string;
  rong: string;
  cao: string;
  phu: string;
}

export interface TakeoffData {
  section: string;   // tên phần, vd "1. PHẦN THÁO DỠ"
  vatTu: string;     // đơn giá vật tư
  nhanCong: string;  // đơn giá nhân công
  heSo: string;      // trống = 1
  measures: MeasureRow[];
  from?: string;     // mã hạng mục khác: mỗi dòng đo nhân thêm khối lượng của hạng mục đó (vd trát = 2 × xây)
}

export const MEASURE_FACTORS = [['soBP', 'Số BP'], ['dai', 'Dài'], ['rong', 'Rộng'], ['cao', 'Cao'], ['phu', 'S.Phụ']] as const;

export const newMeasure = (n = 0): MeasureRow => ({
  id: `ms_${Date.now()}_${n}_${Math.floor(Math.random() * 1000)}`, name: '', soBP: '', dai: '', rong: '', cao: '', phu: '',
});

/** Không ô nào có số → 0 (giống PRODUCT() của Excel) */
export function measureKl(m: MeasureRow): number {
  const factors = MEASURE_FACTORS.map(([key]) => m[key].trim()).filter(v => v !== '').map(toNumber);
  return factors.length ? exact(factors.reduce((a, b) => a * b, 1)) : 0;
}

/** `source` = khối lượng hạng mục được lấy sang (bằng 1 khi không liên kết) */
export const takeoffQty = (t: TakeoffData, source = 1): number => exact(t.measures.reduce((sum, m) => sum + measureKl(m) * source, 0));

export const takeoffUnitPrice = (t: TakeoffData): number =>
  exact((toNumber(t.vatTu) + toNumber(t.nhanCong)) * (t.heSo.trim() === '' ? 1 : toNumber(t.heSo)));
