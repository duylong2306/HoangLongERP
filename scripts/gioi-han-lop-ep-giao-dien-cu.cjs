// MỘT LẦN: khoanh vùng lớp "ép giao diện tối → sáng" cũ trong src/index.css (dòng START..END).
// Mỗi luật trong khoảng đó được thêm điều kiện  :not(:where(.lolo-ui *))  — nghĩa là luật cũ KHÔNG áp dụng bên trong vùng .lolo-ui
// (màn hình/cửa sổ đã viết theo chuẩn LoLo). :where() có độ ưu tiên 0 nên thứ tự thắng/thua giữa các luật cũ không đổi.
// Chạy:  node scripts/gioi-han-lop-ep-giao-dien-cu.cjs   (chạy lại được: bỏ qua luật đã có điều kiện)
const fs = require('fs');
const postcss = require('postcss');
const FILE = 'src/index.css', START = 215, END = 1510;
const GUARD = ':not(:where(.lolo-ui *))';
const css = fs.readFileSync(FILE, 'utf8');
const root = postcss.parse(css);
let n = 0;
root.walkRules(rule => {
  const line = rule.source.start.line;
  if (line < START || line > END) return;
  if (rule.parent && rule.parent.type === 'atrule' && /keyframes/.test(rule.parent.name)) return;
  rule.selectors = rule.selectors.map(sel => {
    if (sel.includes(GUARD)) return sel;
    if (sel.includes('::-webkit-scrollbar')) return sel;   // thanh cuộn chỉ là trang trí, không phải logic giao diện tối: giữ cho mọi nơi
    const i = sel.indexOf('::');                 // pseudo-element (::-webkit-scrollbar…): chèn TRƯỚC nó
    n++;
    return i === -1 ? sel + GUARD : sel.slice(0, i) + GUARD + sel.slice(i);
  });
});
fs.writeFileSync(FILE, root.toString());
console.log('Đã thêm điều kiện cho', n, 'bộ chọn.');
