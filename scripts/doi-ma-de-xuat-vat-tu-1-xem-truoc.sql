-- ĐỔI MÃ ĐỀ XUẤT VẬT TƯ BỊ TRÙNG — BƯỚC 1: LẬP DANH SÁCH ĐỔI (chỉ Hoàng Long).
-- Bước này CHƯA sửa dữ liệu đề xuất / đơn hàng / nhật ký, chỉ ghi vào 2 bảng nháp để bước 2 dùng đúng danh sách đã xem.
-- Chạy cả tệp trong Supabase SQL Editor. Chạy lại được nhiều lần (chỉ làm mới phần chưa áp dụng).
--
-- Quy tắc: đề xuất cùng "mã gốc" (mã bỏ hậu tố -MUA / -TNCC) được đánh số theo thứ tự lập: <mã gốc>-01, -02…
-- Cặp -MUA / -TNCC lập cùng một lần (cùng thời điểm) dùng chung một số. Mã gốc chỉ có 1 lần lập thì giữ nguyên.

begin;

create table if not exists public.material_code_rename_map (
  proposal_id text primary key,
  company_id  uuid not null,
  old_code    text not null,
  new_code    text not null,
  old_base    text not null,
  new_base    text not null,
  created_at  timestamptz,
  applied_at  timestamptz
);
create table if not exists public.material_code_rename_events (
  event_id     uuid primary key,
  company_id   uuid not null,
  proposal_id  text not null,
  from_str     text not null,   -- chuỗi mã cũ cần thay trong dòng nhật ký
  to_str       text not null,
  old_obj_name text,            -- giữ nguyên bản để hoàn tác
  old_text     text,
  old_detail   text,
  applied_at   timestamptz
);
-- Bật RLS và KHÔNG tạo policy: ứng dụng (và doanh nghiệp khác) không đọc / ghi được 2 bảng nháp này.
alter table public.material_code_rename_map enable row level security;
alter table public.material_code_rename_events enable row level security;
revoke all on public.material_code_rename_map, public.material_code_rename_events from anon, authenticated;

delete from public.material_code_rename_events where company_id = '00000000-0000-0000-0000-000000000001' and applied_at is null;
delete from public.material_code_rename_map    where company_id = '00000000-0000-0000-0000-000000000001' and applied_at is null;

-- 1) Danh sách đề xuất cần đổi mã
with p as (
  select id, code, created_at::timestamptz as at,
         regexp_replace(code, '(-MUA|-TNCC)$', '') as stem,
         coalesce(substring(code from '(-MUA|-TNCC)$'), '') as suffix
  from public.material_proposals
  where company_id = '00000000-0000-0000-0000-000000000001' and coalesce(code, '') <> ''
),
k as (
  -- mã đã có số thứ tự (kiểu mới): kết thúc bằng "-<năm hoặc ngày>-<2..3 số>"
  select p.*,
         (stem ~ '-(20[0-9]{2}|20[0-9]{6})-[0-9]{2,3}$') as numbered
  from p
),
b as (
  select k.*,
         case when numbered then regexp_replace(stem, '-[0-9]{2,3}$', '') else stem end as base
  from k
),
totals as (   -- số LẦN LẬP của mỗi mã gốc
  select base, count(distinct case when numbered then stem else at::text end) as requests
  from b group by base
),
used as (     -- số thứ tự lớn nhất đã dùng (đề xuất đang có + đơn mua còn ghi mã)
  select base, max(seq) as max_seq from (
    select base, substring(stem from '-([0-9]{2,3})$')::int as seq from b where numbered
    union all
    select regexp_replace(s, '-[0-9]{2,3}$', ''), substring(s from '-([0-9]{2,3})$')::int
    from (select regexp_replace(proposal_code, '(-MUA|-TNCC)$', '') as s from public.purchase_orders
          where company_id = '00000000-0000-0000-0000-000000000001') o
    where s ~ '-(20[0-9]{2}|20[0-9]{6})-[0-9]{2,3}$'
  ) x group by base
),
r as (
  select b.id, b.code, b.base, b.suffix, b.at,
         coalesce(u.max_seq, 0) + dense_rank() over (partition by b.base order by b.at) as n
  from b
  join totals t on t.base = b.base and t.requests > 1
  left join used u on u.base = b.base
  where not b.numbered
)
insert into public.material_code_rename_map (proposal_id, company_id, old_code, new_code, old_base, new_base, created_at)
select id, '00000000-0000-0000-0000-000000000001', code,
       base || '-' || (case when n < 10 then '0' || n else n::text end) || suffix,
       base,
       base || '-' || (case when n < 10 then '0' || n else n::text end),
       at
from r
on conflict (proposal_id) do nothing;

-- 2) Dòng nhật ký gắn lại được CHẮC CHẮN: a) có ghi mã đơn mua của đề xuất; b) dòng "lập đề xuất" đúng thời điểm lập
with m as (
  select * from public.material_code_rename_map
  where company_id = '00000000-0000-0000-0000-000000000001' and applied_at is null
),
e as (
  select * from public.project_events
  where company_id = '00000000-0000-0000-0000-000000000001'
),
by_order as (
  select distinct on (e.id) e.id as event_id, m.proposal_id, m.old_code as from_str, m.new_code as to_str,
         e.obj_name, e.text, e.detail
  from e
  join m on (e.obj_name = m.old_code or position(m.old_code in e.text) > 0)
  join public.purchase_orders o
    on o.company_id = m.company_id and o.proposal_id = m.proposal_id
   -- mã đơn phải đứng trọn (sau nó không còn chữ số) để PO-…-1 không khớp nhầm PO-…-10
   and (e.text || ' ' || coalesce(e.detail, '')) ~ (o.id || '($|[^0-9])')
  order by e.id, m.proposal_id
),
by_create as (
  select distinct on (e.id) e.id as event_id, m.proposal_id, m.old_base as from_str, m.new_base as to_str,
         e.obj_name, e.text, e.detail
  from e
  join m on starts_with(e.text, 'Đề xuất vật tư ' || m.old_base)
        and e.created_at between m.created_at - interval '1 minute' and m.created_at + interval '2 minutes'
  where not exists (select 1 from by_order x where x.event_id = e.id)
  order by e.id, abs(extract(epoch from (e.created_at - m.created_at)))
)
insert into public.material_code_rename_events (event_id, company_id, proposal_id, from_str, to_str, old_obj_name, old_text, old_detail)
select event_id, '00000000-0000-0000-0000-000000000001', proposal_id, from_str, to_str, obj_name, text, detail
from (select * from by_order union all select * from by_create) z
on conflict (event_id) do nothing;

commit;

-- KẾT QUẢ XEM TRƯỚC (1 dòng)
with m as (
  select * from public.material_code_rename_map
  where company_id = '00000000-0000-0000-0000-000000000001' and applied_at is null
)
select
  (select count(*) from m)                                    as so_de_xuat_se_doi,
  (select count(distinct old_base) from m)                    as so_ma_goc,
  -- phải bằng 0: mã mới trùng nhau, hoặc trùng với mã đang có của đề xuất khác
  (select count(*) from (select new_code from m group by new_code having count(*) > 1) d)
  + (select count(*) from m join public.material_proposals p
       on p.company_id = m.company_id and p.code = m.new_code and p.id <> m.proposal_id) as trung_sau_khi_doi,
  (select count(*) from public.purchase_orders o join m
       on o.company_id = m.company_id and o.proposal_id = m.proposal_id and o.proposal_code = m.old_code) as don_mua_doi_theo,
  (select count(*) from public.material_code_rename_events
     where company_id = '00000000-0000-0000-0000-000000000001' and applied_at is null) as dong_nhat_ky_gan_lai,
  (select count(*) from public.project_events e
     where e.company_id = '00000000-0000-0000-0000-000000000001'
       and e.obj_name in (select old_code from m union select old_base from m)
       and not exists (select 1 from public.material_code_rename_events x where x.event_id = e.id)) as dong_nhat_ky_giu_ma_cu,
  (select string_agg(old_code || ' → ' || new_code, '; ' order by new_code)
     from (select * from m order by new_code limit 8) s)       as vi_du;
