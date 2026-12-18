-- Structured proposals: each type needs its extras at submit; drafts do not.
do $$
declare
  dev constant uuid := '00000000-0000-0000-0000-000000000001';
  meera constant uuid := '00000000-0000-0000-0000-000000000002';
  f_status uuid; f_amount uuid; v_closed uuid; p uuid; msg text; req uuid; d record;

  -- builds a draft of the given type with the given extras
  mk text;
begin
  select id into f_status from public.asset_fields where name = 'order_status';
  select id into f_amount from public.asset_fields where name = 'amount';
  select id into v_closed from public.field_values where field_id = f_status and value = 'Closed';
  perform test.as_user(dev);

  create temp table t_cases (label text, ftype text, field uuid, val uuid, nm text, dt text, expect text);
  insert into t_cases values
    ('rename_field no name',   'rename_field', f_amount, null, null, null, '%new column name is required%'),
    ('rename_field bad name',  'rename_field', f_amount, null, 'Order Total', null, '%lowercase identifier%'),
    ('rename_field existing',  'rename_field', f_amount, null, 'customer_name', null, '%already exists%'),
    ('rename_field same',      'rename_field', f_amount, null, 'amount', null, '%already exists%'),
    ('rename_field ok',        'rename_field', f_amount, null, 'order_total', null, null),
    ('rename_value no name',   'rename_value', f_status, v_closed, null, null, '%new value is required%'),
    ('rename_value existing',  'rename_value', f_status, v_closed, 'Open', null, '%already exists%'),
    ('rename_value ok',        'rename_value', f_status, v_closed, 'Completed', null, null),
    ('type missing',           'change_data_type', f_amount, null, null, null, '%Choose a new data type%'),
    ('type not in list',       'change_data_type', f_amount, null, null, 'money', '%Choose a new data type%'),
    ('type same',              'change_data_type', f_amount, null, null, 'numeric', '%already has the data type%'),
    ('type ok',                'change_data_type', f_amount, null, null, 'bigint', null),
    ('remove needs nothing',   'remove_field', f_amount, null, null, null, null),
    ('calc needs nothing',     'modify_calculation', f_status, null, null, null, null);

  for d in select * from t_cases loop
    -- a draft always saves, even without the extras
    p := public.save_draft(null, jsonb_build_object('title', d.label, 'target_field_id', d.field, 'target_value_id', d.val,
      'change_type', d.ftype, 'current_definition', 'x', 'proposed_definition', 'y', 'reason', 'r',
      'proposed_name', d.nm, 'proposed_data_type', d.dt,
      'proposed_implementation_date', current_date + 14, 'approval_deadline', current_date + 7));
    msg := null;
    begin
      perform public.submit_proposal(p);
    exception when others then msg := sqlerrm;
    end;
    if d.expect is null then
      assert msg is null, format('%s should submit but got: %s', d.label, msg);
    else
      assert msg like d.expect, format('%s: expected %s, got %s', d.label, d.expect, msg);
    end if;
  end loop;

  -- the plain sentence is in the audit event
  assert exists (select 1 from public.audit_events where event_type = 'Proposal submitted'
    and details->>'change' = 'Rename value "Closed" to "Completed" in sales.orders.order_status'), 'audit carries the sentence';

  -- a request converts with the extras copied
  perform test.as_user(meera);
  req := public.create_change_request(f_amount, null, 'rename_field', 'Rename amount', '', 'clearer', 'order_total', null);
  perform test.as_user(dev);
  p := public.convert_change_request(req);
  assert (select proposed_name from public.change_proposals where id = p) = 'order_total', 'name copied';
  assert (select current_definition from public.change_proposals where id = p) = 'amount', 'current prefilled';
  raise notice 'structured proposal tests passed';
end $$;
