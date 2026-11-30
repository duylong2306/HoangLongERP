import React, { useMemo, useState } from 'react';
import { Pin, CheckCircle2, CalendarCheck, Inbox } from 'lucide-react';
import type { Employee } from '../types';
import UserAvatar from './UserAvatar';
import {
  type MyWorkItem, type AssignedByMe, type Bucket, BUCKET_LABEL, BUCKET_ORDER,
  groupByBucket, focusItems, weekStrip, awaitingReceive, countByProject, bucketOf, readPins, writePins,
} from '../lib/myWork';
import { diffDays } from '../lib/executiveDashboard';

// Kiểu xem TỔNG QUAN của "Việc của tôi" — gom việc, nhiệm vụ và các mục chờ xử lý vào một màn hình (xem lib/myWork.ts).
// Thành phần thuần hiển thị: dữ liệu và hành động (Nhận việc, Duyệt, Mở…) do TaskManagement truyền xuống.
// Thiết kế LoLo (đồng bộ màn Tổng quan): ô chào xanh, tiêu đề chữ thường + ô vuông xanh, xanh LoLo là màu chính, màu khác chỉ khi có ý nghĩa
// (đỏ quá hạn, vàng hôm nay). Chữ trắng trên nền màu ghi inline vì index.css ép lớp text-white thành chữ tối.

export interface InboxAction { label: string; tone: 'ok' | 'no' | 'main' | 'plain'; onClick: () => void }
export interface InboxItem {
  key: string;
  chip: string;                     // nhãn loại: "Duyệt chi", "Nghỉ phép", "Vật tư"…
  chipTone: 'amber' | 'orange' | 'violet' | 'sky' | 'rose' | 'emerald';
  title: string;
  meta: string;
  amount?: number;
  right?: string;                   // chữ nhỏ bên phải (vd "Tìm NCC")
  memberIds?: string[];             // người cùng thảo luận mục này trong Tin nhắn (người lập/đề xuất) — chỉ dùng ở tab Việc của tôi của Tin nhắn
  actions: InboxAction[];
}

interface Props {
  today: string;
  user: Employee;
  items: MyWorkItem[];
  inbox: InboxItem[];
  byMe: AssignedByMe[];
  employees: Employee[];
  pinKey: string;
  onOpenTask: (taskId: string) => void;
  onReceive: (item: MyWorkItem) => void;
}

const money = (n: number) => `${Math.round(n || 0).toLocaleString('vi-VN')} đ`;
const dm = (ymd: string) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : '—');
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const CHIP: Record<InboxItem['chipTone'], string> = {
  amber: 'bg-amber-100 text-amber-700', orange: 'bg-orange-100 text-orange-700', violet: 'bg-violet-100 text-violet-700',
  sky: 'bg-sky-100 text-sky-700', rose: 'bg-rose-100 text-rose-700', emerald: 'bg-emerald-100 text-emerald-700',
};
const BUCKET_TONE: Record<Bucket, string> = { late: 'bg-rose-500', today: 'bg-amber-500', week: 'bg-[#0d47c9]', later: 'bg-slate-400', none: 'bg-slate-300' };
const BUCKET_TEXT: Record<Bucket, string> = { late: 'text-rose-700', today: 'text-amber-700', week: 'text-[#0d47c9]', later: 'text-slate-500', none: 'text-slate-500' };
const BLUE = '#0d47c9';
const WHITE = { color: '#ffffff' } as const;
/** Ô đếm ở góc thẻ */
const Count = ({ n }: { n: number }) => <span className="bg-[#e8efff] text-[#0d47c9] border border-[#bcd0ff] rounded-full px-2.5 py-0.5 text-xs font-extrabold shrink-0">{n}</span>;
/** Đầu thẻ: ô vuông xanh của logo + tiêu đề chữ thường + mô tả ngắn + số lượng */
function Head({ title, sub, n }: { title: string; sub?: string; n?: number }) {
  return (
    <div className="flex items-start gap-2 px-4 pt-3.5 pb-2.5">
      <i aria-hidden className="w-1.5 h-4 mt-0.5 rounded-sm shrink-0" style={{ background: BLUE }} />
      <div className="min-w-0 flex-1">
        <h3 className="text-[13.5px] font-extrabold" style={{ color: '#081c36' }}>{title}</h3>
        {sub && <p className="text-[11px] text-slate-500">{sub}</p>}
      </div>
      {n !== undefined && <Count n={n} />}
    </div>
  );
}
/** Trạng thái trống: nằm giữa phần còn lại của thẻ */
const EmptyState = ({ icon: Icon, children }: { icon: typeof Inbox; children: React.ReactNode }) => (
  <div className="flex-1 flex flex-col items-center justify-center gap-2 px-4 py-6 text-center text-slate-500 text-xs">
    <span aria-hidden className="w-10 h-10 rounded-xl grid place-items-center bg-[#e8efff] text-[#0d47c9]"><Icon className="w-5 h-5" strokeWidth={1.9} /></span>
    <p className="max-w-[420px]">{children}</p>
  </div>
);
// màu ổn định theo tên công trình
const PAL = ['#0ea5e9', '#6366f1', '#10b981', '#f59e0b', '#ec4899', '#14b8a6', '#8b5cf6', '#f97316'];
const colorOf = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return PAL[h % PAL.length]; };

function DueBadge({ due, today }: { due: string; today: string }) {
  if (!due) return <span className="text-[10.5px] font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 whitespace-nowrap">Không hạn</span>;
  const d = diffDays(today, due);
  if (d < 0) return <span className="text-[10.5px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 whitespace-nowrap">Trễ {-d} ngày</span>;
  if (d === 0) return <span className="text-[10.5px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 whitespace-nowrap">Hôm nay</span>;
  return <span className={`text-[10.5px] font-extrabold px-2 py-0.5 rounded-full whitespace-nowrap ${d <= 2 ? 'bg-[#e8efff] text-[#0d47c9]' : 'bg-slate-100 text-slate-500'}`}>{d === 1 ? 'Ngày mai' : `Còn ${d} ngày`} · {dm(due)}</span>;
}

function Ring({ pct }: { pct: number }) {
  const p = Math.max(0, Math.min(100, pct || 0));
  return (
    <span className="relative inline-grid place-items-center w-7 h-7 rounded-full shrink-0" style={{ background: `conic-gradient(#059669 ${p}%, #e2e8f0 0)` }} title={`${p}% hoàn thành`}>
      <span className="absolute inset-1 bg-white rounded-full" />
      <b className="relative text-[8.5px] font-extrabold text-slate-700">{p}</b>
    </span>
  );
}

export default function MyWorkOverview({ today, user, items, inbox, byMe, employees, pinKey, onOpenTask, onReceive }: Props) {
  // ─── Việc ghim "Tập trung hôm nay": lưu trình duyệt, hết ngày tự làm mới ───
  const [pins, setPins] = useState<string[]>(() => readPins(pinKey, today));
  const togglePin = (key: string) => setPins(prev => {
    const next = prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key];
    writePins(pinKey, today, next);
    return next;
  });

  // items có thể gồm cả việc/nhiệm vụ ĐÃ HOÀN THÀNH (như kiểu Cột): chỉ việc đang mở mới tính vào số liệu, Tập trung, chờ nhận, theo công trình
  const open = useMemo(() => items.filter(i => i.status !== 'completed'), [items]);
  const doneAll = useMemo(() => items.filter(i => i.status === 'completed').sort((a, b) => (b.doneDay || '').localeCompare(a.doneDay || '')), [items]);
  const [kindFilter, setKindFilter] = useState<'all' | 'task' | 'mission'>('all');
  const byKind = (list: MyWorkItem[]) => (kindFilter === 'all' ? list : list.filter(i => i.kind === kindFilter));
  const openMissions = open.filter(i => i.kind === 'mission').length;
  const openTasks = open.length - openMissions;
  const groups = useMemo(() => groupByBucket(byKind(open), today), [open, today, kindFilter]);
  const focus = useMemo(() => focusItems(open, today, pins), [open, today, pins]);
  const strip = useMemo(() => weekStrip(open, today), [open, today]);
  const waiting = useMemo(() => awaitingReceive(open), [open]);
  const projects = useMemo(() => countByProject(open).slice(0, 6), [open]);
  const doneShown = byKind(doneAll);
  const empById = useMemo(() => new Map(employees.map(e => [e.id, e])), [employees]);
  const firstName = (user.name || '').trim().split(/\s+/).pop() || user.name;
  const lateCount = groups.late.length, todayCount = groups.today.length;

  const row = (it: MyWorkItem, opts: { showReceive?: boolean } = {}) => {
    const pinned = pins.includes(it.key);
    return (
      <div key={it.key} data-testid="mywork-row" className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 items-center px-4 py-2.5 border-t border-slate-100 hover:bg-[#e8efff]/50">
        <span className={`w-[18px] h-[18px] rounded-full border-2 ${opts.showReceive ? 'border-[#0d47c9] bg-[#e8efff]' : 'border-slate-300'}`} />
        <button type="button" onClick={() => onOpenTask(it.taskId)} className="min-w-0 text-left cursor-pointer" title="Mở chi tiết">
          <div className="font-bold text-[13px] text-slate-800 truncate">{it.title}</div>
          <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500 mt-0.5">
            <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-md ${it.kind === 'task' ? 'bg-[#e8efff] text-[#0d47c9]' : 'bg-violet-50 text-violet-700'}`}>{it.kind === 'task' ? 'Công việc' : 'Nhiệm vụ'}</span>
            {it.project && <span className="inline-flex items-center gap-1 font-semibold text-slate-600"><i className="w-[7px] h-[7px] rounded-sm inline-block" style={{ background: colorOf(it.project) }} />{it.project}</span>}
            {it.kind === 'mission' && <span className="truncate">· {it.taskName}</span>}
            {it.kind === 'mission' && <span className={`text-[9.5px] font-extrabold px-1.5 py-0.5 rounded ${it.role === 'lead' ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' : 'bg-slate-100 text-slate-600'}`} data-testid="mywork-role">{it.role === 'lead' ? 'Phụ trách chính' : 'Tham gia'}{it.memberCount > 0 ? ` · +${it.memberCount} người` : ''}</span>}
            <span className={`font-bold ${it.status === 'completed' ? 'text-emerald-600' : it.status === 'doing' ? 'text-[#0d47c9]' : 'text-slate-400'}`}>{it.status === 'completed' ? '✓ Hoàn thành' : it.status === 'doing' ? 'Đang làm' : it.status === 'todo' ? 'Chưa làm' : ''}</span>
          </div>
        </button>
        <div className="flex items-center gap-2">
          {it.rate !== null && <Ring pct={it.rate} />}
          {it.status === 'completed' ? <span className="text-[10.5px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 whitespace-nowrap">{it.doneDay ? dm(it.doneDay) : 'Xong'}</span> : <DueBadge due={it.due} today={today} />}
          {it.canReceive && (opts.showReceive || it.status === 'todo') && (
            <button type="button" data-testid="mywork-receive" onClick={() => onReceive(it)} className="bg-[#0d47c9] hover:bg-[#0a3aa8] px-3 py-1.5 rounded-xl text-[11px] font-extrabold cursor-pointer" style={WHITE}>Nhận việc</button>
          )}
          {it.status !== 'completed' && <button type="button" aria-label={pinned ? 'Bỏ ghim' : 'Ghim vào Tập trung hôm nay'} title={pinned ? 'Bỏ ghim' : 'Ghim vào Tập trung hôm nay'} onClick={() => togglePin(it.key)} className={`cursor-pointer ${pinned ? 'text-[#0d47c9]' : 'text-slate-300 hover:text-[#0d47c9]'}`}>
            <Pin className="w-3.5 h-3.5" fill={pinned ? 'currentColor' : 'none'} />
          </button>}
        </div>
      </div>
    );
  };

  const stats: { label: string; n: number; cls: string }[] = [
    { label: 'Quá hạn', n: lateCount, cls: 'text-rose-600' },
    { label: 'Hôm nay', n: todayCount, cls: 'text-amber-600' },
    { label: 'Mới, chờ nhận', n: waiting.length, cls: 'text-[#0d47c9]' },
    { label: 'Nhiệm vụ của tôi', n: openMissions, cls: 'text-[#0d47c9]' },
    { label: 'Chờ tôi xử lý', n: inbox.length, cls: 'text-[#0d47c9]' },
    { label: 'Tôi giao', n: byMe.length, cls: 'text-[#0d47c9]' },
  ];

  return (
    <div className="space-y-3 text-slate-800" data-testid="mywork-overview">
      {/* Ô chào kiểu LoLo (cùng kiểu màn Tổng quan) */}
      <section className="rounded-2xl px-4 py-3.5 shadow-md" data-testid="mywork-hero" style={{ background: 'linear-gradient(135deg,#1f6bff,#0a4fd8)', ...WHITE }}>
        <h2 className="text-[18px] font-extrabold leading-tight" style={WHITE}>Chào {firstName}</h2>
        <p className="text-[12px] mt-0.5" style={{ color: 'rgba(255,255,255,.88)' }}>Hôm nay {dm(today)}/{today.slice(0, 4)} · {lateCount} việc quá hạn · {todayCount} việc đến hạn hôm nay · {inbox.length} mục chờ bạn xử lý</p>
      </section>

      {/* Chỉ số trước, rồi dải 7 ngày */}
      <div className="grid grid-cols-3 lg:grid-cols-6 gap-2 lg:gap-3">
        {stats.map(s => (
          <div key={s.label} className="bg-white border border-slate-200 rounded-2xl px-3 py-2.5 lg:py-3 text-center shadow-xs">
            <b className={`block text-xl leading-tight font-extrabold ${s.n > 0 ? s.cls : 'text-slate-400'}`} data-testid={`mywork-stat-${s.label}`}>{s.n}</b>
            <span className="block text-[11px] font-bold text-slate-500 leading-tight">{s.label}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1.5 lg:gap-3" data-testid="mywork-week">
        {strip.map(d => {
          const dt = new Date(`${d.day}T00:00:00`);
          return (
            <div key={d.day} className={`rounded-xl border px-1 pt-2 pb-2 text-center ${d.isToday ? 'border-[#0d47c9]' : 'bg-white border-slate-200'}`} style={d.isToday ? { background: BLUE } : undefined}>
              <small className="block text-[10.5px] font-bold" style={{ color: d.isToday ? 'rgba(255,255,255,.88)' : '#64748b' }}>{d.isToday ? 'Hôm nay' : WD[dt.getDay()]}</small>
              <b className="block text-[19px] leading-tight" style={{ color: d.isToday ? '#ffffff' : '#081c36' }}>{dt.getDate()}</b>
              <div className="h-2.5 mt-1 flex items-center justify-center gap-[3px]">
                {d.count > 0 ? Array.from({ length: Math.min(d.count, 4) }).map((_, i) => <span key={i} className="w-1.5 h-1.5 rounded-full" style={{ background: d.isToday ? '#ffffff' : BLUE }} />) : <span className="text-[9.5px]" style={{ color: d.isToday ? 'rgba(255,255,255,.75)' : '#94a3b8' }}>rảnh</span>}
              </div>
            </div>
          );
        })}
      </div>

      {/* BỐ CỤC CÂN BẰNG: cột chính 2/3, cột phải 1/3; hai cột cao bằng nhau, thẻ cuối mỗi cột tự giãn cho thẳng đáy */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-stretch">
        {/* ── CỘT CHÍNH ── */}
        <div className="lg:col-span-2 flex flex-col gap-3 min-w-0 [&>*:last-child]:flex-1">
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs flex flex-col" data-testid="mywork-focus">
            <Head title="Tập trung hôm nay" sub="Tự gom việc quá hạn và đến hạn hôm nay · ghim thêm việc bạn muốn làm · làm mới mỗi sáng" n={focus.length} />
            {focus.length === 0
              ? <EmptyState icon={CalendarCheck}>Hôm nay chưa có việc đến hạn. Bạn có thể ghim việc từ danh sách bên dưới vào đây.</EmptyState>
              : focus.map(i => row(i))}
          </section>

          {waiting.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs" data-testid="mywork-waiting">
              <Head title="Mới được giao — chờ bạn nhận" sub={'Việc chưa bắt đầu: bấm "Nhận việc" để chuyển sang Đang làm'} n={waiting.length} />
              {waiting.map(i => row(i, { showReceive: true }))}
            </section>
          )}

          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs flex flex-col" data-testid="mywork-all">
            <Head title="Tất cả việc của tôi" sub="Gom theo mốc thời gian · bấm tiêu đề nhóm để thu gọn" n={open.length} />
            <div className="flex gap-1.5 px-4 pb-2.5" role="group" aria-label="Lọc theo loại" data-testid="mywork-kind-filter">
              {([['all', 'Tất cả', open.length], ['task', 'Công việc', openTasks], ['mission', 'Nhiệm vụ', openMissions]] as const).map(([k, l, n]) => (
                <button key={k} type="button" onClick={() => setKindFilter(k)} aria-pressed={kindFilter === k}
                  className={`px-3 py-1 rounded-full text-[11.5px] font-bold border cursor-pointer ${kindFilter === k ? 'bg-[#0d47c9] border-[#0d47c9]' : 'bg-white text-slate-500 border-slate-200 hover:text-[#0d47c9] hover:border-[#bcd0ff]'}`} style={kindFilter === k ? WHITE : undefined}>
                  {l} <span className="opacity-70">{n}</span>
                </button>
              ))}
            </div>
            {open.length === 0 && doneAll.length === 0 && <EmptyState icon={Inbox}>Chưa có việc nào được giao cho bạn.</EmptyState>}
            {open.length > 0 && byKind(open).length === 0 && <div className="px-4 py-6 text-center text-slate-500 text-xs">Không có {kindFilter === 'mission' ? 'nhiệm vụ' : 'công việc'} nào đang mở.</div>}
            {BUCKET_ORDER.map(b => groups[b].length === 0 ? null : (
              <details key={b} open={b === 'late' || b === 'today' || b === 'week'} className="group" data-testid={`mywork-group-${b}`}>
                <summary className="list-none cursor-pointer flex items-center gap-2 px-4 py-2 bg-slate-50 border-t border-slate-200 [&::-webkit-details-marker]:hidden">
                  <i className={`w-2 h-2 rounded-full ${BUCKET_TONE[b]}`} />
                  <h4 className={`text-[12px] font-extrabold ${BUCKET_TEXT[b]}`}>{BUCKET_LABEL[b]}</h4>
                  <span className="bg-slate-100 rounded-full px-2 text-[10.5px] font-extrabold text-slate-500">{groups[b].length}</span>
                  <span className="ml-auto text-slate-400 text-xs group-open:rotate-90 transition-transform">▸</span>
                </summary>
                {groups[b].map(i => row(i))}
              </details>
            ))}
            {doneShown.length > 0 && (
              <details className="group" data-testid="mywork-group-done">
                <summary className="list-none cursor-pointer flex items-center gap-2 px-4 py-2 bg-slate-50 border-t border-slate-200 [&::-webkit-details-marker]:hidden">
                  <i className="w-2 h-2 rounded-full bg-emerald-500" />
                  <h4 className="text-[12px] font-extrabold text-emerald-700">Đã hoàn thành</h4>
                  <span className="bg-slate-100 rounded-full px-2 text-[10.5px] font-extrabold text-slate-500">{doneShown.length}</span>
                  <span className="ml-auto text-slate-400 text-xs group-open:rotate-90 transition-transform">▸</span>
                </summary>
                {doneShown.slice(0, 15).map(i => row(i))}
                {doneShown.length > 15 && <p className="px-4 py-2 text-[11px] text-slate-500 border-t border-slate-100">+{doneShown.length - 15} mục đã hoàn thành khác (gần nhất hiển thị trước)</p>}
              </details>
            )}
          </section>
        </div>

        {/* ── CỘT PHẢI ── */}
        <div className="flex flex-col gap-3 min-w-0 [&>*:last-child]:flex-1">
          <section className="bg-white border border-slate-200 rounded-2xl shadow-xs flex flex-col" data-testid="mywork-inbox">
            <Head title="Chờ tôi xử lý" n={inbox.length} />
            {inbox.length === 0 && <EmptyState icon={CheckCircle2}>Không có mục nào đang chờ.</EmptyState>}
            <div className={inbox.length ? 'px-3.5 pb-2' : 'hidden'}>
            {inbox.map(a => (
              <div key={a.key} data-testid="mywork-inbox-item" className="border border-slate-200 rounded-xl p-2.5 mb-2 bg-slate-50/40">
                <div className="flex justify-between items-center">
                  <span className={`text-[9.5px] font-extrabold uppercase px-1.5 py-0.5 rounded ${CHIP[a.chipTone]}`}>{a.chip}</span>
                  <b className="text-[12px]">{a.amount ? money(a.amount) : a.right || ''}</b>
                </div>
                <div className="font-bold text-[12.5px] mt-1.5 line-clamp-2">{a.title}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{a.meta}</div>
                <div className="flex gap-1.5 justify-end mt-2">
                  {a.actions.map(ac => (
                    <button key={ac.label} type="button" onClick={ac.onClick}
                      style={ac.tone === 'no' ? undefined : WHITE}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold cursor-pointer ${ac.tone === 'ok' ? 'bg-emerald-600 hover:bg-emerald-500' : ac.tone === 'no' ? 'bg-white text-rose-600 border border-rose-200 hover:bg-rose-50' : 'bg-[#0d47c9] hover:bg-[#0a3aa8]'}`}>
                      {ac.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            </div>
          </section>

          {byMe.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden" data-testid="mywork-byme">
              <Head title="Tôi giao cho người khác" n={byMe.length} />
              <div className="px-3.5 pb-2.5">
              {byMe.slice(0, 6).map(x => (
                <button key={x.taskId} type="button" onClick={() => onOpenTask(x.taskId)} className="w-full grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2.5 items-center py-2 border-t border-slate-100 first:border-t-0 text-left cursor-pointer hover:bg-[#e8efff]/50">
                  <UserAvatar employee={empById.get(x.assigneeId || '') || null} name={x.assigneeName} size="sm" />
                  <div className="min-w-0">
                    <div className="font-bold text-[12.5px] truncate">{x.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">{x.assigneeName}{x.project ? ` · ${x.project}` : ''} · {x.due ? dm(x.due) : 'không hạn'}</div>
                  </div>
                  <Ring pct={x.rate} />
                </button>
              ))}
              {byMe.length > 6 && <p className="text-[11px] text-slate-500 mt-1.5">+{byMe.length - 6} việc khác</p>}
              </div>
            </section>
          )}

          {projects.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
              <Head title="Việc theo công trình" />
              <div className="px-4 pb-3">
              {projects.map(p => (
                <div key={p.project} className="my-2">
                  <div className="flex justify-between text-xs font-semibold"><span className="truncate max-w-[250px]">{p.project}</span><b>{p.count}</b></div>
                  <div className="h-1.5 bg-slate-200 rounded-full mt-1 overflow-hidden"><i className="block h-full rounded-full" style={{ width: `${Math.min(100, p.count * 18)}%`, background: colorOf(p.project) }} /></div>
                </div>
              ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
