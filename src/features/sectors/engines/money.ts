/**
 * SỐ TIỀN: giữ ĐÚNG kết quả phép tính, KHÔNG làm tròn đến đồng (chủ dự án chốt 10/12/2026).
 */

/** Chỉ bỏ sai số của máy tính (vd 2160000 × 1,05 = 2268000.0000000005), không làm tròn số liệu */
export const exact = (n: number): number => Number(n.toPrecision(15));

/** Hiển thị kiểu Việt Nam: chấm phân cách hàng nghìn, phẩy thập phân, giữ nguyên phần lẻ */
export const formatNumber = (n: number): string => n.toLocaleString('vi-VN', { maximumFractionDigits: 10 });

/** Chuỗi đang lưu trong ô tiền ("18000000.5") → chuỗi hiển thị ("18.000.000,5") */
export function groupMoney(raw: string): string {
  if (!raw) return '';
  const [int, dec] = raw.split('.');
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec === undefined ? '' : `,${dec}`);
}

/** Người dùng gõ / dán → chuỗi lưu. Dấu chấm là phân cách hàng nghìn, dấu phẩy là thập phân. */
export function ungroupMoney(typed: string): string {
  let s = typed.replace(/\./g, '').replace(/[^\d,]/g, '');
  if (s.indexOf(',') !== s.lastIndexOf(',')) s = s.replace(/,/g, '');   // dán "18,000,000": phẩy là hàng nghìn
  return s.replace(',', '.');
}
