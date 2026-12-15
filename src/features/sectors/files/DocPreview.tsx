/**
 * Xem trước một tệp biểu mẫu. PDF và ảnh do trình duyệt hiển thị; Word và Excel được đổi sang HTML ngay trên máy
 * người xem (không gửi tệp ra dịch vụ ngoài). HTML đó nằm trong khung sandbox="" nên không chạy được mã trong tệp.
 */
import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import MiniLoader from '../../../components/MiniLoader';
import { BTN } from '../SectorWizard';
import { libraryPreviewKind, type SectorFile } from './model';
import type { FileStore } from './fileStore';

const MAX_ROWS = 500;   // bảng tính quá dài làm đứng trình duyệt; xem đủ thì tải về

const page = (body: string, style = '') => `<!doctype html><meta charset="utf-8"><style>${style}</style>${body}`;

async function wordToHtml(data: ArrayBuffer): Promise<string> {
  const { renderAsync } = await import('docx-preview');
  const holder = document.createElement('div');   // dựng ngoài màn hình rồi mới đưa vào khung cách ly
  await renderAsync(data, holder, holder, { useBase64URL: true });
  return page(holder.innerHTML, 'body{margin:0}');
}

async function excelToSheets(data: ArrayBuffer): Promise<{ name: string; html: string }[]> {
  const XLSX = await import('xlsx');
  const book = XLSX.read(data, { type: 'array' });
  return book.SheetNames.map(name => {
    const sheet = book.Sheets[name];
    let cut = false;
    if (sheet['!ref']) {
      const range = XLSX.utils.decode_range(sheet['!ref']);
      if (range.e.r - range.s.r >= MAX_ROWS) {
        range.e.r = range.s.r + MAX_ROWS - 1;
        sheet['!ref'] = XLSX.utils.encode_range(range);
        cut = true;
      }
    }
    const table = /<table[\s\S]*<\/table>/.exec(XLSX.utils.sheet_to_html(sheet))?.[0] || '';
    const note = cut ? `<p>Chỉ hiện ${MAX_ROWS} dòng đầu. Tải về để xem đủ.</p>` : '';
    return { name, html: page(note + table, 'body{font:13px sans-serif;margin:8px}table{border-collapse:collapse}td{border:1px solid #cbd5e1;padding:3px 6px;white-space:pre-wrap}') };
  });
}

export default function DocPreview({ file, store, onClose }: { file: SectorFile; store: FileStore; onClose: () => void }) {
  const kind = libraryPreviewKind(file.fileName);
  const [url, setUrl] = useState('');
  const [sheets, setSheets] = useState<{ name: string; html: string }[] | null>(null);
  const [sheet, setSheet] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      const link = await store.url(file.path);
      if (!alive) return;
      setUrl(link);
      if (kind !== 'docx' && kind !== 'xlsx') return;
      const response = await fetch(link);
      if (!response.ok) throw new Error('Không tải được tệp.');
      const data = await response.arrayBuffer();
      const result = kind === 'docx' ? [{ name: '', html: await wordToHtml(data) }] : await excelToSheets(data);
      if (alive) setSheets(result);
    })().catch(() => { if (alive) setError('Không xem trước được tệp này. Bạn có thể tải về để mở.'); });
    return () => { alive = false; };
  }, [file.path, kind, store]);

  const office = kind === 'docx' || kind === 'xlsx';
  return (
    <div role="dialog" aria-label={`Xem ${file.fileName}`} className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-3">
      <div className="flex h-full w-full max-w-4xl flex-col rounded-2xl bg-white p-3">
        <div className="flex items-center justify-between gap-2 pb-2">
          <p className="min-w-0 truncate text-sm font-black">{file.fileName}</p>
          <div className="flex gap-2">
            {/* Điện thoại xem PDF trong khung hay chỉ thấy trang đầu → cho mở tab riêng */}
            {url && !office && <a className={BTN} href={url} target="_blank" rel="noreferrer">Mở tab mới</a>}
            <button type="button" className={BTN} onClick={onClose}><X className="w-3.5 h-3.5" /> Đóng</button>
          </div>
        </div>
        {office && <p className="pb-2 text-xs text-slate-500">Bản xem trước gần đúng, bố cục có thể lệch so với tệp gốc.</p>}
        {sheets && sheets.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-2">
            {sheets.map((s, i) => <button key={s.name} type="button" className={`${BTN} ${i === sheet ? '!border-[#0d47c9] !text-[#0d47c9]' : ''}`} onClick={() => setSheet(i)}>{s.name}</button>)}
          </div>
        )}
        {error ? <p role="alert" className="text-sm font-bold text-red-700">{error}</p>
          : office ? (sheets ? <iframe title={file.fileName} sandbox="" srcDoc={sheets[sheet]?.html} className="min-h-0 flex-1 rounded-xl border border-slate-200 bg-white" /> : <MiniLoader label="Đang mở tệp" />)
          : !url ? <MiniLoader label="Đang mở tệp" />
          : kind === 'image' ? <img src={url} alt={file.fileName} className="min-h-0 flex-1 object-contain" />
          : <iframe src={url} title={file.fileName} className="min-h-0 flex-1 rounded-xl border border-slate-200" />}
      </div>
    </div>
  );
}
