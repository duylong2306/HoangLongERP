# Kế hoạch: lĩnh vực do công ty tự tạo

Cập nhật 08/12/2026. Trạng thái: **kế hoạch, chưa viết mã**.
Bản xem trước (số liệu giả): `docs/preview-bao-gia-da-nganh/`.

## 1. Nguyên tắc (chủ dự án chốt)

1. Giữ nguyên 3 lĩnh vực cứng (Xây dựng, Nội thất, Cơ khí), không ảnh hưởng công ty đang dùng.
2. Thêm menu **Phòng Dự Án Demo**: người dùng khởi tạo lĩnh vực và dự án mới trong đó.
3. Có script chuyển dữ liệu từ lĩnh vực cứng sang lĩnh vực tạo ở Demo.
4. Code gọn, dễ bảo trì. Xây dần.

## 2. Phòng Dự Án Demo

- Menu riêng, **tắt sẵn**, bật theo công ty và theo quyền.
- Lĩnh vực mới có mã riêng `lv_...`, khai trong bảng mới `sectors` (kèm `company_id`).
- Dự án demo nằm chung bảng `projects` (`type = lv_...`) để sau này không phải chép dữ liệu.
- ~~Lọc dự án demo khỏi màn cũ~~ → **bỏ (08/12/2026):** hiện chung; demo chỉ mở ở công ty `test`.
- Demo dùng cơ sở dữ liệu thật của môi trường đang chạy. Thử trên `lolo-dev` hoặc công ty `test`
  trước (xem `docs/moi-truong-thu-rieng.md`).

## 3. Kiểm kê dữ liệu khi chuyển (đọc từ `supabase/schema.sql`, chưa kiểm tra CSDL thật)

| Dữ liệu | Hiện gắn lĩnh vực bằng | Khi chuyển |
|---|---|---|
| `projects` | `type` | Đổi sang mã mới |
| `projects` | `kanban_column_id` | Đổi theo bảng ghép cột |
| `tasks` | `column_id` | Đổi theo bảng ghép cột (cần xác nhận ý nghĩa từng giá trị) |
| `kanban_columns` | `sector` | Không sửa dòng cũ; lĩnh vực mới có dòng riêng |
| `quotation_configs` | `sector` (`furniture`, `furniture_default`, `legal_furniture`, `interior`...) | Sao chép |
| `archived_quotes` | `sector` | **Không đổi** (xem mục 4) |
| Nhóm phân quyền | mã `projects_construction`... | Thêm quyền mới tương đương, không xóa quyền cũ |
| `tasks`, `receipts`, `payments`, `quotes`, `conversations`, `subcontractor_advances`, `project_permission_overrides` | `project_id` | **Không đổi** vì giữ nguyên ID dự án |
| ID dự án `proj_XD_`, `proj_NT_`, `proj_CK_` | tiền tố | **Không đổi**; không được suy lĩnh vực từ tiền tố |

Cần rà thêm: danh mục sản phẩm, định mức xây dựng, mẫu nhiệm vụ, dữ liệu trong `localStorage`.

### Kết quả kiểm kê thật (Hoàng Long, 08/12/2026)

Không ghi số tiền vào tài liệu này; số gốc để đối chiếu lấy lại bằng câu SQL ngay trước khi chuyển.

| Lĩnh vực | Dự án | Công việc | Hồ sơ báo giá | Cột Kanban |
|---|---|---|---|---|
| Xây dựng | 22 | 89 | 17 | 8 |
| Nội thất | 27 | 69 | 29 | 8 |
| Cơ khí | 11 | 33 | 10 | 7 |

Thầu phụ: 36 hồ sơ, không phải lĩnh vực, không chuyển.

- Không thấy: loại dự án lạ, dự án trỏ cột mất, báo giá lệch dự án, tiền tố ID lệch.
- 5 công việc trỏ cột không còn (Nội thất 3, Cơ khí 2).
- 2 dự án Nội thất có `status = 'col_bid'` (không phải trạng thái hợp lệ).
- Nhiều dự án ở cột HOÀN THÀNH nhưng trạng thái chưa "completed" (ít nhất 13 Nội thất, 2 Xây dựng).
  `isInDoneStage` đã tính đến việc này; **script không được tự sửa**.
- Cùng một mã cột mang nghĩa khác nhau giữa các lĩnh vực (`col_done` ở Xây dựng là NGHIỆM THU).
- Nhóm quyền: `projects_*` 7 nhóm; `quotes` (= Nội thất), `quotes_construction`, `quotes_mechanical` 5 nhóm.

**Quyết định thiết kế:** "Sao chép từ lĩnh vực cũ" trong Demo **giữ nguyên mã cột**. Khi đó script
không phải đổi `kanban_column_id` và `tasks.column_id`; chỉ cần bảng ghép nếu người dùng xóa cột.

**Thứ tự chuyển:** Cơ khí trước (ít dữ liệu, trạng thái khớp cột).

## 4. Báo giá cũ

Lĩnh vực mới ghi `legacy_key` (ví dụ `furniture`) nếu nhận dữ liệu từ lĩnh vực cũ. Màn tìm báo
giá của dự án tra cả mã mới lẫn `legacy_key`. Nhờ vậy báo giá cũ giữ nguyên, mở bằng màn cũ,
không bị tính lại.

## 5. Bước chuẩn bị trước khi viết script

| # | Việc | Kết quả |
|---|---|---|
| C1 | Kiểm kê trên CSDL thật bằng câu SQL chỉ đọc: đếm theo công ty, lĩnh vực, cột; tìm giá trị lạ, dự án trỏ cột không tồn tại | Báo cáo số liệu |
| C2 | Danh sách lĩnh vực chung trong mã; bỏ chỗ ngầm coi loại lạ là Nội thất/Xây dựng | Mã mới chạy được với `lv_...` |
| C3 | Test khóa số tiền 3 màn dự toán | Thước đối chiếu |
| C4 | Phòng Dự Án Demo: tạo lĩnh vực, cột Kanban, quyền, dự án | Có đích để chuyển tới |
| C5 | Bảng kiểm tính năng: lĩnh vực mới đã làm được mọi việc của lĩnh vực cũ chưa | Điều kiện cho phép chuyển |
| C6 | Màn ghép: cột cũ → cột mới, quyền cũ → quyền mới | Bảng ghép được lưu |
| C7 | Bảng nhật ký chuyển đổi (giá trị cũ của từng dòng) | Đường lui |

## 6. Yêu cầu với script chuyển

- Chạy **thử trước** (chỉ báo cáo sẽ đổi gì), rồi mới chạy thật.
- Bắt buộc lọc `company_id`; chuyển từng công ty, từng lĩnh vực.
- Trong một giao dịch: lỗi giữa chừng thì không đổi gì.
- Chạy lại không gây hại.
- Dừng nếu còn cột hoặc quyền chưa ghép.
- Ghi nhật ký giá trị cũ; có script hoàn tác. Hoàn tác không được đè lên thay đổi phát sinh sau đó
  mà không cảnh báo.
- Sau khi chạy: đối chiếu số dự án, công việc, tổng giá trị hợp đồng, công nợ trước và sau.
- Sao lưu CSDL trước khi chạy. Chủ dự án tự chạy.
- Chạy lúc vắng người; máy đang mở app phải tải lại, tránh bản nhớ tạm ghi đè dữ liệu cũ lên.

## 7. Cấu trúc mã

```
src/features/sectors/
  registry.ts        Kiểu dữ liệu, 3 lĩnh vực cũ khai sẵn, hàm tra cứu (không tự mặc định)
  customSectors.ts   Tên lĩnh vực tự tạo cho mọi màn
  DemoOffice.tsx     Menu Phòng Dự Án Demo (tải khi cần)
  wizard/            Mỗi bước khởi tạo một file
  engines/           unitPrice.ts, composition.ts, takeoff.ts (dùng lại src/lib/takeoffCalc.ts)
  __tests__/
```

- Truy cập dữ liệu vẫn qua `dbService` (theo `CLAUDE.md`).
- Dùng lại `ProjectKanbanBoard`, **không chép** thành bản thứ hai.
- Thay `if (sector === '...')` bằng thuộc tính khai trong danh sách lĩnh vực.
- Hàm tính tiền là hàm thuần, tách khỏi giao diện, có test.
- Không refactor phần ngoài phạm vi từng bước.

## 8. Chưa quyết

- ~~Ai được thấy Phòng Dự Án Demo~~ → **đã chốt 08/12/2026: chỉ quản trị.**
- Câu SQL kiểm kê (bước C1): `scripts/kiem-ke-du-lieu-linh-vuc.sql`, chờ kết quả chạy thật.
- ~~Dự án demo có tính vào báo cáo không~~ → **đã chốt 08/12/2026: có, hiện chung.**
- Ẩn Nghiệm thu/Thanh lý: tùy chọn theo công ty, mặc định giữ nguyên.
- ~~Bật/tắt theo công ty~~ → **đã chốt 08/12/2026:** phát triển ở công ty `test` trước, dùng ổn thì mở cho mọi công ty
  (đổi `DEMO_COMPANIES` trong `src/features/sectors/rollout.ts`).

## 9. Tiến độ

- **C1** kiểm kê dữ liệu Hoàng Long: xong (mục 3).
- **C2** (08/12/2026): đã có `src/features/sectors/registry.ts`; các chỗ chuyển tab, lọc báo giá,
  công cụ nhanh và cột Kanban suy từ **loại dự án** đã dùng chung, lĩnh vực lạ không bị coi là lĩnh vực cũ.
  Còn lại, làm cùng C4: bảng Kanban theo prop `sector` (tên phân hệ, phòng ban, loại khi tạo dự án),
  ô chọn và nhãn lĩnh vực ở Quản lý dự án và Phòng Giám đốc, `QuoteArchive`.
  Không đổi: mẫu in và màn dự toán (đọc theo lĩnh vực của báo giá cũ).
- **C3** (08/12/2026): `src/components/__tests__/estimatorMoneyLock.test.ts` chạy đúng mã trong 3 màn, không sửa màn.
  Phát hiện: `calculateItemPrice` ở Xây dựng và Nội thất cùng `handleConfigChange` ở cả 3 màn **không được giao
  diện gọi tới** (mã chết). Chỉ Cơ khí "bóc tách thép" còn dùng tỷ lệ %. Chưa xóa mã chết.
- **C4a** (08/12/2026): menu Phòng Dự Án Demo (chỉ quản trị), tạo/sửa lĩnh vực và cột Kanban.
  Cần chạy `supabase/migrations/20261208_sectors.sql`. Chặn "chỉ quản trị" mới ở giao diện.
  Chưa có: xóa/ẩn lĩnh vực, sửa quy trình tự động từng cột, tỷ lệ sao chép từ lĩnh vực cũ.
- **C4b** (08/12/2026): bảng dự án cho lĩnh vực tự tạo, dùng lại `ProjectKanbanBoard`. **Chủ dự án chốt:**
  dự án lĩnh vực mới **hiện chung** với 3 lĩnh vực cũ (không làm bộ lọc cách ly ở mục 2).
  **Quyền xem** (cùng ngày): cấp theo nhóm ở Phân Quyền Và Vai Trò, mã `projects_<mã lĩnh vực>`, tick riêng
  từng lĩnh vực; quản trị tạo/sửa. Chặn ở giao diện như các phân hệ khác.
  Chưa có: báo giá/hợp đồng cho lĩnh vực mới;
  Tổng quan và ô chọn lĩnh vực ở Quản lý dự án chưa liệt kê riêng lĩnh vực mới; xóa/ẩn lĩnh vực.
- **Báo giá bản đầu** (08/12/2026): `features/sectors/QuoteOffice.tsx`, cách tính "Đơn giá"
  (`engines/unitPrice.ts`), lưu vào `archived_quotes` với `sector` = mã `lv_...` (không cần SQL).
  Chiết khấu, VAT mặc định 0%; có ô "Giá đã bao gồm VAT" (`config.vatIncluded`), **hợp đồng làm sau phải đọc cờ này**.
  Quyền xem/lập báo giá cấp riêng theo nhóm (`quotes_lv_...`).
  Chưa có: duyệt, hợp đồng, nghiệm thu, thanh lý, bản in, cách tính "Bóc khối lượng" và "Cấu thành".
- **Duyệt và hợp đồng** (08/12/2026): duyệt báo giá → hợp đồng (`ContractView.tsx`, mẫu chung `contractTemplate.ts`),
  người duyệt theo Quyền Phê Duyệt như 3 lĩnh vực cũ. Hợp đồng đã duyệt tự tính vào Công Nợ Thu.
  Báo giá đổi sau khi soạn hợp đồng → bắt tạo lại. Chưa có: mẫu riêng cho từng lĩnh vực, bản in báo giá, nghiệm thu, thanh lý.
- **Bản in báo giá** (08/12/2026): `quoteTemplate.ts` + `QuotePrintView.tsx` (in / lưu PDF, xuất Word), dựng từ bản đã lưu;
  ô "Ghi chú" được in. Chưa có: logo, mẫu riêng cho từng lĩnh vực.
- **Hồ sơ pháp lý + Thư viện biểu mẫu** (08/12/2026, `features/sectors/files/`): **chủ dự án chốt lĩnh vực mới KHÔNG có
  Nghiệm thu, Thanh lý.** Tải lên / xem nhanh (ảnh, PDF) / tải về theo "Hồ sơ cần lưu" của lĩnh vực; thay bản mới giữ bản cũ;
  thư viện chung của công ty, chỉ quản trị sửa. Cần SQL `20261209_sector_files.sql` (kho tệp RIÊNG TƯ, 20 MB/tệp).
  Chưa có: thư viện mẫu do LoLo cấp cho mọi công ty; xóa dự án không xóa tệp đã tải.

