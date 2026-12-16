/**
 * TỆP HỒ SƠ PHÁP LÝ của một dự án (bản vẽ, giấy tờ đã ký...). Xóa được: người đã tải lên hoặc quản trị.
 */
import React, { useState } from 'react';
import MiniLoader from '../../../components/MiniLoader';
import { BTN, CARD } from '../SectorWizard';
import { matches } from './model';
import type { FileStore } from './fileStore';
import { FileRow, PickFile, useFiles } from './shared';

interface Props {
  projectId: string;
  store: FileStore;
  currentUser?: { id: string; name: string };
  canManage: boolean;
}

export default function ProjectFiles({ projectId, store, currentUser, canManage }: Props) {
  const { files, error, busy, setError, reload, upload, remove } = useFiles(store, projectId);
  const [query, setQuery] = useState('');

  const add = (file: File) =>
    upload(file, { scope: 'project', projectId, title: '', uploadedById: currentUser?.id, uploadedByName: currentUser?.name });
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

  const shown = files.filter(f => matches(f, query));

  return (
    <section aria-label="Tệp hồ sơ" className={`${CARD} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-black">Tệp hồ sơ ({files.length})</h3>
        <div className="flex flex-wrap items-center gap-2">
          {busy && <MiniLoader label="Đang xử lý" />}
          <input className="rounded-xl border border-slate-300 px-3 py-2 text-sm" placeholder="Tìm hồ sơ..." aria-label="Tìm hồ sơ" value={query} onChange={e => setQuery(e.target.value)} />
          <PickFile label="Tải tệp lên" primary disabled={busy} onPick={add} />
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{error}</p>}
      {shown.length ? <div className="divide-y divide-slate-100">{shown.map(row)}</div>
        : <p className="text-sm text-slate-500">{files.length ? 'Không tìm thấy tệp phù hợp.' : 'Chưa có tệp nào.'}</p>}
    </section>
  );
}
