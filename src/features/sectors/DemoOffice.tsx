/**
 * PHÒNG DỰ ÁN DEMO: danh sách lĩnh vực tự tạo, trình khởi tạo và bảng dự án của từng lĩnh vực.
 * Tạo/sửa lĩnh vực chỉ quản trị; nhân viên được cấp quyền (xem access.ts) chỉ mở bảng dự án.
 * Dự án tạo ở đây là dự án THẬT của công ty (chung bảng `projects`), hiện cả ở Tổng quan, Công việc, Kế toán.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlaskConical, Plus } from 'lucide-react';
import MiniLoader from '../../components/MiniLoader';
import { copyColumns, emptyDraft, CALC_METHODS, type CustomSector, type SectorDraft } from './model';
import { BUILTIN_SECTORS } from './registry';
import { defaultStore, type SectorStore } from './store';
import SectorWizard, { BTN, BTN_PRIMARY, CARD } from './SectorWizard';

/** Việc được yêu cầu: tạo mới (nút "+"), mở bảng dự án (bấm tên lĩnh vực) hoặc sửa lĩnh vực */
export type DemoRequest = { kind: 'create' } | { kind: 'open'; key: string } | { kind: 'edit'; key: string };

interface Props {
  store?: SectorStore;
  /** Làm xong thì gọi onRequestHandled để lần sau vào màn không tự mở lại */
  request?: DemoRequest | null;
  onRequestHandled?: () => void;
  onSectorsChange?: (sectors: CustomSector[]) => void;   // cập nhật menu sau khi tải / lưu
  onOpenSector?: (key: string | null) => void;           // để menu tô đậm lĩnh vực đang mở
  initialBoardKey?: string | null;                        // mở lại đúng bảng khi quay về tab này
  renderBoard?: (sector: CustomSector) => React.ReactNode;
  isColumnInUse?: (sectorKey: string, columnId: string) => boolean;
  canManage?: boolean;                       // tạo / sửa lĩnh vực
  canView?: (sectorKey: string) => boolean;  // được mở lĩnh vực nào
  onOpenQuotes?: () => void;                 // không truyền = không có quyền báo giá
}

export default function DemoOffice({ store = defaultStore, request = null, onRequestHandled, onSectorsChange, onOpenSector, initialBoardKey = null, renderBoard, isColumnInUse, canManage = true, canView, onOpenQuotes }: Props) {
  const [boardKey, setBoardKey] = useState<string | null>(initialBoardKey);
  const [sectors, setSectors] = useState<CustomSector[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<SectorDraft | null>(null);
  const [session, setSession] = useState(0);   // đổi số → trình khởi tạo dựng lại với bản nháp mới
  const dirty = useRef(false);                 // đã nhập gì chưa lưu

  const reload = useCallback(async () => {
    setLoadError('');
    try {
      const list = await store.list();
      setSectors(list);
      onSectorsChange?.(list);
    } catch (e: any) {
      setSectors(null);
      setLoadError(e?.message || 'Không tải được danh sách lĩnh vực.');
    }
  }, [store]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { reload(); }, [reload]);

  const openDraft = (next: SectorDraft) => { dirty.current = false; setSession(n => n + 1); setDraft(next); };
  const create = () => { setMessage(''); openDraft(emptyDraft()); };

  useEffect(() => { onOpenSector?.(draft?.key ?? boardKey); }, [draft, boardKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* Sửa: phải tải được cột đang lưu; không tải được thì KHÔNG mở (tránh ghi đè bằng cột trống/mặc định) */
  const edit = async (sector: CustomSector) => {
    setMessage('');
    const columns = await store.getColumns(sector.key).catch(() => null);
    if (!columns?.length) { setDraft(null); setMessage(`Chưa tải được cột Kanban của "${sector.name}". Thử lại sau.`); return; }
    openDraft({ ...sector, columns: copyColumns(columns) });
  };

  /* Yêu cầu từ menu: đợi tải xong danh sách (cần để chặn trùng tên). Đang nhập dở thì giữ nguyên, không ghi đè. */
  useEffect(() => {
    if (!request || (!sectors && !loadError)) return;
    onRequestHandled?.();
    if (!sectors || (!canManage && request.kind !== 'open')) return;
    if (draft && request.kind === 'edit' && draft.key === request.key) return;
    if (draft && dirty.current) { setMessage('Đang mở một lĩnh vực chưa lưu. Bấm "Lưu lĩnh vực" hoặc "Hủy" trước khi chuyển.'); return; }
    if (request.kind === 'create') { create(); return; }
    if (request.kind === 'open') { setMessage(''); setDraft(null); setBoardKey(request.key); return; }
    const sector = sectors.find(s => s.key === request.key);
    if (sector) edit(sector);
  }, [request, sectors, loadError]);   // eslint-disable-line react-hooks/exhaustive-deps

  const notice = message && <p role="status" className="rounded-xl border border-[#bcd0ff] bg-[#e8efff] px-4 py-2 text-sm font-bold text-[#0d47c9]">{message}</p>;
  const shown = sectors && (canView ? sectors.filter(s => canView(s.key)) : sectors);
  const board = !draft ? shown?.find(s => s.key === boardKey) : undefined;

  /* Bảng dự án nằm NGOÀI khung `lolo-ui` để giữ đúng giao diện như bảng của 3 lĩnh vực cũ */
  if (board) {
    return (
      <div className="space-y-3">
        <div className="lolo-ui space-y-3 text-slate-900">
          <div className={`${CARD} flex flex-wrap items-center justify-between gap-2`}>
            <h2 className="text-base font-black break-words">{board.name}</h2>
            <div className="flex flex-wrap gap-2">
              {onOpenQuotes && <button type="button" className={BTN} onClick={onOpenQuotes}>Báo giá &amp; hồ sơ</button>}
              <button type="button" className={BTN} onClick={() => { setMessage(''); setBoardKey(null); }}>Danh sách lĩnh vực</button>
              {canManage && <button type="button" className={BTN} onClick={() => edit(board)}>Sửa lĩnh vực</button>}
            </div>
          </div>
          {notice}
        </div>
        {renderBoard?.(board)}
      </div>
    );
  }

  return (
    <div className="lolo-ui space-y-3 text-slate-900">
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex items-center gap-3">
          <FlaskConical className="w-5 h-5 text-[#0d47c9]" />
          <div>
            <h2 className="text-base font-black">Phòng Dự Án Demo</h2>
            <p className="text-xs text-slate-500">{canManage ? 'Tạo thử lĩnh vực mới.' : 'Các lĩnh vực bạn được xem.'} Dự án ở đây hiện cả trong Tổng quan, Công việc, Kế toán.</p>
          </div>
        </div>
        {canManage && !draft && sectors && (
          <button type="button" className={BTN_PRIMARY} onClick={create}>
            <Plus className="w-3.5 h-3.5" /> Tạo lĩnh vực
          </button>
        )}
      </div>

      {notice}

      {draft ? (
        <SectorWizard key={session} store={store} initial={draft} existing={sectors ?? []} onDirty={() => { dirty.current = true; }}
          isColumnInUse={columnId => !!draft.key && !!isColumnInUse?.(draft.key, columnId)}
          onDone={savedKey => {
            setDraft(null);
            // Lưu xong thì vào luôn bảng dự án của lĩnh vực đó (sau khi tải lại danh sách)
            if (savedKey) { setBoardKey(savedKey); setMessage('Đã lưu lĩnh vực.'); reload(); }
          }} />
      ) : loadError ? (
        <div className={CARD}>
          <p role="alert" className="text-sm font-bold text-red-700">{loadError}</p>
          <button type="button" className={`${BTN} mt-3`} onClick={reload}>Tải lại</button>
        </div>
      ) : !shown ? (
        <div className={CARD}><MiniLoader label="Đang tải" /></div>
      ) : shown.length === 0 ? (
        <div className={`${CARD} text-center text-sm text-slate-500`}>
          {canManage ? 'Chưa có lĩnh vực nào. Bấm "Tạo lĩnh vực" để bắt đầu.' : 'Bạn chưa được cấp quyền xem lĩnh vực nào.'}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map(s => (
            <div key={s.key} className={CARD}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-black break-words">{s.name}</h3>
                <span className="shrink-0 rounded-full border border-[#bcd0ff] bg-[#e8efff] px-2.5 py-0.5 text-[11px] font-bold text-[#0d47c9]">{s.abbr}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {CALC_METHODS.filter(m => s.methods.includes(m.key)).map(m => m.name).join(', ')}
                {s.legacyKey ? ` · sao chép từ ${BUILTIN_SECTORS[s.legacyKey].name}` : ''}
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" className={BTN_PRIMARY} onClick={() => { setMessage(''); setBoardKey(s.key); }}>Mở bảng dự án</button>
                {canManage && <button type="button" className={BTN} onClick={() => edit(s)}>Sửa</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
