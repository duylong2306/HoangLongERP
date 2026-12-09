-- HỒ SƠ PHÁP LÝ của dự án + THƯ VIỆN BIỂU MẪU chung của công ty (lĩnh vực tự tạo).
-- Chạy thủ công trong Supabase SQL Editor. Chỉ TẠO MỚI (1 bảng, 1 kho tệp), không đụng dữ liệu cũ. Chạy lại không gây hại.
-- CHƯA chạy thì ứng dụng vẫn bình thường, chỉ tab "Hồ sơ pháp lý" / "Thư viện biểu mẫu" báo chưa bật.
create table if not exists public.sector_files (
  company_id       uuid not null references public.companies(id),
  id               text not null,
  scope            text not null check (scope in ('project', 'library')),
  project_id       text,                        -- chỉ dùng khi scope = 'project'
  sector_key       text,                        -- mẫu thư viện dành cho lĩnh vực nào (null = dùng chung)
  title            text not null default '',    -- tên hồ sơ cần lưu / tên biểu mẫu
  note             text,
  file_name        text not null,
  path             text not null,               -- đường dẫn trong kho tệp, bắt đầu bằng company_id
  size             bigint not null default 0,
  mime             text,
  uploaded_by_id   text,
  uploaded_by_name text,
  created_at       timestamptz not null default now(),
  primary key (company_id, id)
);
create index if not exists sector_files_project_idx on public.sector_files (company_id, scope, project_id);

-- Cô lập theo doanh nghiệp. Lưu ý: "ai được tải lên / xóa" hiện chặn ở giao diện.
alter table public.sector_files enable row level security;
drop policy if exists "tenant_isolation_sector_files" on public.sector_files;
create policy "tenant_isolation_sector_files" on public.sector_files
  for all to authenticated
  using (company_id = (auth.jwt() ->> 'company_id')::uuid)
  with check (company_id = (auth.jwt() ->> 'company_id')::uuid);

-- Kho tệp RIÊNG TƯ (khác các kho ảnh): chỉ mở được bằng đường dẫn tạm do người đã đăng nhập xin. Tối đa 20 MB/tệp.
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-files', 'project-files', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = 20971520;

-- Thư mục gốc của đường dẫn phải đúng công ty của người đăng nhập
drop policy if exists project_files_tenant_select on storage.objects;
create policy project_files_tenant_select on storage.objects for select to authenticated
  using (bucket_id = 'project-files' and (storage.foldername(name))[1] = (auth.jwt() ->> 'company_id'));
drop policy if exists project_files_tenant_insert on storage.objects;
create policy project_files_tenant_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and (storage.foldername(name))[1] = (auth.jwt() ->> 'company_id'));
drop policy if exists project_files_tenant_delete on storage.objects;
create policy project_files_tenant_delete on storage.objects for delete to authenticated
  using (bucket_id = 'project-files' and (storage.foldername(name))[1] = (auth.jwt() ->> 'company_id'));
