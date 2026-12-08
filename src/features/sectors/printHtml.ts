export const DOC_CSS = 'font-family:"Times New Roman",Times,serif;color:#000;font-size:14px;line-height:1.5';

/** In qua khung ẩn: chỉ ra đúng văn bản, không dính menu của phần mềm (chọn "Lưu dưới dạng PDF" để lấy file) */
export function printHtml(html: string) {
  document.getElementById('hl-sector-print')?.remove();
  const frame = document.createElement('iframe');
  frame.id = 'hl-sector-print';
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(`<!DOCTYPE html><meta charset="utf-8"><body style='${DOC_CSS}'>${html}</body>`);
  doc.close();
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
}
