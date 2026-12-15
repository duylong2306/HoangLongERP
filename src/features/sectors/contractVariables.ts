/** Danh sách biến của mẫu hợp đồng — tách riêng khỏi contractTemplate.ts để model.ts kiểm tra mẫu mà không kéo theo cả mã dựng hợp đồng. */

/**
 * CÁC BIẾN dùng trong mẫu hợp đồng: viết {{TEN_BIEN}} trong mẫu, khi dựng hợp đồng sẽ thay bằng số liệu thật.
 * Biến thiếu dữ liệu hiện "……" để người soạn tự điền. Tên giữ giống mẫu hợp đồng cũ để chép sang cho dễ.
 */
export const CONTRACT_VARIABLES: { name: string; desc: string }[] = [
  { name: 'SO_HOP_DONG', desc: 'Số hợp đồng (theo mã báo giá)' },
  { name: 'NGAY', desc: 'Ngày lập hợp đồng' },
  { name: 'THANG', desc: 'Tháng lập hợp đồng' },
  { name: 'NAM', desc: 'Năm lập hợp đồng' },
  { name: 'CONG_TRINH', desc: 'Tên công trình / dự án' },
  { name: 'LINH_VUC', desc: 'Tên lĩnh vực' },
  { name: 'TEN_KHACH_HANG', desc: 'Tên khách hàng (Bên A)' },
  { name: 'DIA_CHI_KHACH_HANG', desc: 'Địa chỉ khách hàng' },
  { name: 'DIEN_THOAI_KHACH_HANG', desc: 'Điện thoại khách hàng' },
  { name: 'TEN_CONG_TY', desc: 'Tên công ty (Bên B)' },
  { name: 'DIA_CHI_CONG_TY', desc: 'Địa chỉ công ty' },
  { name: 'DIEN_THOAI_CONG_TY', desc: 'Điện thoại công ty' },
  { name: 'EMAIL_CONG_TY', desc: 'Email công ty' },
  { name: 'MST_CONG_TY', desc: 'Mã số thuế công ty' },
  { name: 'STK_CONG_TY', desc: 'Tài khoản ngân hàng công ty' },
  { name: 'DAI_DIEN_CONG_TY', desc: 'Người đại diện công ty' },
  { name: 'BANG_GIA', desc: 'Bảng khối lượng và giá của báo giá' },
  { name: 'TONG_CONG', desc: 'Tổng giá trị hợp đồng (số)' },
  { name: 'TONG_CONG_CHU', desc: 'Tổng giá trị hợp đồng (bằng chữ)' },
  { name: 'GHI_CHU_VAT', desc: 'Câu "giá đã gồm VAT" (chỉ hiện khi báo giá đã gồm VAT)' },
  { name: 'TIEN_DO_THANH_TOAN', desc: 'Danh sách các đợt thanh toán kèm số tiền' },
  { name: 'TY_LE_TAM_UNG', desc: 'Tỷ lệ % của đợt thanh toán đầu tiên' },
  { name: 'SO_TIEN_TAM_UNG', desc: 'Số tiền của đợt thanh toán đầu tiên' },
  { name: 'THOI_GIAN_THUC_HIEN', desc: 'Thời gian thực hiện (ngày dự kiến và / hoặc chữ)' },
  { name: 'NGAY_KHOI_CONG', desc: 'Ngày khởi công dự kiến' },
  { name: 'NGAY_HOAN_THANH', desc: 'Ngày hoàn thành dự kiến' },
  { name: 'BAO_HANH', desc: 'Thời gian bảo hành' },
  { name: 'HIEU_LUC_BAO_GIA', desc: 'Số ngày hiệu lực của báo giá' },
];

export const VARIABLE_PATTERN = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** Tên các biến trong một mẫu mà hệ thống KHÔNG biết (gõ sai chính tả) */
export function unknownVariables(template: string): string[] {
  const known = new Set(CONTRACT_VARIABLES.map(v => v.name));
  const found = [...template.matchAll(VARIABLE_PATTERN)].map(m => m[1]);
  return [...new Set(found.filter(name => !known.has(name)))];
}

