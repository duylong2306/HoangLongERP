import React from 'react';

/**
 * Thanh tab con dùng chung cho cụm Báo giá / Dự toán (Nội thất, Xây dựng, Cơ khí, Thầu phụ, mẫu hồ sơ).
 * Thiết kế chuẩn LoLo: các "viên thuốc" bo tròn, tab đang chọn nền xanh #0d47c9 chữ trắng,
 * tab còn lại nền trắng viền xám; cuộn ngang được trên điện thoại (không xuống dòng làm vỡ bố cục).
 */
export interface QuoteTabItem<T extends string> {
  id: T;
  label: string;
  /** Icon lucide (thay cho emoji cũ) */
  icon?: React.ReactNode;
}

interface Props<T extends string> {
  tabs: QuoteTabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** id gốc để test/định vị (vd "furniture_sub_tabs") */
  id?: string;
  /** Phần thêm bên phải (vd nút hành động) */
  right?: React.ReactNode;
}

export function QuoteSubTabs<T extends string>({ tabs, value, onChange, id, right }: Props<T>) {
  return (
    <div className="flex items-center justify-between gap-3 flex-wrap" id={id}>
      <div className="flex gap-2 overflow-x-auto max-w-full pb-1 -mb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist">
        {tabs.map(t => {
          const active = t.id === value;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(t.id)}
              // Chữ trắng viết inline để không bị lớp ép giao diện cũ trong index.css đổi thành màu đen
              style={active ? { color: '#fff' } : undefined}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0d47c9] border-[#0d47c9] shadow-sm'
                  : 'bg-white border-slate-200 text-slate-600 hover:border-[#bcd0ff] hover:text-[#0d47c9] hover:bg-[#e8efff]'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          );
        })}
      </div>
      {right}
    </div>
  );
}

export default QuoteSubTabs;
