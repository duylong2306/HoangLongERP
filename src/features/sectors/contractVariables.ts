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
  // Biến lấy từ Hồ Sơ cũ (giữ tên để mẫu hợp đồng cũ dùng được nguyên vẹn)
  { name: 'HANG_MUC', desc: 'Tên hạng mục đầu tiên của báo giá' },
  { name: 'DIA_DIEM', desc: 'Địa điểm (lấy địa chỉ khách hàng)' },
  { name: 'NGAY_KY_HĐ', desc: 'Ngày ký hợp đồng dạng dd/mm/yyyy' },
  { name: 'MST_KHACH_HANG', desc: 'Mã số thuế / CMND của khách hàng' },
  { name: 'DAI_DIEN_KHACH_HANG', desc: 'Người đại diện khách hàng (trống thì lấy tên khách hàng)' },
  { name: 'EMAIL_KHACH_HANG', desc: 'Email khách hàng' },
  { name: 'SO_TIEN_CONG_LAI', desc: 'Số tiền còn lại sau đợt thanh toán đầu tiên' },
];

/**
 * Tên cũ vẫn dùng được nhưng không hiện ở danh sách chọn: trùng nghĩa với biến ở trên
 * (ví dụ BANG_CHI_TIET_BÁO_GIÁ = BANG_GIA) hoặc là biến Hồ Sơ cũ mà báo giá mới không có dữ liệu
 * (khi đó hợp đồng để "……" cho người soạn tự điền).
 */
export const LEGACY_ALIASES: Record<string, string> = {
  'BANG_CHI_TIET_BÁO_GIÁ': 'BANG_GIA', DIA_DIEM_KY: 'DIA_DIEM', THOI_GIAN_BAO_HANH: 'BAO_HANH', QUY_MO_DIEN_TICH: 'CONG_TRINH',
};
export const LEGACY_BLANK_VARIABLES = [
  'STK_KHACH_HANG', 'CHUC_VU_KHACH_HANG', 'CHUC_VU_CONG_TY', 'LOAI_CAP_CONG_TRINH', 'LOAI_GIA_HOP_DONG',
  'GIA_TRI_BAO_LANH', 'GIA_TRI_BAO_HIEM', 'GIA_TRI_BAO_LANH_BAO_HANH', 'TI_LE_PHAT_CHAM',
];

export const VARIABLE_PATTERN = /\{\{\s*([^{}]*?)\s*\}\}/g;

/**
 * Biến dành riêng cho MẪU BẢN IN BÁO GIÁ (ngoài các biến của hợp đồng). Các biến KHOI_* là cả khối đã dựng sẵn
 * (chỉ in dòng nào có dữ liệu), dùng cho mẫu mặc định và có thể dùng lại trong mẫu riêng.
 */
export const QUOTE_EXTRA_VARIABLES: { name: string; desc: string }[] = [
  { name: 'SO_BAO_GIA', desc: 'Số báo giá' },
  { name: 'NGAY_BAO_GIA', desc: 'Ngày lập báo giá (dd/mm/yyyy)' },
  { name: 'NGUOI_LAP', desc: 'Người lập báo giá' },
  { name: 'KHOI_CONG_TY', desc: 'Khối thông tin công ty (tên, địa chỉ, MST, điện thoại...)' },
  { name: 'KHOI_KHACH_HANG', desc: 'Khối thông tin khách hàng và công trình' },
  { name: 'DIEU_KHOAN', desc: 'Khối điều khoản và tiến độ thanh toán' },
  { name: 'KHOI_VAT', desc: 'Dòng "giá đã bao gồm VAT" (chỉ hiện khi báo giá đã gồm VAT)' },
  { name: 'GHI_CHU', desc: 'Ghi chú của báo giá (kèm tiêu đề "Ghi chú")' },
  { name: 'KHOI_KY_TEN', desc: 'Khối ký tên Khách hàng / Đơn vị báo giá' },
];

/** Các biến chọn được trong mẫu bản in báo giá: biến riêng + biến chung với hợp đồng (trừ số hợp đồng) */
export const QUOTE_VARIABLES = [...QUOTE_EXTRA_VARIABLES, ...CONTRACT_VARIABLES.filter(v => v.name !== 'SO_HOP_DONG')];

/** Tên các biến trong một mẫu mà hệ thống KHÔNG biết (gõ sai chính tả) */
export function unknownVariables(template: string, kind: 'contract' | 'quote' = 'contract'): string[] {
  const list = kind === 'quote' ? QUOTE_VARIABLES : CONTRACT_VARIABLES;
  const known = new Set([...list.map(v => v.name), ...Object.keys(LEGACY_ALIASES), ...LEGACY_BLANK_VARIABLES]);
  const found = [...template.matchAll(VARIABLE_PATTERN)].map(m => m[1]);
  return [...new Set(found.filter(name => !known.has(name)))];
}
