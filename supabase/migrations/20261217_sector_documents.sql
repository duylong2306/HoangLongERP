-- MẪU SOẠN THẢO (báo giá, hợp đồng, pháp lý) và HỒ SƠ PHÁP LÝ SOẠN TỪ MẪU của lĩnh vực tự tạo.
-- Chạy thủ công trong Supabase SQL Editor. Chỉ TẠO MỚI 1 bảng, không đụng dữ liệu cũ. Chạy lại không gây hại.
-- CHƯA chạy thì ứng dụng vẫn bình thường: báo giá / hợp đồng dùng mẫu như trước, chỉ phần soạn mẫu báo chưa bật.
create table if not exists public.sector_documents (
  company_id       uuid not null references public.companies(id),
  id               text not null,
  kind             text not null check (kind in ('template', 'project')),   -- mẫu dùng chung | hồ sơ của một dự án
  doc_type         text not null check (doc_type in ('quote', 'contract', 'legal')),
  sector_key       text,                        -- mẫu dành cho lĩnh vực nào (null = mọi lĩnh vực)
  project_id       text,                        -- chỉ dùng khi kind = 'project'
  name             text not null default '',
  html             text not null default '',
  is_default       boolean not null default false,
  created_by_id    text,
  created_by_name  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (company_id, id)
);
create index if not exists sector_documents_kind_idx on public.sector_documents (company_id, kind, project_id);

-- Cô lập theo doanh nghiệp. Lưu ý: "ai được thêm / sửa / xóa" hiện chặn ở giao diện.
alter table public.sector_documents enable row level security;
drop policy if exists "tenant_isolation_sector_documents" on public.sector_documents;
create policy "tenant_isolation_sector_documents" on public.sector_documents
  for all to authenticated
  using (company_id = (auth.jwt() ->> 'company_id')::uuid)
  with check (company_id = (auth.jwt() ->> 'company_id')::uuid);
