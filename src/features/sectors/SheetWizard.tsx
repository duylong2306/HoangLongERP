/** TRỢ LÝ 3 BƯỚC lấy công thức gợi ý: chọn ngành → chọn cách tính → điền giá của công ty và xem thử. */
import React, { useState } from 'react';
import { evaluateSheet, sheetDetails, TOTAL_ID, type SectorSheet, type SheetColumn } from './engines/sheet';
import { formatNumber } from './engines/money';
import { isSetting, LIBRARY, libraryColumns, toSectorSheet } from './sheetLibrary';
import MoneyInput from './MoneyInput';
import { BTN, BTN_PRIMARY, CARD } from './SectorWizard';

const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 text-right focus:outline-none focus:border-[#0d47c9]';
const TILE = 'rounded-xl border border-slate-200 bg-white p-3 text-left cursor-pointer hover:border-[#0d47c9] hover:bg-[#e8efff]';

interface Props { taken: string[]; onPick: (sheet: SectorSheet) => void; onBlank: () => void; onClose: () => void }

export default function SheetWizard({ taken, onPick, onBlank, onClose }: Props) {
  const [industry, setIndustry] = useState<number | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [columns, setColumns] = useState<SheetColumn[]>([]);
  const ind = industry === null ? null : LIBRARY[industry];
  const formula = ind && chosen !== null ? ind.list[chosen] : null;
  const step = formula ? 3 : ind ? 2 : 1;
  const groups = [...new Set(LIBRARY.map(d => d.group))];
  const { results } = evaluateSheet(columns, {});
  const set = (id: string, value: string) => setColumns(columns.map(c => (c.id === id ? { ...c, value } : c)));
  const fields = (title: string, list: SheetColumn[]) => list.length > 0 && (<>
    <p className="text-sm font-black">{title}</p>
    <div className="grid grid-cols-2 gap-2">
      {list.map(c => (
        <label key={c.id} className="block text-xs font-bold text-slate-600">{c.name}
          {c.type === 'money'
            ? <MoneyInput className={INPUT} aria-label={c.name} value={c.value || ''} onChange={v => set(c.id, v)} />
            : <input className={INPUT} inputMode="decimal" aria-label={c.name} value={c.value || ''} onChange={e => set(c.id, e.target.value)} />}
        </label>
      ))}
    </div>
  </>);
  const inputs = columns.filter(c => c.type !== 'formula');

  return (
    <section aria-label="Công thức gợi ý" className={`${CARD} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          {['Chọn ngành', 'Chọn cách tính', 'Điền giá và xem thử'].map((label, i) => (
            <span key={label} className={`rounded-full border px-3 py-1 ${step === i + 1 ? 'border-[#0d47c9] bg-[#e8efff] text-[#0d47c9]' : 'border-slate-200 text-slate-500'}`}>{i + 1}. {label}</span>
          ))}
        </div>
        <div className="flex gap-2">
          {step > 1 && <button type="button" className={BTN} onClick={() => (formula ? setChosen(null) : setIndustry(null))}>Quay lại</button>}
          <button type="button" className={BTN} onClick={onClose}>Đóng</button>
        </div>
      </div>

      {step === 1 && (<>
        {groups.map(group => (
          <div key={group}>
            <p className="mb-1 text-xs font-bold text-slate-500">{group}</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {LIBRARY.map((d, i) => d.group === group && (
                <button key={d.name} type="button" className={TILE} onClick={() => setIndustry(i)}>
                  <b className="block text-sm">{d.name}</b><span className="text-xs text-slate-500">{d.list.length} công thức</span>
                </button>
              ))}
            </div>
          </div>
        ))}
        <button type="button" className={BTN} onClick={onBlank}>Không thấy ngành của mình: tự tạo từ đầu</button>
      </>)}

      {step === 2 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ind!.list.map((f, i) => (
            <button key={f.name} type="button" className={TILE} onClick={() => { setChosen(i); setColumns(libraryColumns(f)); }}>
              <b className="block text-sm">{f.name}</b><span className="text-xs text-slate-500">{f.tip}</span>
            </button>
          ))}
        </div>
      )}

      {formula && (<>
        <p className="text-xs text-slate-500">{formula.tip}{ind!.ref && <><br />Tham khảo (chưa kiểm chứng): {ind!.ref}</>}</p>
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-700">Giá điền sẵn chỉ là giá minh họa. Hãy thay bằng giá của công ty bạn.</p>
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <div className="space-y-2">
            {fields('Giá và định mức của công ty', inputs.filter(isSetting))}
            {fields('Số đo một đơn để thử', inputs.filter(c => !isSetting(c)))}
          </div>
          <div className="space-y-2 rounded-xl border border-[#bcd0ff] bg-[#e8efff]/50 p-3">
            <p className="text-sm font-black">Xem thử</p>
            {columns.filter(c => c.type === 'formula' && c.id !== TOTAL_ID).map(c => (
              <p key={c.id} className="flex justify-between gap-2 text-sm"><span>{c.name}</span><b>{formatNumber(results[c.id] || 0)}</b></p>
            ))}
            <p className="flex justify-between gap-2 text-base font-black text-[#0d47c9]"><span>Thành tiền</span><span data-testid="wizard-total">{formatNumber(results[TOTAL_ID] || 0)}</span></p>
            <p className="text-xs text-slate-500">Khách sẽ thấy: {sheetDetails({ columns, values: {} }) || 'chỉ số lượng và thành tiền'}</p>
            <button type="button" className={BTN_PRIMARY} onClick={() => onPick(toSectorSheet(formula, columns, taken))}>Dùng công thức này</button>
          </div>
        </div>
      </>)}
    </section>
  );
}
