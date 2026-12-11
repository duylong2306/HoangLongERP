// Cấp mã nhân viên mới.
// Lấy SỐ LỚN NHẤT đang có + 1. KHÔNG dùng "số người + 1": khi đã xóa bớt hồ sơ thì cách đó ra mã trùng người
// đang làm (lưu đè hồ sơ) hoặc mã người cũ (nhận luôn chấm công, bảng lương của họ).
export function nextEmployeeId(employees: { id: string }[]): string {
  const max = employees.reduce((m, e) => Math.max(m, Number(/^NV(\d+)$/.exec(e.id)?.[1] || 0)), 0);
  return `NV${String(max + 1).padStart(3, '0')}`;
}
