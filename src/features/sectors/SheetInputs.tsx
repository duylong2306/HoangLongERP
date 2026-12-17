/** Ô nhập của MỘT hạng mục theo bảng tính tự tạo: số đo của đơn hàng ở trên, giá / định mức công ty ở dưới. */
import React from 'react';
import { choiceOptions, evaluateSheet, TOTAL_ID, type SheetColumn, type SheetData } from './engines/sheet';
import { formatNumber } from './engines/money';
import { isSetting } from './sheetLibrary';
import MoneyInput from './MoneyInput';

const INPUT = 'w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#e8efff] disabled:bg-slate-50';
const GRID = 'grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-6';

export default function SheetInputs({ row, value, disabled, onChange }: { row: number; value: SheetData; disabled: boolean; onChange: (value: SheetData) => void }) {
  const { results } = evaluateSheet(value.columns, value.values);
  const set = (id: string, text: string) => onChange({ ...value, values: { ...value.values, [id]: text } });
  const inputs = value.columns.filter(c => c.type !== 'formula');
  const results_ = value.columns.filter(c => c.type === 'formula' && c.id !== TOTAL_ID);
  const field = (c: SheetColumn) => {
    const label = `${c.name} dòng ${row}`;
    const text = value.values[c.id] ?? '';
    return (
      <label key={c.id} className="block text-[11px] font-bold text-slate-500">{c.name}
        {c.type === 'choice' ? <select className={`${INPUT} mt-1`} aria-label={label} value={text} disabled={disabled} onChange={e => set(c.id, e.target.value)}><option value="">-- Chọn --</option>{choiceOptions(c).map(o => <option key={o}>{o}</option>)}</select>
          : c.type === 'money' ? <MoneyInput className={`${INPUT} mt-1 text-right`} aria-label={label} value={text} disabled={disabled} onChange={v => set(c.id, v)} />
          : <input className={`${INPUT} mt-1 ${c.type === 'number' ? 'text-right' : ''}`} inputMode={c.type === 'number' ? 'decimal' : 'text'} aria-label={label} value={text} disabled={disabled} onChange={e => set(c.id, e.target.value)} />}
      </label>
    );
  };
  const measures = inputs.filter(c => !isSetting(c));
  const settings = inputs.filter(isSetting);

  return (
    <div className="space-y-2">
      {measures.length > 0 && <div className={GRID}>{measures.map(field)}</div>}
      {settings.length > 0 && (
        <div className="rounded-xl bg-slate-50 p-2">
          <p className="mb-1 text-[11px] font-black text-slate-400">Giá và định mức</p>
          <div className={GRID}>{settings.map(field)}</div>
        </div>
      )}
      {results_.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {results_.map(c => <span key={c.id} className="rounded-full border border-[#bcd0ff] bg-[#e8efff] px-2.5 py-0.5 text-[11px] font-bold text-[#0d47c9]">{c.name}: {formatNumber(results[c.id] || 0)}</span>)}
        </div>
      )}
    </div>
  );
}
