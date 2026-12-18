-- Ripple database guard probe. Run this in the Supabase SQL editor to check the guard is really active.
-- It only reads, except for step 4, which works on a scratch table outside the "sales" schema and removes it.
-- Read each result: the comment above each query says what you should see.

-- 1. Are the event triggers installed?
--    Expect 2 rows: ripple_guard_end (ddl_command_end) and ripple_guard_drop (sql_drop), both enabled ('O').
--    0 rows means the guard is NOT active: your SQL editor role could not create event triggers.
select evtname as trigger_name, evtevent as fires_on, evtenabled as enabled, evtfoid::regproc as function
from pg_event_trigger
where evtname in ('ripple_guard_end', 'ripple_guard_drop');

-- 2. Which mode is the guard in?
--    off = ignores everything, log = allows and records, block = refuses unexplained changes.
select mode from public.guard_settings;

-- 3. Does the guard have a baseline for each table in "sales"?
--    Every table in the live schema should show catalogued = true. "false" means run Sync metadata in the app.
select t.table_name as live_table,
       exists (select 1 from public.data_assets a
               where a.type = 'table' and a.schema_name = 'sales' and a.name = t.table_name and a.is_present) as catalogued
from information_schema.tables t
where t.table_schema = 'sales' and t.table_type = 'BASE TABLE'
order by 1;

-- 3b. What differs right now between the catalog baseline and the live schema?
--    Expect 0 rows on a healthy system. Rows here are changes made while the guard was off (or never synced).
select kind, tbl, col, val, old_type, new_type from public._guard_observe(null);

-- 4. A harmless test in a scratch table that is NOT in "sales".
--    The guard only watches "sales", so this must succeed in every mode. It proves that the guard does not
--    interfere with other schemas. Expect "ok" and no error.
create table public.zz_guard_probe (id int);
alter table public.zz_guard_probe add column note text;
alter table public.zz_guard_probe drop column note;
drop table public.zz_guard_probe;
select 'ok: statements outside sales are not guarded' as result;

-- 5. Did the guard record anything recently?
--    Unapproved database change = allowed in log mode but not explained by a proposal.
--    Change allowed under proposal = explained by an approved proposal.  Guard bypassed = the bypass setting was on.
--    (In block mode a refused statement is rolled back, so it leaves no row; you only see the error message.)
select created_at, event_type, details->'items' as items
from public.audit_events
where event_type in ('Unapproved database change', 'Change allowed under proposal', 'Guard bypassed',
                     'Column added', 'Value added', 'Guard has no baseline')
order by id desc
limit 10;

-- 6. To see the guard refuse something (only in block mode, on a database where you can afford the attempt):
--    set the mode to block in the app (Catalog > Database guard), then try
--      alter table sales.orders drop column discount_code;
--    You should get: "Ripple guard: blocked. No Approved proposal explains: column sales.orders.discount_code removed ..."
--    and the column must still exist afterwards.
