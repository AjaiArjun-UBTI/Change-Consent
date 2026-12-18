-- Ripple 0010: richer demo data. Called by scripts/seed.mjs after seed_demo(); kept separate so the SQL tests keep
-- their exact seed counts. Adds scripts, a pipeline and an application with dependencies, plus change requests.
-- All new assets belong to the three business users, so the approvers for the Closed -> Completed demo stay the same.
create or replace function public.seed_demo_extras(p_dev uuid, p_sales uuid, p_finance uuid, p_ops uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_orders uuid; f_status uuid; f_amount uuid; f_customer uuid; f_discount uuid; v_closed uuid; v_processing uuid;
  a_top uuid; a_export uuid; a_recon uuid; a_discount uuid; a_etl uuid; a_alerts uuid; a_backlog uuid; r uuid;
begin
  select id into v_orders from public.data_assets where type = 'table' and name = 'orders';
  select f.id into f_status from public.asset_fields f where f.asset_id = v_orders and f.name = 'order_status';
  select f.id into f_amount from public.asset_fields f where f.asset_id = v_orders and f.name = 'amount';
  select f.id into f_customer from public.asset_fields f where f.asset_id = v_orders and f.name = 'customer_name';
  select f.id into f_discount from public.asset_fields f where f.asset_id = v_orders and f.name = 'discount_code';
  select id into v_closed from public.field_values where field_id = f_status and value = 'Closed';
  select id into v_processing from public.field_values where field_id = f_status and value = 'Processing';
  if v_orders is null then raise exception 'Run seed_demo() first'; end if;

  -- Meera (Sales Manager)
  insert into public.data_assets (type, name, source_name, owner_id, description) values
    ('dashboard', 'Top Customers Dashboard', 'Power BI', p_sales, 'Ranks customers by revenue') returning id into a_top;
  insert into public.data_assets (type, name, source_name, owner_id, description) values
    ('sql_script', 'weekly_revenue_export.sql', 'SQL Server Management Studio', p_sales, 'Weekly revenue extract sent to regional leads') returning id into a_export;
  -- Karthik (Finance Analyst)
  insert into public.data_assets (type, name, source_name, owner_id, description) values
    ('sql_script', 'month_end_reconciliation.sql', 'SQL Server Management Studio', p_finance, 'Reconciles closed order revenue with the ledger') returning id into a_recon;
  insert into public.data_assets (type, name, source_name, owner_id, description) values
    ('report', 'Discount Analysis Report', 'Power BI', p_finance, 'Discount code usage and margin impact') returning id into a_discount;
  insert into public.data_assets (type, name, source_name, owner_id, description) values
    ('pipeline', 'Finance Warehouse Load', 'Azure Data Factory', p_finance, 'Nightly copy of orders into the finance warehouse') returning id into a_etl;
  -- Divya (Operations Manager)
  insert into public.data_assets (type, name, source_name, owner_id, description) values
    ('application', 'Fulfilment Alerts', 'Internal app', p_ops, 'Pages the warehouse team when orders stay in Processing') returning id into a_alerts;
  insert into public.data_assets (type, name, source_name, owner_id, description) values
    ('sql_script', 'backlog_tracker.sql', 'SQL Server Management Studio', p_ops, 'Daily backlog and order value by status') returning id into a_backlog;

  insert into public.dependencies (consumer_asset_id, target_field_id, target_value_id, target_asset_id, note, registered_by) values
    (a_top, f_customer, null, null, 'Groups revenue by customer.', p_sales),
    (a_top, f_amount, null, null, 'Sums order amounts.', p_sales),
    (a_export, null, null, v_orders, 'Reads the whole orders table; tell me about any change.', p_sales),
    (a_recon, null, v_closed, null, 'Only reconciles orders where status is Closed.', p_finance),
    (a_recon, f_amount, null, null, 'Compares amount with ledger totals.', p_finance),
    (a_discount, f_discount, null, null, 'Analyses discount code usage.', p_finance),
    (a_etl, null, null, v_orders, 'Copies every column of orders to the warehouse nightly.', p_finance),
    (a_alerts, null, v_processing, null, 'Alerts when an order stays in Processing.', p_ops),
    (a_backlog, f_status, null, null, 'Counts orders by status.', p_ops),
    (a_backlog, f_amount, null, null, 'Sums value of open orders.', p_ops);

  -- Open requests waiting for the data owner, and one already declined.
  insert into public.change_requests (requester_id, target_field_id, change_type, title, details, reason)
  values (p_sales, f_status, 'modify_calculation', 'Add a Cancelled value to order status',
          'Orders that customers cancel should have their own status instead of staying Open.',
          'We cannot report cancellation rates today.') returning id into r;
  perform public._log(null, p_sales, 'Change requested', jsonb_build_object('request_id', r, 'title', 'Add a Cancelled value to order status'));

  insert into public.change_requests (requester_id, target_field_id, change_type, title, details, reason)
  values (p_finance, f_amount, 'rename_field', 'Rename amount to order_total',
          'Rename the column so it is clear that it includes discounts.',
          'Finance and sales read the word amount differently.') returning id into r;
  perform public._log(null, p_finance, 'Change requested', jsonb_build_object('request_id', r, 'title', 'Rename amount to order_total'));

  insert into public.change_requests (requester_id, target_field_id, target_value_id, change_type, title, details, reason)
  values (p_ops, f_status, v_processing, 'rename_value', 'Split Processing into Packed and Shipped',
          'Replace Processing with two statuses so the warehouse can see where an order is.',
          'The backlog tracker cannot tell packed orders from shipped ones.') returning id into r;
  perform public._log(null, p_ops, 'Change requested', jsonb_build_object('request_id', r, 'title', 'Split Processing into Packed and Shipped'));

  insert into public.change_requests (requester_id, target_field_id, change_type, title, details, reason, status, decline_reason, decided_by)
  values (p_finance, f_amount, 'change_data_type', 'Store amount as an integer',
          'Use whole currency units.', 'Simpler reconciliation.', 'declined', 'Would lose cents on small orders.', p_dev) returning id into r;
  perform public._log(null, p_dev, 'Request declined', jsonb_build_object('request_id', r, 'title', 'Store amount as an integer'));

  insert into public.notifications (user_id, message) values
    (p_dev, 'Meera Nair requested a change: Add a Cancelled value to order status'),
    (p_dev, 'Karthik Rao requested a change: Rename amount to order_total'),
    (p_dev, 'Divya Menon requested a change: Split Processing into Packed and Shipped'),
    (p_finance, 'Your request "Store amount as an integer" was declined: Would lose cents on small orders.');
end $$;

revoke execute on function public.seed_demo_extras(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.seed_demo_extras(uuid, uuid, uuid, uuid) to service_role;
