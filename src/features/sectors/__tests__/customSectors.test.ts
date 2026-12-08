import { afterEach, describe, expect, it, vi } from 'vitest';
import { customSectorName, setCustomSectors, SECTORS_UPDATED_EVENT } from '../customSectors';
import { emptyDraft } from '../model';
import { projectTabOfType, CUSTOM_PROJECT_TAB } from '../registry';

const sector = (key: string, name: string) => {
  const { columns, ...rest } = emptyDraft();
  return { ...rest, key, name };
};

describe('tên lĩnh vực tự tạo dùng chung', () => {
  afterEach(() => setCustomSectors([]));

  it('tra được tên theo mã; mã lạ trả về trống', () => {
    setCustomSectors([sector('lv_a', 'Rèm cửa')]);
    expect(customSectorName('lv_a')).toBe('Rèm cửa');
    expect(customSectorName('furniture')).toBeUndefined();
    expect(projectTabOfType('lv_a')).toBe(CUSTOM_PROJECT_TAB);
  });

  it('chỉ phát sự kiện khi danh sách thật sự đổi', () => {
    const heard = vi.fn();
    window.addEventListener(SECTORS_UPDATED_EVENT, heard);
    setCustomSectors([sector('lv_a', 'Rèm cửa')]);
    setCustomSectors([sector('lv_a', 'Rèm cửa')]);
    window.removeEventListener(SECTORS_UPDATED_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
