begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
set local timezone = 'UTC';

-- Deactivation PR, M4 (Scope A): pausing, extending and resuming merchant billing.
-- Gates 5 (payments), 5b (who may switch billing), 6 (cover extension, fixtures F1-F11)
-- and 6b (one open pause, closed records immutable, all-or-nothing extension).
create schema tests;
grant usage on schema tests to anon, authenticated, service_role;
create function tests.create_user(p_email text, p_name text default 'Test User')
returns uuid language sql as $$
  insert into auth.users (id, email, raw_user_meta_data)
  values (gen_random_uuid(), p_email, jsonb_build_object('full_name', p_name))
  returning id;
$$;
create function tests.as_user(p_id uuid, p_aal text default 'aal1')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_id, 'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end;
$$;
create function tests.as_anon()
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
end;
$$;
create function tests.as_service()
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end;
$$;
create function tests.as_postgres()
returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end;
$$;
-- A merchant for the cover fixtures (no triggers fire on insert).
create function tests.shop(p_slug text, p_owner uuid)
returns uuid language sql as $$
  insert into public.merchants (slug, display_name, category_id, status, created_by)
  values (p_slug, initcap(replace(p_slug, '-', ' ')), (select id from public.merchant_categories order by slug limit 1), 'draft', p_owner)
  returning id;
$$;
-- A confirmed payment written exactly as apply_merchant_payment writes it at p_paid_at.
create function tests.paid(p_merchant uuid, p_months int, p_paid_at timestamptz, p_start timestamptz, p_created timestamptz default null)
returns void language sql as $$
  insert into public.merchant_payments (merchant_id, reference, method, amount_pesewas, months, status, created_at, paid_at, period_start, period_end)
  values (p_merchant, 'PQ-' || replace(gen_random_uuid()::text, '-', ''), 'paystack', 5000, p_months, 'success',
          coalesce(p_created, p_paid_at), p_paid_at, p_start, p_start + make_interval(months => p_months));
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select plan(94);

select tests.create_user('super@perqly.example', 'Perqly Super') as sup \gset
select tests.create_user('admin@perqly.example', 'Perqly Admin') as adm \gset
select tests.create_user('support@perqly.example', 'Perqly Support') as supp \gset
select tests.create_user('ama@student.example', 'Ama Student') as ama \gset
select tests.create_user('owner@shop.example', 'Abena Owner') as owner \gset
insert into public.platform_staff (user_id, role) values (:'sup', 'super_admin'), (:'adm', 'admin'), (:'supp', 'support');

-- Two live businesses for the real-time flow.
select id as cat from public.merchant_categories order by slug limit 1 \gset
insert into public.merchants (slug, display_name, category_id, status, created_by) values
  ('fresh-fade', 'Fresh Fade', :'cat', 'approved', :'owner') returning id as shop \gset
insert into public.merchants (slug, display_name, category_id, status, created_by) values
  ('kwik-print', 'Kwik Print', :'cat', 'approved', :'owner') returning id as shop2 \gset
insert into public.merchant_users (merchant_id, user_id, role) values (:'shop', :'owner', 'owner'), (:'shop2', :'owner', 'owner');

-- ===== Gate 5b: who may switch billing =====================================================
-- Billing starts off (fee 0). admin_set_billing can no longer switch it on.
select tests.as_user(:'sup', 'aal2');
select throws_ok($$select public.admin_set_billing(true, 50, 30, 7)$$, 'P0001', 'use_pause_or_resume',
  '5b.1 a super admin cannot switch billing on through admin_set_billing');
select lives_ok($$select public.admin_set_billing(false, 50, 30, 7)$$, '5b.2 a super admin can set the fee while billing is off');
select tests.as_user(:'adm', 'aal2');
select throws_ok($$select public.admin_set_billing(false, 60, 30, 7)$$, 'P0001', 'forbidden', '5b.2 an admin cannot change the fee');
select tests.as_user(:'supp', 'aal2');
select throws_ok($$select public.admin_set_billing(false, 60, 30, 7)$$, 'P0001', 'forbidden', '5b.2 support cannot change the fee');
select tests.as_user(:'ama');
select throws_ok($$select public.admin_set_billing(false, 60, 30, 7)$$, 'P0001', 'forbidden', '5b.2 an ordinary user cannot change the fee');
select tests.as_anon();
select throws_ok($$select public.admin_set_billing(false, 60, 30, 7)$$, '42501', null, '5b.2 anon cannot call it at all');
select throws_ok($$select public.admin_resume_billing()$$, '42501', null, 'anon cannot resume billing');
select throws_ok($$select public.admin_pause_billing()$$, '42501', null, 'anon cannot pause billing');
select throws_ok(format('select public.admin_extend_cover(%L)', gen_random_uuid()), '42501', null, 'anon cannot extend cover');

-- First-time switch on goes through admin_resume_billing.
select tests.as_user(:'adm', 'aal2');
select throws_ok($$select public.admin_resume_billing()$$, 'P0001', 'forbidden', 'an admin cannot switch billing on');
select tests.as_user(:'sup', 'aal1');
select throws_ok($$select public.admin_resume_billing()$$, 'P0001', 'forbidden', 'a super admin without two-factor cannot switch billing on');
select tests.as_user(:'sup', 'aal2');
select lives_ok($$select public.admin_resume_billing()$$, 'a super admin with two-factor switches billing on for the first time');
select throws_ok($$select public.admin_resume_billing()$$, 'P0001', 'billing_already_on', 'switching on twice is refused');
select throws_ok($$select public.admin_set_billing(false, 50, 30, 7)$$, 'P0001', 'use_pause_or_resume',
  '5b.1 nor can a super admin switch billing off through admin_set_billing');
select lives_ok($$select public.admin_set_billing(true, 55, 30, 7)$$, '5b.2 the fee can still be changed while billing is on');
select throws_ok($$select public.admin_set_billing(true, 0, 30, 7)$$, 'P0001', 'billing_fee_required', 'but not to zero while billing is on');
select tests.as_postgres();
select ok((select trial_ends_at > now() + interval '29 days' from public.merchant_billing where merchant_id = :'shop'),
  'switching on gives approved businesses their free month, as before');
select is((select count(*)::int from private.billing_resumptions where pause_id is null), 1, 'the first switch-on is recorded with no pause');

-- ===== Gate 5: payments around the pause =================================================
select tests.as_user(:'owner', 'aal2');
select reference as ref1 from public.start_merchant_payment(:'shop') \gset
select tests.as_user(:'sup', 'aal2');
select throws_ok($$select public.admin_pause_billing()$$, 'P0001', 'payments_pending', 'billing cannot be paused while a payment is pending');
select tests.as_service();
select is(public.confirm_merchant_payment(:'ref1', 5500, 'GHS', 'tx1', 'card'), 'confirmed', 'the pending payment is settled first');
select is(public.confirm_merchant_payment(:'ref1', 5500, 'GHS', 'tx1', 'card'), 'already_confirmed', 'a repeated confirmation changes nothing');
select tests.as_postgres();
select is((select count(*)::int from public.merchant_payments where reference = :'ref1' and status = 'success'), 1, 'one success row for that payment');
select is((select months::int from public.merchant_payments where reference = :'ref1'), 1, 'covering one month');
-- A checkout the student abandoned before the pause.
select tests.as_user(:'owner', 'aal2');
select reference as ref2 from public.start_merchant_payment(:'shop2') \gset
select tests.as_postgres();
update public.merchant_payments set status = 'abandoned' where reference = :'ref2';
update public.merchant_billing set on_hold = true, held_at = now() where merchant_id = :'shop2';

select tests.as_user(:'adm', 'aal2');
select throws_ok($$select public.admin_pause_billing()$$, 'P0001', 'forbidden', 'an admin cannot pause billing');
select tests.as_user(:'sup', 'aal1');
select throws_ok($$select public.admin_pause_billing()$$, 'P0001', 'forbidden', 'nor a super admin without two-factor');
select tests.as_user(:'sup', 'aal2');
select public.admin_pause_billing() as pause \gset
select isnt(:'pause'::uuid, null::uuid, 'a super admin pauses billing');
select throws_ok($$select public.admin_pause_billing()$$, 'P0001', 'pause_open', 'only one pause can be open');
select is((public.admin_get_billing_settings() ->> 'open_pause_id')::uuid, :'pause'::uuid, 'the settings screen sees the open pause');
select tests.as_postgres();
select is(private.setting_int('billing.enabled', 1), 0, 'billing is off');
select is((select count(*)::int from private.billing_pause_snapshots where pause_id = :'pause'),
          (select count(*)::int from public.merchants), 'every merchant is snapshotted');
select is((select status_at_pause::text from private.billing_pause_snapshots where pause_id = :'pause' and merchant_id = :'shop'), 'approved',
  'with its status at the pause');
select is((select on_hold from public.merchant_billing where merchant_id = :'shop2'), false, 'holds are lifted, as switching off always did');
select is((select count(*)::int from public.audit_logs where action = 'billing.paused' and entity_id = :'pause'), 1, 'the pause is audited');
select tests.as_user(:'owner', 'aal2');
select throws_ok(format('select * from public.start_merchant_payment(%L)', :'shop'), 'P0001', 'billing_off', 'no new payment can start while paused');
-- Paystack later reports success for the abandoned checkout.
select tests.as_service();
select is(public.confirm_merchant_payment(:'ref2', 5500, 'GHS', 'tx2', 'mobile_money'), 'confirmed', 'a late Paystack success is still recorded once');
select tests.as_postgres();
select is(private.setting_int('billing.enabled', 1), 0, 'and does not switch billing back on');

-- ===== Gate 5b: resume is refused while the pause is open =================================
select tests.as_user(:'sup', 'aal2');
select throws_ok($$select public.admin_resume_billing()$$, 'P0001', 'pause_open', '5b.3 a super admin cannot resume while a pause is open');
select throws_ok($$select public.admin_set_billing(true, 55, 30, 7)$$, 'P0001', 'use_pause_or_resume', '5b.1 nor switch on through admin_set_billing');
select tests.as_user(:'adm', 'aal2');
select throws_ok($$select public.admin_resume_billing()$$, 'P0001', 'forbidden', '5b.3 an admin cannot resume');
select tests.as_user(:'supp', 'aal2');
select throws_ok($$select public.admin_resume_billing()$$, 'P0001', 'forbidden', '5b.3 support cannot resume');
select tests.as_user(:'ama');
select throws_ok($$select public.admin_resume_billing()$$, 'P0001', 'forbidden', '5b.3 an ordinary user cannot resume');
select throws_ok(format('select public.admin_extend_cover(%L)', :'pause'), 'P0001', 'forbidden', 'nor extend cover');

-- ===== Gate 6b: the open-pause invariant, whatever the code path ==========================
select tests.as_postgres();
select throws_ok($$insert into private.billing_pauses (started_by) values (null)$$, '23505', null,
  'a second open pause is refused even when inserted directly');
select throws_ok(format('update private.billing_pauses set ended_at = now() where id = %L', :'pause'), '23514', null,
  'a pause cannot close without an extension');
select throws_ok(format('update private.billing_pause_snapshots set paid_until = now() where pause_id = %L', :'pause'), 'P0001', 'record_immutable',
  'snapshot rows cannot be changed');
select throws_ok(format('delete from private.billing_pause_snapshots where pause_id = %L', :'pause'), 'P0001', 'record_immutable',
  'or deleted');
select throws_ok(format('delete from private.billing_pauses where id = %L', :'pause'), 'P0001', 'record_immutable',
  'a pause cannot be deleted');
select is(has_table_privilege('authenticated', 'private.billing_pauses', 'select'), false, 'signed-in users have no direct access to the pause tables');

-- One test transaction never moves now(), so place the pause 10 days back and the late
-- Paystack success 5 days back, as they would be in real time.
update private.billing_pauses set started_at = now() - interval '10 days' where id = :'pause';
update public.merchant_payments set paid_at = now() - interval '5 days' where reference = :'ref2';

-- Atomicity: a failure part-way through the extension changes nothing.
create table tests.billing_before as select merchant_id, trial_ends_at, paid_until from public.merchant_billing;
create table tests.snap_before as select md5(string_agg(s::text, '|' order by s.merchant_id)) as h
  from private.billing_pause_snapshots s where pause_id = :'pause';
create function tests.fail_second_extension() returns trigger language plpgsql as $$
begin
  if (select count(*) from private.cover_extensions where pause_id = new.pause_id) >= 1 then
    raise exception 'forced_failure';
  end if;
  return new;
end;
$$;
create trigger tests_fail_second before insert on private.cover_extensions for each row execute function tests.fail_second_extension();
select tests.as_user(:'sup', 'aal2');
select throws_ok(format('select public.admin_extend_cover(%L)', :'pause'), 'P0001', 'forced_failure', 'a failure during the extension is raised');
select tests.as_postgres();
select is((select count(*)::int from private.cover_extensions), 0, 'no extension rows were kept');
select is((select count(*)::int from public.merchant_billing b join tests.billing_before x using (merchant_id)
           where b.trial_ends_at is distinct from x.trial_ends_at or b.paid_until is distinct from x.paid_until), 0,
  'no merchant''s cover changed');
select ok((select extended_at is null and ended_at is null from private.billing_pauses where id = :'pause'), 'the pause is still open');
select is((select md5(string_agg(s::text, '|' order by s.merchant_id)) from private.billing_pause_snapshots s where pause_id = :'pause'),
          (select h from tests.snap_before), 'the snapshot is unchanged');
drop trigger tests_fail_second on private.cover_extensions;

-- ===== Real-time flow: extend, then resume ================================================
select tests.as_user(:'sup', 'aal2');
select is(public.admin_extend_cover(:'pause'), 2, 'after the cause is fixed, the retry extends both approved businesses');
select throws_ok(format('select public.admin_extend_cover(%L)', :'pause'), 'P0001', 'pause_closed', 'a closed pause cannot be extended again');
select throws_ok(format('select public.admin_extend_cover(%L)', gen_random_uuid()), 'P0001', 'pause_not_found', 'an unknown pause is refused');
select tests.as_postgres();
select ok((select extended_at is not null and ended_at = extended_at from private.billing_pauses where id = :'pause'), 'the extension closes the pause');
select throws_ok(format('update private.billing_pauses set ended_by = null where id = %L', :'pause'), 'P0001', 'pause_closed',
  'a closed pause cannot be changed');
select throws_ok($$update private.cover_extensions set after_paid_until = now()$$, 'P0001', 'record_immutable', 'extension records cannot be changed');
-- The real functions write rows of exactly the shape the fixtures below assume.
select is((select count(*)::int from private.cover_extensions e join public.merchant_billing b using (merchant_id)
           where e.pause_id = :'pause' and b.trial_ends_at is not distinct from e.after_trial_ends_at
             and b.paid_until is not distinct from e.after_paid_until), 2, 'each business''s cover equals its recorded extension');
select is((select count(*)::int from private.cover_extensions e
           join private.compute_cover_extension(:'pause', (select extended_at from private.billing_pauses where id = :'pause')) c using (merchant_id)
           where e.after_trial_ends_at is not distinct from c.new_trial_ends_at and e.after_paid_until is not distinct from c.new_paid_until), 2,
  'and equals the pure calculation at the same moment');
select is((select months_paid_during_pause from private.cover_extensions where pause_id = :'pause' and merchant_id = :'shop2'), 1,
  'the month paid during the pause is counted (the late Paystack success)');
select is((select months_paid_during_pause from private.cover_extensions where pause_id = :'pause' and merchant_id = :'shop'), 0,
  'the month paid before the pause is not counted again');

select tests.as_user(:'sup', 'aal1');
select throws_ok($$select public.admin_resume_billing()$$, 'P0001', 'forbidden', '5b.4 a super admin without two-factor cannot resume');
select tests.as_user(:'adm', 'aal2');
select throws_ok($$select public.admin_resume_billing()$$, 'P0001', 'forbidden', '5b.4 nor an admin');
select tests.as_user(:'sup', 'aal2');
select is(public.admin_get_billing_settings() ->> 'open_pause_id', null, 'once closed, no pause is open on the settings screen');
select lives_ok($$select public.admin_resume_billing()$$, '5b.4 after the extension closed the pause, a super admin resumes billing');
select throws_ok($$select public.admin_resume_billing()$$, 'P0001', 'billing_already_on', '5b.4 a second resume is refused');
select tests.as_postgres();
select is((select count(*)::int from private.billing_resumptions where pause_id = :'pause'), 1, 'one resumption row, linked to the pause');
select is((select count(*)::int from public.audit_logs where action = 'billing.resumed'), 2, 'each switch-on is audited (first time and after the pause)');
select is((select count(*)::int from public.audit_logs where action = 'billing.cover_extended' and entity_id = :'pause'), 1, 'the extension is audited');
select is(private.setting_int('billing.enabled', 0), 1, 'billing is on again');

-- ===== Gate 6: cover fixtures F1-F11 ======================================================
-- P = 2027-01-01 00:00 UTC, R = 2027-01-31 00:00 UTC. The fixture pause is inserted closed
-- (so it doesn't clash with the one-open-pause rule); compute_cover_extension is pure.
insert into private.billing_pauses (started_at, extended_at, ended_at)
values ('2027-01-01 00:00+00', '2027-01-31 00:00+00', '2027-01-31 00:00+00') returning id as fx \gset
select tests.shop('f-one', :'owner') as f1 \gset
select tests.shop('f-two', :'owner') as f2 \gset
select tests.shop('f-three', :'owner') as f3 \gset
select tests.shop('f-four', :'owner') as f4 \gset
select tests.shop('f-five', :'owner') as f5 \gset
select tests.shop('f-six', :'owner') as f6 \gset
select tests.shop('f-seven', :'owner') as f7 \gset
select tests.shop('f-eight', :'owner') as f8 \gset
select tests.shop('f-nine', :'owner') as f9 \gset
select tests.shop('f-ten', :'owner') as f10 \gset
select tests.shop('f-eleven', :'owner') as f11 \gset
insert into private.billing_pause_snapshots (pause_id, merchant_id, status_at_pause, trial_ends_at, paid_until, covered_until) values
  (:'fx', :'f1', 'approved', '2026-12-01+00', '2027-01-11+00', '2027-01-11+00'),
  (:'fx', :'f2', 'approved', '2026-12-01+00', '2027-01-11+00', '2027-01-11+00'),
  (:'fx', :'f3', 'approved', null, '2026-12-25+00', '2026-12-25+00'),
  (:'fx', :'f4', 'approved', null, '2027-01-11+00', '2027-01-11+00'),
  (:'fx', :'f5', 'approved', '2027-01-06+00', '2027-02-06+00', '2027-02-06+00'),
  (:'fx', :'f6', 'approved', null, '2027-01-20+00', '2027-01-20+00'),
  (:'fx', :'f7', 'approved', null, '2027-01-11+00', '2027-01-11+00'),
  (:'fx', :'f8', 'suspended', '2027-01-20+00', null, '2027-01-20+00'),
  (:'fx', :'f9', 'approved', null, '2027-01-11+00', '2027-01-11+00'),
  (:'fx', :'f10', 'approved', null, '2026-12-25+00', '2026-12-25+00'),
  (:'fx', :'f11', 'approved', null, '2027-01-31+00', '2027-01-31+00');
-- Payments, each as apply_merchant_payment writes it: period starts at the later of
-- the confirmation time and the cover end at that moment.
select tests.paid(:'f1', 1, '2027-01-06+00', '2027-01-11+00');
select tests.paid(:'f2', 1, '2027-01-16+00', '2027-01-16+00');
select tests.paid(:'f3', 1, '2027-01-16+00', '2027-01-16+00');
select tests.paid(:'f6', 1, '2027-01-10+00', '2027-01-20+00', '2026-12-30+00'); -- checkout before P, abandoned, confirmed during the pause
select tests.paid(:'f9', 1, '2027-01-05+00', '2027-01-11+00');
select tests.paid(:'f9', 1, '2027-01-20+00', '2027-02-11+00');
select tests.paid(:'f10', 3, '2027-01-16+00', '2027-01-16+00');
select tests.paid(:'f11', 1, '2027-01-20+00', '2027-01-31+00');
-- F7 is suspended during the pause; F8 approved during it. Eligibility is fixed at P.
update public.merchants set status = 'suspended' where id = :'f7';
update public.merchants set status = 'approved' where id = :'f8';
-- A payment outside [P, R) is never counted.
select tests.paid(:'f4', 1, '2026-12-20+00', '2026-12-20+00');

create table tests.fx as select * from private.compute_cover_extension(:'fx', '2027-01-31 00:00+00');
select is((select new_paid_until from tests.fx where merchant_id = :'f1'), '2027-03-10 00:00+00'::timestamptz, 'F1: R + 10 days + 1 month');
select is((select new_paid_until from tests.fx where merchant_id = :'f2'), '2027-03-10 00:00+00'::timestamptz, 'F2: same as F1 (paid after cover ran out)');
select is((select new_paid_until from tests.fx where merchant_id = :'f3'), '2027-02-28 00:00+00'::timestamptz, 'F3: expired cover, R + 1 month');
select is((select new_paid_until from tests.fx where merchant_id = :'f4'), '2027-02-10 00:00+00'::timestamptz, 'F4: R + 10 days; the December payment is not counted');
select is((select new_trial_ends_at from tests.fx where merchant_id = :'f5'), '2027-02-05 00:00+00'::timestamptz, 'F5: trial resumes with its 5 days');
select is((select new_paid_until from tests.fx where merchant_id = :'f5'), '2027-03-08 00:00+00'::timestamptz, 'F5: paid cover follows the trial (36 days remain)');
select is((select new_paid_until from tests.fx where merchant_id = :'f6'), '2027-03-19 00:00+00'::timestamptz, 'F6: R + 19 days + 1 month (counted by paid_at)');
select is((select new_paid_until from tests.fx where merchant_id = :'f7'), '2027-02-10 00:00+00'::timestamptz, 'F7: extended as F4 (approved at P)');
select is((select count(*)::int from tests.fx where merchant_id = :'f8'), 0, 'F8: not extended (suspended at P)');
select is((select new_paid_until from tests.fx where merchant_id = :'f9'), '2027-04-10 00:00+00'::timestamptz, 'F9: R + 10 days + 2 months');
select is((select new_paid_until from tests.fx where merchant_id = :'f10'), '2027-04-30 00:00+00'::timestamptz, 'F10: R + 3 months');
select is((select new_paid_until from tests.fx where merchant_id = :'f11'), '2027-04-02 00:00+00'::timestamptz, 'F11: R + 30 days + 1 month (month end)');
select is((select new_trial_ends_at from tests.fx where merchant_id = :'f1'), '2026-12-01 00:00+00'::timestamptz, 'a trial that ended before P is unchanged');
select is((select months_paid_during_pause from tests.fx where merchant_id = :'f9'), 2, 'both payments during the pause are counted');
select is((select remaining_paid_cover from tests.fx where merchant_id = :'f5'), interval '31 days', 'F5 keeps its 31 days of paid cover after its 5 trial days (36 in all)');
select is((select count(*)::int from tests.fx), 10, 'ten of the eleven fixtures are eligible');

-- Pure: calling it again gives the same answer and writes nothing.
select is((select count(*)::int from private.compute_cover_extension(:'fx', '2027-01-31 00:00+00') c join tests.fx f using (merchant_id)
           where c.new_paid_until is not distinct from f.new_paid_until and c.new_trial_ends_at is not distinct from f.new_trial_ends_at), 10,
  'the calculation is repeatable');
select is((select count(*)::int from private.cover_extensions where pause_id = :'fx'), 0, 'and writes nothing');

-- ===== Security of the new functions ======================================================
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname || '.' || p.proname in ('public.admin_pause_billing', 'public.admin_extend_cover', 'public.admin_resume_billing',
                                                    'private.compute_cover_extension')
             and p.prosecdef and p.proconfig = array['search_path=""']), 4, 'the four functions are security definer with an empty search path');
select is(has_function_privilege('authenticated', 'private.compute_cover_extension(uuid, timestamptz)', 'execute'), false,
  'nobody calls the calculation directly');
select is(has_function_privilege('anon', 'public.admin_pause_billing()', 'execute'), false, 'anon has no execute on admin_pause_billing');
select is(has_function_privilege('service_role', 'public.admin_resume_billing()', 'execute'), false, 'nor the service role on admin_resume_billing');

select * from finish();
rollback;
