-- State machine, approvals, integrity. Expects a freshly seeded database.
do $$
declare
  dev constant uuid := '00000000-0000-0000-0000-000000000001';
  sales constant uuid := '00000000-0000-0000-0000-000000000002';
  fin constant uuid := '00000000-0000-0000-0000-000000000003';
  ops constant uuid := '00000000-0000-0000-0000-000000000004';
  p uuid; p2 uuid; n int; s text; r text; v boolean;
begin
  ---------------------------------------------------------------- happy path (the demo)
  p := test.new_draft();
  select status into s from public.change_proposals where id = p;
  assert s = 'draft', 'new proposal is a draft';

  assert test.expect_fail(format('select public.decide_approval(%L, ''approved'')', p)) is not null,
    'cannot decide on a draft';

  perform test.as_user(dev);
  perform public.submit_proposal(p);
  select status into s from public.change_proposals where id = p;
  assert s = 'pending_approval', 'submit -> pending_approval';
  select count(*) into n from public.approval_requests where proposal_id = p;
  assert n = 3, 'three required approvers';
  select count(*) into n from public.change_impacts where proposal_id = p;
  assert n = 3, 'three impact snapshot rows';
  select count(*) into n from public.notifications where proposal_id = p and user_id in (sales, fin, ops);
  assert n = 3, 'each owner notified';

  -- not a required approver / wrong actor
  perform test.as_user(dev);
  assert test.expect_fail(format('select public.decide_approval(%L, ''approved'')', p)) like '%not a required approver%',
    'proposer cannot approve';
  perform test.as_user(sales);
  assert test.expect_fail(format('select public.mark_implemented(%L)', p)) is not null, 'approver cannot implement';
  assert test.expect_fail(format('select public.cancel_proposal(%L)', p)) is not null, 'approver cannot cancel';
  assert test.expect_fail(format('select public.decide_approval(%L, ''objected'')', p)) like '%reason is required%',
    'objection needs a reason';
  assert test.expect_fail(format('select public.decide_approval(%L, ''time_requested'', ''need time'')', p)) like '%suggested date%',
    'time request needs a date';

  perform public.decide_approval(p, 'approved');
  perform test.as_user(fin);
  perform public.decide_approval(p, 'time_requested', 'Month-end close', current_date + 10);
  select status into s from public.change_proposals where id = p;
  assert s = 'pending_approval', 'stays on hold with outstanding approvals';

  -- ops approves; time request still outstanding so NOT approved
  perform test.as_user(ops);
  perform public.decide_approval(p, 'approved');
  select status into s from public.change_proposals where id = p;
  assert s = 'pending_approval', 'time_requested counts as outstanding';

  -- only the proposer resolves; accepting moves the deadline, request returns to pending
  perform test.as_user(fin);
  assert test.expect_fail(format('select public.resolve_time_request(%L, %L, true)', p, fin)) like '%Only the proposer%',
    'approver cannot resolve own request';
  perform test.as_user(dev);
  perform public.resolve_time_request(p, fin, true);
  select approval_deadline = current_date + 10 into strict v from public.change_proposals where id = p;
  assert v, 'deadline moved to suggested date';
  select status into s from public.approval_requests where proposal_id = p and approver_id = fin;
  assert s = 'pending', 'request returns to pending';

  perform test.as_user(fin);
  perform public.decide_approval(p, 'approved');
  select status into s from public.change_proposals where id = p;
  assert s = 'approved', 'all approved -> approved';

  perform test.as_user(sales);
  assert test.expect_fail(format('select public.decide_approval(%L, ''objected'', ''late'')', p)) is not null,
    'no decisions once approved';
  assert test.expect_fail(format('select public.mark_implemented(%L)', p)) like '%Only the proposer%', 'only proposer implements';
  perform test.as_user(dev);
  assert test.expect_fail(format('select public.cancel_proposal(%L)', p)) is not null, 'approved cannot be cancelled';
  perform public.mark_implemented(p);
  select status into s from public.change_proposals where id = p;
  assert s = 'implemented', 'approved -> implemented';

  ---------------------------------------------------------------- objection, unblock, revise
  p2 := test.new_draft();
  perform public.submit_proposal(p2);
  perform test.as_user(sales);
  perform public.decide_approval(p2, 'objected', 'Report still filters on Closed');
  select status into s from public.change_proposals where id = p2;
  assert s = 'blocked', 'objection -> blocked';
  -- objector changes mind: Blocked -> Pending
  perform public.decide_approval(p2, 'approved');
  select status into s from public.change_proposals where id = p2;
  assert s = 'pending_approval', 'no objection left -> pending';
  perform public.decide_approval(p2, 'objected', 'Changed my mind');
  select status into s from public.change_proposals where id = p2;
  assert s = 'blocked', 'objection again -> blocked';
  perform test.as_user(fin);
  perform public.decide_approval(p2, 'approved');

  -- revise: version+1, all decisions reset
  perform test.as_user(sales);
  assert test.expect_fail(format('select public.revise_proposal(%L, ''{}''::jsonb)', p2)) like '%Only the proposer%',
    'only proposer revises';
  perform test.as_user(dev);
  perform public.revise_proposal(p2, jsonb_build_object('reason', 'Revised: coordinate with Sales first'));
  select status, version into s, n from public.change_proposals where id = p2;
  assert s = 'pending_approval' and n = 2, 'revision -> pending, version 2';
  select count(*) into n from public.approval_requests where proposal_id = p2 and status = 'pending';
  assert n = 3, 'all decisions reset';
  assert test.expect_fail(format('select public.revise_proposal(%L, ''{}''::jsonb)', p2)) like '%blocked%',
    'only blocked proposals can be revised';

  ---------------------------------------------------------------- expiry and extension
  update public.change_proposals set approval_deadline = current_date - 1,
    proposed_implementation_date = current_date + 5 where id = p2;
  assert public.expire_due_proposals() >= 1, 'expiry sweep';
  select status into s from public.change_proposals where id = p2;
  assert s = 'expired', 'deadline passed with approvals missing -> expired';
  perform test.as_user(sales);
  assert test.expect_fail(format('select public.decide_approval(%L, ''approved'')', p2)) is not null,
    'expired never authorizes decisions';
  assert test.expect_fail(format('select public.extend_deadline(%L, %L)', p2, current_date + 3)) like '%Only the proposer%',
    'only proposer extends';
  perform test.as_user(dev);
  assert test.expect_fail(format('select public.extend_deadline(%L, %L)', p2, current_date - 1)) is not null,
    'cannot extend into the past';
  perform public.extend_deadline(p2, current_date + 3);
  select status into s from public.change_proposals where id = p2;
  assert s = 'pending_approval', 'extension -> pending';
  perform test.approve_all(p2);
  select status into s from public.change_proposals where id = p2;
  assert s = 'approved', 'approved after extension';

  ---------------------------------------------------------------- cancel
  p := test.new_draft();
  perform public.cancel_proposal(p);
  select status into s from public.change_proposals where id = p;
  assert s = 'cancelled', 'draft -> cancelled';
  assert test.expect_fail(format('select public.submit_proposal(%L)', p)) is not null, 'cancelled cannot be submitted';

  ---------------------------------------------------------------- snapshots survive dependency edits
  p := test.new_draft();
  perform public.submit_proposal(p);
  perform test.as_user(sales);
  perform public.delete_dependency((select id from public.dependencies where registered_by = sales limit 1));
  select count(*) into n from public.change_impacts where proposal_id = p;
  assert n = 3, 'impact snapshot unchanged after dependency deleted';
  select count(*) into n from public.approval_requests where proposal_id = p;
  assert n = 3, 'approval requests unchanged after dependency deleted';

  ---------------------------------------------------------------- proposer is never their own approver
  perform test.as_user(dev);
  assert test.expect_fail(format('insert into public.approval_requests (proposal_id, approver_id) values (%L, %L)', p, dev))
    like '%cannot be an approver%', 'self-approval blocked by trigger';
  perform public.cancel_proposal(p);
  declare a uuid; pd uuid; fid uuid;
  begin
    a := public.register_asset('report', 'Dev Scratch Report', 'Manual');
    select id into fid from public.asset_fields where name = 'order_status';
    perform public.register_dependency(a, fid);
    pd := test.new_draft();
    perform public.submit_proposal(pd);
    select count(*) into n from public.approval_requests where proposal_id = pd and approver_id = dev;
    assert n = 0, 'proposer excluded from approvers even when owning an impacted asset';
    select count(*) into n from public.change_impacts where proposal_id = pd;
    assert n = 3, 'proposer-owned impact still recorded (fin, ops, dev)';
  end;

  ---------------------------------------------------------------- append-only and RLS
  assert test.expect_fail('update public.audit_events set event_type = ''x''') like '%append-only%', 'audit update blocked';
  assert test.expect_fail('delete from public.audit_events') like '%append-only%', 'audit delete blocked';
  assert test.expect_fail('delete from public.approval_requests') like '%append-only%', 'approval delete blocked';

  perform test.as_user(sales);
  set local role authenticated;
  r := test.expect_fail('update public.change_proposals set status = ''approved''');
  assert r like '%permission denied%', 'client cannot write proposal status: ' || r;
  r := test.expect_fail('update public.approval_requests set status = ''approved''');
  assert r like '%permission denied%', 'client cannot write approvals: ' || r;
  r := test.expect_fail('insert into public.audit_events (event_type) values (''forged'')');
  assert r like '%permission denied%', 'client cannot write audit: ' || r;
  r := test.expect_fail('select public._log(null, null, ''x'')');
  assert r like '%permission denied%', 'internal helpers not callable: ' || r;
  reset role;

  raise notice 'state machine tests passed';
end $$;
