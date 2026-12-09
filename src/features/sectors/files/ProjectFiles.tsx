/**
 * HỒ SƠ PHÁP LÝ của một dự án: theo danh mục "Hồ sơ cần lưu" của lĩnh vực + hồ sơ khác.
 * Tải bản mới KHÔNG xóa bản cũ. Xóa được: người đã tải lên hoặc quản trị.
 */
import React, { useState } from 'react';
import MiniLoader from '../../../components/MiniLoader';
import { BTN, CARD } from '../SectorWizard';
import { groupVersions, matches } from './model';
import type { FileStore } from './fileStore';
import { FileRow, PickFile, useFiles } from './shared';

interface Props {
  projectId: string;
  requiredDocs: string[];
  store: FileStore;
  currentUser?: { id: string; name: string };
  canManage: boolean;
  onFindTemplate: (title: string) => void;
}

export default function ProjectFiles({ projectId, requiredDocs, store, currentUser, canManage, onFindTemplate }: Props) {
  const { files, error, busy, setError, reload, upload, remove } = useFiles(store, projectId);
  const [query, setQuery] = useState('');

  const add = (file: File, title: string) =>
    upload(file, { scope: 'project', projectId, title, uploadedById: currentUser?.id, uploadedByName: currentUser?.name });
  const row = (f: Parameters<typeof FileRow>[0]['file']) => (
    <FileRow key={f.id} file={f} store={store} onError={setError} onDelete={() => remove(f)}
      canDelete={canManage || (!!currentUser && f.uploadedById === currentUser.id)} />
  );

  if (!files) {
    return (
      <div className={CARD}>
        {error ? <><p role="alert" className="text-sm font-bold text-red-700">{error}</p><button type="button" className={`${BTN} mt-3`} onClick={reload}>Tải lại</button></>
          : <MiniLoader label="Đang tải" />}
      </div>
    );
  }

  // Hồ sơ đúng danh mục gom theo tên; còn lại (kể cả tên đã bị bỏ khỏi danh mục) vào "Hồ sơ khác"
  const required = new Set(requiredDocs);
  const byDoc = new Map(groupVersions(files.filter(f => required.has(f.title)), f => f.title).map(g => [g.key, g]));
  const others = files.filter(f => !required.has(f.title) && matches(f, query));
  const shownDocs = requiredDocs.filter(name => {
    const g = byDoc.get(name);
    return !query.trim() || matches({ title: name, fileName: '' } as any, query) || !!g && [g.current, ...g.older].some(f => matches(f, query));
  });

  return (
    <div className="space-y-3">
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-2`}>
        <p className="text-sm font-bold" data-testid="docs-progress">
          {requiredDocs.length ? `Đã có ${byDoc.size}/${requiredDocs.length} hồ sơ cần lưu` : 'Lĩnh vực này không yêu cầu hồ sơ cụ thể'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {busy && <MiniLoader label="Đang xử lý" />}
          <input className="rounded-xl border border-slate-300 px-3 py-2 text-sm" placeholder="Tìm hồ sơ..." aria-label="Tìm hồ sơ" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{error}</p>}

      {shownDocs.map(name => {
        const group = byDoc.get(name);
        return (
          <section key={name} aria-label={name} className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-black">{name}
                {!group && <span className="ml-2 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700">Chưa có</span>}
              </h3>
              <div className="flex gap-2">
                <button type="button" className={BTN} onClick={() => onFindTemplate(name)}>Lấy mẫu</button>
                <PickFile label={group ? 'Thay bản mới' : 'Tải lên'} primary={!group} disabled={busy} onPick={f => add(f, name)} />
              </div>
            </div>
            {group && row(group.current)}
            {group && group.older.length > 0 && (
              <details className="mt-1 text-sm text-slate-500">
                <summary className="cursor-pointer text-xs font-bold">Bản cũ ({group.older.length})</summary>
                {group.older.map(row)}
              </details>
            )}
          </section>
        );
      })}

      <section aria-label="Hồ sơ khác" className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black">Hồ sơ khác</h3>
          <PickFile label="Thêm hồ sơ khác" disabled={busy} onPick={f => add(f, '')} />
        </div>
        {others.length ? <div className="divide-y divide-slate-100">{others.map(row)}</div> : <p className="mt-1 text-sm text-slate-500">Chưa có tệp nào.</p>}
      </section>
    </div>
  );
}
