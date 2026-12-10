/** Ô nhập số tiền: tự thêm dấu chấm hàng nghìn khi gõ, giữ con trỏ đúng chỗ. */
import React, { useLayoutEffect, useRef } from 'react';
import { groupMoney, ungroupMoney } from './engines/money';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onChange: (raw: string) => void };

export default function MoneyInput({ value, onChange, ...rest }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);   // số ký tự "có nghĩa" (chữ số, dấu phẩy) đứng trước con trỏ

  // Chèn thêm dấu chấm làm con trỏ nhảy về cuối → đặt lại theo số chữ số đứng trước nó
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || caret.current === null) return;
    let left = caret.current;
    let at = 0;
    while (at < el.value.length && left > 0) { if (el.value[at] !== '.') left--; at++; }
    el.setSelectionRange(at, at);
    caret.current = null;
  });

  return (
    <input {...rest} ref={ref} inputMode="decimal" value={groupMoney(value)}
      onChange={e => {
        const pos = e.target.selectionStart ?? e.target.value.length;
        caret.current = e.target.value.slice(0, pos).replace(/[^\d,]/g, '').length;
        onChange(ungroupMoney(e.target.value));
      }} />
  );
}
