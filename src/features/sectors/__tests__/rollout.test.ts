import { afterEach, describe, expect, it } from 'vitest';
import { currentCompanySlug, isDemoEnabled } from '../rollout';

describe('công tắc mở Phòng Dự Án Demo theo công ty', () => {
  afterEach(() => localStorage.clear());

  it('chỉ mở cho công ty test', () => {
    expect(isDemoEnabled('test')).toBe(true);
    expect(isDemoEnabled('hoanglong')).toBe(false);
    expect(isDemoEnabled(null)).toBe(false);
  });

  it('tên miền riêng quyết định công ty, không theo mã đã lưu trên máy', () => {
    localStorage.setItem('hl_erp_last_company_slug', 'test');
    expect(currentCompanySlug({ kind: 'tenant', slug: 'hoanglong' })).toBe('hoanglong');
    expect(currentCompanySlug({ kind: 'root' })).toBeNull();
  });

  it('máy dev / vercel.app lấy mã công ty đã đăng nhập', () => {
    expect(currentCompanySlug({ kind: 'other' })).toBeNull();
    localStorage.setItem('hl_erp_last_company_slug', 'test');
    expect(currentCompanySlug({ kind: 'other' })).toBe('test');
  });
});
