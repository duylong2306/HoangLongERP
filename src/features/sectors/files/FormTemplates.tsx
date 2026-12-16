/**
 * Menu "Biểu Mẫu Hồ Sơ" trong Thư Viện: gom biểu mẫu của mọi lĩnh vực. Ai cũng xem trước và tải được;
 * người được cấp quyền ở dòng "Biểu Mẫu Hồ Sơ" (màn Phân Quyền) thêm / cập nhật / xóa ngay tại đây.
 */
import React from 'react';
import type { CustomSector } from '../model';
import type { TemplateRights } from '../access';
import { defaultFileStore, type FileStore } from './fileStore';
import FormsHub from '../templates/FormsHub';
import type { DocStore } from '../templates/docStore';
import { templateRights } from '../access';

interface Props { sectors: CustomSector[]; store?: FileStore; docStore?: DocStore; currentUser?: { id: string; name: string }; rights?: TemplateRights }

export default function FormTemplates({ sectors, store = defaultFileStore, docStore, currentUser, rights = templateRights(false) }: Props) {
  return <FormsHub sectors={sectors} fileStore={store} docStore={docStore} currentUser={currentUser} rights={rights} />;
}
