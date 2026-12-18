-- Ripple: repeatable demo seed. Callable only with the service-role key (scripts/seed.mjs).
-- Resets ALL Ripple data and the demo sales schema, then reseeds.

create or replace function public.seed_demo(p_dev uuid, p_sales uuid, p_finance uuid, p_ops uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_field uuid; v_closed uuid;
  v_monthly uuid; v_revenue uuid; v_fulfil uuid;
begin
  truncate table public.audit_events, public.notifications, public.approval_requests, public.change_impacts,
    public.change_proposals, public.dependencies, public.field_values, public.asset_fields,
    public.data_assets, public.metadata_snapshots, public.profiles restart identity cascade;

  insert into public.profiles (id, display_name, role_title) values
    (p_dev, 'Arun Kumar', 'Data owner'),
    (p_sales, 'Meera Nair', 'Sales Manager'),
    (p_finance, 'Karthik Rao', 'Finance Analyst'),
    (p_ops, 'Divya Menon', 'Operations Manager');

  -- Reset the monitored schema to its original state (a previous demo may have renamed a value).
  perform set_config('ripple.bypass', 'on', true);
  drop table if exists sales.orders;
  drop type if exists sales.order_status;
  create type sales.order_status as enum ('Open', 'Processing', 'Closed');
  create table sales.orders (
    id            bigint generated always as identity primary key,
    customer_name text not null,
    amount        numeric(12, 2) not null,
    order_status  sales.order_status not null default 'Open',
    discount_code text
  );
  insert into sales.orders (customer_name, amount, order_status, discount_code) values
    ('Acme Industries', 1250.00, 'Closed', 'WELCOME10'), ('Birch & Co', 310.50, 'Open', null),
    ('Cobalt Labs', 8800.00, 'Closed', 'VOLUME15'), ('Delta Foods', 640.25, 'Processing', null),
    ('Evergreen Ltd', 2200.00, 'Closed', null), ('Fjord Traders', 95.00, 'Open', 'WELCOME10'),
    ('Granite Works', 4100.75, 'Processing', null), ('Harbor Freight Co', 780.00, 'Closed', 'SPRING5'),
    ('Iris Media', 1500.00, 'Open', null), ('Juniper Retail', 3300.00, 'Closed', 'VOLUME15'),
    ('Kestrel Aero', 12750.00, 'Processing', null), ('Lumen Energy', 560.00, 'Closed', null);

  -- The demo developer owns the extracted catalog. Baseline snapshot; no diff on first run.
  perform public._sync_metadata(p_dev);

  select f.id into v_field from public.asset_fields f join public.data_assets a on a.id = f.asset_id
  where a.name = 'orders' and f.name = 'order_status';
  select v.id into v_closed from public.field_values v where v.field_id = v_field and v.value = 'Closed';

  insert into public.data_assets (type, name, source_name, owner_id, description) values
    ('report', 'Monthly Sales Performance Report', 'Power BI', p_sales, 'Monthly revenue from completed orders') returning id into v_monthly;
  insert into public.data_assets (type, name, source_name, owner_id, description) values
    ('dashboard', 'Revenue Dashboard', 'Power BI', p_finance, 'Finance view of order revenue by status') returning id into v_revenue;
  insert into public.data_assets (type, name, source_name, owner_id, description) values
    ('report', 'Order Fulfillment Report', 'Power BI', p_ops, 'Order fulfilment rate and backlog') returning id into v_fulfil;

  -- One value-level (exact) and two field-level (broad) dependencies.
  insert into public.dependencies (consumer_asset_id, target_value_id, note, registered_by)
  values (v_monthly, v_closed, 'Counts completed orders where status is Closed. Would drop to zero.', p_sales);
  insert into public.dependencies (consumer_asset_id, target_field_id, note, registered_by) values
    (v_revenue, v_field, 'Revenue is recognised on closed orders.', p_finance),
    (v_fulfil, v_field, 'Fulfilment rate is Closed divided by total.', p_ops);

  insert into public.notifications (user_id, message) values
    (p_sales, 'Welcome to Ripple. Your report dependencies are registered; you will be asked to approve changes that affect them.'),
    (p_finance, 'Welcome to Ripple. Your dashboard dependencies are registered; you will be asked to approve changes that affect them.'),
    (p_ops, 'Welcome to Ripple. Your report dependencies are registered; you will be asked to approve changes that affect them.'),
    (p_dev, 'Welcome to Ripple. Run "Sync metadata" in the Data Catalog whenever the sales schema changes.');

  perform public._log(null, p_dev, 'Demo data seeded', jsonb_build_object('reports', 3, 'dependencies', 3));
end $$;

revoke execute on function public.seed_demo(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.seed_demo(uuid, uuid, uuid, uuid) to service_role;
