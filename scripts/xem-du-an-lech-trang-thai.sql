-- CHỈ ĐỌC. Liệt kê dự án Hoàng Long cần xem lại trước khi chuyển lĩnh vực:
--   (a) trạng thái không hợp lệ, hoặc
--   (b) thẻ đứng ở cột HOÀN THÀNH nhưng trạng thái chưa "completed" (và ngược lại).
-- Chỉ xuất mã dự án, không xuất tên khách hàng.
with cot as (
  select k.company_id, k.sector, e.value->>'id' as col_id, upper(trim(e.value->>'name')) as col_name
  from public.kanban_columns k
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(k.columns) = 'array' then k.columns else '[]'::jsonb end
  ) as e(value)
  where k.company_id = '00000000-0000-0000-0000-000000000001'
),
du_an as (
  select p.code, p.id, p.type, p.status, p.progress, c.col_name,
         coalesce(p.status in ('new','processing','paused','maintenance','completed','cancelled'), false) as hop_le
  from public.projects p
  left join cot c on c.company_id = p.company_id and c.sector = p.type and c.col_id = p.kanban_column_id
  where p.company_id = '00000000-0000-0000-0000-000000000001'
)
select code as ma_du_an, id, type as linh_vuc, status as trang_thai, progress as tien_do, col_name as cot,
       case
         when not hop_le then 'trạng thái không hợp lệ'
         when col_name = 'HOÀN THÀNH' then 'ở cột Hoàn thành nhưng trạng thái chưa xong'
         else 'trạng thái đã xong nhưng thẻ ở cột khác'
       end as van_de
from du_an
where not hop_le
   or (col_name = 'HOÀN THÀNH' and status is distinct from 'completed')
   or (status = 'completed' and col_name is distinct from 'HOÀN THÀNH')
order by van_de, linh_vuc, ma_du_an;
