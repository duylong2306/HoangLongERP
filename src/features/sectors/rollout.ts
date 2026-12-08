/**
 * Công ty nào được thấy Phòng Dự Án Demo. Đang phát triển nên CHỈ công ty thử nghiệm `test`.
 * Khi dùng ổn và mở cho mọi công ty: đổi DEMO_COMPANIES thành 'all'.
 * Đây là công tắc ẩn/hiện ở giao diện, KHÔNG phải lớp bảo mật (dữ liệu vẫn do RLS tách theo công ty).
 */
import { getHostInfo, type HostInfo } from '../../lib/tenant';

export const DEMO_COMPANIES: 'all' | readonly string[] = ['test'];

/**
 * Mã công ty đang dùng: theo tên miền (test.lolo.io.vn → "test"). Địa chỉ không có tên miền riêng
 * (máy dev, *.vercel.app) thì lấy mã công ty đã đăng nhập gần nhất (Login.tsx ghi lại).
 */
export function currentCompanySlug(host: HostInfo = getHostInfo()): string | null {
  if (host.kind === 'tenant') return host.slug;
  if (host.kind === 'root') return null;
  try { return localStorage.getItem('hl_erp_last_company_slug'); } catch { return null; }
}

export function isDemoEnabled(slug: string | null = currentCompanySlug()): boolean {
  return DEMO_COMPANIES === 'all' || (!!slug && DEMO_COMPANIES.includes(slug));
}
