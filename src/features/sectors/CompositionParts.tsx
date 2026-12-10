/** Bảng cấu thành của MỘT hạng mục (chỉ để người lập tính giá, không in cho khách). */
import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { newPart, partTotal, primeCost, type CompPart } from './engines/composition';
import { BTN } from './SectorWizard';
import { formatNumber } from './engines/money';
import MoneyInput from './MoneyInput';

const INPUT = 'w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9] disabled:bg-slate-50';
const money = (n: number) => `${formatNumber(n)} đ`;
const FIELDS = [['name', 'Cấu thành'], ['unit', 'Đơn vị'], ['qty', 'Số lượng'], ['price', 'Đơn giá'], ['wastage', 'Hao hụt %']] as const;

interface Props {
  row: number;               // số thứ tự hạng mục (để đặt nhãn cho ô nhập)
  parts: CompPart[];
  defaultWastage: number;    // hao hụt của lĩnh vực, điền sẵn cho dòng mới
  disabled: boolean;
  onChange: (parts: CompPart[]) => void;
}

export default function CompositionParts({ row, parts, defaultWastage, disabled, onChange }: Props) {
  return (
    <div className="rounded-xl border border-[#bcd0ff] bg-[#e8efff]/50 p-2 space-y-2">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="p-1">Cấu thành (vật tư, công thợ)</th><th className="p-1 w-24">Đơn vị</th><th className="p-1 w-24">Số lượng</th>
            <th className="p-1 w-36">Đơn giá</th><th className="p-1 w-24">Hao hụt %</th><th className="p-1 w-32 text-right">Thành tiền</th><th className="p-1 w-10" />
          </tr>
        </thead>
        <tbody>
          {parts.map((p, i) => (
            <tr key={p.id}>
              {FIELDS.map(([key, label]) => (
                <td key={key} className="p-1">
                  {key === 'price' ? (
                    <MoneyInput className={`${INPUT} text-right`} aria-label={`${label} ${row}.${i + 1}`} value={p.price} disabled={disabled}
                      onChange={price => onChange(parts.map(x => (x.id === p.id ? { ...x, price } : x)))} />
                  ) : <input className={key === 'name' || key === 'unit' ? INPUT : `${INPUT} text-right`} inputMode={key === 'name' || key === 'unit' ? 'text' : 'decimal'}
                    aria-label={`${label} ${row}.${i + 1}`} value={p[key]} disabled={disabled}
                    onChange={e => onChange(parts.map(x => (x.id === p.id ? { ...x, [key]: e.target.value } : x)))} />}
                </td>
              ))}
              <td className="p-1 text-right whitespace-nowrap">{money(partTotal(p))}</td>
              <td className="p-1">
                {!disabled && <button type="button" className={BTN} aria-label={`Xóa cấu thành ${row}.${i + 1}`} disabled={parts.length === 1}
                  onClick={() => onChange(parts.filter(x => x.id !== p.id))}><Trash2 className="w-3.5 h-3.5" /></button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!disabled ? <button type="button" className={BTN} onClick={() => onChange([...parts, newPart(defaultWastage, parts.length)])}><Plus className="w-3.5 h-3.5" /> Thêm cấu thành {row}</button> : <span />}
        <p className="text-xs font-bold text-slate-600">Giá gốc 1 đơn vị: {money(primeCost(parts))}</p>
      </div>
    </div>
  );
}
