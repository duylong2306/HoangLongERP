// LỊCH TIẾN ĐỘ — kiểu xem thứ hai của bảng dự án (cạnh Kanban). CHỈ ĐỂ XEM: không kéo thả, không sửa hạn;
// bấm tên hoặc thanh dự án thì mở đúng ngăn chi tiết như bấm thẻ Kanban.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Employee, Project, Task } from '../../types';
import { getProjectColumnId, type KanbanColumn } from '../../lib/kanbanLogic';
import { addDays, diffDays, foldText, inPeriod, localDay, narrowTasks, periodRange, startOfDay, timelineRange, toMissionBar, toTimelineItem, SOON_DAYS, type MissionState, type PeriodKey, type TimelineState } from '../../lib/projectTimeline';

interface Props {
  /** Dự án của lĩnh vực đang xem */
  projects: Project[];
  tasks: Task[];
  columns: KanbanColumn[];
  employeesById: Map<string, Employee>;
  /** Công việc của dự án mà người đang đăng nhập được xem (theo phân quyền) */
  visibleTasksOf: (project: Project) => Task[];
  onOpen: (projectId: string) => void;
  /** Người đang đăng nhập — cho lựa chọn "Của tôi" */
  currentUserId?: string;
}

const ZOOMS = [{ name: 'Theo ngày', px: 32 }, { name: 'Theo tuần', px: 22 }, { name: 'Theo tháng', px: 9 }];
const FILTERS: { key: 'all' | TimelineState; name: string }[] = [
  { key: 'all', name: 'Tất cả dự án' }, { key: 'late', name: 'Quá hạn' }, { key: 'soon', name: 'Sắp đến hạn' },
  { key: 'ok', name: 'Đúng tiến độ' }, { key: 'done', name: 'Hoàn thành' },
];
// Màu thanh: [khung, phần đã làm]
const BAR: Record<TimelineState, [string, string]> = {
  ok: ['bg-[#e8efff] border-[#bcd0ff]', 'bg-[#0d47c9]'],
  soon: ['bg-amber-50 border-amber-300', 'bg-amber-600'],
  late: ['bg-rose-50 border-rose-300', 'bg-rose-600'],
  done: ['bg-emerald-50 border-emerald-200', 'bg-emerald-600'],
  none: ['bg-slate-100 border-slate-300', 'bg-slate-400'],
};
// Màu thanh và chữ của nhiệm vụ (nhiệm vụ không có %, nên tô cả thanh theo trạng thái)
const MISSION: Record<MissionState, [string, string]> = {
  done: ['bg-emerald-600 border-emerald-600', 'Hoàn thành'],
  doing: ['bg-[#0d47c9] border-[#0d47c9]', 'Đang làm'],
  todo: ['bg-[#e8efff] border-[#0d47c9]', 'Chưa làm'],
  late: ['bg-rose-600 border-rose-600', 'Quá hạn'],
};
const PERIODS: [PeriodKey, string][] = [
  ['all', 'Mọi thời gian'], ['week', 'Tuần này'], ['month', 'Tháng này'], ['nextMonth', 'Tháng sau'], ['quarter', 'Quý này'],
];
const FIELD = 'rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-[#0d47c9]';
const vn = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`;
// Cột tên dính bên trái; màn hẹp thì thu lại để còn chỗ cho lịch
const NAME = 'sticky left-0 w-[160px] sm:w-[290px] shrink-0 border-r border-[#bcd0ff] flex items-center gap-1.5 px-2';

export default function ProjectTimeline({ projects, tasks, columns, employeesById, visibleTasksOf, onOpen, currentUserId }: Props) {
  const [filter, setFilter] = useState<'all' | TimelineState>('all');
  const [px, setPx] = useState(22);
  const [query, setQuery] = useState('');
  const [personId, setPersonId] = useState('');
  const [stageId, setStageId] = useState('');
  const [period, setPeriod] = useState<PeriodKey>('all');
  // Các dòng người dùng đã bấm mũi tên (đảo so với trạng thái mở mặc định của dòng đó)
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);

  const today = startOfDay(new Date());
  const items = projects.map(p => toTimelineItem(p, tasks, columns, today));
  // Công việc người đăng nhập được xem — mọi bộ lọc chỉ tìm trong phạm vi này, không lộ việc bị ẩn
  const visible = new Map<string, Task[]>(projects.map(p => [p.id, visibleTasksOf(p)]));

  // Danh sách người để chọn: chỉ những ai đang có tên trên dự án / công việc / nhiệm vụ
  const peopleIds = new Set<string>();
  projects.forEach(p => {
    peopleIds.add(p.pmId);
    visible.get(p.id)!.forEach(t => {
      peopleIds.add(t.assigneeId);
      (t.missions || []).forEach(m => [m.mainAssigneeId, ...(m.memberIds || [])].forEach(id => id && peopleIds.add(id)));
    });
  });
  const people = [...peopleIds].flatMap(id => employeesById.get(id) || []).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  const q = foldText(query);
  const hasText = (...s: (string | undefined)[]) => s.some(v => foldText(v).includes(q));
  const period_ = periodRange(period, today);

  // Lọc dự án theo giai đoạn và thời gian, rồi thu hẹp công việc/nhiệm vụ theo tên và người
  const matched = items.flatMap(item => {
    const p = item.project;
    if (stageId && getProjectColumnId(p, columns) !== stageId) return [];
    if (!inPeriod(item, period_, today)) return [];
    let list: Task[] | null = visible.get(p.id)!;
    let expand = false; // trúng ở tầng dưới thì tự mở ra cho thấy
    if (q) {
      const hit = hasText(p.name, p.code);
      list = narrowTasks(list, hit, t => hasText(t.name), m => hasText(m.name));
      expand = !hit;
    }
    if (list && personId) {
      const hit = p.pmId === personId;
      list = narrowTasks(list, hit, t => t.assigneeId === personId,
        m => m.mainAssigneeId === personId || !!m.memberIds?.includes(personId));
      expand = expand || !hit;
    }
    return list ? [{ ...item, tasks: list, expand }] : [];
  });

  // Khoảng ngày phải bao cả hạn công việc và nhiệm vụ, nếu không mốc ngoài khoảng của dự án sẽ bị khuất
  const childDates = [...visible.values()].flat().flatMap(t => [
    { start: null, end: localDay(t.deadline) },
    ...(t.missions || []).map(m => toMissionBar(m, today)),
  ]);
  const { from, days } = timelineRange([...items, ...childDates], today);
  const x = (d: Date) => diffDays(from, d) * px;
  const width = days * px;
  const rows = matched
    .filter(i => filter === 'all' || i.state === filter)
    // Cùng thứ tự ưu tiên như cột Kanban: trễ nhất lên đầu, không có hạn xuống cuối
    .sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || 0);

  const filtering = !!(query || personId || stageId) || period !== 'all' || filter !== 'all';
  // Đổi bộ lọc thì quên các lần bấm mũi tên trước, để kết quả trúng luôn được mở ra
  const change = (set: (v: any) => void) => (v: string) => { set(v); setFlipped(new Set()); };
  const clearAll = () => { setQuery(''); setPersonId(''); setStageId(''); setPeriod('all'); setFilter('all'); setFlipped(new Set()); };

  // Đặt hôm nay ở giữa phần lịch đang nhìn thấy
  const goToday = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nameW = el.querySelector<HTMLElement>('[data-name-head]')?.offsetWidth || 0;
    el.scrollLeft = Math.max(0, x(today) - (el.clientWidth - nameW) / 2);
  };
  useEffect(goToday, [px, days]); // eslint-disable-line

  const dayList = Array.from({ length: days }, (_, i) => addDays(from, i));
  const flip = (prev: Set<string>, id: string) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; };
  const toggle = (id: string) => setFlipped(prev => flip(prev, id));
  const zoomBtn = (on: boolean) => `rounded-xl border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${on ? 'bg-[#0d47c9] border-[#0d47c9] text-white' : 'bg-white border-[#bcd0ff] text-[#0d47c9] hover:bg-[#e8efff]'}`;

  return (
    <div className="space-y-3 text-left" id="project_timeline">
      {/* Hàng bộ lọc */}
      <div className="flex flex-wrap gap-2 items-center">
        <input value={query} onChange={e => change(setQuery)(e.target.value)} aria-label="Tìm theo tên"
          placeholder="Tìm dự án, công việc, nhiệm vụ..." className={`${FIELD} w-full sm:w-64`} />
        <select value={personId} onChange={e => change(setPersonId)(e.target.value)} aria-label="Lọc theo người" className={FIELD}>
          <option value="">Tất cả mọi người</option>
          {currentUserId && <option value={currentUserId}>Của tôi</option>}
          {people.filter(e => e.id !== currentUserId).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <select value={stageId} onChange={e => change(setStageId)(e.target.value)} aria-label="Lọc theo giai đoạn" className={FIELD}>
          <option value="">Mọi giai đoạn</option>
          {columns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={period} onChange={e => change(setPeriod)(e.target.value)} aria-label="Lọc theo thời gian" className={FIELD}>
          {PERIODS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
        {filtering && <button type="button" onClick={clearAll} className="px-2 py-1.5 text-[11px] font-bold text-rose-600 cursor-pointer">Xóa lọc</button>}
      </div>

      <div className="flex flex-wrap gap-2 items-end">
        {FILTERS.map(f => (
          <button key={f.key} type="button" onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}
            className={`rounded-xl border px-3 py-1.5 min-w-[104px] text-left cursor-pointer ${filter === f.key ? 'bg-[#e8efff] border-[#0d47c9]' : 'bg-white border-slate-200'}`}>
            <b className="block text-lg leading-tight text-slate-900">{f.key === 'all' ? matched.length : matched.filter(i => i.state === f.key).length}</b>
            <span className="text-[11px] text-slate-500">{f.name}</span>
          </button>
        ))}
        <div className="flex flex-wrap gap-1.5 ml-auto">
          {ZOOMS.map(z => <button key={z.px} type="button" onClick={() => setPx(z.px)} className={zoomBtn(px === z.px)}>{z.name}</button>)}
          <button type="button" onClick={goToday} className={zoomBtn(false)}>Về hôm nay</button>
        </div>
      </div>

      <div ref={scrollRef} className="overflow-auto max-h-[65vh] rounded-2xl border border-slate-200 bg-white">
        <div className="relative w-max min-w-full">
          {/* Dòng tiêu đề: tháng ở trên, ngày ở dưới */}
          <div className="sticky top-0 z-20 flex h-11 bg-[#e8efff] border-b border-[#bcd0ff]">
            <div data-name-head className={`${NAME} z-30 bg-[#e8efff] text-[11px] font-black text-[#0a3aa8]`}>Dự án · Trưởng dự án</div>
            <div className="relative shrink-0" style={{ width }}>
              {dayList.map((d, i) => {
                const monthStart = i === 0 || d.getDate() === 1;
                const isToday = diffDays(today, d) === 0;
                // Xem theo tháng thì ô quá hẹp: chỉ ghi ngày Thứ Hai
                const showDay = px >= 20 || d.getDay() === 1;
                const monthDays = monthStart ? Math.min(days - i, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1) : 0;
                return (
                  <React.Fragment key={i}>
                    {monthStart && (
                      <div className="absolute top-0.5 h-5 border-l border-[#bcd0ff] text-[11px] font-black text-[#0a3aa8] whitespace-nowrap" style={{ left: i * px, width: monthDays * px }}>
                        <span className="sticky left-[166px] sm:left-[296px] pl-1.5">{monthDays * px >= 80 ? `Tháng ${d.getMonth() + 1}/${d.getFullYear()}` : ''}</span>
                      </div>
                    )}
                    {showDay && (
                      <div className={`absolute top-[22px] h-5 text-center text-[10px] leading-5 ${isToday ? 'bg-[#0d47c9] text-white font-black rounded-md' : d.getDay() === 0 ? 'text-slate-300' : 'text-slate-500'}`}
                        style={{ left: i * px, width: px >= 20 ? px : px * 3 }}>{d.getDate()}</div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {rows.length === 0 && <div className="p-6 text-center text-xs text-slate-500 sticky left-0">{filtering ? 'Không có dự án nào khớp bộ lọc.' : 'Không có dự án nào.'}</div>}

          {rows.map(({ project: p, start, end, state, daysLeft, progress, completed, lateBy, tasks: projectList, expand }) => {
            const open = expand !== flipped.has(p.id);
            const stage = columns.find(c => c.id === getProjectColumnId(p, columns))?.name || '';
            const pm = employeesById.get(p.pmId)?.name || 'Chưa gán';
            // Thiếu ngày khởi công thì vẽ 1 ô tại ngày hạn; thiếu hạn thì không vẽ thanh
            const barStart = end ? (start && start <= end ? start : end) : null;
            const left = barStart ? x(barStart) : 0;
            const barW = barStart && end ? (diffDays(barStart, end) + 1) * px : 0;
            const overW = state === 'late' && daysLeft !== null ? -daysLeft * px : 0;
            const label = completed ? `Hoàn thành ${vn(completed)}${lateBy ? ` · trễ ${lateBy} ngày` : ''}`
              : state === 'done' ? 'Hoàn thành' : !end ? 'Chưa đặt hạn' : state === 'late' ? `Trễ ${-(daysLeft as number)} ngày` : `Hạn ${vn(end)}`;
            const projectTasks = open ? projectList : [];
            return (
              <React.Fragment key={p.id}>
                <div className="flex min-h-[46px] border-b border-slate-200">
                  <div className={`${NAME} z-10 bg-white`}>
                    <button type="button" onClick={() => toggle(p.id)} aria-label={`${open ? 'Thu gọn' : 'Xem công việc'} ${p.name}`}
                      className="w-5 h-5 shrink-0 rounded-md bg-[#e8efff] text-[#0d47c9] flex items-center justify-center cursor-pointer">
                      {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                    <button type="button" onClick={() => onOpen(p.id)} className="min-w-0 flex-1 text-left cursor-pointer" title={p.name}>
                      <b className="block truncate text-xs text-slate-900">{p.name}</b>
                      <span className="block truncate text-[10.5px] text-slate-500">{pm} · {stage}</span>
                    </button>
                    <span className="text-[11px] font-black text-[#0d47c9] shrink-0">{progress}%</span>
                  </div>
                  <div className="relative shrink-0" style={{ width }}>
                    {barW > 0 && (
                      <button type="button" onClick={() => onOpen(p.id)} aria-label={`Mở dự án ${p.name}`}
                        title={`${p.name}: ${start ? vn(start) : '?'} → ${end ? vn(end) : '?'} · ${progress}%`}
                        className={`absolute top-3 h-[22px] rounded-md border overflow-hidden cursor-pointer ${BAR[state][0]}`} style={{ left, width: barW }}>
                        <i className={`absolute inset-y-0 left-0 ${BAR[state][1]}`} style={{ width: `${progress}%` }} />
                      </button>
                    )}
                    {overW > 0 && (
                      <div className="absolute top-3 h-[22px] rounded-r-md border border-dashed border-rose-500"
                        style={{ left: left + barW, width: overW, background: 'repeating-linear-gradient(45deg,#fecdd3 0 5px,#fff1f2 5px 10px)' }} />
                    )}
                    <span className="absolute top-[15px] text-[11px] text-slate-500 whitespace-nowrap" style={{ left: barW ? left + barW + overW + 8 : x(today) + px + 6 }}>{label}</span>
                  </div>
                </div>

                {/* Tầng 2: công việc chỉ có hạn nên vẽ thành mốc ◆ */}
                {open && projectTasks.length === 0 && (
                  <div className="flex border-b border-slate-100 bg-slate-50">
                    <div className={`${NAME} z-10 bg-slate-50 pl-9 py-2 text-[11px] text-slate-400`}>Chưa có công việc</div>
                    <div className="shrink-0" style={{ width }} />
                  </div>
                )}
                {projectTasks.map(t => {
                  const due = localDay(t.deadline);
                  const done = t.status === 'completed';
                  const late = !done && !!due && due < today;
                  const missions = t.missions || [];
                  // Đang lọc mà chỉ còn lại vài nhiệm vụ trúng thì mở sẵn
                  // "x/y NV" luôn đếm trên toàn bộ nhiệm vụ của công việc, không phải phần còn lại sau khi lọc
                  const allMissions = visible.get(p.id)!.find(v => v.id === t.id)?.missions || [];
                  const narrowed = missions.length < allMissions.length;
                  const taskOpen = narrowed !== flipped.has(t.id);
                  const bars = missions.map(m => ({ m, bar: toMissionBar(m, today) }));
                  // Công việc chưa lưu ngày bắt đầu: vạch mảnh chạy từ nhiệm vụ giao sớm nhất tới hạn
                  const first = bars.reduce<Date | null>((min, { bar }) => (bar.start && (!min || bar.start < min) ? bar.start : min), null);
                  return (
                    <React.Fragment key={t.id}>
                      <div className="flex min-h-[32px] border-b border-slate-100 bg-slate-50">
                        <div className={`${NAME} z-10 bg-slate-50 pl-6 text-[11px] text-slate-700`}>
                          {missions.length > 0 ? (
                            <button type="button" onClick={() => toggle(t.id)} aria-label={`${taskOpen ? 'Thu gọn' : 'Xem nhiệm vụ'} ${t.name}`}
                              className="w-4 h-4 shrink-0 rounded bg-[#e8efff] text-[#0d47c9] flex items-center justify-center cursor-pointer">
                              {taskOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                            </button>
                          ) : <span className="w-4 shrink-0" />}
                          <span className="truncate flex-1 font-semibold" title={t.name}>{t.name}</span>
                          {missions.length > 0 && <span className="shrink-0 text-[10px] text-slate-500">{allMissions.filter(m => m.status === 'completed').length}/{allMissions.length} NV</span>}
                        </div>
                        <div className="relative shrink-0" style={{ width }}>
                          {due && first && first < due && (
                            <i className="absolute top-[15px] h-0.5 bg-slate-400" style={{ left: x(first), width: x(due) + px / 2 - x(first) }} />
                          )}
                          {due && (
                            <>
                              <i className={`absolute top-2.5 w-3 h-3 rotate-45 rounded-sm ${done ? 'bg-emerald-600' : late ? 'bg-rose-600' : 'bg-[#0d47c9]'}`} style={{ left: x(due) + px / 2 - 6 }} />
                              <span className="absolute top-2 text-[11px] text-slate-500 whitespace-nowrap" style={{ left: x(due) + px / 2 + 12 }}>
                                {vn(due)}{late ? ' · quá hạn' : done ? ' · xong' : ''}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Tầng 3: nhiệm vụ — thanh từ ngày giao đến hạn */}
                      {taskOpen && bars.map(({ m, bar }) => {
                        const who = (m.mainAssigneeId && employeesById.get(m.mainAssigneeId)?.name) || 'Chưa gán';
                        const [color, stateName] = MISSION[bar.state];
                        const left = bar.start ? x(bar.start) : x(today);
                        const barW = bar.start && bar.end ? (diffDays(bar.start, bar.end) + 1) * px : 0;
                        const overW = bar.lateDays * px;
                        const label = !bar.end ? `Chưa đặt hạn · ${who}`
                          : `${vn(bar.end)} · ${bar.state === 'late' ? `Trễ ${bar.lateDays} ngày` : stateName} · ${who}`;
                        return (
                          <div key={m.id} className="flex min-h-[28px] border-b border-slate-100 bg-white">
                            <div className={`${NAME} z-10 bg-white pl-12 text-[11px] text-slate-600`}><span className="truncate" title={`${m.name} · ${who}`}>{m.name}</span></div>
                            <div className="relative shrink-0" style={{ width }}>
                              {barW > 0 && <div title={`${m.name}: ${vn(bar.start as Date)} → ${vn(bar.end as Date)} · ${stateName} · ${who}`}
                                className={`absolute top-2 h-3 rounded border ${color}`} style={{ left, width: barW }} />}
                              {overW > 0 && <div className="absolute top-2 h-3 rounded-r border border-dashed border-rose-500"
                                style={{ left: left + barW, width: overW, background: 'repeating-linear-gradient(45deg,#fecdd3 0 4px,#fff1f2 4px 8px)' }} />}
                              <span className="absolute top-1.5 text-[10.5px] text-slate-500 whitespace-nowrap" style={{ left: barW ? left + barW + overW + 8 : left + 6 }}>{label}</span>
                            </div>
                          </div>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </React.Fragment>
            );
          })}

          {/* Vạch hôm nay chạy suốt các dòng, nằm dưới cột tên */}
          <div className="absolute top-11 bottom-0 w-0.5 bg-[#0d47c9]/50 pointer-events-none left-[calc(160px+var(--today))] sm:left-[calc(290px+var(--today))]"
            style={{ '--today': `${x(today) + px / 2}px` } as React.CSSProperties} />
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
        {([['bg-[#0d47c9]', 'Đúng tiến độ (phần tô = % đã làm)'], ['bg-amber-600', `Còn từ ${SOON_DAYS} ngày trở xuống`], ['bg-rose-600', 'Quá hạn (sọc = số ngày trễ)'], ['bg-emerald-600', 'Hoàn thành'], ['bg-slate-400', 'Không tính thời hạn']] as const).map(([c, t]) => (
          <span key={t} className="flex items-center gap-1.5"><i className={`inline-block w-4 h-2.5 rounded-sm ${c}`} />{t}</span>
        ))}
        <span>◆ Hạn của công việc</span>
        <span>Nhiệm vụ: xanh dương = đang làm, viền xanh = chưa làm, xanh lá = xong, đỏ = quá hạn</span>
      </div>
    </div>
  );
}
