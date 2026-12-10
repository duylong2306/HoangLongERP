/** Bóc khối lượng của MỘT hạng mục: phần, đơn giá vật tư / nhân công / hệ số và các dòng đo (không in dòng đo cho khách). */
import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { MEASURE_FACTORS, measureKl, newMeasure, type TakeoffData } from './engines/takeoff';
import { formatNumber } from './engines/money';
import MoneyInput from './MoneyInput';
import { BTN } from './SectorWizard';

const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9] disabled:bg-slate-50';
const NUM = `${INPUT} text-right`;
const LABEL = 'block text-xs font-bold text-slate-600 mb-1';

interface Props {
  row: number;         // số thứ tự hạng mục (để đặt nhãn cho ô nhập)
  value: TakeoffData;
  disabled: boolean;
  onChange: (value: TakeoffData) => void;
}

export default function TakeoffMeasures({ row, value, disabled, onChange }: Props) {
  const set = (changes: Partial<TakeoffData>) => onChange({ ...value, ...changes });
  const { measures } = value;
  return (
    <div className="rounded-xl border border-[#bcd0ff] bg-[#e8efff]/50 p-2 space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <label className="col-span-2"><span className={LABEL}>Thuộc phần</span>
          <input className={INPUT} aria-label={`Phần dòng ${row}`} value={value.section} disabled={disabled} onChange={e => set({ section: e.target.value })} /></label>
        <label><span className={LABEL}>Đơn giá vật tư</span>
          <MoneyInput className={NUM} aria-label={`Vật tư dòng ${row}`} value={value.vatTu} disabled={disabled} onChange={vatTu => set({ vatTu })} /></label>
        <label><span className={LABEL}>Đơn giá nhân công</span>
          <MoneyInput className={NUM} aria-label={`Nhân công dòng ${row}`} value={value.nhanCong} disabled={disabled} onChange={nhanCong => set({ nhanCong })} /></label>
        <label><span className={LABEL}>Hệ số</span>
          <input className={NUM} inputMode="decimal" aria-label={`Hệ số dòng ${row}`} value={value.heSo} disabled={disabled} onChange={e => set({ heSo: e.target.value })} /></label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500">
              <th className="p-1">Diễn giải (trục, phòng, cửa...)</th>
              {MEASURE_FACTORS.map(([key, label]) => <th key={key} className="p-1 w-20">{label}</th>)}
              <th className="p-1 w-24 text-right">Khối lượng</th><th className="p-1 w-10" />
            </tr>
          </thead>
          <tbody>
            {measures.map((m, i) => (
              <tr key={m.id}>
                {([['name', 'Diễn giải'], ...MEASURE_FACTORS] as const).map(([key, label]) => (
                  <td key={key} className="p-1">
                    <input className={key === 'name' ? INPUT : NUM} inputMode={key === 'name' ? 'text' : 'decimal'} aria-label={`${label} ${row}.${i + 1}`}
                      value={m[key]} disabled={disabled} onChange={e => set({ measures: measures.map(x => (x.id === m.id ? { ...x, [key]: e.target.value } : x)) })} />
                  </td>
                ))}
                <td className="p-1 text-right whitespace-nowrap">{formatNumber(measureKl(m))}</td>
                <td className="p-1">
                  {!disabled && <button type="button" className={BTN} aria-label={`Xóa dòng đo ${row}.${i + 1}`} disabled={measures.length === 1}
                    onClick={() => set({ measures: measures.filter(x => x.id !== m.id) })}><Trash2 className="w-3.5 h-3.5" /></button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!disabled && <button type="button" className={BTN} onClick={() => set({ measures: [...measures, newMeasure(measures.length)] })}><Plus className="w-3.5 h-3.5" /> Thêm dòng đo {row}</button>}
      <p className="text-xs text-slate-500">Khối lượng = Số BP × Dài × Rộng × Cao × S.Phụ (ô trống thì bỏ qua, số âm để trừ). Đơn giá = (vật tư + nhân công) × hệ số.</p>
    </div>
  );
}
