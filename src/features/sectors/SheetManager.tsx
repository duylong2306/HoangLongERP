/** Các công thức của một lĩnh vực: danh sách bên trái, bảng cột bên phải; thêm mới bằng trợ lý 3 bước. */
import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { blankSheet, type SectorSheet } from './engines/sheet';
import SheetDesigner from './SheetDesigner';
import SheetWizard from './SheetWizard';
import { BTN, CARD } from './SectorWizard';

const INPUT = 'rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9]';

export default function SheetManager({ sheets, onChange }: { sheets: SectorSheet[]; onChange: (sheets: SectorSheet[]) => void }) {
  const [selected, setSelected] = useState(sheets[0]?.id || '');
  const [adding, setAdding] = useState(!sheets.length);   // chưa có công thức nào thì mở luôn trợ lý
  const current = sheets.find(s => s.id === selected) || sheets[0];
  const patch = (changes: Partial<SectorSheet>) => onChange(sheets.map(s => (s.id === current.id ? { ...s, ...changes } : s)));
  const add = (sheet: SectorSheet) => { onChange([...sheets, sheet]); setSelected(sheet.id); setAdding(false); };
  const remove = () => {
    if (!window.confirm(`Xóa công thức "${current.name}"? Báo giá đã lập vẫn giữ nguyên.`)) return;
    onChange(sheets.filter(s => s.id !== current.id));
  };

  if (adding) return <SheetWizard taken={sheets.map(s => s.name)} onPick={add} onBlank={() => add(blankSheet())} onClose={() => setAdding(false)} />;

  return (
    <div className="grid items-start gap-3 md:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Công thức đã có" className={`${CARD} space-y-1`}>
        {sheets.map(s => (
          <button key={s.id} type="button" onClick={() => setSelected(s.id)}
            className={`block w-full rounded-xl border px-3 py-2 text-left text-sm cursor-pointer ${s.id === current?.id ? 'border-[#0d47c9] bg-[#e8efff] font-bold text-[#0d47c9]' : 'border-slate-200 text-slate-600'}`}>
            {s.name || 'Chưa đặt tên'}
          </button>
        ))}
        <button type="button" className={BTN} onClick={() => setAdding(true)}><Plus className="w-3.5 h-3.5" /> Thêm công thức</button>
      </nav>
      {current ? (
        <div className="space-y-2 min-w-0">
          <div className={`${CARD} flex flex-wrap items-center gap-2`}>
            <label className="text-xs font-bold text-slate-600">Tên công thức <input className={`${INPUT} w-64`} value={current.name} onChange={e => patch({ name: e.target.value })} /></label>
            <label className="text-xs font-bold text-slate-600">Đơn vị tính <input className={`${INPUT} w-24`} value={current.unit || ''} onChange={e => patch({ unit: e.target.value })} /></label>
            <button type="button" className={`${BTN} ml-auto`} onClick={remove}><Trash2 className="w-3.5 h-3.5" /> Xóa công thức</button>
          </div>
          <SheetDesigner key={current.id} columns={current.columns} onChange={columns => patch({ columns })} />
        </div>
      ) : <p className={`${CARD} text-sm text-slate-500`}>Chưa có công thức nào. Bấm “Thêm công thức”.</p>}
    </div>
  );
}
