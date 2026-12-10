# Bảng kiểm tính năng (C5): lĩnh vực mới đã làm được việc của lĩnh vực cũ chưa

Lập ngày 09/12/2026 bằng cách **đọc mã** (không chạy trên dữ liệu thật). Kế hoạch gốc: `ke-hoach-linh-vuc-tuy-tao.md`.
Mục đích: quyết định lúc nào được chuyển một công ty từ lĩnh vực cũ (Xây dựng, Nội thất, Cơ khí) sang lĩnh vực tự tạo.

**Kết luận: chưa đủ điều kiện chuyển công ty nào.** Còn thiếu công cụ chuyển (F3–F5).

Ký hiệu: ✅ đã có · 🟡 có một phần · ❌ chưa có · ➖ bỏ có chủ ý.
Cột "Chặn chuyển": **Chặn** = phải xong trước khi chuyển; **Nên** = nên xong, công ty chấp nhận thì chuyển trước; **Sau** = làm lúc nào cũng được.

## A. Bảng dự án

| # | Tính năng lĩnh vực cũ | Lĩnh vực mới | Chặn chuyển | Ghi chú |
|---|---|---|---|---|
| A1 | Tên, ký hiệu, cột Kanban (thêm, xóa, sắp xếp) | ✅ | | Cột đang có dự án thì không cho xóa. Sao chép từ lĩnh vực cũ giữ nguyên mã cột |
| A2 | Bảng Kanban: thẻ, kéo thả, bộ lọc, công việc | ✅ | | Dùng lại `ProjectKanbanBoard`, không có bản sao thứ hai |
| A3 | Quy trình tự động theo cột (giao việc, duyệt, công việc con, đổi trạng thái) | 🟡 | Nên | Cùng bảng nên dùng được, **nhưng chưa ai kiểm bằng mắt cho lĩnh vực mới**. Tùy chọn "hồ sơ nghiệm thu / thanh lý" trong quy trình sẽ tạo công việc nhưng không có màn tương ứng |
| A4 | Gợi ý công việc theo lĩnh vực (`getAISuggestions`) | ❌ | Sau | Hiện để trống, không mượn gợi ý của lĩnh vực khác |
| A5 | Phân quyền xem bảng theo nhóm | ✅ | | Dòng "Phòng Dự Án Demo: <tên>"; thao tác trên thẻ theo Quyền Dự Án (dùng chung) |
| A6 | Mã dự án gắn ký hiệu lĩnh vực | ➖ | | Không cần: mã dự án không dùng để suy lĩnh vực |

## B. Hiển thị ở các màn khác

| # | Tính năng | Lĩnh vực mới | Chặn chuyển | Ghi chú |
|---|---|---|---|---|
| B1 | Phòng Giám Đốc, Tổng quan, Việc của tôi | ✅ | | Dự án nằm chung bảng `projects`; tên lĩnh vực lấy từ danh sách tự tạo |
| B2 | Kế toán: Công nợ Thu, công nợ, phiếu thu chi | ✅ | | Không phụ thuộc lĩnh vực. Cột "Lĩnh vực" ghi tên lĩnh vực mới |
| B3 | Chat nhóm dự án, thông báo, nhật ký dự án | ✅ | | Không phụ thuộc lĩnh vực (đọc mã, chưa thử) |
| B4 | Xuất Excel nhật ký, nhãn lĩnh vực | ✅ | | |

## C. Báo giá

| # | Tính năng lĩnh vực cũ | Lĩnh vực mới | Chặn chuyển | Ghi chú |
|---|---|---|---|---|
| C1 | Lập, lưu, sửa báo giá gắn dự án | ✅ | | Cách tính "Đơn giá": số lượng × kích thước × đơn giá; chiết khấu, VAT, "đã gồm VAT" |
| C2 | Cách tính **Cấu thành** (vật tư + hao hụt + tỷ lệ chi phí) | ✅ | | Mỗi dòng có hao hụt riêng; nhân công, chi phí chung, lợi nhuận theo báo giá; bản in không hiện giá vốn. Chưa có bộ cấu thành mẫu. Chưa thử trên app thật |
| C3 | Cách tính **Bóc khối lượng** (Xây dựng) | 🟡 | Nên | Đã có Phần → Hạng mục → Dòng đo, vật tư / nhân công / hệ số, không làm tròn (màn cũ làm tròn). **Chưa có**: lấy khối lượng của hạng mục khác, mẫu bóc tách, chọn đơn giá từ danh mục, nhập/xuất Excel, khái toán theo m², chốt báo giá cuối. Chưa thử trên app thật |
| C4 | Danh mục sản phẩm / vật tư và đơn giá (Nội thất), định mức (Xây dựng) | ❌ | Nên | Hiện gõ tay từng dòng |
| C5 | Tạo nhanh khách hàng ngay khi lập báo giá | ➖ | | Khách lấy từ dự án |
| C6 | Sửa logo, địa chỉ công ty riêng cho từng báo giá | ❌ | Sau | Lấy từ Cài Đặt Hệ Thống |
| C7 | Ảnh minh họa từng dòng (Nội thất, Cơ khí) | ❌ | Sau | |
| C8 | Xuất Excel báo giá / bóc tách | ❌ | Sau | |
| C9 | Duyệt báo giá theo Quyền Phê Duyệt | ✅ | | Chặn duyệt bản đã bị người khác sửa |
| C10 | Bản in báo giá, in / PDF / Word | ✅ | | Mẫu chung, ô Ghi chú được in |
| C11 | **Sửa mẫu** báo giá, hợp đồng theo lĩnh vực (bảng `quotation_configs`) | ❌ | Nên | Công ty đã chỉnh mẫu riêng sẽ mất khi chuyển. Cần hỏi công ty có chỉnh mẫu không |

## D. Hợp đồng và hồ sơ

| # | Tính năng lĩnh vực cũ | Lĩnh vực mới | Chặn chuyển | Ghi chú |
|---|---|---|---|---|
| D1 | Hợp đồng: tạo từ báo giá, sửa, duyệt, in, Word, vào Công nợ Thu | ✅ | | Mẫu chung. Nhiều hợp đồng của một dự án cộng dồn (có cảnh báo) |
| D2 | Nghiệm thu, Thanh lý | ➖ | | **Chủ dự án chốt bỏ.** Thay bằng Hồ sơ pháp lý |
| D3 | Hồ sơ pháp lý (bản in tự sinh + duyệt) | ➖ | | Thay bằng kho tệp: tải lên, xem nhanh, thay bản mới giữ bản cũ |
| D4 | Thư viện biểu mẫu | ✅ | | Của từng công ty; chỉ quản trị sửa. Chưa có mẫu do LoLo cấp |

## E. Tra cứu và quản lý hồ sơ

| # | Tính năng lĩnh vực cũ | Lĩnh vực mới | Chặn chuyển | Ghi chú |
|---|---|---|---|---|
| E1 | "Lưu trữ hồ sơ": danh sách mọi báo giá, hợp đồng, tìm kiếm, lọc | ❌ | Nên | Mới chỉ xem theo từng dự án |
| E2 | Menu riêng "Hồ Sơ <lĩnh vực>" trong Thư Viện | 🟡 | Sau | Vào từ nút "Báo giá & hồ sơ" trên bảng dự án |
| E3 | Xóa báo giá lập nhầm | ❌ | Nên | Hiện không có nút xóa |
| E4 | Phân quyền hồ sơ theo nhóm | ✅ | | Dòng "Hồ sơ Demo: <tên>" |

## F. Chuyển dữ liệu

| # | Việc | Trạng thái | Chặn chuyển | Ghi chú |
|---|---|---|---|---|
| F1 | **Báo giá cũ vẫn hiện sau khi dự án đổi sang lĩnh vực mới** | ✅ | | Lĩnh vực sao chép từ lĩnh vực cũ (`legacyKey`): màn mới liệt kê hồ sơ cũ (chỉ xem, mở ở màn cũ); bảng dự án và công việc tính cả hợp đồng cũ. **Script chuyển (F5) phải bảo đảm lĩnh vực đích có đúng `legacyKey`**. Chưa thử trên app thật |
| F2 | **Mở được hợp đồng, nghiệm thu, thanh lý, hồ sơ pháp lý cũ bằng màn cũ** | 🟡 | Nên | Qua nút "Mở ở màn cũ" (người không phải quản trị / văn phòng / kỹ thuật chỉ thấy hồ sơ do mình lập, như trước). Nút trên thẻ dự án, công việc vẫn mở màn mới. Cần thử trên app thật |
| F3 | Màn ghép cột cũ → mới, quyền cũ → mới (C6) | ❌ | **Chặn** | Quyền `projects_*`, `quotes*` cần ghép sang `projects_lv_*`, `quotes_lv_*` |
| F4 | Nhật ký giá trị cũ, hoàn tác (C7) | ❌ | **Chặn** | |
| F5 | Script chuyển có chạy thử, giao dịch, đối chiếu tiền | ❌ | **Chặn** | Làm sau F1 đến F4 |
| F6 | Kiểm kê dữ liệu thật (C1) | ✅ | | Hoàng Long: 22 + 27 + 11 dự án |
| F7 | Khóa số tiền 3 màn dự toán bằng test (C3) | ✅ | | `estimatorMoneyLock.test.ts` |

## G. Quản lý lĩnh vực

| # | Tính năng | Trạng thái | Chặn chuyển | Ghi chú |
|---|---|---|---|---|
| G1 | Sửa tên, cột, cách tính, hồ sơ cần lưu | ✅ | | |
| G2 | Ngừng dùng / ẩn / xóa lĩnh vực | ❌ | Nên | Có trường `active` nhưng chưa có nút |
| G3 | Mở Phòng Dự Án Demo cho mọi công ty | ❌ | | Hiện chỉ công ty `test` (`rollout.ts`). Chỉ mở khi chủ dự án nói |

## Điều kiện chuyển từng lĩnh vực

| Lĩnh vực | Quy mô (Hoàng Long) | Còn chặn | Khuyến nghị |
|---|---|---|---|
| Cơ khí | 11 dự án, 10 báo giá | F3–F5 | **Chuyển đầu tiên** khi xong các mục chặn; ít dữ liệu nhất |
| Nội thất | 27 dự án, 29 báo giá | F3–F5, (C4) | Sau Cơ khí |
| Xây dựng | 22 dự án, 17 báo giá | F3–F5, (C3 phần còn thiếu) | Cuối cùng: cần "Bóc khối lượng" |

## Thứ tự làm đề xuất

1. ~~F1: hồ sơ cũ vẫn xem được sau khi chuyển~~ (xong 10/12/2026).
2. ~~C2 Cấu thành~~ (xong 10/12/2026).
3. **F3 màn ghép (C6)**, rồi **F4 nhật ký và hoàn tác (C7)**.
4. **F5 script chuyển**, thử trước trên công ty `test`.
5. Phần còn thiếu của C3 (cho Xây dựng), C4, C11, E1, E3, G2.

## Chưa kiểm bằng mắt trên app thật

Bảng này dựa trên đọc mã và test tự động. Những phần sau chưa ai thử trên môi trường có đăng nhập: bảng dự án lĩnh vực mới
và quy trình tự động theo cột (A3), phân quyền theo nhóm lưu và giữ được sau khi tải lại (A5, E4), duyệt hợp đồng
đổi đúng Công Nợ Thu (D1), tải lên, xem nhanh và tải về hồ sơ pháp lý (D3, D4).
