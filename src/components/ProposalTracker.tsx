// Phần "THEO ĐỀ XUẤT" của Nhật ký dự án: mỗi đề xuất 1 thẻ — đang ở bước nào, chờ ai, đơn hàng nào đã về, bấm xem diễn biến.
import { useMemo, useState, type ReactNode } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { ProjectEventRow } from '../lib/projectEvents';
import type { ProposalState, TrackedProposal } from '../lib/proposalTracking';
import { ListSkeleton } from './Skeleton';
import MiniLoader from './MiniLoader';

/** Màu huy hiệu theo tình trạng: đang chạy = xanh LoLo, xong = xanh lá, dừng = đỏ */
const BADGE: Record<ProposalState, string> = {
  open: 'text-[#0d47c9] bg-[#e8efff] border-[#bcd0ff]',
  done: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  stopped: 'text-red-700 bg-red-50 border-red-200',
};

export function StageBadge({ p }: { p: TrackedProposal }) {
  return <span className={`shrink-0 text-[11px] font-bold border rounded-full px-2 py-0.5 ${BADGE[p.state]}`} data-testid="proposal-badge">{p.stageLabel}</span>;
}

/** Thanh các bước: chấm đã qua có dấu ✓, chấm đang đứng viền đậm, bước chưa tới màu xám */
export function StageBar({ p }: { p: TrackedProposal }) {
  if (p.current < 0) return null; // đã hủy: huy hiệu đỏ là đủ, không vẽ tiến độ
  return (
    <ol className="flex items-start w-full" data-testid="proposal-steps" aria-label={`Tiến trình: ${p.stageLabel}`}>
      {p.steps.map((label, i) => {
        const done = p.state === 'done' || i < p.current;
        const now = !done && i === p.current;
        const stop = p.state === 'stopped' && i === p.current;
        const color = stop ? '#dc2626' : p.state === 'done' ? '#059669' : '#0d47c9';
        return (
          <li key={label} className="relative flex-1 min-w-0 flex flex-col items-center" aria-current={now ? 'step' : undefined}>
            {/* đoạn nối với bước trước */}
            {i > 0 && <span className="absolute top-[8px] right-1/2 w-full h-0.5" style={{ background: i <= p.current ? color : '#e2e8f0' }} />}
            <span className="relative z-[1] w-[18px] h-[18px] rounded-full border-2 grid place-items-center"
              style={{ borderColor: done || now ? color : '#cbd5e1', background: done ? color : now ? '#e8efff' : '#ffffff', ...(stop ? { background: '#fef2f2' } : {}) }}>
              {done && <Check className="w-3 h-3" style={{ color: '#ffffff' }} strokeWidth={3} />}
              {now && !stop && <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />}
              {stop && <X className="w-3 h-3 text-red-600" strokeWidth={3} />}
            </span>
            <span className={`mt-1 px-0.5 text-center text-[10.5px] leading-tight ${now ? 'font-extrabold text-slate-900' : done ? 'font-bold text-slate-600' : 'text-slate-400'}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

const RECEIVE_LABEL = { none: 'Chưa nhận', partial: 'Đã nhận một phần', full: 'Đã nhận đủ' } as const;
const RECEIVE_TONE = { none: 'text-slate-500', partial: 'text-amber-700', full: 'text-emerald-700' } as const;
const shortDate = (s?: string) => { const d = new Date(s || ''); return isNaN(d.getTime()) ? '' : d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }); };

export type ProposalFilter = 'open' | 'done' | 'stopped' | 'all';
const FILTERS: [ProposalFilter, string][] = [['open', 'Đang xử lý'], ['done', 'Hoàn tất'], ['stopped', 'Hủy, từ chối'], ['all', 'Tất cả']];

interface Props {
  proposals: TrackedProposal[] | null;
  error: string;
  /** Tải diễn biến của 1 đề xuất */
  loadHistory: (p: TrackedProposal) => Promise<ProjectEventRow[]>;
  renderEvent: (ev: ProjectEventRow) => ReactNode;
  /** Không truyền khi đang xem lịch sử của chính công việc đó */
  onOpenTask?: (taskId: string) => void;
  onRetry: () => void;
}

export default function ProposalTracker({ proposals, error, loadHistory, renderEvent, onOpenTask, onRetry }: Props) {
  const [filter, setFilter] = useState<ProposalFilter>('open');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<Record<string, { loading?: boolean; error?: string; rows?: ProjectEventRow[] }>>({});

  const list = proposals || [];
  const count = (f: ProposalFilter) => (f === 'all' ? list.length : list.filter(p => p.state === f).length);
  const shown = useMemo(() => {
    const kw = q.trim().toLowerCase();
    // Đang tìm theo chữ thì tìm trong TẤT CẢ trạng thái (người dùng nhớ mã chứ không nhớ nó đang ở đâu)
    return list.filter(p => (kw
      ? [p.code, p.title, p.summary, p.creatorName, p.taskName, ...p.orders.flatMap(o => [o.id, o.supplierName])].join(' ').toLowerCase().includes(kw)
      : filter === 'all' || p.state === filter));
  }, [list, filter, q]);
  /** Nhiều đề xuất trùng mã (mã đặt theo ngày / năm) → diễn biến theo mã là của chung, phải nói rõ */
  const sameCode = (p: TrackedProposal) => list.filter(x => x.code === p.code).length;

  const toggle = async (p: TrackedProposal) => {
    const opening = !open.has(p.key);
    setOpen(prev => { const n = new Set(prev); opening ? n.add(p.key) : n.delete(p.key); return n; });
    if (!opening) return;
    setHistory(h => ({ ...h, [p.key]: { ...h[p.key], loading: true, error: undefined } }));
    try {
      const rows = await loadHistory(p);
      setHistory(h => ({ ...h, [p.key]: { rows } }));
    } catch {
      setHistory(h => ({ ...h, [p.key]: { error: 'Không tải được diễn biến, thử mở lại.' } }));
    }
  };

  return (
    <>
      <div className="shrink-0 px-3 py-2 bg-slate-50 border-b border-slate-200 space-y-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm mã đề xuất, đơn hàng, vật tư, người lập…" data-testid="proposal-search"
            className="w-full bg-white border border-slate-200 rounded-lg pl-8 pr-2 py-2 text-[12.5px] outline-none focus:border-blue-400" />
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {FILTERS.map(([f, label]) => (
            <button key={f} type="button" onClick={() => { setFilter(f); setQ(''); }} data-testid={`proposal-filter-${f}`}
              className={`shrink-0 text-[11.5px] font-bold rounded-full px-3 py-1 border cursor-pointer ${!q && filter === f ? 'bg-slate-800 border-slate-800' : 'bg-white border-slate-200 text-slate-600'}`}
              style={!q && filter === f ? { color: '#ffffff' } : undefined}>{label} ({count(f)})</button>
          ))}
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-2 bg-slate-50" data-testid="proposal-list" style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
        {error && (
          <div className="text-[12.5px] bg-red-50 border border-red-200 text-red-700 rounded-xl p-3">{error} <button type="button" onClick={onRetry} className="font-bold underline cursor-pointer">Thử lại</button></div>
        )}
        {!proposals && !error && <div className="py-4"><ListSkeleton rows={4} avatar={false} /></div>}
        {proposals && shown.length === 0 && (
          <div className="text-center text-slate-400 text-[13px] py-12" data-testid="proposal-empty">{list.length ? 'Không có đề xuất nào ở mục này.' : 'Chưa có đề xuất nào.'}</div>
        )}
        {shown.map(p => {
          const isOpen = open.has(p.key); const h = history[p.key]; const shared = sameCode(p);
          return (
            <article key={p.key} className="bg-white border border-slate-200 rounded-xl p-3 space-y-2" data-testid="proposal-card">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-extrabold text-slate-900">{p.title}</div>
                  <div className="text-[11.5px] font-bold text-blue-700 break-all">{p.code}</div>
                </div>
                <StageBadge p={p} />
              </div>
              {p.summary && <div className="text-[12.5px] text-slate-700 leading-snug">{p.summary}{p.kind === 'advance' && !!p.amount && <b> · {Math.round(p.amount).toLocaleString('vi-VN')}đ</b>}</div>}
              <div className="text-[11px] text-slate-500">{[p.creatorName, shortDate(p.createdAt), p.taskName && `Công việc ${p.taskName}`].filter(Boolean).join(' · ')}</div>
              <StageBar p={p} />
              <div className={`text-[12px] font-bold ${p.state === 'stopped' ? 'text-red-700' : p.state === 'done' ? 'text-emerald-700' : 'text-slate-800'}`} data-testid="proposal-waiting">{p.waiting}</div>
              {p.orders.length > 0 && (
                <ul className="border-t border-slate-100 pt-1.5 space-y-1" data-testid="proposal-orders">
                  {p.orders.map(o => (
                    <li key={o.id} className="flex items-center gap-2 text-[11.5px]">
                      <span className="font-bold text-slate-700 shrink-0">{o.id}</span>
                      <span className="text-slate-500 truncate">{o.supplierName}</span>
                      <span className={`ml-auto shrink-0 font-bold ${RECEIVE_TONE[o.received]}`}>{RECEIVE_LABEL[o.received]}{o.received === 'partial' ? ` (${o.doneLines}/${o.totalLines} dòng)` : ''}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center gap-3 border-t border-slate-100 pt-1.5">
                <button type="button" onClick={() => toggle(p)} aria-expanded={isOpen} data-testid="proposal-history-toggle" className="text-[12px] font-bold text-blue-700 cursor-pointer">{isOpen ? 'Thu gọn diễn biến ▲' : 'Xem diễn biến ▼'}</button>
                {p.taskId && onOpenTask && <button type="button" onClick={() => onOpenTask(p.taskId!)} className="ml-auto text-[12px] font-bold text-blue-700 cursor-pointer">Mở công việc ›</button>}
              </div>
              {isOpen && (
                <div className="pl-3 border-l-2 border-slate-200" data-testid="proposal-history">
                  {shared > 1 && <div className="text-[11.5px] text-amber-700 pb-1">Có {shared} đề xuất dùng chung mã này nên diễn biến dưới đây là của cả {shared}.</div>}
                  {h?.loading && <div className="flex justify-center py-2 text-slate-400"><MiniLoader size={16} /></div>}
                  {h?.error && <div className="text-[12px] text-red-700">{h.error}</div>}
                  {h?.rows && h.rows.length === 0 && <div className="text-[12px] text-slate-400 py-1">Nhật ký chưa ghi hoạt động nào cho đề xuất này.</div>}
                  {h?.rows?.map(ev => <div key={ev.id} className="py-1.5 border-t border-slate-100 first:border-t-0">{renderEvent(ev)}</div>)}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
