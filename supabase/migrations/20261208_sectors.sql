-- LĨNH VỰC DO CÔNG TY TỰ TẠO (Phòng Dự Án Demo). Kế hoạch: docs/ke-hoach-linh-vuc-tuy-tao.md
-- Chạy thủ công trong Supabase SQL Editor. Chỉ TẠO BẢNG MỚI, không đụng dữ liệu cũ. Chạy lại không gây hại.
-- CHƯA chạy thì ứng dụng vẫn bình thường, chỉ màn Demo báo chưa tạo được lĩnh vực (xem dbService.sectors).
-- Cột Kanban của lĩnh vực mới lưu ở bảng kanban_columns sẵn có (sector = mã lĩnh vực).
create table if not exists public.sectors (
  company_id  uuid not null references public.companies(id),
  key         text not null check (key like 'lv\_%'),   -- không bao giờ trùng 3 lĩnh vực cũ
  name        text not null,
  abbr        text not null,
  definition  jsonb not null default '{}'::jsonb,       -- cách tính, tỷ lệ, hồ sơ cần lưu, lĩnh vực gốc
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (company_id, key)
);

-- Cô lập theo doanh nghiệp (cùng mẫu các bảng khác). Lưu ý: quyền "chỉ quản trị" hiện chặn ở giao diện.
alter table public.sectors enable row level security;
drop policy if exists "tenant_isolation_sectors" on public.sectors;
create policy "tenant_isolation_sectors" on public.sectors
  for all to authenticated
  using (company_id = (auth.jwt() ->> 'company_id')::uuid)
  with check (company_id = (auth.jwt() ->> 'company_id')::uuid);
