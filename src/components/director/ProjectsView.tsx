// ─── Tab "Phòng Dự Án" của Bảng điều hành Giám đốc ─────────────────────────────────────────────────────────────
// Một cái nhìn đủ để điều hành: bao nhiêu công trình đang chạy / trễ / vượt chi, từng công trình tiến độ - tiền - việc ra sao, và danh sách công việc
// (đang làm, quá hạn, chưa làm, chờ duyệt) có lọc theo công trình / người phụ trách. Danh sách dài đều có phân trang + chọn số dòng.
import React, { useEffect, useMemo, useState } from 'react';
import { HardHat, ListChecks, FileDown, Flag, Wallet } from 'lucide-react';
import type { Project, Task, Receipt, Payment, Employee, Customer } from '../../types';
import { todayYmd, toDay, bucketTasks, buildProjectFinance, type ProjectFinanceRow } from '../../lib/executiveDashboard';
import { matchesQuery } from '../../lib/directorViews';
import { buildMissionRows, inMissionView, sortMissions, MISSION_VIEW_LABEL, type MissionView } from '../../lib/missionToday';
import { buildProjectCosts, buildProjectCostItems, describeProjectCost, costBudgetFlags, type ProjectCost } from '../../lib/projectCost';
import ProjectCostDetail from './ProjectCostDetail';
import { dbService } from '../../lib/dbService';
import { computeProjectProgress, columnsForProject, stageIdOf, buildPipeline, progressTone } from '../../lib/projectProgress';
import { projectTabOfType } from '../../features/sectors/registry';
import { customSectorName, getCustomSectors } from '../../features/sectors/customSectors';
import { useKanbanColumnsBySector } from '../../hooks/useKanbanColumnsBySector';
import { useStageEntries } from '../../hooks/useStageEntries';
import { isNoDeadlineProject } from '../../lib/projectDeadline';
import { buildProjectHealth, avgDaysInStage, ALERT_LABEL, type AlertKind } from '../../lib/projectAlerts';
import { Card, Stat, Badge, Bar, Empty, FilterBar, SearchBox, SelectBox, usePager, fmtFull, dmy, tableHead, Th, type Tone } from './kit';

interface Props {
  projects: Project[]; tasks: Task[]; receipts: Receipt[]; payments: Payment[]; employees: Employee[]; customers: Customer[];
  onNavigateTab: (tabId: string) => void;
}

const TYPE_LABEL: Record<string, string> = { construction: 'Xây dựng', furniture: 'Nội thất', mechanical: 'Cơ khí', general: 'Khác' };
// Tên loại dự án, gồm cả lĩnh vực công ty tự tạo
const typeLabel = (t: string) => TYPE_LABEL[t] ?? customSectorName(t) ?? 'Khác';
const STATUS_LABEL: Record<string, string> = { new: 'Mới', processing: 'Đang thi công', paused: 'Tạm dừng', maintenance: 'Bảo hành', completed: 'Hoàn thành', cancelled: 'Đã hủy',
  col_bid: 'Đấu thầu' /* trạng thái của dự án đang ở cột Đấu thầu; trước đây không có nhãn nên hiện nguyên mã col_bid */ };
const STATUS_TONE: Record<string, Tone> = { new: 'sky', processing: 'emerald', paused: 'amber', maintenance: 'indigo', completed: 'slate', cancelled: 'rose' };
/** Màu thanh tiến độ theo mức (đỏ < 30%, vàng < 60%, xanh dương < 100%, xanh lá = 100%) */
const TONE_OF_LEVEL = { bad: 'rose', warn: 'amber', blue: 'sky', ok: 'emerald' } as const;
const projectTab = (p: Project) => projectTabOfType(p.type);

type TaskView = 'all' | 'doing' | 'overdue' | 'todo' | 'reviewing' | 'completed';
const TASK_VIEW_LABEL: Record<TaskView, string> = { all: 'Tất cả', doing: 'Đang làm', overdue: 'Quá hạn', todo: 'Chưa làm', reviewing: 'Chờ duyệt', completed: 'Đã hoàn thành' };

export default function ProjectsView({ projects, tasks, receipts, payments, employees, customers, onNavigateTab }: Props) {
  const today = useMemo(() => todayYmd(), []);
  const empName = (id?: string) => employees.find(e => e.id === id)?.name || '—';
  const custName = (id?: string) => customers.find(c => c.id === id)?.name || '—';

  // ─── Số liệu từng công trình ───
  const colsBySector = useKanbanColumnsBySector();
  const fin = useMemo(() => new Map(buildProjectFinance(projects, receipts, payments, today, undefined, p => isNoDeadlineProject(p, colsBySector)).map(r => [r.project.id, r] as const)), [projects, receipts, payments, today, colsBySector]);
  // ─── Tổng chi phí = Đã chi + Còn phải chi (xem lib/projectCost.ts) — cần đơn mua hàng, đề xuất chi, hợp đồng thầu phụ ───
  // Mỗi nguồn tải độc lập: nguồn nào lỗi/chưa có quyền thì chỉ thiếu phần đó, các cột khác vẫn hiện.
  const [orders, setOrders] = useState<any[]>([]); const [advances, setAdvances] = useState<any[]>([]); const [contracts, setContracts] = useState<any[]>([]); const [proposals, setProposals] = useState<any[]>([]);
  useEffect(() => {
    let alive = true;
    Promise.allSettled([dbService.purchaseOrders.list(), dbService.subcontractorAdvances.list(), dbService.archivedQuotes.list('subcontractor'), dbService.materialProposals.list()]).then(([o, a, c, mp]) => {
      if (!alive) return;
      if (o.status === 'fulfilled') setOrders(o.value || []);
      if (a.status === 'fulfilled') setAdvances(a.value || []);
      if (c.status === 'fulfilled') setContracts(c.value || []);
      if (mp.status === 'fulfilled') setProposals(mp.value || []);
    });
    return () => { alive = false; };
  }, []);
  // Bấm vào số "Tổng chi phí" → mở chi tiết từng khoản (ngăn kéo bên phải / toàn màn hình trên điện thoại)
  const [costDetailId, setCostDetailId] = useState<string | null>(null);
  const costs = useMemo(() => buildProjectCosts(projects.map(p => p.id), { payments, orders, advances, contracts, proposals }), [projects, payments, orders, advances, contracts, proposals]);
  // Cảnh báo ngân sách theo tổng chi phí MỚI (vượt giá trị hợp đồng / chi thực > đã thu); withNear = gồm cả "sắp chạm 80% hợp đồng"
  const costRisk = (id: string, withNear: boolean) => {
    const f = fin.get(id), c = costs.get(id);
    if (!f || !c) return false;
    const b = costBudgetFlags(f.contractValue, f.collected, c);
    return b.risk || (withNear && b.near);
  };
  // ─── Tiến độ TỰ TÍNH theo giai đoạn (cột kanban) + việc con xong; PM ghi đè thì theo số của PM (lib/projectProgress.ts) ───
  // Cả danh sách, thẻ "Tiến độ TB" lẫn file xuất đều dùng cùng 1 số này (trước đây đọc thẳng project.progress nên lệch với Tổng quan).
  const prog = useMemo(() => new Map(projects.map(p => [p.id, computeProjectProgress(p, tasks, columnsForProject(p, colsBySector))] as const)), [projects, tasks, colsBySector]);
  const progOf = (id: string) => prog.get(id)?.value ?? 0;
  // ─── Cảnh báo giai đoạn: kẹt (ở 1 cột quá lâu) / lệch (giai đoạn ≠ công việc) / chậm kế hoạch — lib/projectAlerts.ts ───
  const stageEntries = useStageEntries();
  const healthMap = useMemo(() => buildProjectHealth(projects, tasks, colsBySector, stageEntries, today), [projects, tasks, colsBySector, stageEntries, today]);
  const alertCount = (k: AlertKind) => [...healthMap.values()].filter(h => h.alerts.some(a => a.kind === k)).length;
  const taskStats = useMemo(() => {
    const m = new Map<string, { open: number; overdue: number; todo: number; doing: number }>();
    for (const p of projects) {
      const mine = tasks.filter(t => t.projectId === p.id);
      const b = bucketTasks(mine, today);
      m.set(p.id, { open: mine.filter(t => t.status !== 'completed').length, overdue: b.overdue.length, todo: b.todo.length, doing: b.doing.length });
    }
    return m;
  }, [projects, tasks, today]);

  // ─── Bộ lọc công trình ───
  const [q, setQ] = useState(''); const [type, setType] = useState('all'); const [status, setStatus] = useState('all'); const [pm, setPm] = useState('all'); const [health, setHealth] = useState('all'); const [stage, setStage] = useState('all');   // stage = mã cột kanban (chỉ có nghĩa khi đã chọn Loại)
  const projectFilterActive = !!q || type !== 'all' || status !== 'all' || pm !== 'all' || health !== 'all' || stage !== 'all';
  const resetProjects = () => { setQ(''); setType('all'); setStatus('all'); setPm('all'); setHealth('all'); setStage('all'); };

  const filteredProjects = useMemo(() => projects.filter(p => {
    const f = fin.get(p.id), ts = taskStats.get(p.id);
    if (!matchesQuery(q, p.name, p.code, empName(p.pmId), custName(p.customerId), p.address)) return false;
    if (type !== 'all' && (p.type || 'general') !== type) return false;
    // 'active' = ĐANG CHẠY (đang thi công + mới) — cùng định nghĩa với thẻ "Đang chạy"; trước đây bấm thẻ chỉ lọc 'processing' nên ra ít dòng hơn số trên thẻ
    if (status === 'active' ? !(p.status === 'processing' || p.status === 'new') : (status !== 'all' && p.status !== status)) return false;
    if (pm !== 'all' && p.pmId !== pm) return false;
    if (stage !== 'all' && stageIdOf(p as any, columnsForProject(p, colsBySector)) !== stage) return false;
    if (health === 'late' && !f?.flags.includes('late')) return false;
    if ((health === 'stuck' || health === 'mismatch' || health === 'behind') && !healthMap.get(p.id)?.alerts.some(a => a.kind === health)) return false;
    if (health === 'overdueTasks' && !(ts && ts.overdue > 0)) return false;
    if (health === 'budget' && !(f && costRisk(p.id, true))) return false;
    return true;
  }).sort((a, b) => (costs.get(b.id)?.total || 0) - (costs.get(a.id)?.total || 0)), [projects, fin, costs, taskStats, healthMap, q, type, status, pm, health, stage, colsBySector, employees, customers]);

  const projectPager = usePager(filteredProjects, [q, type, status, pm, health, stage].join('|'));

  // ─── Tổng quan (trên TOÀN BỘ công trình, không phụ thuộc bộ lọc) ───
  const active = projects.filter(p => p.status === 'processing' || p.status === 'new');
  const lateProjects = [...fin.values()].filter(r => r.flags.includes('late')).length;
  const budgetRisk = projects.filter(p => p.status !== 'cancelled' && costRisk(p.id, false)).length;
  const avgProgress = active.length ? Math.round(active.reduce((s, p) => s + progOf(p.id), 0) / active.length) : 0;
  const byType = (['construction', 'furniture', 'mechanical', 'general', ...getCustomSectors().map(s => s.key)] as string[]).map(t => {
    const list = projects.filter(p => (p.type || 'general') === t && p.status !== 'cancelled');
    return { t, count: list.length, running: list.filter(p => p.status === 'processing' || p.status === 'new').length, value: list.reduce((s, p) => s + (p.contractValue || 0), 0) };
  });

  // ─── Phễu giai đoạn: mỗi cột kanban của 1 lĩnh vực → số dự án, giá trị hợp đồng, tiến độ TB. Bấm 1 giai đoạn → lọc danh sách bên dưới ───
  const funnelTypes = byType.filter(x => x.count > 0);
  const [funnelPick, setFunnelPick] = useState<string>('');
  const funnelType = funnelTypes.find(x => x.t === funnelPick)?.t || (type !== 'all' && funnelTypes.some(x => x.t === type) ? type : [...funnelTypes].sort((a, b) => b.count - a.count)[0]?.t) || '';
  const funnelCols = useMemo(() => columnsForProject({ type: funnelType } as any, colsBySector), [funnelType, colsBySector]);
  const funnel = useMemo(() => (funnelType ? buildPipeline(projects, tasks, funnelCols, funnelType) : []), [projects, tasks, funnelCols, funnelType]);
  const funnelMax = Math.max(1, ...funnel.map(s => s.count));
  // Danh sách giai đoạn cho ô lọc "Giai đoạn": chỉ khi đã chọn 1 Loại cụ thể (mỗi lĩnh vực có bộ cột riêng)
  const stageOptions = type === 'all' ? [] : [{ value: 'all', label: 'Tất cả' }, ...columnsForProject({ type } as any, colsBySector).map(c => ({ value: c.id, label: c.name }))];

  // ─── Danh sách công việc ───
  const [tq, setTq] = useState(''); const [tProject, setTProject] = useState('all'); const [tView, setTView] = useState<TaskView>('all'); const [tAssignee, setTAssignee] = useState('all');
  const taskFilterActive = !!tq || tProject !== 'all' || tView !== 'all' || tAssignee !== 'all';
  const resetTasks = () => { setTq(''); setTProject('all'); setTView('all'); setTAssignee('all'); };
  const buckets = useMemo(() => bucketTasks(tasks, today), [tasks, today]);
  const overdueMap = useMemo(() => new Map(buckets.overdue.map(t => [t.id, t.daysLate] as const)), [buckets]);

  const filteredTasks = useMemo(() => tasks.filter(t => {
    const late = overdueMap.has(t.id);
    if (tView === 'doing' && t.status !== 'doing') return false;
    if (tView === 'overdue' && !late) return false;
    if (tView === 'todo' && !(t.status === 'todo' && !late)) return false;
    if (tView === 'reviewing' && t.status !== 'reviewing') return false;
    if (tView === 'completed' && t.status !== 'completed') return false;
    if (tProject !== 'all' && t.projectId !== tProject) return false;
    if (tAssignee !== 'all' && t.assigneeId !== tAssignee) return false;
    return matchesQuery(tq, t.name, t.code, empName(t.assigneeId), projects.find(p => p.id === t.projectId)?.name);
  }).sort((a, b) => (overdueMap.get(b.id) || 0) - (overdueMap.get(a.id) || 0) || (toDay(a.deadline) || '9999').localeCompare(toDay(b.deadline) || '9999')),
  [tasks, tView, tProject, tAssignee, tq, overdueMap, employees, projects]);
  const taskPager = usePager(filteredTasks, [tq, tProject, tView, tAssignee].join('|'));

  // ─── Bảng Chi phí theo công trình (tổng hợp mọi khoản: vật tư, kho, thầu phụ, công trường, chi khác, chờ duyệt) ───
  const [cq, setCq] = useState(''); const [cShow, setCShow] = useState<'hasCost' | 'all'>('hasCost');
  const costRows = useMemo(() => filteredProjects
    .filter(p => matchesQuery(cq, p.name, p.code) && (cShow === 'all' || (costs.get(p.id)?.total || 0) > 0))
    .map(p => ({ p, c: costs.get(p.id) as ProjectCost })), [filteredProjects, costs, cq, cShow]);
  const costPager = usePager(costRows, [cq, cShow, q, type, status, pm, health, stage].join('|'));
  const costSum = useMemo(() => costRows.reduce((a, { c }) => ({
    material: a.material + c.material, warehouse: a.warehouse + c.warehouse, subcontract: a.subcontract + c.subcontract, site: a.site + c.site,
    other: a.other + c.other, pending: a.pending + c.pending, total: a.total + c.total, paid: a.paid + c.paid, remaining: a.remaining + c.remaining, cash: a.cash + c.cash,
  }), { material: 0, warehouse: 0, subcontract: 0, site: 0, other: 0, pending: 0, total: 0, paid: 0, remaining: 0, cash: 0 }), [costRows]);

  // ─── Nhiệm vụ toàn doanh nghiệp (mặc định: việc phải làm HÔM NAY) ───
  const [mq, setMq] = useState(''); const [mProject, setMProject] = useState('all'); const [mView, setMView] = useState<MissionView>('today'); const [mAssignee, setMAssignee] = useState('all');
  const missionFilterActive = !!mq || mProject !== 'all' || mView !== 'today' || mAssignee !== 'all';
  const resetMissions = () => { setMq(''); setMProject('all'); setMView('today'); setMAssignee('all'); };
  const allMissions = useMemo(() => buildMissionRows(tasks, today), [tasks, today]);
  const missionCounts = useMemo(() => ({
    today: allMissions.filter(r => inMissionView(r, 'today', today)).length,
    overdue: allMissions.filter(r => inMissionView(r, 'overdue', today)).length,
  }), [allMissions, today]);
  const missionAssigneeOptions = useMemo(() => [{ value: 'all', label: 'Tất cả' }, ...Array.from(new Set(allMissions.flatMap(r => [r.assigneeId, ...r.memberIds]).filter(Boolean))).map(id => ({ value: id as string, label: empName(id as string) }))], [allMissions, employees]);
  const filteredMissions = useMemo(() => sortMissions(allMissions.filter(r => {
    if (!inMissionView(r, mView, today)) return false;
    if (mProject !== 'all' && r.projectId !== mProject) return false;
    if (mAssignee !== 'all' && r.assigneeId !== mAssignee && !r.memberIds.includes(mAssignee)) return false;
    return matchesQuery(mq, r.name, r.taskName, empName(r.assigneeId), projects.find(p => p.id === r.projectId)?.name);
  })), [allMissions, mView, mProject, mAssignee, mq, today, employees, projects]);
  const missionPager = usePager(filteredMissions, [mq, mProject, mView, mAssignee].join('|'));

  const exportCsv = () => {
    const head = ['Mã', 'Công trình', 'Loại', 'Trạng thái', 'Trưởng dự án', 'Khách hàng', 'Tiến độ (%)', 'Kết thúc dự kiến', 'Giá trị hợp đồng', 'Đã thu', 'Tổng chi phí', 'Việc đang mở', 'Việc quá hạn'];
    const body = filteredProjects.map(p => { const f = fin.get(p.id); const ts = taskStats.get(p.id); return [p.code, p.name, typeLabel(p.type || 'general'), STATUS_LABEL[p.status] || p.status, empName(p.pmId), custName(p.customerId), progOf(p.id), toDay(p.endDate), f?.contractValue || 0, f?.collected || 0, costs.get(p.id)?.total || 0, ts?.open || 0, ts?.overdue || 0]; });
    const csv = [head, ...body].map(l => l.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `cong-trinh-${today}.csv`; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  };

  const pmOptions = [{ value: 'all', label: 'Tất cả' }, ...Array.from(new Set(projects.map(p => p.pmId).filter(Boolean))).map(id => ({ value: id as string, label: empName(id as string) }))];
  const assigneeOptions = [{ value: 'all', label: 'Tất cả' }, ...Array.from(new Set(tasks.map(t => t.assigneeId).filter(Boolean))).map(id => ({ value: id as string, label: empName(id as string) }))];

  return (
    <div className="space-y-4" id="director_view_projects">
      {/* Chỉ số tổng quan — bấm vào ô để lọc nhanh danh sách bên dưới */}
      <Card title="Tổng quan Phòng Dự Án" icon={<HardHat className="w-4 h-4 text-sky-500" />}>
        <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
          <Stat label="Tổng công trình" value={String(projects.filter(p => p.status !== 'cancelled').length)} sub={`${projects.filter(p => p.status === 'completed').length} đã hoàn thành`} tone="indigo" onClick={resetProjects} />
          <Stat label="Đang chạy" value={String(active.length)} sub={`Tiến độ TB ${avgProgress}%`} tone="emerald" onClick={() => { resetProjects(); setStatus('active'); }} active={status === 'active'} />
          <Stat label="Trễ tiến độ" value={String(lateProjects)} sub="Quá ngày kết thúc" tone={lateProjects ? 'rose' : 'slate'} onClick={() => { resetProjects(); setHealth('late'); }} active={health === 'late'} />
          <Stat label="Chi vượt / chi > thu" value={String(budgetRisk)} sub="Gồm công trình đã chi nhưng chưa nhập hợp đồng" tone={budgetRisk ? 'rose' : 'slate'} onClick={() => { resetProjects(); setHealth('budget'); }} active={health === 'budget'} />
          <Stat label="Việc đang làm" value={String(buckets.doing.length)} tone="sky" onClick={() => { resetTasks(); setTView('doing'); }} active={tView === 'doing'} />
          <Stat label="Việc quá hạn" value={String(buckets.overdue.length)} tone={buckets.overdue.length ? 'rose' : 'slate'} onClick={() => { resetTasks(); setTView('overdue'); }} active={tView === 'overdue'} />
          <Stat label="Việc chưa làm" value={String(buckets.todo.length)} tone="amber" onClick={() => { resetTasks(); setTView('todo'); }} active={tView === 'todo'} />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mt-3">
          {byType.map(x => (
            <button key={x.t} type="button" onClick={() => { resetProjects(); setType(x.t); }} aria-pressed={type === x.t}
              className={`text-left border rounded-xl px-3 py-2 cursor-pointer transition-colors ${type === x.t ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200 hover:bg-amber-50/40'}`}>
              <span className="block text-[11px] font-black text-slate-700">{typeLabel(x.t)}</span>
              <span className="block text-[11px] text-slate-500">{x.count} công trình · {x.running} đang chạy</span>
              <span className="block text-[11px] font-mono font-bold text-indigo-600">{fmtFull(x.value)}</span>
            </button>
          ))}
        </div>
      </Card>

      {/* Phễu giai đoạn dự án (theo cột kanban) */}
      {funnelTypes.length > 0 && (
        <Card title="Dự án theo giai đoạn" icon={<HardHat className="w-4 h-4 text-amber-500" />} id="director_pipeline">
          <div className="flex flex-wrap gap-1.5 mb-3" role="tablist" aria-label="Lĩnh vực">
            {funnelTypes.map(x => (
              <button key={x.t} type="button" role="tab" aria-selected={funnelType === x.t} onClick={() => setFunnelPick(x.t)} data-testid="funnel-tab"
                className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${funnelType === x.t ? 'bg-amber-50 border-amber-300 text-amber-800' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{typeLabel(x.t)} ({x.count})</button>))}
          </div>
          {/* Cảnh báo giai đoạn: bấm để lọc danh sách công trình bên dưới */}
          <div className="flex flex-wrap gap-1.5 mb-3" data-testid="stage-alerts">
            {(['stuck', 'mismatch', 'behind'] as const).map(k => (
              <button key={k} type="button" onClick={() => { resetProjects(); setHealth(k); }} aria-pressed={health === k} data-testid={`alert-chip-${k}`}
                className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${health === k ? 'bg-rose-50 border-rose-300 text-rose-800' : alertCount(k) ? 'bg-white border-rose-200 text-rose-700 hover:bg-rose-50' : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'}`}>{ALERT_LABEL[k]}: {alertCount(k)}</button>))}
          </div>
          <div className="space-y-1.5" data-testid="funnel">
            {funnel.map(st => {
              const on = type === funnelType && stage === st.id;
              return (
                <button key={st.id} type="button" disabled={st.count === 0} data-testid="funnel-stage" aria-pressed={on}
                  onClick={() => { resetProjects(); setType(funnelType); setStage(st.id); }}
                  className={`w-full text-left grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto] items-center gap-2.5 border rounded-xl px-3 py-2 transition-colors ${on ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'} ${st.count ? 'cursor-pointer hover:bg-amber-50/40' : 'opacity-60 cursor-default'}`}>
                  <span className="text-[11px] font-black text-slate-700 truncate"><span className="text-slate-400 font-mono mr-1">{st.index + 1}</span>{st.name}</span>
                  <span className="min-w-0"><Bar pct={(st.count / funnelMax) * 100} tone="amber" h="h-2" /></span>
                  <span className="text-right whitespace-nowrap"><b className="text-[12px] text-slate-800" data-testid="funnel-count">{st.count}</b><span className="text-[10.5px] text-slate-500"> dự án{st.count ? ` · ${fmtFull(st.value)} · TB ${st.avgProgress}%` : ''}</span>
                    {st.count > 0 && (() => {
                      const avg = avgDaysInStage(st.projectIds, healthMap);
                      const stuck = st.projectIds.filter(id => healthMap.get(id)?.alerts.some(a => a.kind === 'stuck')).length;
                      return <span className="block text-[10.5px] text-slate-500" data-testid="funnel-dwell">{avg === null ? 'Chưa rõ thời gian ở giai đoạn' : `Ở giai đoạn TB ${avg} ngày`}{stuck > 0 && <b className="text-rose-600"> · {stuck} kẹt</b>}</span>;
                    })()}
                  </span>
                </button>);
            })}
          </div>
          <p className="text-[10.5px] text-slate-400 mt-2">Mỗi dòng là 1 cột kanban. Bấm vào giai đoạn để xem các công trình trong đó ở danh sách bên dưới. Dự án đã hoàn thành tính vào cột cuối. Số ngày ở giai đoạn tính từ lần chuyển cột gần nhất trong nhật ký dự án; dự án chưa chuyển cột kể từ khi có nhật ký thì chưa rõ. Số ngày cho phép (cảnh báo kẹt) đặt ở cài đặt từng cột Kanban.</p>
        </Card>)}

      {/* Danh sách công trình */}
      <Card title="Danh sách công trình" icon={<HardHat className="w-4 h-4 text-indigo-500" />}
        right={<button type="button" onClick={exportCsv} className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-[10.5px] font-bold text-slate-700 cursor-pointer"><FileDown className="w-3.5 h-3.5" />Xuất Excel (CSV)</button>}>
        <FilterBar onReset={resetProjects} active={projectFilterActive}>
          <SearchBox value={q} onChange={setQ} placeholder="Tên, mã, trưởng dự án, khách hàng, địa chỉ…" />
          <SelectBox label="Loại" value={type} onChange={v => { setType(v); setStage('all'); }} options={[{ value: 'all', label: 'Tất cả' }, ...Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label })), ...getCustomSectors().map(s => ({ value: s.key, label: s.name }))]} />
          <SelectBox label="Trạng thái" value={status} onChange={setStatus} options={[{ value: 'all', label: 'Tất cả' }, { value: 'active', label: 'Đang chạy (đang thi công + mới)' }, ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))]} />
          {stageOptions.length > 0 && <SelectBox label="Giai đoạn" value={stage} onChange={setStage} options={stageOptions} />}
          <SelectBox label="Trưởng dự án" value={pm} onChange={setPm} options={pmOptions} />
          <SelectBox label="Tình trạng" value={health} onChange={setHealth} options={[{ value: 'all', label: 'Tất cả' }, { value: 'late', label: 'Trễ tiến độ' }, { value: 'stuck', label: 'Kẹt giai đoạn' }, { value: 'mismatch', label: 'Lệch giai đoạn' }, { value: 'behind', label: 'Chậm kế hoạch' }, { value: 'overdueTasks', label: 'Có việc quá hạn' }, { value: 'budget', label: 'Chi vượt / sắp hết ngân sách / chi chưa có hợp đồng' }]} />
        </FilterBar>
        {filteredProjects.length === 0 ? <Empty>Không có công trình nào khớp bộ lọc.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead><tr className={tableHead}>
                <Th>Công trình</Th><Th>Trưởng dự án</Th><Th className="min-w-[120px]">Tiến độ</Th><Th>Kết thúc dự kiến</Th><Th right>Giá trị HĐ</Th><Th right>Đã thu</Th><Th right>Tổng chi phí</Th><Th right>Việc mở / quá hạn</Th><Th>Trạng thái</Th>
              </tr></thead>
              <tbody>
                {projectPager.rows.map(p => {
                  const f = fin.get(p.id) as ProjectFinanceRow | undefined; const ts = taskStats.get(p.id);
                  return (
                    <tr key={p.id} onClick={() => onNavigateTab(projectTab(p))} className="border-b border-slate-100 hover:bg-amber-50/40 cursor-pointer transition-colors">
                      <td className="px-3 py-2.5"><div className="font-bold text-slate-800">{p.name}</div><div className="text-[10px] text-slate-400 font-mono">{p.code} · {typeLabel(p.type || 'general')} · {custName(p.customerId)}</div></td>
                      <td className="px-3 py-2.5 text-slate-700">{empName(p.pmId)}</td>
                      <td className="px-3 py-2.5"><div className="flex items-center gap-2"><Bar pct={progOf(p.id)} tone={TONE_OF_LEVEL[progressTone(progOf(p.id))]} /><b className="text-[10.5px] w-9 text-right">{progOf(p.id)}%</b></div>{prog.get(p.id)?.stage && <div className="text-[10px] text-slate-500 truncate" data-testid="row-stage">{prog.get(p.id)!.source === 'completed' ? 'Hoàn thành' : prog.get(p.id)!.stage.name}{prog.get(p.id)!.source === 'manual' ? ' · PM nhập tay' : ''}</div>}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{dmy(toDay(p.endDate))}{f?.flags.includes('late') && <span className="block"><Badge tone="rose">Trễ tiến độ</Badge></span>}</td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">{fmtFull(f?.contractValue || 0)}</td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-emerald-600">{fmtFull(f?.collected || 0)}</td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-slate-800 font-bold" title={costs.get(p.id) ? describeProjectCost(costs.get(p.id) as ProjectCost, fmtFull) : ''} data-testid="total-cost"><button type="button" onClick={e => { e.stopPropagation(); setCostDetailId(p.id); }} className="font-mono font-bold text-slate-800 underline decoration-dotted underline-offset-4 hover:text-blue-700 cursor-pointer" data-testid="open-cost-detail" title="Xem chi tiết các khoản chi">{fmtFull(costs.get(p.id)?.total || 0)}</button>{costRisk(p.id, false) && <span className="block"><Badge tone="rose">Cần xem ngân sách</Badge></span>}</td>
                      <td className="px-3 py-2.5 text-right">{ts?.open || 0}{(ts?.overdue || 0) > 0 && <span className="text-rose-600 font-bold"> / {ts?.overdue}</span>}</td>
                      <td className="px-3 py-2.5"><Badge tone={STATUS_TONE[p.status] || 'slate'}>{STATUS_LABEL[p.status] || p.status}</Badge>{healthMap.get(p.id)?.alerts.map(a => <span key={a.kind} className="block mt-0.5" title={a.text} data-testid="row-alert"><Badge tone={a.kind === 'stuck' ? 'rose' : 'amber'}>{ALERT_LABEL[a.kind]}</Badge></span>)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {projectPager.bar}
      </Card>

      {/* Chi phí theo công trình — tổng hợp TẤT CẢ các khoản (cách tính ở lib/projectCost.ts). Danh sách theo bộ lọc công trình phía trên. */}
      <Card title="Chi phí theo công trình" icon={<Wallet className="w-4 h-4 text-rose-500" />}
        right={<span className="text-[10.5px] text-slate-500">Tổng chi phí: <b className="text-slate-800 font-mono" data-testid="cost-grand-total">{fmtFull(costSum.total)}</b></span>}>
        <FilterBar onReset={() => { setCq(''); setCShow('hasCost'); }} active={!!cq || cShow !== 'hasCost'}>
          <SearchBox value={cq} onChange={setCq} placeholder="Tên hoặc mã công trình…" />
          <SelectBox label="Hiển thị" value={cShow} onChange={v => setCShow(v as 'hasCost' | 'all')} options={[{ value: 'hasCost', label: 'Công trình đã có chi phí' }, { value: 'all', label: 'Tất cả công trình' }]} />
        </FilterBar>
        {costRows.length === 0 ? <Empty>Không có công trình nào có chi phí khớp bộ lọc.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead><tr className={tableHead}>
                <Th>Công trình</Th><Th right>Vật tư (đơn mua hàng)</Th><Th right>Kho</Th><Th right>Thầu phụ</Th><Th right>Chi phí công trường</Th><Th right>Chi khác</Th><Th right>Chờ duyệt</Th><Th right>Tổng chi phí</Th><Th right>Đã chi</Th><Th right>Trong đó tiền mặt</Th>
              </tr></thead>
              <tbody>
                {costPager.rows.map(({ p, c }) => (
                  <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50/60" data-testid="cost-row">
                    <td className="px-3 py-2.5"><div className="font-bold text-slate-800">{p.name}</div><div className="text-[10px] text-slate-400 font-mono">{p.code}</div></td>
                    {[c.material, c.warehouse, c.subcontract, c.site, c.other, c.pending].map((v, i) => <td key={i} className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-slate-600">{fmtFull(v)}</td>)}
                    <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap font-bold text-slate-800"><button type="button" onClick={() => setCostDetailId(p.id)} className="font-mono font-bold underline decoration-dotted underline-offset-4 hover:text-blue-700 cursor-pointer" data-testid="open-cost-detail-2" title="Xem chi tiết các khoản chi">{fmtFull(c.total)}</button></td>
                    <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-rose-600">{fmtFull(c.paid)}</td>
                    <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-slate-500">{fmtFull(c.cash)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr className="bg-slate-50 font-bold" data-testid="cost-footer">
                <td className="px-3 py-2.5 text-slate-700">Cộng ({costRows.length} công trình)</td>
                {[costSum.material, costSum.warehouse, costSum.subcontract, costSum.site, costSum.other, costSum.pending].map((v, i) => <td key={i} className="px-3 py-2.5 text-right font-mono whitespace-nowrap">{fmtFull(v)}</td>)}
                <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-slate-900">{fmtFull(costSum.total)}</td>
                <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-rose-700">{fmtFull(costSum.paid)}</td>
                <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-slate-600">{fmtFull(costSum.cash)}</td>
              </tr></tfoot>
            </table>
          </div>
        )}
        {costPager.bar}
      </Card>

      {/* Danh sách công việc */}
      <Card title="Công việc toàn doanh nghiệp" icon={<ListChecks className="w-4 h-4 text-amber-500" />}
        right={<button type="button" onClick={() => onNavigateTab('tasks')} className="text-[10.5px] font-bold text-sky-600 hover:text-sky-500 cursor-pointer">Mở "Việc của tôi"</button>}>
        <FilterBar onReset={resetTasks} active={taskFilterActive}>
          <SearchBox value={tq} onChange={setTq} placeholder="Tên việc, mã, người phụ trách, công trình…" />
          <SelectBox label="Tình trạng" value={tView} onChange={v => setTView(v as TaskView)} options={(Object.keys(TASK_VIEW_LABEL) as TaskView[]).map(v => ({ value: v, label: TASK_VIEW_LABEL[v] }))} />
          <SelectBox label="Công trình" value={tProject} onChange={setTProject} options={[{ value: 'all', label: 'Tất cả' }, ...projects.map(p => ({ value: p.id, label: p.name }))]} />
          <SelectBox label="Người phụ trách" value={tAssignee} onChange={setTAssignee} options={assigneeOptions} />
        </FilterBar>
        {filteredTasks.length === 0 ? <Empty>Không có công việc nào khớp bộ lọc.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead><tr className={tableHead}><Th>Công việc</Th><Th>Công trình</Th><Th>Người phụ trách</Th><Th>Hạn</Th><Th className="min-w-[110px]">Hoàn thành</Th><Th>Tình trạng</Th></tr></thead>
              <tbody>
                {taskPager.rows.map(t => {
                  const late = overdueMap.get(t.id);
                  return (
                    <tr key={t.id} className="border-b border-slate-100 hover:bg-slate-50/60">
                      <td className="px-3 py-2.5 font-bold text-slate-800">{t.name}<div className="text-[10px] text-slate-400 font-mono font-normal">{t.code}</div></td>
                      <td className="px-3 py-2.5 text-slate-600">{projects.find(p => p.id === t.projectId)?.name || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-700">{empName(t.assigneeId)}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{dmy(toDay(t.deadline))}</td>
                      <td className="px-3 py-2.5"><div className="flex items-center gap-2"><Bar pct={t.completionRate || 0} tone="sky" /><b className="text-[10.5px] w-9 text-right">{t.completionRate || 0}%</b></div></td>
                      <td className="px-3 py-2.5">
                        {late ? <Badge tone="rose">Trễ {late} ngày</Badge> : t.status === 'doing' ? <Badge tone="sky">Đang làm</Badge> : t.status === 'reviewing' ? <Badge tone="amber">Chờ duyệt</Badge> : t.status === 'completed' ? <Badge tone="emerald">Hoàn thành</Badge> : <Badge tone="slate">Chưa làm</Badge>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {taskPager.bar}
      </Card>

      {/* Nhiệm vụ toàn doanh nghiệp — mặc định chỉ hiện việc phải làm HÔM NAY */}
      <Card title="Nhiệm vụ toàn doanh nghiệp" icon={<Flag className="w-4 h-4 text-amber-500" />}
        right={<span className="text-[10.5px] text-slate-500">Hôm nay: <b className="text-slate-800" data-testid="mission-today-count">{missionCounts.today}</b> · Quá hạn: <b className="text-rose-600">{missionCounts.overdue}</b></span>}>
        <FilterBar onReset={resetMissions} active={missionFilterActive}>
          <SearchBox value={mq} onChange={setMq} placeholder="Tên nhiệm vụ, công việc, người phụ trách, công trình…" />
          <SelectBox label="Tình trạng" value={mView} onChange={v => setMView(v as MissionView)} options={(Object.keys(MISSION_VIEW_LABEL) as MissionView[]).map(v => ({ value: v, label: MISSION_VIEW_LABEL[v] }))} />
          <SelectBox label="Công trình" value={mProject} onChange={setMProject} options={[{ value: 'all', label: 'Tất cả' }, ...projects.map(p => ({ value: p.id, label: p.name }))]} />
          <SelectBox label="Người tham gia" value={mAssignee} onChange={setMAssignee} options={missionAssigneeOptions} />
        </FilterBar>
        {filteredMissions.length === 0 ? <Empty>{mView === 'today' && !missionFilterActive ? 'Hôm nay chưa có nhiệm vụ nào cần làm.' : 'Không có nhiệm vụ nào khớp bộ lọc.'}</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead><tr className={tableHead}><Th>Nhiệm vụ</Th><Th>Công việc</Th><Th>Công trình</Th><Th>Phụ trách</Th><Th>Hạn</Th><Th>Tình trạng</Th></tr></thead>
              <tbody>
                {missionPager.rows.map(r => (
                  <tr key={r.id} className="border-b border-slate-100 hover:bg-slate-50/60" data-testid="mission-row">
                    <td className="px-3 py-2.5 font-bold text-slate-800">{r.name}</td>
                    <td className="px-3 py-2.5 text-slate-600">{r.taskName}</td>
                    <td className="px-3 py-2.5 text-slate-600">{projects.find(p => p.id === r.projectId)?.name || '—'}</td>
                    <td className="px-3 py-2.5 text-slate-700">{empName(r.assigneeId)}{r.memberIds.filter(id => id !== r.assigneeId).length > 0 && <span className="text-slate-400"> +{r.memberIds.filter(id => id !== r.assigneeId).length}</span>}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{dmy(r.deadline)}</td>
                    <td className="px-3 py-2.5">
                      {r.daysLate > 0 ? <Badge tone="rose">Trễ {r.daysLate} ngày</Badge> : r.status === 'completed' ? <Badge tone="emerald">Hoàn thành</Badge> : r.status === 'doing' ? <Badge tone="sky">Đang làm</Badge> : <Badge tone="slate">Chưa làm</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {missionPager.bar}
      </Card>

      {/* Chi tiết từng khoản của "Tổng chi phí" */}
      {costDetailId && (() => {
        const proj = projects.find(x => x.id === costDetailId); const cost = costs.get(costDetailId);
        return proj && cost ? <ProjectCostDetail project={proj} cost={cost} items={buildProjectCostItems(costDetailId, { payments, orders, advances, contracts, proposals })} onClose={() => setCostDetailId(null)} /> : null;
      })()}
    </div>
  );
}
