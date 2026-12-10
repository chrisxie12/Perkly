begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Deactivation PR, M1: the fail-closed switch reader and the two new switches (gate 7).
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
create function tests.as_postgres()
returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select no_plan();
select set_config('perqly.seed_pilot', 'on', true);

-- ===== The reader ==========================================================================
select is(private.feature_on('pilot.deals_enabled'), true, 'Deals ship switched on');
select is(private.feature_on('pilot.partner_review_enabled'), true, 'partner review ships switched on');
select is(private.feature_on('pilot.no_such_switch'), false, 'a missing switch reads as off');
update private.app_settings set value = '"1"'::jsonb where key = 'pilot.deals_enabled';
select is(private.feature_on('pilot.deals_enabled'), false, 'the string "1" reads as off');
update private.app_settings set value = 'true'::jsonb where key = 'pilot.deals_enabled';
select is(private.feature_on('pilot.deals_enabled'), false, 'true reads as off');
update private.app_settings set value = '2'::jsonb where key = 'pilot.deals_enabled';
select is(private.feature_on('pilot.deals_enabled'), false, '2 reads as off');
update private.app_settings set value = '{"on": 1}'::jsonb where key = 'pilot.deals_enabled';
select is(private.feature_on('pilot.deals_enabled'), false, 'an object reads as off, without an error');
update private.app_settings set value = '0'::jsonb where key = 'pilot.deals_enabled';
select is(private.feature_on('pilot.deals_enabled'), false, '0 reads as off');
update private.app_settings set value = '1.0'::jsonb where key = 'pilot.deals_enabled';
select is(private.feature_on('pilot.deals_enabled'), true, 'the number 1 reads as on');
delete from private.app_settings where key = 'pilot.deals_enabled';
select is(private.feature_on('pilot.deals_enabled'), false, 'a deleted switch reads as off');

select is(has_function_privilege('anon', 'private.feature_on(text)', 'execute'), false, 'anon cannot call feature_on');
select is(has_function_privilege('authenticated', 'private.feature_on(text)', 'execute'), false, 'nor can signed-in users');
select is(has_function_privilege('service_role', 'private.feature_on(text)', 'execute'), false, 'nor the service role');
select is(has_function_privilege('public', 'private.feature_on(text)', 'execute'), false, 'nor PUBLIC');
select ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'private.feature_on(text)'::regprocedure),
  'feature_on is security definer with an empty search path');

-- ===== Who can change the switches =========================================================
select tests.create_user('ama@switches.example', 'Ama Student') as ama \gset
select tests.create_user('support@switches.example', 'Perqly Support') as supp \gset
select tests.create_user('admin@switches.example', 'Perqly Admin') as adm \gset
select tests.create_user('boss@switches.example', 'Perqly Boss') as boss \gset
insert into public.platform_staff (user_id, role) values (:'supp', 'support'), (:'adm', 'admin'), (:'boss', 'super_admin');

select tests.as_anon();
select throws_ok($$select public.admin_set_feature_switch('pilot.deals_enabled', true)$$, '42501', null, 'anon cannot change a switch');
select throws_ok($$select public.feature_switches()$$, '42501', null, 'nor read the switches');
select tests.as_user(:'ama');
select throws_ok($$select public.admin_set_feature_switch('pilot.deals_enabled', true)$$, 'P0001', 'forbidden', 'a student cannot');
select tests.as_user(:'supp', 'aal2');
select throws_ok($$select public.admin_set_feature_switch('pilot.partner_review_enabled', false)$$, 'P0001', 'forbidden', 'support cannot');
select tests.as_user(:'adm', 'aal2');
select throws_ok($$select public.admin_set_feature_switch('pilot.partner_review_enabled', false)$$, 'P0001', 'forbidden', 'an admin cannot');
select tests.as_user(:'boss', 'aal1');
select throws_ok($$select public.admin_set_feature_switch('pilot.deals_enabled', true)$$, 'P0001', 'forbidden', 'a super admin without two-factor cannot');

select tests.as_user(:'boss', 'aal2');
select lives_ok($$select public.admin_set_feature_switch('pilot.deals_enabled', true)$$, 'a super admin switches Deals back on (the row is re-created)');
select lives_ok($$select public.admin_set_feature_switch('pilot.partner_review_enabled', false)$$, 'and partner review off');
select throws_ok($$select public.admin_set_feature_switch('billing.enabled', false)$$, 'P0001', 'setting_not_tunable', 'billing is not a feature switch');
select throws_ok($$select public.admin_set_feature_switch('pilot.deals_enabled', null)$$, 'P0001', 'setting_not_tunable', 'a null value is refused');

select tests.as_user(:'ama');
select is((public.feature_switches() ->> 'deals')::boolean, true, 'everyone signed in sees Deals on');
select is((public.feature_switches() ->> 'partner_review')::boolean, false, 'and partner review off');
select ok(public.feature_switches() ?& array['friends', 'bookings', 'campus', 'deals', 'partner_review'], 'all five switches are reported');

select tests.as_postgres();
select is((select count(*)::int from public.audit_logs where action = 'platform.setting_changed'
           and after ->> 'key' in ('pilot.deals_enabled', 'pilot.partner_review_enabled')), 2, 'each change is audited');
select is((select after -> 'value' from public.audit_logs where action = 'platform.setting_changed'
           and after ->> 'key' = 'pilot.partner_review_enabled'), '0'::jsonb, 'with the value it was set to');

-- Off then on restores the original state.
select tests.as_user(:'boss', 'aal2');
select public.admin_set_feature_switch('pilot.partner_review_enabled', true);
select tests.as_postgres();
select is(private.feature_on('pilot.partner_review_enabled'), true, 'switching back on restores it');

-- ===== deal_preview for anonymous visitors, Deals on and off ==============================
select id as beauty from public.merchant_categories where slug = 'beauty' \gset
select tests.create_user('owner@switches.example', 'Abena Owner') as owner \gset
select tests.as_user(:'owner', 'aal2');
select public.register_merchant('Switch Barbers', :'beauty') as m \gset
select public.upsert_merchant_branch(:'m', null, 'Tesano', null, null, 'Accra', null, 5.6145, -0.2310) as b1 \gset
select public.upsert_catalogue_item(:'m', 'service', null, 'Haircut', 80) as cut \gset
select public.upsert_offer(:'m', null, 'service', :'cut', 'percentage', 20, 'Show your pass') as o1 \gset
select public.sign_merchant_agreement(:'m', 1, 'Abena Owner', 'Owner', 'Switch Barbers Ltd', true);
select public.submit_merchant_for_review(:'m');
select tests.as_user(:'adm', 'aal2'); select public.decide_merchant(:'m', 'approve');
select tests.as_user(:'owner', 'aal2'); select public.submit_offer(:'o1');
select tests.as_user(:'adm', 'aal2'); select public.moderate_offer(:'o1', 'approve');

select tests.as_anon();
select is((select count(*)::int from public.deal_preview(:'o1')), 1, 'with Deals on, anyone with the link sees the deal (no new anon grant needed)');
select is(has_function_privilege('anon', 'private.feature_on(text)', 'execute'), false, 'while anon still cannot call feature_on');
select tests.as_user(:'boss', 'aal2');
select public.admin_set_feature_switch('pilot.deals_enabled', false);
select tests.as_anon();
select is((select count(*)::int from public.deal_preview(:'o1')), 0, 'with Deals off, the link shows nothing');
select tests.as_user(:'boss', 'aal2');
select public.admin_set_feature_switch('pilot.deals_enabled', true);
select tests.as_anon();
select is((select count(*)::int from public.deal_preview(:'o1')), 1, 'and back on, it shows again');

select * from finish();
rollback;
