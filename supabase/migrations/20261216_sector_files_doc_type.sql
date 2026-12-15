-- BIỂU MẪU HỒ SƠ: thêm cột "Loại hồ sơ". Chạy thủ công trong Supabase SQL Editor (sau 20261209_sector_files).
-- Chỉ THÊM 1 cột, không đụng dữ liệu cũ. Chạy lại không gây hại.
alter table public.sector_files add column if not exists doc_type text;
