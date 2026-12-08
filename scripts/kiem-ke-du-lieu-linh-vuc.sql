-- =============================================================================
-- KIỂM KÊ DỮ LIỆU THEO LĨNH VỰC (bước C1, xem docs/ke-hoach-linh-vuc-tuy-tao.md)
--
-- CHỈ ĐỌC: toàn bộ là SELECT, không sửa / xóa / tạo gì.
-- Dùng: dán cả file vào Supabase > SQL Editor > Run. Ra MỘT bảng, tải về CSV được.
-- Không xuất tên khách hàng, tên dự án hay thông tin cá nhân; chỉ số lượng, mã và tên cột Kanban.
--
-- Phạm vi mặc định: công ty Hoàng Long. Muốn xem MỌI công ty, đổi dòng trong "pham_vi"
-- thành:  select null::uuid as company_id
-- =============================================================================
with pham_vi as (
  select '00000000-0000-0000-0000-000000000001'::uuid as company_id
),

-- Danh sách công ty và dữ liệu nằm trong phạm vi -------------------------------
cty as (
  select c.id, c.slug from public.companies c, pham_vi v
  where v.company_id is null or c.id = v.company_id
),
du_an as (select p.* from public.projects p         join cty on cty.id = p.company_id),
viec  as (select t.* from public.tasks t            join cty on cty.id = t.company_id),
bg    as (select a.* from public.archived_quotes a  join cty on cty.id = a.company_id),
-- Ghép công việc với dự án (khóa dự án là cặp company_id + id)
viec_du_an as (
  select v.company_id, v.id, v.project_id, v.column_id, d.id as du_an_id, d.type
  from viec v left join du_an d on d.company_id = v.company_id and d.id = v.project_id
),

-- Cột Kanban đã lưu ------------------------------------------------------------
cot_luu as (
  select k.company_id, k.sector, e.value->>'id' as col_id, e.value->>'name' as col_name, e.ordinality as thu_tu
  from public.kanban_columns k
  join cty on cty.id = k.company_id
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(k.columns) = 'array' then k.columns else '[]'::jsonb end
  ) with ordinality as e(value, ordinality)
),
-- Cột đang CÓ HIỆU LỰC: cột đã lưu; lĩnh vực chưa lưu thì app dùng 7 cột mặc định
cot as (
  select company_id, sector, col_id, col_name from cot_luu
  union all
  select cty.id, s.sector, d.col_id, d.col_id || ' (mặc định)'
  from cty
  cross join (values ('construction'), ('furniture'), ('mechanical')) as s(sector)
  cross join (values ('col_design'), ('col_bid'), ('col_waiting'), ('col_active'),
                     ('col_accept'), ('col_fix'), ('col_done')) as d(col_id)
  where not exists (select 1 from cot_luu x where x.company_id = cty.id and x.sector = s.sector)
),

ket_qua as (

  -- 01. Số dự án và tổng giá trị hợp đồng theo lĩnh vực (số gốc để đối chiếu sau khi chuyển)
  select '01. Dự án theo lĩnh vực' as phan, company_id, coalesce(type, '(trống)') as linh_vuc,
         'trạng thái: ' || coalesce(status, '(trống)') as muc,
         count(*)::numeric as so_luong, sum(coalesce(contract_value, 0))::text as ghi_chu
  from du_an group by company_id, type, status

  union all
  -- 02. BẤT THƯỜNG: loại dự án ngoài 3 lĩnh vực
  select '02. Loại dự án lạ / general / trống', company_id, coalesce(type, '(trống)'), 'dự án',
         count(*), left(string_agg(id, ', ' order by id), 300)
  from du_an where type is null or type not in ('construction', 'furniture', 'mechanical')
  group by company_id, type

  union all
  -- 03. Cấu hình cột Kanban đã lưu (đầu vào cho bảng ghép cột cũ -> cột mới)
  select '03. Cột Kanban đã lưu', company_id, sector,
         lpad(thu_tu::text, 2, '0') || '. ' || coalesce(col_name, '(không tên)'), 1, col_id
  from cot_luu

  union all
  -- 04. Số dự án đang đứng ở từng cột
  select '04. Dự án theo cột', d.company_id, coalesce(d.type, '(trống)'),
         coalesce(nullif(d.kanban_column_id, ''), '(chưa gán cột)'), count(*),
         max(c.col_name)
  from du_an d
  left join cot c on c.company_id = d.company_id and c.sector = d.type and c.col_id = d.kanban_column_id
  group by d.company_id, d.type, d.kanban_column_id

  union all
  -- 05. BẤT THƯỜNG: dự án trỏ vào cột không còn tồn tại
  select '05. Dự án trỏ cột đã mất', d.company_id, coalesce(d.type, '(trống)'), d.kanban_column_id,
         count(*), left(string_agg(d.id, ', ' order by d.id), 300)
  from du_an d
  where coalesce(d.kanban_column_id, '') <> ''
    and not exists (select 1 from cot c
                    where c.company_id = d.company_id and c.sector = d.type and c.col_id = d.kanban_column_id)
  group by d.company_id, d.type, d.kanban_column_id

  union all
  -- 06. Công việc theo lĩnh vực của dự án chứa nó
  select '06. Công việc theo lĩnh vực', company_id,
         case when du_an_id is null and coalesce(project_id, '') = '' then '(không gắn dự án)'
              when du_an_id is null then '(dự án không tồn tại)'
              else coalesce(type, '(trống)') end,
         'công việc', count(*), null
  from viec_du_an group by 1, 2, 3, 4

  union all
  -- 07. BẤT THƯỜNG: công việc trỏ cột không thuộc lĩnh vực của dự án
  select '07. Công việc trỏ cột đã mất', v.company_id, coalesce(v.type, '(trống)'), v.column_id,
         count(*), left(string_agg(v.id, ', ' order by v.id), 300)
  from viec_du_an v
  where v.du_an_id is not null and coalesce(v.column_id, '') <> ''
    and not exists (select 1 from cot c
                    where c.company_id = v.company_id and c.sector = v.type and c.col_id = v.column_id)
  group by v.company_id, v.type, v.column_id

  union all
  -- 08. Hồ sơ báo giá đã lưu
  select '08. Hồ sơ báo giá', company_id, coalesce(sector, '(trống)'),
         case when is_approved then 'đã duyệt' else 'chưa duyệt' end, count(*), null
  from bg group by company_id, sector, case when is_approved then 'đã duyệt' else 'chưa duyệt' end

  union all
  -- 09. BẤT THƯỜNG: lĩnh vực của báo giá khác loại dự án, hoặc dự án không tồn tại
  select '09. Báo giá lệch dự án', a.company_id, coalesce(a.sector, '(trống)'),
         case when d.id is null then 'dự án không tồn tại' else 'dự án là ' || coalesce(d.type, '(trống)') end,
         count(*), left(string_agg(a.id, ', ' order by a.id), 300)
  from bg a
  left join du_an d on d.company_id = a.company_id and d.id = a.project_id
  where coalesce(a.project_id, '') <> ''
    and coalesce(a.sector, '') <> 'subcontractor'
    and (d.id is null or d.type is distinct from a.sector)
  group by 1, 2, 3, 4

  union all
  -- 10. Khóa cấu hình báo giá / mẫu đang có (phải sao chép khi chuyển)
  select '10. Khóa cấu hình báo giá', q.company_id, q.sector, 'cấu hình', 1, null
  from public.quotation_configs q join cty on cty.id = q.company_id

  union all
  -- 11. Mã quyền liên quan dự án / báo giá trong các nhóm phân quyền
  select '11. Mã quyền trong nhóm', g.company_id, '-', k.ma_quyen, count(*),
         left(string_agg(g.id, ', ' order by g.id), 300)
  from public.hrm_role_groups g
  join cty on cty.id = g.company_id
  cross join lateral jsonb_object_keys(
    case when jsonb_typeof(g.permissions) = 'object' then g.permissions else '{}'::jsonb end
  ) as k(ma_quyen)
  where k.ma_quyen ~* '(project|quote)'
  group by g.company_id, k.ma_quyen

  union all
  -- 12. Dữ liệu bám theo ID dự án (không đổi khi chuyển, đếm để đối chiếu trước / sau)
  select '12. Dữ liệu gắn dự án', x.company_id, coalesce(d.type, '(không thấy dự án)'), x.bang,
         count(*), sum(x.so_tien)::text
  from (
    select company_id, project_id, 'phiếu thu' as bang, coalesce(amount, 0) as so_tien from public.receipts
    union all
    select company_id, project_id, 'phiếu chi', coalesce(amount, 0) from public.payments
    union all
    select company_id, project_id, 'tạm ứng thầu phụ', coalesce(amount, 0) from public.subcontractor_advances
    union all
    select company_id, project_id, 'cuộc trò chuyện', 0 from public.conversations
    union all
    select company_id, project_id, 'báo giá (bảng quotes)', 0 from public.quotes
    union all
    select company_id, project_id, 'phân quyền riêng dự án', 0 from public.project_permission_overrides
  ) x
  join cty on cty.id = x.company_id
  left join du_an d on d.company_id = x.company_id and d.id = x.project_id
  where coalesce(x.project_id, '') <> ''
  group by x.company_id, d.type, x.bang

  union all
  -- 13. BẤT THƯỜNG: tiền tố ID dự án không khớp loại dự án
  select '13. Tiền tố ID lệch loại', company_id, coalesce(type, '(trống)'), left(id, 8), count(*),
         left(string_agg(id, ', ' order by id), 300)
  from du_an
  where (left(id, 8) = 'proj_XD_' and type is distinct from 'construction')
     or (left(id, 8) = 'proj_NT_' and type is distinct from 'furniture')
     or (left(id, 8) = 'proj_CK_' and type is distinct from 'mechanical')
  group by company_id, type, left(id, 8)
)

select k.phan, cty.slug as cong_ty, k.linh_vuc, k.muc, k.so_luong, k.ghi_chu
from ket_qua k
join cty on cty.id = k.company_id
order by k.phan, cty.slug, k.linh_vuc, k.muc;
