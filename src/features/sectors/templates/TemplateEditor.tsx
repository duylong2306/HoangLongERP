/**
 * TRÌNH SOẠN THẢO (mẫu hoặc hồ sơ): khung soạn bên trái, cột biến bấm để chèn bên phải.
 * Hồ sơ của dự án đã điền sẵn số liệu nên không có cột biến, thay bằng nút In / Xuất Word.
 */
import React, { useEffect, useRef, useState } from 'react';
import MiniLoader from '../../../components/MiniLoader';
import RichTextEditor from '../../../components/RichTextEditor';
import { sanitizeHTML } from '../../../lib/sanitize';
import { exportHtmlToWord } from '../../../lib/wordExport';
import { unknownVariables } from '../contractVariables';
import { printHtml } from '../printHtml';
import { BTN, BTN_PRIMARY, CARD } from '../SectorWizard';
import { DOC_TYPE_LABEL, searchVariables, variableGroups, type SectorDocument } from './model';

const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9]';

interface Props {
  doc: SectorDocument;
  sectors?: { key: string; name: string }[];   // chọn lĩnh vực cho mẫu
  preview?: (html: string) => string;          // điền thử biến theo một dự án
  previewNote?: React.ReactNode;               // ô chọn dự án để xem thử
  onSave: (doc: SectorDocument) => Promise<void>;
  onClose: () => void;
}

export default function TemplateEditor({ doc, sectors, preview, previewNote, onSave, onClose }: Props) {
  const [draft, setDraft] = useState(doc);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [query, setQuery] = useState('');                  // ô tìm biến
  const editorBox = useRef<HTMLDivElement>(null);
  const caret = useRef<Range | null>(null);                // vị trí con trỏ cuối cùng trong khung soạn
  const isTemplate = doc.kind === 'template';

  // Gõ vào ô tìm biến làm con trỏ rời khung soạn, nên phải nhớ vị trí để chèn đúng chỗ
  useEffect(() => {
    const remember = () => {
      const selection = window.getSelection();
      if (!selection?.rangeCount) return;
      const range = selection.getRangeAt(0);
      if (editorBox.current?.querySelector('[contenteditable]')?.contains(range.commonAncestorContainer)) caret.current = range.cloneRange();
    };
    document.addEventListener('selectionchange', remember);
    return () => document.removeEventListener('selectionchange', remember);
  }, []);

  const insertVariable = (name: string) => {
    const editor = editorBox.current?.querySelector<HTMLElement>('[contenteditable]');
    const selection = window.getSelection();
    if (editor && selection) {
      let range = caret.current;
      if (!range || !editor.contains(range.commonAncestorContainer)) {   // chưa đặt con trỏ: chèn vào cuối
        range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
      }
      editor.focus();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    document.execCommand('insertText', false, `{{${name}}}`);
  };

  const patch = (changes: Partial<SectorDocument>) => { setDirty(true); setError(''); setDraft(d => ({ ...d, ...changes })); };

  const save = async () => {
    if (!draft.name.trim()) { setError('Nhập tên.'); return; }
    const unknown = isTemplate ? unknownVariables(draft.html, draft.docType === 'quote' ? 'quote' : 'contract') : [];
    if (unknown.length) { setError(`Biến không đúng: ${unknown.map(n => `{{${n}}}`).join(', ')}.`); return; }
    setBusy(true);
    try {
      await onSave({ ...draft, name: draft.name.trim(), updatedAt: new Date().toISOString() });
      setDirty(false);
      onClose();
    } catch (e: any) { setError(e?.message || 'Không lưu được.'); setBusy(false); }
  };
  const close = () => { if (!dirty || window.confirm('Bỏ các thay đổi chưa lưu?')) onClose(); };
  const word = () => exportHtmlToWord(sanitizeHTML(draft.html), draft.name || 'HoSo').catch((e: any) => setError(e?.message || 'Không xuất được file Word.'));
  const showPreview = previewing && !!preview;

  return (
    <div className={`${CARD} space-y-3`}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="grid w-full min-w-0 gap-2 sm:w-auto sm:min-w-[320px] sm:flex-1 sm:grid-cols-2">
          <div><label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="doc_name">{isTemplate ? `Tên mẫu ${DOC_TYPE_LABEL[doc.docType].toLowerCase()}` : 'Tên hồ sơ'}</label>
            <input id="doc_name" className={INPUT} value={draft.name} onChange={e => patch({ name: e.target.value })} /></div>
          {isTemplate && sectors && (
            <div><label className="block text-xs font-bold text-slate-600 mb-1" htmlFor="doc_sector">Dùng cho lĩnh vực</label>
              <select id="doc_sector" className={INPUT} value={draft.sectorKey || ''} onChange={e => patch({ sectorKey: e.target.value || undefined })}>
                <option value="">Mọi lĩnh vực</option>{sectors.map(s => <option key={s.key} value={s.key}>{s.name}</option>)}
              </select></div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {busy && <MiniLoader label="Đang lưu" />}
          {preview && <button type="button" className={BTN} aria-pressed={showPreview} onClick={() => setPreviewing(v => !v)}>{showPreview ? 'Soạn tiếp' : 'Xem thử'}</button>}
          {!isTemplate && <><button type="button" className={BTN} onClick={() => printHtml(sanitizeHTML(draft.html))}>In</button><button type="button" className={BTN} onClick={word}>Xuất Word</button></>}
          <button type="button" className={BTN} disabled={busy} onClick={close}>Đóng</button>
          <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={save}>{isTemplate ? 'Lưu mẫu' : 'Lưu hồ sơ'}</button>
        </div>
      </div>
      {isTemplate && (
        <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
          <input type="checkbox" className="h-4 w-4 accent-[#0d47c9]" checked={!!draft.isDefault} onChange={e => patch({ isDefault: e.target.checked })} />
          Đặt làm mẫu mặc định
        </label>
      )}
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-700">{error}</p>}
      {showPreview && previewNote}
      <div className={isTemplate && !showPreview ? 'grid gap-3 lg:grid-cols-[minmax(0,1fr)_260px]' : ''}>
        {showPreview ? (
          <div data-testid="doc-preview" className="mx-auto max-w-3xl overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-8 [&_ul]:list-disc [&_ul]:pl-5"
            style={{ fontFamily: '"Times New Roman", Times, serif', color: '#000' }}
            dangerouslySetInnerHTML={{ __html: sanitizeHTML(preview!(draft.html)) }} />
        ) : (
          <div ref={editorBox} className="min-w-0">
            <RichTextEditor value={draft.html} onChange={html => { if (html !== draft.html) patch({ html }); }} editorHeightClassName="min-h-[420px] max-h-[640px]" />
          </div>
        )}
        {isTemplate && !showPreview && (
          <aside aria-label="Biến chèn vào mẫu" className="max-h-[680px] space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
            <p className="text-xs text-slate-500">Đặt con trỏ trong khung soạn rồi bấm để chèn.</p>
            <input type="search" aria-label="Tìm biến" placeholder="Tìm nhanh: khách, mst, tạm ứng..." className={`${INPUT} sticky top-0`} value={query} onChange={e => setQuery(e.target.value)} />
            {searchVariables(variableGroups(draft.docType), query).length === 0 && <p className="text-xs text-slate-500">Không có biến nào khớp.</p>}
            {searchVariables(variableGroups(draft.docType), query).map(g => (
              <div key={g.title}>
                <p className="mb-1 text-xs font-black text-[#0d47c9]">{g.title}</p>
                <div className="flex flex-wrap gap-1">
                  {g.items.map(v => (
                    // onMouseDown + preventDefault: giữ nguyên con trỏ trong khung soạn
                    <button key={v.name} type="button" title={`{{${v.name}}}`} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-left text-[11px] text-slate-700 hover:border-[#bcd0ff] hover:bg-[#e8efff] cursor-pointer"
                      onMouseDown={e => { e.preventDefault(); insertVariable(v.name); }}>{v.desc}</button>
                  ))}
                </div>
              </div>
            ))}
          </aside>
        )}
      </div>
    </div>
  );
}
