/**
 * PHÒNG DỰ ÁN DEMO (chỉ quản trị): danh sách lĩnh vực tự tạo + trình khởi tạo.
 * Giai đoạn này CHƯA tạo dự án, nên không có dữ liệu nào lọt sang các màn đang dùng thật.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { FlaskConical, Plus } from 'lucide-react';
import MiniLoader from '../../components/MiniLoader';
import { copyColumns, emptyDraft, CALC_METHODS, type CustomSector, type SectorDraft } from './model';
import { BUILTIN_SECTORS } from './registry';
import { defaultStore, type SectorStore } from './store';
import SectorWizard, { BTN, BTN_PRIMARY, CARD } from './SectorWizard';

export default function DemoOffice({ store = defaultStore }: { store?: SectorStore }) {
  const [sectors, setSectors] = useState<CustomSector[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<SectorDraft | null>(null);

  const reload = useCallback(async () => {
    setLoadError('');
    try {
      setSectors(await store.list());
    } catch (e: any) {
      setSectors(null);
      setLoadError(e?.message || 'Không tải được danh sách lĩnh vực.');
    }
  }, [store]);

  useEffect(() => { reload(); }, [reload]);

  /* Sửa: phải tải được cột đang lưu; không tải được thì KHÔNG mở (tránh ghi đè bằng cột trống/mặc định) */
  const edit = async (sector: CustomSector) => {
    setMessage('');
    const columns = await store.getColumns(sector.key).catch(() => null);
    if (!columns?.length) { setMessage(`Chưa tải được cột Kanban của "${sector.name}". Thử lại sau.`); return; }
    setDraft({ ...sector, columns: copyColumns(columns) });
  };

  return (
    <div className="lolo-ui space-y-3 text-slate-900">
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex items-center gap-3">
          <FlaskConical className="w-5 h-5 text-[#0d47c9]" />
          <div>
            <h2 className="text-base font-black">Phòng Dự Án Demo</h2>
            <p className="text-xs text-slate-500">Tạo thử lĩnh vực mới. Không ảnh hưởng Xây dựng, Nội thất, Cơ khí.</p>
          </div>
        </div>
        {!draft && sectors && (
          <button type="button" className={BTN_PRIMARY} onClick={() => { setMessage(''); setDraft(emptyDraft()); }}>
            <Plus className="w-3.5 h-3.5" /> Tạo lĩnh vực
          </button>
        )}
      </div>

      {message && <p role="status" className="rounded-xl border border-[#bcd0ff] bg-[#e8efff] px-4 py-2 text-sm font-bold text-[#0d47c9]">{message}</p>}

      {draft ? (
        <SectorWizard store={store} initial={draft} existing={sectors ?? []}
          onDone={saved => { setDraft(null); if (saved) { setMessage('Đã lưu lĩnh vực.'); reload(); } }} />
      ) : loadError ? (
        <div className={CARD}>
          <p role="alert" className="text-sm font-bold text-red-700">{loadError}</p>
          <button type="button" className={`${BTN} mt-3`} onClick={reload}>Tải lại</button>
        </div>
      ) : !sectors ? (
        <div className={CARD}><MiniLoader label="Đang tải" /></div>
      ) : sectors.length === 0 ? (
        <div className={`${CARD} text-center text-sm text-slate-500`}>Chưa có lĩnh vực nào. Bấm "Tạo lĩnh vực" để bắt đầu.</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sectors.map(s => (
            <div key={s.key} className={CARD}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-black break-words">{s.name}</h3>
                <span className="shrink-0 rounded-full border border-[#bcd0ff] bg-[#e8efff] px-2.5 py-0.5 text-[11px] font-bold text-[#0d47c9]">{s.abbr}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {CALC_METHODS.filter(m => s.methods.includes(m.key)).map(m => m.name).join(', ')}
                {s.legacyKey ? ` · sao chép từ ${BUILTIN_SECTORS[s.legacyKey].name}` : ''}
              </p>
              <button type="button" className={`${BTN} mt-3`} onClick={() => edit(s)}>Sửa</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
