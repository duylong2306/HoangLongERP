/**
 * THƯ VIỆN BIỂU MẪU chung của công ty: ai vào được màn hồ sơ đều tra cứu và tải được;
 * chỉ quản trị thêm / cập nhật / xóa. Cập nhật bản mới vẫn giữ bản cũ.
 */
import React, { useState } from 'react';
import MiniLoader from '../../../components/MiniLoader';
import { BTN, CARD } from '../SectorWizard';
import type { CustomSector } from '../model';
import { groupVersions, matches, type SectorFile } from './model';
import type { FileStore } from './fileStore';
import { FileRow, PickFile, useFiles } from './shared';

interface Props {
  sectors: CustomSector[];
  store: FileStore;
  currentUser?: { id: string; name: string };
  canManage: boolean;
  initialQuery?: string;
  /** Thư viện riêng của 1 lĩnh vực: chỉ hiện biểu mẫu của lĩnh vực đó và biểu mẫu dùng chung */
  onlySector?: string;
}

const INPUT = 'rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';

export default function TemplateLibrary({ sectors, store, currentUser, canManage, initialQuery = '', onlySector }: Props) {
  const { files, error, busy, setError, reload, upload, remove } = useFiles(store, '');
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [target, setTarget] = useState(onlySector || '');

  const add = (file: File, info: { title: string; note: string; sectorKey?: string }) =>
    upload(file, { scope: 'library', title: info.title, note: info.note || undefined, sectorKey: info.sectorKey, uploadedById: currentUser?.id, uploadedByName: currentUser?.name });

  const addNew = async (file: File) => {
    const name = title.trim() || file.name.replace(/\.[^.]+$/, '');
    if (await add(file, { title: name, note: note.trim(), sectorKey: target || undefined })) { setTitle(''); setNote(''); }
  };

  const sectorName = (key?: string) => (key ? sectors.find(s => s.key === key)?.name || 'Lĩnh vực khác' : 'Dùng chung');
  // Cùng tên + cùng lĩnh vực = các phiên bản của một biểu mẫu
  const groups = groupVersions(files || [], f => `${f.sectorKey || ''}|${f.title}`)
    .filter(g => !onlySector || !g.current.sectorKey || g.current.sectorKey === onlySector)
    .filter(g => matches(g.current, query) && (!filter || !g.current.sectorKey || g.current.sectorKey === filter));
  const row = (f: SectorFile, extra?: React.ReactNode) => (
    <FileRow key={f.id} file={f} store={store} onError={setError} canDelete={canManage} onDelete={() => remove(f)}>{extra}</FileRow>
  );

  return (
    <div className="space-y-3">
      <div className={`${CARD} flex flex-wrap items-center gap-2`}>
        <input className={`${INPUT} flex-1 min-w-48`} placeholder="Tìm biểu mẫu..." aria-label="Tìm biểu mẫu" value={query} onChange={e => setQuery(e.target.value)} />
        {!onlySector && (
          <select className={INPUT} aria-label="Lọc theo lĩnh vực" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">Mọi lĩnh vực</option>
            {sectors.map(s => <option key={s.key} value={s.key}>{s.name}</option>)}
          </select>
        )}
        {busy && <MiniLoader label="Đang xử lý" />}
      </div>

      {canManage && (
        <div className={`${CARD} flex flex-wrap items-center gap-2`}>
          <p className="w-full text-sm font-black">Thêm biểu mẫu</p>
          <input className={`${INPUT} flex-1 min-w-48`} placeholder="Tên biểu mẫu (để trống = tên tệp)" aria-label="Tên biểu mẫu" value={title} onChange={e => setTitle(e.target.value)} />
          <input className={`${INPUT} flex-1 min-w-48`} placeholder="Ghi chú" aria-label="Ghi chú biểu mẫu" value={note} onChange={e => setNote(e.target.value)} />
          <select className={INPUT} aria-label="Dành cho lĩnh vực" value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">Dùng chung</option>
            {sectors.map(s => <option key={s.key} value={s.key}>{s.name}</option>)}
          </select>
          <PickFile label="Chọn tệp và thêm" primary disabled={busy || !files} onPick={addNew} />
        </div>
      )}

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{error}</p>}

      {!files ? (
        <div className={CARD}>{error ? <button type="button" className={BTN} onClick={reload}>Tải lại</button> : <MiniLoader label="Đang tải" />}</div>
      ) : groups.length === 0 ? (
        <div className={`${CARD} text-center text-sm text-slate-500`}>{files.length ? 'Không tìm thấy biểu mẫu phù hợp.' : 'Thư viện chưa có biểu mẫu.'}</div>
      ) : (
        groups.map(g => (
          <section key={g.key} aria-label={g.current.title} className={CARD}>
            <h3 className="text-sm font-black">{g.current.title}
              <span className="ml-2 rounded-full border border-[#bcd0ff] bg-[#e8efff] px-2 py-0.5 text-[11px] text-[#0d47c9]">{sectorName(g.current.sectorKey)}</span>
              {g.older.length > 0 && <span className="ml-2 text-xs font-normal text-slate-500">bản {g.older.length + 1}</span>}
            </h3>
            {row(g.current, canManage && (
              <PickFile label="Cập nhật bản mới" disabled={busy} onPick={f => add(f, { title: g.current.title, note: '', sectorKey: g.current.sectorKey })} />
            ))}
            {g.older.length > 0 && (
              <details className="mt-1 text-sm text-slate-500">
                <summary className="cursor-pointer text-xs font-bold">Bản cũ ({g.older.length})</summary>
                {g.older.map(f => row(f))}
              </details>
            )}
          </section>
        ))
      )}
    </div>
  );
}
