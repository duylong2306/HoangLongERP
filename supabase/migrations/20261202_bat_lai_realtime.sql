-- BẬT LẠI REALTIME cho các bảng app đang lắng nghe (idempotent, chạy lại được).
-- Lý do: kiểm tra pg_publication_tables cho thấy supabase_realtime KHÔNG chứa bảng nào trong nhóm này
-- → đề xuất / tin nhắn / công việc mới chỉ hiện sau khi tải lại trang.
-- Cố ý KHÔNG bật lại 21 bảng "ít đổi" đã gỡ ở migration 20260826d (cấu hình, danh mục…) để tránh vượt hạn mức realtime.
-- Chạy 1 lần trong Supabase SQL Editor.
do $$
declare
  t text;
  tbls text[] := array[
    'conversations', 'chat_messages', 'project_events',
    'material_proposals', 'subcontractor_advances', 'purchase_orders',
    'payments', 'receipts', 'tasks', 'task_missions', 'projects',
    'attendance_records', 'customers', 'employees', 'quotes', 'sales_orders',
    'inventory', 'warehouse_logs', 'purchase_product_catalog', 'sales_product_catalog',
    'accounting_liabilities', 'accounting_receivables', 'accounting_sub_contracts', 'cash_fund_config'
  ];
begin
  foreach t in array tbls loop
    -- bỏ qua bảng không tồn tại; chỉ thêm khi chưa có trong publication
    if to_regclass('public.' || t) is not null and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I;', t);
      raise notice 'Đã bật realtime: %', t;
    end if;
  end loop;
end $$;

-- KIỂM TRA: liệt kê bảng đang có realtime
select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by 1;
