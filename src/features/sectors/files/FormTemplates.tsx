/**
 * Menu "Biểu Mẫu Hồ Sơ" trong Thư Viện: mẫu soạn thảo của mọi lĩnh vực. Ai cũng xem được;
 * người được cấp quyền ở dòng "Biểu Mẫu Hồ Sơ" (màn Phân Quyền) soạn / sửa / xóa ngay tại đây.
 */
import React from 'react';
import type { CustomSector } from '../model';
import type { TemplateRights } from '../access';
import FormsHub from '../templates/FormsHub';
import type { DocStore } from '../templates/docStore';
import { templateRights } from '../access';

interface Props { sectors: CustomSector[]; docStore?: DocStore; currentUser?: { id: string; name: string }; rights?: TemplateRights }

export default function FormTemplates({ sectors, docStore, currentUser, rights = templateRights(false) }: Props) {
  return <FormsHub sectors={sectors} docStore={docStore} currentUser={currentUser} rights={rights} />;
}
