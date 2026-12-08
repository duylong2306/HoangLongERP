import { describe, it, expect } from 'vitest';
import {
  BUILTIN_SECTOR_KEYS, builtinSectorKey, isCustomSector, projectTabOfType, quoteSectorOfType, quoteTabOfType,
} from '../registry';
import { columnsForProject } from '../../../lib/projectProgress';
import { getDefaultColumns, type KanbanColumn } from '../../../lib/kanbanLogic';

describe('danh sách lĩnh vực — giữ đúng hành vi cũ', () => {
  // [loại dự án, tab Kanban, tab báo giá, mã lọc báo giá] — chép từ các biểu thức if/else trước khi gom
  it.each([
    ['construction', 'projects-construction', 'quotes-construction', 'construction'],
    ['furniture', 'projects-furniture', 'quotes', 'furniture'],
    ['mechanical', 'projects-mechanical', 'quotes-mechanical', 'mechanical'],
    ['general', 'projects-construction', 'quotes', 'furniture'],
    [undefined, 'projects-construction', 'quotes', 'furniture'],
    ['', 'projects-construction', 'quotes', 'furniture'],
  ])('%s', (type, projectTab, quoteTab, quoteSector) => {
    expect(projectTabOfType(type)).toBe(projectTab);
    expect(quoteTabOfType(type)).toBe(quoteTab);
    expect(quoteSectorOfType(type)).toBe(quoteSector);
  });

  it('ba lĩnh vực cũ', () => {
    expect(BUILTIN_SECTOR_KEYS).toEqual(['construction', 'furniture', 'mechanical']);
  });
});

describe('danh sách lĩnh vực — lĩnh vực lạ không bị coi là lĩnh vực cũ', () => {
  const custom = 'lv_rem_cua';

  it('không mượn tab hay mã của lĩnh vực cũ', () => {
    expect(isCustomSector(custom)).toBe(true);
    expect(builtinSectorKey(custom, 'furniture')).toBeNull();
    expect(projectTabOfType(custom)).toBe('projects-demo');
    expect(quoteTabOfType(custom)).toBe('quotes-demo');
    expect(quoteSectorOfType(custom)).toBe(custom);
  });

  it('tên trùng thuộc tính có sẵn của đối tượng cũng là lĩnh vực lạ', () => {
    expect(isCustomSector('toString')).toBe(true);
  });

  it('không mượn cột Kanban của Xây dựng', () => {
    const cons: KanbanColumn[] = [{ id: 'x', name: 'X', color: '', iconColor: '' }];
    expect(columnsForProject({ type: custom } as any, { construction: cons })).toEqual(getDefaultColumns());
    expect(columnsForProject({ type: 'general' } as any, { construction: cons })).toBe(cons);
  });
});
