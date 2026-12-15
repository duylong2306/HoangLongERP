/** Phần dùng chung của hồ sơ pháp lý và thư viện: tải danh sách, xem nhanh, tải về, xóa, nút chọn tệp. */
import React, { useCallback, useEffect, useState } from 'react';
import { Download, Eye, Trash2, Upload, X } from 'lucide-react';
import { BTN, BTN_PRIMARY } from '../SectorWizard';
import { formatSize, previewKind, MAX_FILE_BYTES, type SectorFile } from './model';
import type { FileStore, NewFile } from './fileStore';

export function useFiles(store: FileStore, filterKey: string) {
  const [files, setFiles] = useState<SectorFile[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // filterKey: '' = thư viện, còn lại = mã dự án
  const reload = useCallback(async () => {
    try {
      setFiles(await store.list(filterKey ? { scope: 'project', projectId: filterKey } : { scope: 'library' }));
      setError('');
    } catch (e: any) {
      setError(e?.message || 'Không tải được danh sách tệp.');
    }
  }, [store, filterKey]);

  useEffect(() => { setFiles(null); reload(); }, [reload]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await action(); await reload(); return true; } catch (e: any) { setError(e?.message || 'Không thực hiện được.'); return false; } finally { setBusy(false); }
  };

  return {
    files, error, busy, setError, reload,
    upload: (file: File, info: NewFile) => {
      if (file.size > MAX_FILE_BYTES) { setError(`"${file.name}" lớn hơn 20 MB.`); return Promise.resolve(false); }
      return run(() => store.upload(file, info));
    },
    remove: (file: SectorFile) => {
      if (!window.confirm(`Xóa hẳn tệp "${file.fileName}"? Không khôi phục được.`)) return Promise.resolve(false);
      return run(() => store.remove(file));
    },
  };
}

/** Nút "chọn tệp" kiểu nút thường */
export function PickFile({ label, disabled, primary, accept, onPick }: { accept?: string; label: string; disabled?: boolean; primary?: boolean; onPick: (file: File) => void }) {
  return (
    <label className={`${primary ? BTN_PRIMARY : BTN} ${disabled ? 'pointer-events-none opacity-50' : ''}`}>
      <Upload className="w-3.5 h-3.5" /> {label}
      <input type="file" className="sr-only" aria-label={label} disabled={disabled} accept={accept}
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} />
    </label>
  );
}

/** Một dòng tệp: thông tin + Xem / Tải về / Xóa */
export function FileRow({ file, store, canDelete, onDelete, onError, children }: {
  file: SectorFile; store: FileStore; canDelete: boolean; onDelete: () => void; onError: (message: string) => void; children?: React.ReactNode;
}) {
  const [preview, setPreview] = useState('');
  const kind = previewKind(file.fileName);

  const view = () => store.url(file.path).then(setPreview).catch((e: any) => onError(e?.message || 'Không mở được tệp.'));
  const download = () => store.url(file.path, file.fileName).then(url => {
    const link = document.createElement('a');
    link.href = url;
    link.download = file.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }).catch((e: any) => onError(e?.message || 'Không tải được tệp.'));

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-1.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold break-all">{file.fileName}</p>
        <p className="text-xs text-slate-500">
          {formatSize(file.size)} · {new Date(file.createdAt).toLocaleDateString('vi-VN')}{file.uploadedByName ? ` · ${file.uploadedByName}` : ''}
          {file.note ? ` · ${file.note}` : ''}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {kind && <button type="button" className={BTN} onClick={view}><Eye className="w-3.5 h-3.5" /> Xem</button>}
        <button type="button" className={BTN} onClick={download}><Download className="w-3.5 h-3.5" /> Tải về</button>
        {children}
        {canDelete && <button type="button" className={BTN} aria-label={`Xóa ${file.fileName}`} onClick={onDelete}><Trash2 className="w-3.5 h-3.5" /></button>}
      </div>

      {preview && (
        <div role="dialog" aria-label={`Xem ${file.fileName}`} className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-3">
          <div className="flex h-full w-full max-w-4xl flex-col rounded-2xl bg-white p-3">
            <div className="flex items-center justify-between gap-2 pb-2">
              <p className="min-w-0 truncate text-sm font-black">{file.fileName}</p>
              <div className="flex gap-2">
                {/* Điện thoại xem PDF trong khung hay chỉ thấy trang đầu → cho mở tab riêng */}
                <a className={BTN} href={preview} target="_blank" rel="noreferrer">Mở tab mới</a>
                <button type="button" className={BTN} onClick={() => setPreview('')}><X className="w-3.5 h-3.5" /> Đóng</button>
              </div>
            </div>
            {kind === 'image'
              ? <img src={preview} alt={file.fileName} className="min-h-0 flex-1 object-contain" />
              : <iframe src={preview} title={file.fileName} className="min-h-0 flex-1 rounded-xl border border-slate-200" />}
          </div>
        </div>
      )}
    </div>
  );
}
