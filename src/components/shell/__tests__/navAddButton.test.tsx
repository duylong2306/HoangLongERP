import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import AppRail, { RAIL_KEY } from '../AppRail';
import MobileNav from '../MobileNav';
import type { NavGroup, NavUser } from '../navModel';

const user: NavUser = { name: 'Quản trị', onProfile: () => {}, onReload: () => {}, onLogout: () => {} };
const setup = () => {
  const add = vi.fn();
  const open = vi.fn();
  const groups: NavGroup[] = [
    { id: 'demo', label: 'Phòng Dự Án Demo', icon: null, active: false, children: [{ id: 'a', label: 'Lĩnh vực thử', active: false, onSelect: open }], action: { label: 'Thêm lĩnh vực', onSelect: add } },
    { id: 'hr', label: 'Phòng Nhân Sự', icon: null, active: false, children: [{ id: 'b', label: 'Nhân sự', active: false, onSelect: () => {} }] },
  ];
  return { add, open, groups };
};

describe('nút "+" trên dòng nhóm menu', () => {
  afterEach(() => { cleanup(); localStorage.clear(); });

  it('menu mở rộng: chỉ nhóm có hành động mới có nút, bấm là gọi đúng hành động', () => {
    localStorage.setItem(RAIL_KEY, '1');
    const { add, groups } = setup();
    render(<AppRail brandName="LoLo" tops={[]} groups={groups} user={user} />);
    expect(screen.queryByTestId('rail-add-hr')).toBeNull();
    fireEvent.click(screen.getByTestId('rail-add-demo'));
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('menu thu gọn: hành động nằm trong menu nổi', () => {
    const { add, groups } = setup();
    render(<AppRail brandName="LoLo" tops={[]} groups={groups} user={user} />);
    expect(screen.queryByTestId('rail-add-demo')).toBeNull();
    fireEvent.click(screen.getByTestId('rail-group-demo'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Thêm lĩnh vực' }));
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('điện thoại: nút "+" ở thẻ Danh mục không mở nhầm trang con', () => {
    const { add, open, groups } = setup();
    render(<MobileNav tops={[]} groups={groups} user={user} activeTab="" />);
    fireEvent.click(screen.getByTestId('bn-cat'));
    fireEvent.click(screen.getByTestId('cat-add-demo'));
    expect(add).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });
});
