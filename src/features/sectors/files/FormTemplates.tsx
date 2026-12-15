/**
 * Menu "Biểu Mẫu Hồ Sơ" trong Thư Viện: gom biểu mẫu của mọi lĩnh vực. Ai cũng xem trước và tải được;
 * người được cấp quyền ở dòng "Biểu Mẫu Hồ Sơ" (màn Phân Quyền) thêm / cập nhật / xóa ngay tại đây.
 */
import React from 'react';
import type { CustomSector } from '../model';
import type { TemplateRights } from '../access';
import { defaultFileStore, type FileStore } from './fileStore';
import TemplateLibrary from './TemplateLibrary';

interface Props { sectors: CustomSector[]; store?: FileStore; currentUser?: { id: string; name: string }; rights?: TemplateRights }

export default function FormTemplates({ sectors, store = defaultFileStore, currentUser, rights }: Props) {
  return <TemplateLibrary sectors={sectors} store={store} currentUser={currentUser} rights={rights} />;
}
