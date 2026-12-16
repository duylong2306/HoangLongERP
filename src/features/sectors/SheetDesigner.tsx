/** KHAI BÁO BẢNG TÍNH của lĩnh vực: danh sách cột + công thức bên trái, ô "Thử tính" bên phải. */
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { choiceOptions, COLUMN_TYPES, evaluateSheet, newSheetColumn, renameColumn, TOTAL_ID, type SheetColumn, type SheetColumnType } from './engines/sheet';
import { formatNumber } from './engines/money';
import { BTN, CARD } from './SectorWizard';

const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9] disabled:bg-slate-50';

/** Ô tên cột: chỉ đổi khi rời ô, để công thức được sửa theo một lần với tên đầy đủ */
function NameInput({ value, label, disabled, onCommit }: { value: string; label: string; disabled?: boolean; onCommit: (name: string) => void }) {
  const [text, setText] = useState(value);
  React.useEffect(() => setText(value), [value]);
  return <input className={`${INPUT} min-w-32 font-bold`} aria-label={label} value={text} disabled={disabled} onChange={e => setText(e.target.value)} onBlur={() => { if (text !== value) onCommit(text.trim()); }} />;
}

export default function SheetDesigner({ columns, onChange }: { columns: SheetColumn[]; onChange: (columns: SheetColumn[]) => void }) {
  const [trial, setTrial] = useState<Record<string, string>>({});
  const { results, errors } = evaluateSheet(columns, trial);
  const patch = (id: string, changes: Partial<SheetColumn>) => onChange(columns.map(c => (c.id === id ? { ...c, ...changes } : c)));
  const move = (i: number, by: number) => {
    const next = [...columns];
    const [c] = next.splice(i, 1);
    next.splice(i + by, 0, c);
    onChange(next);
  };
  const add = () => {
    const at = columns.findIndex(c => c.id === TOTAL_ID);
    const next = [...columns];
    next.splice(at < 0 ? next.length : at, 0, newSheetColumn(columns.length));   // cột mới nằm trước "Thành tiền"
    onChange(next);
  };

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className={`${CARD} space-y-2`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="text-left text-xs text-slate-500"><th className="p-1">Tên cột</th><th className="p-1 w-32">Loại</th><th className="p-1">Công thức / danh sách chọn</th><th className="p-1 w-16">In cho khách</th><th className="p-1 w-28" /></tr></thead>
            <tbody>
              {columns.map((c, i) => {
                const total = c.id === TOTAL_ID;
                const label = c.name || `cột ${i + 1}`;
                return (
                  <tr key={c.id} className="align-top">
                    <td className="p-1"><NameInput value={c.name} label={`Tên cột ${i + 1}`} disabled={total} onCommit={name => onChange(renameColumn(columns, c.id, name))} /></td>
                    <td className="p-1"><select className={INPUT} aria-label={`Loại ${label}`} value={c.type} disabled={total} onChange={e => patch(c.id, { type: e.target.value as SheetColumnType })}>
                      {COLUMN_TYPES.map(t => <option key={t.key} value={t.key}>{t.name}</option>)}
                    </select></td>
                    <td className="p-1">
                      {c.type === 'formula' && <><textarea rows={Math.max(1, Math.ceil((c.formula || '').length / 36))} className={`${INPUT} min-w-72 resize-y font-mono`} aria-label={`Công thức ${label}`} value={c.formula || ''} onChange={e => patch(c.id, { formula: e.target.value.replace(/\n/g, ' ') })} />
                        {errors[c.id] && <p className="mt-1 text-xs font-bold text-red-700">{errors[c.id]}</p>}</>}
                      {c.type === 'choice' && <input className={INPUT} aria-label={`Danh sách ${label}`} placeholder="Vd: 2; 2,5; 3" value={c.options || ''} onChange={e => patch(c.id, { options: e.target.value })} />}
                    </td>
                    <td className="p-1 text-center"><input type="checkbox" className="mt-2 h-4 w-4 accent-[#0d47c9]" aria-label={`In ${label}`} checked={!!c.print} onChange={e => patch(c.id, { print: e.target.checked })} /></td>
                    <td className="p-1"><div className="flex gap-1">
                      <button type="button" className={BTN} aria-label={`Đưa ${label} lên`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></button>
                      <button type="button" className={BTN} aria-label={`Đưa ${label} xuống`} disabled={i === columns.length - 1} onClick={() => move(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></button>
                      <button type="button" className={BTN} aria-label={`Xóa ${label}`} disabled={total} onClick={() => onChange(columns.filter(x => x.id !== c.id))}><Trash2 className="w-3.5 h-3.5" /></button>
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button type="button" className={BTN} onClick={add}><Plus className="w-3.5 h-3.5" /> Thêm cột tính</button>
        <p className="text-xs text-slate-500">Công thức viết bằng tên cột với + - * / ( ), LÀM_TRÒN(x), LÊN(x), MIN(a; b), MAX(a; b). Cột tên “Số lượng” được dùng làm số lượng trên bản in.</p>
      </div>
      <section aria-label="Thử tính" className={`${CARD} space-y-2`}>
        <p className="text-sm font-black">Thử tính</p>
        {columns.filter(c => c.type === 'number' || c.type === 'money' || c.type === 'choice').map(c => (
          <label key={c.id} className="block text-xs font-bold text-slate-600">{c.name || 'Cột chưa đặt tên'}
            {c.type === 'choice'
              ? <select className={INPUT} aria-label={`Thử ${c.name}`} value={trial[c.id] ?? c.value ?? ''} onChange={e => setTrial({ ...trial, [c.id]: e.target.value })}><option value="">-- Chọn --</option>{choiceOptions(c).map(o => <option key={o}>{o}</option>)}</select>
              : <input className={`${INPUT} text-right`} inputMode="decimal" aria-label={`Thử ${c.name}`} value={trial[c.id] ?? c.value ?? ''} onChange={e => setTrial({ ...trial, [c.id]: e.target.value })} />}
          </label>
        ))}
        <div className="border-t border-slate-200 pt-2">
          {columns.filter(c => c.type === 'formula').map(c => (
            <p key={c.id} className="flex justify-between gap-2 text-sm"><span>{c.name}</span><b data-testid={`trial-${c.id}`}>{errors[c.id] ? 'Lỗi' : formatNumber(results[c.id] || 0)}</b></p>
          ))}
        </div>
      </section>
    </div>
  );
}
