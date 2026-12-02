-- ĐỔI MÃ ĐỀ XUẤT VẬT TƯ BỊ TRÙNG — BƯỚC 2: ÁP DỤNG (chỉ Hoàng Long).
-- Chỉ chạy sau khi bước 1 cho "trung_sau_khi_doi = 0". Nên chạy ngoài giờ làm việc: người đang mở sẵn một đề xuất rồi bấm lưu
-- sẽ ghi mã cũ trở lại. Cả tệp là một giao dịch: lỗi giữa chừng thì không đổi gì.

begin;

-- Chốt an toàn: còn mã mới bị trùng thì dừng ngay
do $$
begin
  if exists (
    select 1 from public.material_code_rename_map m
    join public.material_proposals p on p.company_id = m.company_id and p.code = m.new_code and p.id <> m.proposal_id
    where m.company_id = '00000000-0000-0000-0000-000000000001' and m.applied_at is null
  ) or exists (
    select 1 from public.material_code_rename_map
    where company_id = '00000000-0000-0000-0000-000000000001' and applied_at is null
    group by new_code having count(*) > 1
  ) then
    raise exception 'Mã mới bị trùng — chạy lại bước 1 và kiểm tra trước khi áp dụng.';
  end if;
end $$;

-- Đơn mua hàng: mã đề xuất nguồn + ghi chú "Từ đề xuất …"
update public.purchase_orders o
set proposal_code = m.new_code,
    notes = case when o.notes is null then null else replace(o.notes, m.old_code, m.new_code) end
from public.material_code_rename_map m
where m.company_id = '00000000-0000-0000-0000-000000000001' and m.applied_at is null
  and o.company_id = m.company_id and o.proposal_id = m.proposal_id and o.proposal_code = m.old_code;

-- Chứng từ trả hàng nhà cung cấp
update public.supplier_returns s
set proposal_code = m.new_code
from public.material_code_rename_map m
where m.company_id = '00000000-0000-0000-0000-000000000001' and m.applied_at is null
  and s.company_id = m.company_id and s.proposal_id = m.proposal_id and s.proposal_code = m.old_code;

-- Đề xuất vật tư (không đụng updated_at: đề xuất đã hủy vẫn đếm đúng 30 ngày)
update public.material_proposals p
set code = m.new_code
from public.material_code_rename_map m
where m.company_id = '00000000-0000-0000-0000-000000000001' and m.applied_at is null
  and p.company_id = m.company_id and p.id = m.proposal_id and p.code = m.old_code;

-- Nhật ký dự án (chỉ các dòng đã xác định chắc chắn ở bước 1)
update public.project_events e
set obj_name = replace(x.old_obj_name, x.from_str, x.to_str),
    text     = replace(x.old_text,     x.from_str, x.to_str),
    detail   = replace(x.old_detail,   x.from_str, x.to_str)
from public.material_code_rename_events x
where x.company_id = '00000000-0000-0000-0000-000000000001' and x.applied_at is null
  and e.company_id = x.company_id and e.id = x.event_id;

update public.material_code_rename_events set applied_at = now()
where company_id = '00000000-0000-0000-0000-000000000001' and applied_at is null;

update public.material_code_rename_map m set applied_at = now()
from public.material_proposals p
where m.company_id = '00000000-0000-0000-0000-000000000001' and m.applied_at is null
  and p.company_id = m.company_id and p.id = m.proposal_id and p.code = m.new_code;

commit;

-- KIỂM TRA: cả 2 cột phải bằng 0
select
  (select count(*) from (
     select code from public.material_proposals
     where company_id = '00000000-0000-0000-0000-000000000001'
     group by code having count(*) > 1) d) as ma_con_trung,
  (select count(*) from public.purchase_orders o
     join public.material_proposals p on p.company_id = o.company_id and p.id = o.proposal_id
     where o.company_id = '00000000-0000-0000-0000-000000000001'
       and o.proposal_code is distinct from p.code
       and p.id in (select proposal_id from public.material_code_rename_map)) as don_mua_lech_ma;
