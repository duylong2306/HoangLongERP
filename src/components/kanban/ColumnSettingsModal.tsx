import React, { useState, useEffect } from 'react';
import { X, Trash2 } from 'lucide-react';
import { KanbanColumn } from '../../lib/kanbanLogic';

interface ColumnSettingsModalProps {
  column: KanbanColumn;
  onSave: (edits: { name: string; color: string; ruleType: string; ruleParam: string; progressFrom: string; progressTo: string; stuckDays: string }) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

const COLUMN_COLORS = [
  { id: 'bg-emerald-500', label: 'Xanh lá' },
  { id: 'bg-sky-500', label: 'Xanh dương' },
  { id: 'bg-violet-500', label: 'Tím nhạt' },
  { id: 'bg-pink-500', label: 'Hồng sen' },
  { id: 'bg-amber-500', label: 'Vàng cam' },
  { id: 'bg-rose-500', label: 'Đỏ tươi' },
  { id: 'bg-teal-500', label: 'Xanh lục' },
  { id: 'bg-slate-500', label: 'Xám khói' }
];

const ColumnSettingsModal: React.FC<ColumnSettingsModalProps> = ({
  column,
  onSave,
  onDelete,
  onClose,
}) => {
  const [editColName, setEditColName] = useState(column.name);
  const [editColColor, setEditColColor] = useState(column.color);
  const [editColRuleType, setEditColRuleType] = useState<string>(column.automation?.type || 'none');
  const [editColRuleParam, setEditColRuleParam] = useState<string>(String(column.automation?.param || ''));
  // Khoảng % tiến độ của giai đoạn (để trống = chia đều theo số cột) và số ngày ở lại tối đa trước khi cảnh báo "kẹt" (để trống = 30; 0 = tắt)
  const [editFrom, setEditFrom] = useState<string>(column.automation?.progressFrom != null ? String(column.automation.progressFrom) : '');
  const [editTo, setEditTo] = useState<string>(column.automation?.progressTo != null ? String(column.automation.progressTo) : '');
  const [editStuck, setEditStuck] = useState<string>(column.automation?.stuckDays != null ? String(column.automation.stuckDays) : '');

  // Sync internal state when a different column is opened
  useEffect(() => {
    setEditColName(column.name);
    setEditColColor(column.color);
    setEditColRuleType(column.automation?.type || 'none');
    setEditColRuleParam(String(column.automation?.param || ''));
    setEditFrom(column.automation?.progressFrom != null ? String(column.automation.progressFrom) : '');
    setEditTo(column.automation?.progressTo != null ? String(column.automation.progressTo) : '');
    setEditStuck(column.automation?.stuckDays != null ? String(column.automation.stuckDays) : '');
  }, [column.id]);

  // ─── Giao diện theo chuẩn LoLo: nền trắng, xanh #0d47c9 cho hành động chính, bo rounded-xl/2xl, chỉ dùng màu khi có ý nghĩa ───
  const inputCls = 'w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-[13px] text-slate-900 outline-none focus:border-[#0d47c9] focus:ring-2 focus:ring-[#0d47c9]/15 transition';
  const labelCls = 'block text-[12px] font-bold text-slate-700 mb-1.5';
  const helpCls = 'text-[11.5px] text-slate-500 mt-1.5 leading-snug';

  return (
    <div className="lolo-ui fixed inset-0 backdrop-blur-[2px] flex items-center justify-center z-[60] p-4 font-sans" style={{ background: 'rgba(15,23,42,.5)' }}>
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full max-h-full flex flex-col shadow-2xl text-left" role="dialog" aria-label="Cấu hình bước phân đoạn Kanban">
        {/* Tiêu đề */}
        <div className="shrink-0 flex justify-between items-center px-5 py-3.5 border-b border-slate-200">
          <h3 className="font-extrabold text-slate-900 text-[15px]">Cấu hình bước phân đoạn</h3>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-1.5 rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer transition">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Nội dung cuộn */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          <div>
            <label className={labelCls}>Tên bước phân đoạn</label>
            <input type="text" value={editColName} onChange={(e) => setEditColName(e.target.value)} className={`${inputCls} font-bold uppercase`} />
          </div>

          <div>
            <label className={labelCls}>Màu sắc cột</label>
            <div className="grid grid-cols-3 gap-2">
              {COLUMN_COLORS.map((colorOpt) => {
                const picked = editColColor === colorOpt.id;
                return (
                  <button
                    key={colorOpt.id}
                    type="button"
                    onClick={() => setEditColColor(colorOpt.id)}
                    aria-pressed={picked}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition ${
                      picked ? 'border-[#0d47c9] bg-[#e8efff] text-[#0d47c9]' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {/* chấm màu = màu thật của cột */}
                    <span className={`w-3 h-3 rounded-full shrink-0 ${colorOpt.id}`} />
                    <span>{colorOpt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <label className={labelCls}>Quy tắc tự động khi thẻ vào cột</label>
            <select
              value={editColRuleType}
              onChange={(e) => {
                setEditColRuleType(e.target.value);
                if (e.target.value === 'auto_progress') setEditColRuleParam('50');
                else if (e.target.value === 'auto_comment') setEditColRuleParam('');
                else if (e.target.value === 'auto_approval') setEditColRuleParam('director');
              }}
              className={`${inputCls} cursor-pointer`}
            >
              <option value="none">Không dùng quy tắc tự động</option>
              <option value="auto_progress">Tự cập nhật % tiến độ</option>
              <option value="auto_approval">Bắt buộc cấp duyệt</option>
              <option value="auto_comment">Tự ghi chú vào nhật ký</option>
            </select>

            <div className="mt-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3">
              {editColRuleType === 'none' && (
                <p className="text-[12px] text-slate-500">Giai đoạn này làm thủ công, không có quy tắc tự động.</p>
              )}

              {editColRuleType === 'auto_progress' && (
                <div>
                  <label className={labelCls}>% tiến độ đặt khi thẻ vào cột</label>
                  <input type="number" min="0" max="100" value={editColRuleParam} onChange={(e) => setEditColRuleParam(e.target.value)} className={`${inputCls} font-mono`} />
                </div>
              )}

              {editColRuleType === 'auto_approval' && (
                <div>
                  <label className={labelCls}>Người phê duyệt</label>
                  <select value={editColRuleParam} onChange={(e) => setEditColRuleParam(e.target.value)} className={`${inputCls} cursor-pointer`}>
                    <option value="director">Cấp Giám Đốc (Trương Hữu Long)</option>
                    <option value="accountant">Kế Toán trưởng (Lê Thị Mai)</option>
                    <option value="pm">PM quản lý nhánh</option>
                  </select>
                </div>
              )}

              {editColRuleType === 'auto_comment' && (
                <div>
                  <label className={labelCls}>Nội dung ghi chú tự động</label>
                  <input type="text" value={editColRuleParam} onChange={(e) => setEditColRuleParam(e.target.value)} placeholder="Ví dụ: Hồ sơ kết cấu thô được chuyển bước tự động" className={inputCls} />
                </div>
              )}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-4" data-testid="column-progress-settings">
            <div>
              <label className={labelCls}>Khoảng tiến độ của giai đoạn (%)</label>
              <div className="flex items-center gap-2">
                <input type="number" min="0" max="100" value={editFrom} onChange={(e) => setEditFrom(e.target.value)} aria-label="Tiến độ từ (%)" placeholder="từ" data-testid="col-from" className={`${inputCls} w-24 font-mono`} />
                <span className="text-[12px] text-slate-500">đến</span>
                <input type="number" min="0" max="100" value={editTo} onChange={(e) => setEditTo(e.target.value)} aria-label="Tiến độ đến (%)" placeholder="đến" data-testid="col-to" className={`${inputCls} w-24 font-mono`} />
              </div>
              <p className={helpCls}>Dự án ở giai đoạn này có tiến độ chạy trong khoảng trên theo số việc con đã xong. Để trống = chia đều theo số cột.</p>
            </div>
            <div>
              <label className={labelCls}>Cảnh báo kẹt sau (ngày)</label>
              <input type="number" min="0" value={editStuck} onChange={(e) => setEditStuck(e.target.value)} aria-label="Cảnh báo kẹt sau (ngày)" placeholder="30" data-testid="col-stuck" className={`${inputCls} w-28 font-mono`} />
              <p className={helpCls}>Dự án nằm ở giai đoạn này quá số ngày trên sẽ bị báo "kẹt" cho Giám đốc. Để trống = 30 ngày, nhập 0 = không cảnh báo.</p>
            </div>
          </div>
        </div>

        {/* Chân: Xóa (đỏ vì là hành động nguy hiểm) bên trái; Bỏ qua + Lưu bên phải */}
        <div className="shrink-0 flex justify-between items-center gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50 rounded-b-2xl">
          <button
            type="button"
            onClick={() => onDelete(column.id)}
            className="text-[13px] font-bold text-red-600 bg-white border border-red-200 hover:bg-red-50 px-3.5 py-2 rounded-xl cursor-pointer flex items-center gap-1.5 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Xóa cột
          </button>

          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="text-[13px] font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 px-4 py-2 rounded-xl cursor-pointer transition">
              Bỏ qua
            </button>
            <button
              type="button"
              onClick={() => onSave({ name: editColName, color: editColColor, ruleType: editColRuleType, ruleParam: editColRuleParam, progressFrom: editFrom, progressTo: editTo, stuckDays: editStuck })}
              style={{ color: '#ffffff' }}
              className="text-[13px] font-extrabold bg-[#0d47c9] hover:bg-[#0a3aa8] px-4 py-2 rounded-xl cursor-pointer transition"
            >
              Lưu thiết lập
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ColumnSettingsModal;
