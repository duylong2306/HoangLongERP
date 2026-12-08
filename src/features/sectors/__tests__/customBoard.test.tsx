/** Bảng Kanban THẬT chạy với lĩnh vực tự tạo: đúng cột, đúng dự án, tạo dự án đúng loại. */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ProjectKanbanBoard from '../../../components/ProjectKanbanBoard';
import { dbService } from '../../../lib/dbService';
import type { Project } from '../../../types';

// Test không được chạm máy chủ thật: bỏ kết nối Supabase (dbService tự trả dữ liệu rỗng)
vi.mock('../../../lib/supabase', async importOriginal => ({ ...(await importOriginal<object>()), getSupabase: () => null }));

const project = (id: string, name: string, type: Project['type']): Project => ({
  id, code: id, name, customerId: 'c1', address: '', type, contractValue: 0,
  startDate: '', endDate: '', pmId: 'e1', status: 'new', progress: 0, notes: '', image: '',
} as Project);

const noop = () => {};

describe('bảng dự án của lĩnh vực tự tạo', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('chỉ hiện dự án của lĩnh vực đó, theo cột của nó; form tạo dự án chỉ có lĩnh vực này', async () => {
    vi.spyOn(dbService.kanbanColumns, 'get').mockResolvedValue({
      columns: [{ id: 'col_x', name: 'ĐO ĐẠC RÈM', color: 'bg-slate-700', iconColor: 'text-slate-400' }], columnWidth: 280,
    });
    render(
      <ProjectKanbanBoard sector="lv_a" sectorName="Rèm cửa"
        projects={[project('p1', 'Rèm nhà anh Ba', 'lv_a'), project('p2', 'Tủ bếp chị Tư', 'furniture')]}
        customers={[]} employees={[]} tasks={[]} receipts={[]} payments={[]}
        onAddProject={noop} onUpdateProject={noop} onAddTask={noop} onUpdateTask={noop}
        currentUser={{ id: 'e1', name: 'Quản trị', username: 'admin', roleGroupIds: ['role_admin'] } as any} />,
    );
    expect(await screen.findByText('ĐO ĐẠC RÈM')).toBeTruthy();
    expect(screen.getByText('Rèm nhà anh Ba')).toBeTruthy();
    expect(screen.queryByText('Tủ bếp chị Tư')).toBeNull();

    const add = screen.getAllByRole('button').find(b => /tạo dự án|thêm dự án/i.test(`${b.textContent} ${b.getAttribute('title')}`));
    expect(add).toBeTruthy();
    fireEvent.click(add!);
    const select = (await screen.findByRole('option', { name: 'Rèm cửa' })).closest('select')!;
    expect(select.value).toBe('lv_a');
    expect(Array.from(select.options).map(o => o.value)).toEqual(['lv_a']);
  });
});
