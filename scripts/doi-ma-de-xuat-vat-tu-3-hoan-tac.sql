-- ĐỔI MÃ ĐỀ XUẤT VẬT TƯ — HOÀN TÁC (chỉ chạy khi muốn trả lại mã cũ sau bước 2; chỉ Hoàng Long).
begin;

update public.purchase_orders o
set proposal_code = m.old_code,
    notes = case when o.notes is null then null else replace(o.notes, m.new_code, m.old_code) end
from public.material_code_rename_map m
where m.company_id = '00000000-0000-0000-0000-000000000001' and m.applied_at is not null
  and o.company_id = m.company_id and o.proposal_id = m.proposal_id and o.proposal_code = m.new_code;

update public.supplier_returns s
set proposal_code = m.old_code
from public.material_code_rename_map m
where m.company_id = '00000000-0000-0000-0000-000000000001' and m.applied_at is not null
  and s.company_id = m.company_id and s.proposal_id = m.proposal_id and s.proposal_code = m.new_code;

update public.material_proposals p
set code = m.old_code
from public.material_code_rename_map m
where m.company_id = '00000000-0000-0000-0000-000000000001' and m.applied_at is not null
  and p.company_id = m.company_id and p.id = m.proposal_id and p.code = m.new_code;

update public.project_events e
set obj_name = x.old_obj_name, text = x.old_text, detail = x.old_detail
from public.material_code_rename_events x
where x.company_id = '00000000-0000-0000-0000-000000000001' and x.applied_at is not null
  and e.company_id = x.company_id and e.id = x.event_id;

update public.material_code_rename_events set applied_at = null where company_id = '00000000-0000-0000-0000-000000000001';
update public.material_code_rename_map    set applied_at = null where company_id = '00000000-0000-0000-0000-000000000001';

commit;
