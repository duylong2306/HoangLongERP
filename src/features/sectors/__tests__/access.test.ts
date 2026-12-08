import { describe, expect, it } from 'vitest';
import { canViewSector, hasAnySectorPermission, sectorPermissionCode } from '../access';
import { camelToSnake, snakeToCamel } from '../../../lib/dbService';
import { newSectorKey } from '../model';

describe('quyền xem lĩnh vực tự tạo', () => {
  const allowed = ['projects-lv-abc', 'projects-furniture', 'project-office'];

  it('chỉ thấy lĩnh vực được tick riêng; quyền Phòng Dự Án không tự mở', () => {
    expect(canViewSector('lv_abc', allowed, false)).toBe(true);
    expect(canViewSector('lv_xyz', allowed, false)).toBe(false);
    expect(canViewSector('lv_xyz', [], true)).toBe(true);   // quản trị
  });

  it('nhận ra người có ít nhất một lĩnh vực', () => {
    expect(hasAnySectorPermission(allowed)).toBe(true);
    expect(hasAnySectorPermission(['projects-furniture', 'project-office'])).toBe(false);
  });

  it('mã quyền không bị biến dạng khi lưu/tải (đổi camelCase rồi snake_case)', () => {
    const code = sectorPermissionCode(newSectorKey());
    expect(camelToSnake(snakeToCamel(code))).toBe(code);
  });
});
