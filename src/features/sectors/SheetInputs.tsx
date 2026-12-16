/** Ô nhập của MỘT hạng mục theo bảng tính tự tạo: người lập báo giá chỉ nhập số, công thức do máy tính. */
import React from 'react';
import { choiceOptions, evaluateSheet, TOTAL_ID, type SheetData } from './engines/sheet';
import { formatNumber } from './engines/money';
import MoneyInput from './MoneyInput';

const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9] disabled:bg-slate-50';

export default function SheetInputs({ row, value, disabled, onChange }: { row: number; value: SheetData; disabled: boolean; onChange: (value: SheetData) => void }) {
  const { results } = evaluateSheet(value.columns, value.values);
  const set = (id: string, text: string) => onChange({ ...value, values: { ...value.values, [id]: text } });
  return (
    <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#bcd0ff] bg-[#e8efff]/50 p-2 sm:grid-cols-4 lg:grid-cols-6">
      {value.columns.filter(c => c.id !== TOTAL_ID).map(c => {
        const label = `${c.name} dòng ${row}`;
        const text = value.values[c.id] ?? '';
        return (
          <label key={c.id} className="block text-xs font-bold text-slate-600">{c.name}
            {c.type === 'formula' ? <p className="px-2 py-1.5 text-right text-sm text-slate-900">{formatNumber(results[c.id] || 0)}</p>
              : c.type === 'choice' ? <select className={INPUT} aria-label={label} value={text} disabled={disabled} onChange={e => set(c.id, e.target.value)}><option value="">-- Chọn --</option>{choiceOptions(c).map(o => <option key={o}>{o}</option>)}</select>
              : c.type === 'money' ? <MoneyInput className={`${INPUT} text-right`} aria-label={label} value={text} disabled={disabled} onChange={v => set(c.id, v)} />
              : <input className={`${INPUT} ${c.type === 'number' ? 'text-right' : ''}`} inputMode={c.type === 'number' ? 'decimal' : 'text'} aria-label={label} value={text} disabled={disabled} onChange={e => set(c.id, e.target.value)} />}
          </label>
        );
      })}
    </div>
  );
}
