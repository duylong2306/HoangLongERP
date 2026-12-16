/**
 * BẢNG BÓC TÁCH liền một màn (giống Excel): Phần → Hạng mục → Dòng đo. Dòng đo không in cho khách.
 * Có toàn màn hình, lấy khối lượng hạng mục khác, mẫu dùng lại, xuất Excel.
 */
import React, { useEffect, useState } from 'react';
import { Copy, Maximize2, Minimize2, Plus, Trash2 } from 'lucide-react';
import { formatNumber } from './engines/money';
import { MEASURE_FACTORS, measureKl, newMeasure, type TakeoffData } from './engines/takeoff';
import { fromTemplateLines, takeoffTotals, toTemplateLines, type BoardTemplate } from './engines/takeoffBoard';
import { lineTotal, toNumber, type UnitLine } from './engines/unitPrice';
import MoneyInput from './MoneyInput';
import { newTakeoffLine } from './quoteModel';
import { BTN, CARD } from './SectorWizard';
import type { TemplateShelf } from './takeoffTemplates';

const INPUT = 'w-full rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-sm text-slate-900 focus:outline-none focus:border-[#0d47c9] disabled:bg-slate-50';
const NUM = `${INPUT} text-right`;
const money = (n: number) => formatNumber(n);

interface Props {
  lines: UnitLine[];               // toàn bộ dòng báo giá (chỉ dòng bóc tách hiện ở đây)
  disabled: boolean;
  defaultHeSo: string;
  sectorKey: string;
  shelf: TemplateShelf;
  title: string;                   // tên file Excel
  onChange: (lines: UnitLine[]) => void;
  onDuplicate: (line: UnitLine) => void;
}

export default function TakeoffBoard({ lines, disabled, defaultHeSo, sectorKey, shelf, title, onChange, onDuplicate }: Props) {
  const [full, setFull] = useState(false);
  const [templates, setTemplates] = useState<BoardTemplate[]>([]);
  const [message, setMessage] = useState('');
  useEffect(() => { shelf.load(sectorKey).then(setTemplates).catch(() => setMessage('Không tải được mẫu bóc tách.')); }, [shelf, sectorKey]);

  const board = lines.filter(l => l.takeoff);
  const sectionOf = (l: UnitLine) => l.takeoff!.section;
  const patchLine = (id: string, changes: Partial<UnitLine>) => onChange(lines.map(l => (l.id === id ? { ...l, ...changes } : l)));
  const patchTakeoff = (l: UnitLine, changes: Partial<TakeoffData>) => patchLine(l.id, { takeoff: { ...l.takeoff!, ...changes } });
  /* Các hạng mục liền nhau cùng phần, tính từ dòng `start` của bảng */
  const groupFrom = (start: number) => {
    const out = [board[start]];
    for (let j = start + 1; j < board.length && sectionOf(board[j]) === sectionOf(board[start]); j++) out.push(board[j]);
    return out;
  };
  const renameSection = (start: number, section: string) => {
    const ids = new Set(groupFrom(start).map(l => l.id));
    onChange(lines.map(l => (ids.has(l.id) ? { ...l, takeoff: { ...l.takeoff!, section } } : l)));
  };
  const addItem = (start: number) => {
    const group = groupFrom(start);
    const at = lines.findIndex(l => l.id === group[group.length - 1].id) + 1;
    onChange([...lines.slice(0, at), newTakeoffLine(sectionOf(board[start]), defaultHeSo, lines.length), ...lines.slice(at)]);
  };
  const addSection = () => onChange([...lines, newTakeoffLine(`Phần ${new Set(board.map(sectionOf)).size + 1}`, defaultHeSo, lines.length)]);
  const remove = (id: string) => onChange(lines.filter(l => l.id !== id).map(l => (l.takeoff?.from === id ? { ...l, takeoff: { ...l.takeoff, from: undefined } } : l)));
  const link = (l: UnitLine, from: string) => {
    const measures = l.takeoff!.measures;
    // Chưa nhập số đo nào thì đặt Số BP = 1 để lấy đúng khối lượng nguồn
    const blank = measures.every(m => MEASURE_FACTORS.every(([key]) => !m[key].trim()));
    patchTakeoff(l, { from: from || undefined, measures: from && blank ? measures.map((m, i) => (i === 0 ? { ...m, soBP: '1' } : m)) : measures });
  };

  const saveTemplate = async () => {
    const name = window.prompt('Tên mẫu bóc tách:')?.trim();
    if (!name) return;
    try {
      const next = [...templates.filter(t => t.name !== name), { id: `bt_${Date.now()}`, name, lines: toTemplateLines(board) }];
      await shelf.save(sectorKey, next);
      setTemplates(next);
      setMessage(`Đã lưu mẫu "${name}".`);
    } catch (e: any) { setMessage(e?.message || 'Không lưu được mẫu.'); }
  };
  const useTemplate = (id: string) => {
    const t = templates.find(x => x.id === id);
    if (!t) return;
    // Bảng đang trống (một hạng mục chưa đặt tên) thì thay luôn, ngược lại nối thêm vào cuối
    const kept = lines.filter(l => !l.takeoff || l.name.trim());
    onChange([...kept, ...fromTemplateLines(t.lines)]);
    setMessage(`Đã lấy mẫu "${t.name}".`);
  };
  const exportExcel = async () => {
    try {
      const XLSX = await import('xlsx');
      const rows: (string | number)[][] = [['STT', 'Hạng mục / diễn giải', 'ĐVT', ...MEASURE_FACTORS.map(f => f[1]), 'Khối lượng', 'Vật tư', 'Nhân công', 'Hệ số', 'Thành tiền']];
      let stt = 0;
      board.forEach((l, i) => {
        const t = l.takeoff!;
        if (i === 0 || sectionOf(board[i - 1]) !== t.section) rows.push(['', t.section]);
        rows.push([++stt, l.name, l.unit, '', '', '', '', '', toNumber(l.qty), toNumber(t.vatTu), toNumber(t.nhanCong), toNumber(t.heSo || '1'), lineTotal(l)]);
        t.measures.forEach(m => rows.push(['', m.name, '', ...MEASURE_FACTORS.map(([key]) => (m[key].trim() ? toNumber(m[key]) : '')), measureKl(m)]));
      });
      const totals = takeoffTotals(board);
      rows.push(['', 'Vật tư', '', '', '', '', '', '', '', '', '', '', totals.material], ['', 'Nhân công', '', '', '', '', '', '', '', '', '', '', totals.labor], ['', 'TỔNG CỘNG', '', '', '', '', '', '', '', '', '', '', totals.total]);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Boc tach');
      XLSX.writeFile(book, `BocTach_${title}.xlsx`);
    } catch { setMessage('Không xuất được Excel.'); }
  };

  const totals = takeoffTotals(board);
  let stt = 0;

  return (
    <section aria-label="Bảng bóc tách" className={full ? 'fixed inset-0 z-[150] overflow-auto bg-slate-50 p-3 space-y-2' : `${CARD} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-black">Bảng bóc tách khối lượng</p>
        <div className="flex flex-wrap items-center gap-2">
          {!disabled && <button type="button" className={BTN} onClick={addSection}><Plus className="w-3.5 h-3.5" /> Phần</button>}
          {!disabled && templates.length > 0 && (
            <select aria-label="Lấy từ mẫu bóc tách" className="rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-bold text-slate-600" value="" onChange={e => useTemplate(e.target.value)}>
              <option value="">Lấy từ mẫu</option>{templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
          {board.length > 0 && <button type="button" className={BTN} onClick={saveTemplate}>Lưu thành mẫu</button>}
          <button type="button" className={BTN} onClick={exportExcel}>Xuất Excel</button>
          <button type="button" className={BTN} onClick={() => setFull(v => !v)}>{full ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />} {full ? 'Thu nhỏ' : 'Toàn màn hình'}</button>
        </div>
      </div>
      {message && <p role="status" className="text-xs font-bold text-[#0d47c9]">{message}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] text-sm">
          <thead>
            <tr className="border-b border-slate-300 text-left text-xs text-slate-500">
              <th className="p-1 w-10">STT</th><th className="p-1 min-w-48">Hạng mục / diễn giải</th><th className="p-1 w-16">ĐVT</th>
              {MEASURE_FACTORS.map(([key, label]) => <th key={key} className="p-1 w-20">{label}</th>)}
              <th className="p-1 w-24 text-right">Khối lượng</th><th className="p-1 w-28">Vật tư</th><th className="p-1 w-28">Nhân công</th><th className="p-1 w-16">Hệ số</th>
              <th className="p-1 w-32 text-right">Thành tiền</th><th className="p-1 w-28" />
            </tr>
          </thead>
          <tbody>
            {board.map((l, i) => {
              const t = l.takeoff!;
              const n = lines.indexOf(l) + 1;
              const head = i === 0 || sectionOf(board[i - 1]) !== t.section;
              const group = head ? groupFrom(i) : [];
              return (
                <React.Fragment key={l.id}>
                  {head && (
                    <tr className="bg-[#0d47c9]">
                      <td className="p-1" colSpan={12}>
                        <div className="flex flex-wrap items-center gap-2">
                          <input className="w-72 rounded-lg border border-white/40 bg-white px-2 py-1 text-sm font-black text-[#0d47c9]" placeholder="Tên phần" aria-label={`Phần dòng ${n}`} value={t.section} disabled={disabled} onChange={e => renameSection(i, e.target.value)} />
                          {!disabled && <button type="button" className={BTN} aria-label={`Thêm hạng mục vào phần dòng ${n}`} onClick={() => addItem(i)}><Plus className="w-3.5 h-3.5" /> Hạng mục</button>}
                        </div>
                      </td>
                      <td className="p-1 text-right font-black text-white whitespace-nowrap">{money(group.reduce((s, x) => s + lineTotal(x), 0))}</td><td />
                    </tr>
                  )}
                  <tr className="bg-[#e8efff]">
                    <td className="p-1 text-center font-bold">{++stt}</td>
                    <td className="p-1"><input className={`${INPUT} font-bold`} aria-label={`Hạng mục dòng ${n}`} value={l.name} disabled={disabled} onChange={e => patchLine(l.id, { name: e.target.value })} /></td>
                    <td className="p-1"><input className={INPUT} aria-label={`Đơn vị dòng ${n}`} value={l.unit} disabled={disabled} onChange={e => patchLine(l.id, { unit: e.target.value })} /></td>
                    <td className="p-1" colSpan={5}>
                      <select className={`${INPUT} text-xs`} aria-label={`Lấy khối lượng dòng ${n}`} value={t.from || ''} disabled={disabled} onChange={e => link(l, e.target.value)}>
                        <option value="">Tự nhập số đo</option>
                        {board.filter(x => x.id !== l.id).map(x => <option key={x.id} value={x.id}>Lấy KL: {x.name || `dòng ${lines.indexOf(x) + 1}`}</option>)}
                      </select>
                    </td>
                    <td className="p-1 text-right font-bold whitespace-nowrap" data-testid={`qty-${n}`}>{formatNumber(toNumber(l.qty))}</td>
                    <td className="p-1"><MoneyInput className={NUM} aria-label={`Vật tư dòng ${n}`} value={t.vatTu} disabled={disabled} onChange={vatTu => patchTakeoff(l, { vatTu })} /></td>
                    <td className="p-1"><MoneyInput className={NUM} aria-label={`Nhân công dòng ${n}`} value={t.nhanCong} disabled={disabled} onChange={nhanCong => patchTakeoff(l, { nhanCong })} /></td>
                    <td className="p-1"><input className={NUM} inputMode="decimal" aria-label={`Hệ số dòng ${n}`} value={t.heSo} disabled={disabled} onChange={e => patchTakeoff(l, { heSo: e.target.value })} /></td>
                    <td className="p-1 text-right font-bold whitespace-nowrap">{money(lineTotal(l))}<span className="block text-[11px] font-normal text-slate-500">Đơn giá <span data-testid={`unit-price-${n}`}>{money(toNumber(l.unitPrice))}</span></span></td>
                    <td className="p-1">
                      {!disabled && <div className="flex justify-end gap-1">
                        <button type="button" className={BTN} aria-label={`Thêm dòng đo ${n}`} title="Thêm dòng đo" onClick={() => patchTakeoff(l, { measures: [...t.measures, newMeasure(t.measures.length)] })}><Plus className="w-3.5 h-3.5" /></button>
                        <button type="button" className={BTN} aria-label={`Nhân bản dòng ${n}`} title="Nhân bản hạng mục" onClick={() => onDuplicate(l)}><Copy className="w-3.5 h-3.5" /></button>
                        <button type="button" className={BTN} aria-label={`Xóa dòng ${n}`} title="Xóa hạng mục" disabled={lines.length === 1} onClick={() => remove(l.id)}><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>}
                    </td>
                  </tr>
                  {t.measures.map((m, j) => (
                    <tr key={m.id} className="border-b border-slate-100">
                      <td />
                      {([['name', 'Diễn giải'], ...MEASURE_FACTORS] as const).map(([key, label]) => (
                        <React.Fragment key={key}>
                          <td className="p-1"><input className={key === 'name' ? INPUT : NUM} inputMode={key === 'name' ? 'text' : 'decimal'} placeholder={key === 'name' ? 'Vị trí, diễn giải' : ''} aria-label={`${label} ${n}.${j + 1}`}
                            value={m[key]} disabled={disabled} onChange={e => patchTakeoff(l, { measures: t.measures.map(x => (x.id === m.id ? { ...x, [key]: e.target.value } : x)) })} /></td>
                          {key === 'name' && <td />}
                        </React.Fragment>
                      ))}
                      <td className="p-1 text-right whitespace-nowrap text-slate-600">{formatNumber(measureKl(m))}{t.from ? ' ×' : ''}</td>
                      <td colSpan={4} />
                      <td className="p-1 text-right">
                        {!disabled && <button type="button" className={BTN} aria-label={`Xóa dòng đo ${n}.${j + 1}`} disabled={t.measures.length === 1}
                          onClick={() => patchTakeoff(l, { measures: t.measures.filter(x => x.id !== m.id) })}><Trash2 className="w-3.5 h-3.5" /></button>}
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap justify-end gap-4 text-sm font-bold">
        <span>Vật tư: {money(totals.material)}</span><span>Nhân công: {money(totals.labor)}</span>
        <span data-testid="takeoff-total">Tổng bóc tách: <span className="text-base text-[#0d47c9]">{money(totals.total)}</span></span>
      </div>
    </section>
  );
}
