-- Ngày giờ hoàn thành dự án (ghi khi kéo thẻ vào cột Kanban có bật "Ghi ngày hoàn thành dự án").
-- PHẢI CHẠY TRƯỚC khi đưa bản ứng dụng mới lên, nếu không việc lưu thẻ vào cột đó sẽ báo lỗi.
-- Chạy lại nhiều lần vẫn an toàn.
alter table public.projects add column if not exists completed_at timestamptz;
