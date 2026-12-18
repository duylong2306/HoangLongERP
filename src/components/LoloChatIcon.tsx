import React, { useId } from 'react';

/**
 * Biểu tượng chat riêng của LoLo: hai bong bóng "o" lồng nhau (LoLo = Lo + Lo).
 * Lưới 24px, nét 2px, dùng currentColor như các biểu tượng lucide khác nên đặt cạnh nhau không lệch.
 * `solid` = dạng tô đặc bong bóng trước, dùng cho trạng thái đang chọn / đang mở.
 */
export default function LoloChatIcon({ solid = false, className, size }: { solid?: boolean; className?: string; size?: number }) {
  // Mỗi biểu tượng cần mã riêng cho mặt nạ, nếu không nhiều biểu tượng cùng trang sẽ dùng chung một mặt nạ
  const id = `lolo-chat-gap-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} fill="none" stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-testid="lolo-chat-icon">
      <defs>
        {/* Khoét một vòng hở quanh bong bóng trước để hai bong bóng không dính nét vào nhau */}
        <mask id={id}><rect width="24" height="24" fill="#fff" /><circle cx="15" cy="14.5" r="7.6" fill="#000" /></mask>
      </defs>
      <path mask={`url(#${id})`} d="M7.96 15.41 L2.8 17.2 L3.8 12.5 A6 6 0 1 1 7.96 15.41 Z" />
      <path fill={solid ? 'currentColor' : 'none'} d="M20.2 17.5 L21.4 21.4 L16.04 20.41 A6 6 0 1 1 20.2 17.5 Z" />
    </svg>
  );
}
