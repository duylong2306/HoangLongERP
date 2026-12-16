/**
 * BẢNG TÍNH TỰ TẠO: cột do công ty khai báo + công thức viết bằng tên cột. Toàn hàm thuần, KHÔNG dùng eval.
 * Công thức: + - * / (hoặc × ÷), ngoặc, LÀM_TRÒN(x), LÊN(x), MIN(a; b), MAX(a; b). Số thập phân gõ "2,5" hoặc "2.5".
 * Cột "Thành tiền" bắt buộc: báo giá, hợp đồng và công nợ đều lấy số từ cột này.
 */
import { exact } from './money';
import { toNumber } from './unitPrice';

export type SheetColumnType = 'number' | 'money' | 'text' | 'choice' | 'formula';
export const COLUMN_TYPES: { key: SheetColumnType; name: string }[] = [
  { key: 'number', name: 'Số' }, { key: 'money', name: 'Tiền' }, { key: 'text', name: 'Chữ' },
  { key: 'choice', name: 'Chọn' }, { key: 'formula', name: 'Công thức' },
];

export interface SheetColumn {
  id: string;
  name: string;
  type: SheetColumnType;
  formula?: string;
  options?: string;    // danh sách chọn, cách nhau bằng ";"
  value?: string;      // giá trị điền sẵn khi thêm dòng báo giá
  print?: boolean;     // in cho khách
}

/** Một công thức đã lưu của lĩnh vực (một lĩnh vực có thể có nhiều công thức) */
export interface SectorSheet { id: string; name: string; unit?: string; columns: SheetColumn[] }

export interface SheetData { columns: SheetColumn[]; values: Record<string, string> }

export const TOTAL_ID = 'total';
export const QTY_NAME = 'số lượng';   // cột tên này được dùng làm "Số lượng" trên bản in

export const choiceOptions = (c: SheetColumn) => (c.options || '').split(';').map(s => s.trim()).filter(Boolean);

export const newSheetColumn = (n = 0): SheetColumn => ({ id: `sc_${Date.now()}_${n}_${Math.floor(Math.random() * 1000)}`, name: '', type: 'number', print: true });

export const blankSheet = (): SectorSheet => ({ id: `sh_${Date.now()}`, name: 'Công thức mới', columns: starterSheet() });

export const starterSheet = (): SheetColumn[] => [
  { id: 'sc_qty', name: 'Số lượng', type: 'number', value: '1', print: true },
  { id: 'sc_price', name: 'Đơn giá', type: 'money', print: false },
  { id: TOTAL_ID, name: 'Thành tiền', type: 'formula', formula: 'Số lượng * Đơn giá', print: true },
];

const FUNCTIONS: Record<string, (args: number[]) => number> = {
  'làm_tròn': a => Math.round(a[0]), 'lên': a => Math.ceil(exact(a[0])), min: a => Math.min(...a), max: a => Math.max(...a),
};

type Token = { kind: 'num' | 'name' | 'fn' | 'op'; text: string };

/** Tách công thức thành từng mẩu; tên cột dài được so trước để "Cao cửa" không bị đọc thành "Cao" */
function tokenize(formula: string, names: string[]): Token[] {
  const sorted = names.filter(Boolean).sort((a, b) => b.length - a.length);
  const lower = formula.toLocaleLowerCase('vi');
  const out: Token[] = [];
  let i = 0;
  while (i < formula.length) {
    if (/\s/.test(formula[i])) { i++; continue; }
    if ('+-*/×÷();'.includes(formula[i])) { out.push({ kind: 'op', text: formula[i] === '×' ? '*' : formula[i] === '÷' ? '/' : formula[i] }); i++; continue; }
    const fn = Object.keys(FUNCTIONS).find(f => lower.startsWith(f, i) && /^\s*\(/.test(formula.slice(i + f.length)));
    if (fn) { out.push({ kind: 'fn', text: fn }); i += fn.length; continue; }
    const name = sorted.find(n => lower.startsWith(n.toLocaleLowerCase('vi'), i));
    if (name) { out.push({ kind: 'name', text: name }); i += name.length; continue; }
    const num = formula.slice(i).match(/^\d+([.,]\d+)?/);
    if (num) { out.push({ kind: 'num', text: num[0] }); i += num[0].length; continue; }
    throw new Error(`Không có cột "${formula.slice(i).split(/[+\-*/×÷();]/)[0].trim() || formula[i]}".`);
  }
  return out;
}

function run(tokens: Token[], valueOf: (name: string) => number): number {
  let i = 0;
  const eat = (text: string) => (tokens[i]?.kind === 'op' && tokens[i].text === text ? (i++, true) : false);
  const atom = (): number => {
    if (eat('-')) return -atom();
    if (eat('(')) { const v = expr(); if (!eat(')')) throw new Error('Thiếu dấu ngoặc đóng.'); return v; }
    const t = tokens[i++];
    if (!t) throw new Error('Công thức bị thiếu.');
    if (t.kind === 'num') return toNumber(t.text);
    if (t.kind === 'name') return valueOf(t.text);
    if (t.kind === 'fn') {
      eat('(');
      const args = [expr()];
      while (eat(';')) args.push(expr());
      if (!eat(')')) throw new Error('Thiếu dấu ngoặc đóng.');
      return FUNCTIONS[t.text](args);
    }
    throw new Error(`Sai cú pháp ở "${t.text}".`);
  };
  const term = () => {
    let v = atom();
    for (;;) {
      if (eat('*')) v *= atom();
      else if (eat('/')) { const d = atom(); v = d === 0 ? 0 : v / d; }   // chia cho ô chưa nhập thì coi là 0
      else return v;
    }
  };
  const expr = (): number => { let v = term(); for (;;) { if (eat('+')) v += term(); else if (eat('-')) v -= term(); else return v; } };
  const result = expr();
  if (i < tokens.length) throw new Error(`Sai cú pháp ở "${tokens[i].text}".`);
  return result;
}

/** Tính mọi cột số của một dòng; cột công thức lỗi thì có trong `errors` */
export function evaluateSheet(columns: SheetColumn[], values: Record<string, string>) {
  const results: Record<string, number> = {};
  const errors: Record<string, string> = {};
  const names = columns.filter(c => c.type !== 'text').map(c => c.name);
  const solve = (c: SheetColumn, seen: string[]): number => {
    if (c.type !== 'formula') return toNumber(values[c.id] ?? c.value);
    if (seen.includes(c.id)) throw new Error('Công thức tham chiếu vòng.');
    return exact(run(tokenize(c.formula || '', names), name => solve(columns.find(x => x.name === name)!, [...seen, c.id])));
  };
  columns.filter(c => c.type !== 'text').forEach(c => {
    try { results[c.id] = solve(c, []); } catch (e: any) { errors[c.id] = e.message; }
  });
  return { results, errors };
}

/** Lỗi của bảng tính (rỗng = dùng được) */
export function validateSheet(columns: SheetColumn[]): string[] {
  const errors: string[] = [];
  const names = columns.map(c => c.name.trim().toLocaleLowerCase('vi'));
  columns.forEach((c, i) => {
    const label = c.name.trim() || `Cột ${i + 1}`;
    if (!c.name.trim()) errors.push(`Cột ${i + 1} chưa đặt tên.`);
    else if (/[+\-*/×÷();]/.test(c.name)) errors.push(`Tên cột "${label}" không được chứa dấu + - * / ( ) ;`);
    else if (names.indexOf(names[i]) !== i) errors.push(`Có hai cột tên "${label}".`);
    if (c.type === 'choice' && !choiceOptions(c).length) errors.push(`Cột "${label}" chưa có danh sách chọn.`);
    if (c.type === 'formula' && !c.formula?.trim()) errors.push(`Cột "${label}" chưa có công thức.`);
  });
  if (!columns.some(c => c.id === TOTAL_ID && c.type === 'formula')) errors.push('Bảng tính cần cột công thức "Thành tiền".');
  if (!errors.length) {
    const { errors: bad } = evaluateSheet(columns, {});
    Object.entries(bad).forEach(([id, message]) => errors.push(`Cột "${columns.find(c => c.id === id)!.name}": ${message}`));
  }
  return errors;
}

/** Lỗi của cả danh sách công thức của một lĩnh vực */
export function validateSheets(sheets: SectorSheet[]): string[] {
  if (!sheets.length) return ['Chưa có công thức nào.'];
  const names = sheets.map(s => s.name.trim().toLocaleLowerCase('vi'));
  return sheets.flatMap((s, i) => [
    ...(!names[i] ? ['Có công thức chưa đặt tên.'] : names.indexOf(names[i]) !== i ? [`Có hai công thức tên "${s.name}".`] : []),
    ...validateSheet(s.columns).map(e => `${s.name || 'Công thức'}: ${e}`),
  ]);
}

/** Đổi tên cột thì sửa luôn tên đó trong mọi công thức */
export function renameColumn(columns: SheetColumn[], id: string, name: string): SheetColumn[] {
  const old = columns.find(c => c.id === id)?.name;
  const names = columns.map(c => c.name);
  return columns.map(c => {
    const next = c.id === id ? { ...c, name } : c;
    if (!old || !name.trim() || c.type !== 'formula' || !c.formula) return next;
    try {
      const formula = tokenize(c.formula, names).map(t => (t.kind === 'name' && t.text === old ? name : t.kind === 'fn' ? t.text.toLocaleUpperCase('vi') : t.text))
        .join(' ').replace(/\( /g, '(').replace(/ ([);])/g, '$1').replace(/(LÀM_TRÒN|LÊN|MIN|MAX) \(/g, '$1(');
      return { ...next, formula };
    } catch { return next; }   // công thức đang sai thì giữ nguyên cho người dùng tự sửa
  });
}

/** Số lượng, đơn giá, thành tiền của một dòng báo giá theo bảng tính */
export function sheetAmounts(data: SheetData) {
  const { results, errors } = evaluateSheet(data.columns, data.values);
  const total = results[TOTAL_ID] || 0;
  const qtyColumn = data.columns.find(c => c.type !== 'text' && c.name.trim().toLocaleLowerCase('vi') === QTY_NAME);
  const qty = qtyColumn && results[qtyColumn.id] > 0 ? results[qtyColumn.id] : 1;
  return { qty, unitPrice: exact(total / qty), total, error: errors[TOTAL_ID] };
}

/** Các thông số in cho khách, vd "Rộng: 3,2 · Cao: 2,7" (Số lượng và Thành tiền đã có cột riêng) */
export function sheetDetails(data: SheetData): string {
  const { results } = evaluateSheet(data.columns, data.values);
  const format = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
  return data.columns
    .filter(c => c.print && c.id !== TOTAL_ID && c.name.trim().toLocaleLowerCase('vi') !== QTY_NAME)
    .map(c => {
      const raw = (data.values[c.id] ?? c.value ?? '').trim();
      const text = c.type === 'text' || c.type === 'choice' ? raw : c.type === 'formula' || raw ? format(results[c.id] || 0) : '';
      return text ? `${c.name}: ${text}` : '';
    })
    .filter(Boolean).join(' · ');
}
