/** Thao tác trên cả bảng bóc tách (nhiều hạng mục): tổng vật tư / nhân công, mẫu dùng lại. Toàn hàm thuần. */
import { exact } from './money';
import { newMeasure } from './takeoff';
import { toNumber, type UnitLine } from './unitPrice';

export function takeoffTotals(lines: UnitLine[]) {
  let material = 0;
  let labor = 0;
  lines.forEach(l => {
    if (!l.takeoff) return;
    const factor = toNumber(l.qty) * (l.takeoff.heSo.trim() === '' ? 1 : toNumber(l.takeoff.heSo));
    material += factor * toNumber(l.takeoff.vatTu);
    labor += factor * toNumber(l.takeoff.nhanCong);
  });
  return { material: exact(material), labor: exact(labor), total: exact(material + labor) };
}

export interface BoardTemplate { id: string; name: string; lines: UnitLine[] }

/** Mẫu giữ phần, hạng mục, đơn giá, diễn giải; bỏ số đo của công trình cũ (hệ số của dòng lấy khối lượng thì giữ) */
export const toTemplateLines = (lines: UnitLine[]): UnitLine[] => lines.filter(l => l.takeoff).map(l => ({
  ...l, qty: '0',
  takeoff: { ...l.takeoff!, measures: l.takeoff!.measures.map(m => (l.takeoff!.from ? { ...m } : { ...m, soBP: '', dai: '', rong: '', cao: '', phu: '' })) },
}));

/** Áp mẫu: cấp mã mới cho mọi dòng và nối lại các liên kết "lấy khối lượng" */
export function fromTemplateLines(lines: UnitLine[]): UnitLine[] {
  const stamp = Date.now();
  const ids = new Map(lines.map((l, i) => [l.id, `ql_${stamp}_t${i}`]));
  return lines.map((l, i) => ({
    ...l, id: ids.get(l.id)!,
    takeoff: l.takeoff && {
      ...l.takeoff, from: l.takeoff.from ? ids.get(l.takeoff.from) : undefined,
      measures: l.takeoff.measures.length ? l.takeoff.measures.map((m, j) => ({ ...m, id: `ms_${stamp}_${i}_${j}` })) : [newMeasure()],
    },
  }));
}
