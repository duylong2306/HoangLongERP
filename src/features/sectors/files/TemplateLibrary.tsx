/**
 * THƯ VIỆN BIỂU MẪU chung của công ty, dạng bảng: Tên hồ sơ, Loại hồ sơ, Lĩnh vực, Cập nhật mới nhất, File.
 * Ai mở được đều tra cứu, xem trước và tải; thêm / cập nhật / xóa theo quyền truyền vào (không truyền = chỉ xem).
 * Cùng tên + cùng lĩnh vực = một hồ sơ; cập nhật bản mới vẫn giữ bản cũ.
 */
import React, { useState } from 'react';
import { Download, Eye, Plus, Trash2, X } from 'lucide-react';
import MiniLoader from '../../../components/MiniLoader';
import { BTN, BTN_PRIMARY, CARD } from '../SectorWizard';
import type { CustomSector } from '../model';
import { templateRights, type TemplateRights } from '../access';
import { checkLibraryFile, formatSize, groupVersions, libraryPreviewKind, matches, searchKey, DEFAULT_DOC_TYPES, LIBRARY_ACCEPT, type SectorFile } from './model';
import type { FileStore } from './fileStore';
import { PickFile, useFiles } from './shared';
import DocPreview from './DocPreview';

interface Props {
  sectors: CustomSector[];
  store: FileStore;
  currentUser?: { id: string; name: string };
  rights?: TemplateRights;
  initialQuery?: string;
  /** Thư viện riêng của 1 lĩnh vực: chỉ hiện biểu mẫu của lĩnh vực đó và biểu mẫu dùng chung */
  onlySector?: string;
}

/** Một dòng đang nhập, chưa lưu */
interface Draft { id: number; title: string; docType: string; sectorKey: string; file?: File }

const INPUT = 'rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm';
const TH = 'p-2 text-left text-xs font-bold text-slate-500';
const baseName = (name: string) => name.replace(/\.[^.]+$/, '');
const sameDoc = (sectorKey: string, title: string) => `${sectorKey}|${searchKey(title.trim())}`;

let draftSeq = 0;

export default function TemplateLibrary({ sectors, store, currentUser, rights = templateRights(false), initialQuery = '', onlySector }: Props) {
  const { files, error, busy, setError, reload, upload, remove } = useFiles(store, '');
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [preview, setPreview] = useState<SectorFile | null>(null);
  const [openOld, setOpenOld] = useState('');

  const newDraft = (file?: File): Draft => ({ id: ++draftSeq, title: file ? baseName(file.name) : '', docType: '', sectorKey: onlySector || '', file });
  const edit = (id: number, change: Partial<Draft>) => setDrafts(list => list.map(d => (d.id === id ? { ...d, ...change } : d)));

  const add = (file: File, info: { title: string; docType?: string; sectorKey?: string }) =>
    upload(file, { scope: 'library', title: info.title, docType: info.docType || undefined, sectorKey: info.sectorKey || undefined, uploadedById: currentUser?.id, uploadedByName: currentUser?.name });

  /** Chọn tệp cho một dòng: kiểm tra ngay để người dùng biết trước khi bấm lưu */
  const choose = async (file: File) => {
    const problem = await checkLibraryFile(file);
    setError(problem || '');
    return !problem;
  };

  /** Chọn nhiều tệp một lúc: mỗi tệp đạt yêu cầu thành một dòng */
  const addMany = async (list: File[]) => {
    const problems: string[] = [];
    const rows: Draft[] = [];
    for (const file of list) {
      const problem = await checkLibraryFile(file);
      if (problem) problems.push(problem); else rows.push(newDraft(file));
    }
    setDrafts(current => [...current.filter(d => d.file || d.title), ...rows]);
    setError(problems.join(' '));
  };

  const existing = new Set((files || []).map(f => sameDoc(f.sectorKey || '', f.title)));

  const save = async () => {
    const titleOf = (d: Draft) => d.title.trim() || (d.file ? baseName(d.file.name) : '');
    if (drafts.some(d => !d.file)) { setError('Mỗi dòng cần chọn một file hồ sơ.'); return; }
    const keys = drafts.map(d => sameDoc(d.sectorKey, titleOf(d)));
    if (new Set(keys).size < keys.length) { setError('Có hai dòng trùng tên hồ sơ trong cùng lĩnh vực.'); return; }
    // Trùng hồ sơ đã có = tải bản mới, nên cần quyền Sửa
    if (!rights.update && keys.some(k => existing.has(k))) { setError('Tên hồ sơ đã có. Đặt tên khác (cập nhật bản mới cần quyền Sửa).'); return; }
    // Lưu lần lượt; dòng nào xong thì bỏ khỏi danh sách, lỗi thì dừng và giữ lại các dòng chưa lưu
    for (const d of drafts) {
      if (!(await add(d.file!, { title: titleOf(d), docType: d.docType.trim(), sectorKey: d.sectorKey }))) return;
      setDrafts(list => list.filter(x => x.id !== d.id));
    }
  };

  const replace = async (file: File, current: SectorFile) => {
    if (await choose(file)) await add(file, { title: current.title, docType: current.docType, sectorKey: current.sectorKey });
  };

  const sectorName = (key?: string) => (key ? sectors.find(s => s.key === key)?.name || 'Lĩnh vực khác' : 'Dùng chung');
  const docTypes = [...new Set([...DEFAULT_DOC_TYPES, ...(files || []).map(f => f.docType || '').filter(Boolean)])];
  const groups = groupVersions(files || [], f => `${f.sectorKey || ''}|${f.title}`)
    .filter(g => !onlySector || !g.current.sectorKey || g.current.sectorKey === onlySector)
    .filter(g => matches(g.current, query)
      && (!filter || !g.current.sectorKey || g.current.sectorKey === filter)
      && (!typeFilter || g.current.docType === typeFilter));

  /* Bảng nhóm theo lĩnh vực (đúng thứ tự lĩnh vực), biểu mẫu dùng chung ở cuối */
  const orderOf = (key?: string) => { const i = sectors.findIndex(s => s.key === key); return !key ? sectors.length + 1 : i < 0 ? sectors.length : i; };
  const rows = [...groups].sort((a, b) => orderOf(a.current.sectorKey) - orderOf(b.current.sectorKey));
  const countOf = (name: string) => rows.filter(g => sectorName(g.current.sectorKey) === name).length;

  const download = (f: SectorFile) => store.url(f.path, f.fileName).then(url => {
    const link = document.createElement('a');
    link.href = url;
    link.download = f.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }).catch((e: any) => setError(e?.message || 'Không tải được tệp.'));

  const updatedCell = (f: SectorFile) => (
    <td className="p-2 whitespace-nowrap">
      {new Date(f.createdAt).toLocaleDateString('vi-VN')}
      {f.uploadedByName && <span className="block text-xs text-slate-500">{f.uploadedByName}</span>}
    </td>
  );
  const fileCell = (f: SectorFile) => (
    <td className="p-2">
      <span className="break-all">{f.fileName}</span>
      <span className="block text-xs text-slate-500">{formatSize(f.size)}</span>
    </td>
  );
  const actions = (f: SectorFile, extra?: React.ReactNode) => (
    <td className="p-2">
      <div className="flex flex-wrap justify-end gap-2">
        {libraryPreviewKind(f.fileName) && <button type="button" className={BTN} onClick={() => setPreview(f)}><Eye className="w-3.5 h-3.5" /> Xem</button>}
        <button type="button" className={BTN} onClick={() => download(f)}><Download className="w-3.5 h-3.5" /> Tải về</button>
        {extra}
        {rights.remove && <button type="button" className={BTN} aria-label={`Xóa ${f.fileName}`} onClick={() => remove(f)}><Trash2 className="w-3.5 h-3.5" /></button>}
      </div>
    </td>
  );

  return (
    <div className="space-y-3">
      <div className={`${CARD} flex flex-wrap items-center gap-2`}>
        <input className={`${INPUT} flex-1 min-w-48`} placeholder="Tìm hồ sơ..." aria-label="Tìm biểu mẫu" value={query} onChange={e => setQuery(e.target.value)} />
        <select className={INPUT} aria-label="Lọc theo loại hồ sơ" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
          <option value="">Mọi loại hồ sơ</option>
          {docTypes.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        {!onlySector && (
          <select className={INPUT} aria-label="Lọc theo lĩnh vực" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">Mọi lĩnh vực</option>
            {sectors.map(s => <option key={s.key} value={s.key}>{s.name}</option>)}
          </select>
        )}
        {rights.add && drafts.length === 0 && (
          <button type="button" className={BTN_PRIMARY} onClick={() => setDrafts([newDraft()])}><Plus className="w-3.5 h-3.5" /> Thêm hồ sơ</button>
        )}
        {busy && <MiniLoader label="Đang xử lý" />}
      </div>

      {rights.add && drafts.length > 0 && (
        <div className={`${CARD} space-y-2`}>
          <p className="text-sm font-black">Thêm hồ sơ</p>
          <p className="text-xs text-slate-500">Nhận PDF, ảnh (JPG, PNG, WEBP), Word (.docx), Excel (.xlsx), tối đa 20 MB mỗi tệp.</p>
          {drafts.map((d, i) => (
            <div key={d.id} role="group" aria-label={`Dòng ${i + 1}`} className="flex flex-wrap items-center gap-2">
              <input className={`${INPUT} flex-1 min-w-48`} placeholder="Tên hồ sơ (để trống = tên tệp)" aria-label="Tên hồ sơ" value={d.title} onChange={e => edit(d.id, { title: e.target.value })} />
              <input className={`${INPUT} w-40`} list="doc-types" placeholder="Loại hồ sơ" aria-label="Loại hồ sơ" value={d.docType} onChange={e => edit(d.id, { docType: e.target.value })} />
              <select className={INPUT} aria-label="Dành cho lĩnh vực" value={d.sectorKey} onChange={e => edit(d.id, { sectorKey: e.target.value })}>
                <option value="">Dùng chung</option>
                {sectors.map(s => <option key={s.key} value={s.key}>{s.name}</option>)}
              </select>
              <input type="file" className="max-w-60 text-xs" accept={LIBRARY_ACCEPT} aria-label="File hồ sơ"
                onChange={async e => {
                  const input = e.target;
                  const file = input.files?.[0];
                  if (!file) return;
                  if (await choose(file)) edit(d.id, { file }); else { input.value = ''; edit(d.id, { file: undefined }); }
                }} />
              {/* Dòng tạo từ "Chọn nhiều tệp" không hiện tên trong ô chọn tệp nên ghi ra đây */}
              {d.file && <span className="text-xs text-slate-500 break-all">{d.file.name}</span>}
              {existing.has(sameDoc(d.sectorKey, d.title)) && <span className="text-xs font-bold text-amber-700">Trùng tên hồ sơ đã có, sẽ thành bản mới</span>}
              <button type="button" className={BTN} aria-label={`Bỏ dòng ${i + 1}`} onClick={() => setDrafts(list => list.filter(x => x.id !== d.id))}><X className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          <datalist id="doc-types">{docTypes.map(t => <option key={t} value={t} />)}</datalist>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" className={BTN} onClick={() => setDrafts(list => [...list, newDraft()])}><Plus className="w-3.5 h-3.5" /> Thêm dòng</button>
            <label className={BTN}>
              Chọn nhiều tệp
              <input type="file" multiple className="sr-only" accept={LIBRARY_ACCEPT} aria-label="Chọn nhiều tệp"
                onChange={e => { const list = Array.from(e.target.files || []); e.target.value = ''; addMany(list); }} />
            </label>
            <button type="button" className={`${BTN_PRIMARY} ml-auto`} disabled={busy || !files} onClick={save}>Lưu {drafts.length} hồ sơ</button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{error}</p>}

      {!files ? (
        <div className={CARD}>{error ? <button type="button" className={BTN} onClick={reload}>Tải lại</button> : <MiniLoader label="Đang tải" />}</div>
      ) : groups.length === 0 ? (
        <div className={`${CARD} text-center text-sm text-slate-500`}>{files.length ? 'Không tìm thấy biểu mẫu phù hợp.' : 'Thư viện chưa có biểu mẫu.'}</div>
      ) : (
        <div className={`${CARD} overflow-x-auto`}>
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className={TH}>Tên hồ sơ</th><th className={TH}>Loại hồ sơ</th><th className={TH}>Lĩnh vực</th>
                <th className={TH}>Cập nhật mới nhất</th><th className={TH}>File hồ sơ</th><th className={TH} />
              </tr>
            </thead>
            <tbody>
              {rows.map((g, i) => (
                <React.Fragment key={g.key}>
                  {(i === 0 || sectorName(rows[i - 1].current.sectorKey) !== sectorName(g.current.sectorKey)) && (
                    <tr className="border-b border-slate-200 bg-[#e8efff]">
                      <th colSpan={6} scope="colgroup" className="p-2 text-left text-sm font-black text-[#0d47c9]">{sectorName(g.current.sectorKey)} ({countOf(sectorName(g.current.sectorKey))})</th>
                    </tr>
                  )}
                  <tr aria-label={g.current.title} className="border-b border-slate-100 align-top">
                    <td className="p-2 font-bold">
                      {g.current.title}
                      {g.current.note && <span className="block text-xs font-normal text-slate-500">{g.current.note}</span>}
                      {g.older.length > 0 && (
                        <button type="button" className="block text-xs font-bold text-[#0d47c9]" aria-expanded={openOld === g.key}
                          onClick={() => setOpenOld(openOld === g.key ? '' : g.key)}>Bản cũ ({g.older.length})</button>
                      )}
                    </td>
                    <td className="p-2">{g.current.docType || '—'}</td>
                    <td className="p-2">
                      <span className="rounded-full border border-[#bcd0ff] bg-[#e8efff] px-2 py-0.5 text-[11px] font-bold text-[#0d47c9] whitespace-nowrap">{sectorName(g.current.sectorKey)}</span>
                    </td>
                    {updatedCell(g.current)}
                    {fileCell(g.current)}
                    {actions(g.current, rights.update && <PickFile label="Cập nhật" accept={LIBRARY_ACCEPT} disabled={busy} onPick={f => replace(f, g.current)} />)}
                  </tr>
                  {openOld === g.key && g.older.map(f => (
                    <tr key={f.id} className="border-b border-slate-100 bg-slate-50 align-top text-slate-500">
                      <td className="p-2 text-xs" colSpan={3}>Bản cũ</td>
                      {updatedCell(f)}
                      {fileCell(f)}
                      {actions(f)}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {preview && <DocPreview file={preview} store={store} onClose={() => setPreview(null)} />}
    </div>
  );
}
