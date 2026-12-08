/**
 * Lấy ĐÚNG đoạn mã của một hàm/biến khai báo trong file màn hình rồi chạy nó với dữ liệu thử.
 * Nhờ vậy khóa được công thức tính tiền đang nằm trong component mà không phải sửa component.
 * Đổi tên hàm hoặc tách hàm ra file khác thì test báo lỗi ngay — khi đó cập nhật đường dẫn ở test.
 */
import fs from 'node:fs';
import ts from 'typescript';

/** Mã nguồn phần giá trị của khai báo `const <name> = ...` (phải có đúng một) */
export function sourceOf(file: string, name: string): string {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer) {
      found.push(node.initializer.getText(source));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (found.length !== 1) throw new Error(`${file}: cần đúng 1 khai báo "${name}", đang có ${found.length}`);
  return found[0];
}

/**
 * Dựng lại giá trị đó. `scope` cung cấp các biến mà đoạn mã đọc (state, setter...);
 * tên nào không cung cấp sẽ là hàm rỗng (setter giao diện không ảnh hưởng số tiền).
 */
export function load<T = any>(file: string, name: string, scope: Record<string, unknown> = {}): T {
  const js = ts.transpileModule(`const __value = ${sourceOf(file, name)};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const noop = () => {};
  const env = new Proxy(scope, {
    has: (target, key) => typeof key === 'string' && (key in target || !(key in globalThis)),
    get: (target, key) => (typeof key !== 'string' ? undefined : key in target ? target[key] : noop),
  });
  // `with` chỉ chạy được ở chế độ không strict, new Function đáp ứng điều đó
  return new Function('env', `with (env) { ${js}\nreturn __value; }`)(env) as T;
}

/** Chạy một hàm xử lý nút bấm và trả về danh sách dòng báo giá nó ghi ra */
export function runHandler(file: string, name: string, scope: Record<string, unknown>, before: any[] = []): any[] {
  let items = before;
  const handler = load<() => void>(file, name, {
    ...scope,
    setTimeout: () => 0,
    setQuoteItems: (next: any) => { items = typeof next === 'function' ? next(items) : next; },
  });
  handler();
  return items;
}
