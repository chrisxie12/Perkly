begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Deactivation PR, M2: Deals and bookings enforced in the database (gates 7 and 7b).
-- Every guarded function refuses with feature_paused while its switch is off and passes
-- the switch check when it is on; every function left unguarded still runs while both
-- switches are off; every live-offer reader sees nothing while Deals are off; and
-- switching back on restores everything. Full behaviour with the switches on is proven
-- by the existing suite, which runs with them on.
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
create function tests.verify(p_user uuid)
returns void language sql as $$
  update public.student_profiles
     set verification_status = 'verified', verified_at = now() - interval '1 day', verified_until = now() + interval '1 year'
   where user_id = p_user;
$$;
create function tests.switch(p_key text, p_on boolean)
returns void language sql security definer set search_path = '' as $$
  update private.app_settings set value = to_jsonb(case when p_on then 1 else 0 end) where key = p_key;
$$;
-- Calls a public function with every argument null and returns the error message, or 'ok'.
-- With the guard as the first statement, a paused function raises feature_paused whatever
-- its arguments; any other result means the call got past the switch.
create function tests.null_call(p_name text)
returns text language plpgsql as $$
declare
  v_sql text;
begin
  select format('select public.%I(%s)', p.proname,
                coalesce((select string_agg(format('null::%s', format_type(t, null)), ', ' order by o)
                          from unnest(p.proargtypes::oid[]) with ordinality as a(t, o)), ''))
    into strict v_sql
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = p_name;
  begin
    execute v_sql;
    return 'ok';
  exception when others then
    return sqlerrm;
  end;
end;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select no_plan();
select set_config('perqly.seed_pilot', 'on', true);

create table tests.guarded (fn text, switch text);
insert into tests.guarded values
  ('register_merchant', 'deals'), ('submit_merchant_for_review', 'deals'), ('update_merchant_profile', 'deals'),
  ('update_shop_details', 'deals'), ('upsert_merchant_branch', 'deals'), ('set_branch_hours', 'deals'),
  ('set_branch_location', 'deals'), ('add_merchant_photo', 'deals'), ('edit_merchant_photo', 'deals'),
  ('add_merchant_user', 'deals'), ('remove_merchant_user', 'deals'),
  ('upsert_offer', 'deals'), ('submit_offer', 'deals'), ('set_offer_state', 'deals'), ('set_offer_run_times', 'deals'),
  ('upsert_catalogue_item', 'deals'),
  ('open_redemption_session', 'deals'), ('record_payment', 'deals'), ('void_redemption', 'deals'),
  ('record_qr_download', 'deals'), ('reissue_branch_qr', 'deals'),
  ('start_conversation', 'deals'), ('send_message', 'deals'), ('react_to_message', 'deals'),
  ('open_dispute', 'deals'), ('submit_merchant_review', 'deals'), ('set_pass_photo', 'deals'),
  ('request_booking', 'bookings'), ('respond_to_booking', 'bookings'), ('respond_to_reschedule', 'bookings'),
  ('save_availability_rule', 'bookings'), ('add_availability_exception', 'bookings'), ('set_service_bookable', 'bookings');
create table tests.unguarded (fn text);
insert into tests.unguarded values
  ('cancel_booking'), ('mark_booking'), ('delete_availability_rule'), ('delete_availability_exception'),
  ('set_conversation_blocked'), ('mark_conversation_read'), ('student_set_business_blocked'),
  ('send_friend_message'), ('react_to_friend_message'), ('pin_message'), ('report_chat'), ('set_chat_pref'),
  ('leave_friend_chat'), ('mark_friend_chat_read'), ('set_friend_chat_disappear'),
  ('delete_my_review'), ('report_review'),
  ('get_conversation'), ('list_my_conversations'), ('list_offers'), ('get_offer'), ('deal_preview');
grant select on tests.guarded, tests.unguarded to anon, authenticated;

-- A live deal, a verified student, and a business conversation, all made with the switches on.
select id as gctu from public.institutions where slug = 'gctu' \gset
select id as beauty from public.merchant_categories where slug = 'beauty' \gset
select tests.create_user('owner@pause.example', 'Abena Owner') as owner \gset
select tests.create_user('admin@pause.example', 'Perqly Admin') as padmin \gset
select tests.create_user('ama@pause.example', 'Ama Student') as ama \gset
select tests.create_user('kofi@pause.example', 'Kofi Student') as kofi \gset
insert into public.platform_staff (user_id, role) values (:'padmin', 'admin');
select tests.switch('pilot.bookings_enabled', true);

select tests.as_user(:'owner', 'aal2');
select public.register_merchant('Pause Barbers', :'beauty') as m \gset
select public.upsert_merchant_branch(:'m', null, 'Tesano', null, null, 'Accra', null, 5.6145, -0.2310) as b1 \gset
select public.upsert_catalogue_item(:'m', 'service', null, 'Haircut', 80) as cut \gset
select public.upsert_offer(:'m', null, 'service', :'cut', 'percentage', 20, 'Show your pass') as o1 \gset
select public.sign_merchant_agreement(:'m', 1, 'Abena Owner', 'Owner', 'Pause Barbers Ltd', true);
select public.submit_merchant_for_review(:'m');
select tests.as_user(:'padmin', 'aal2'); select public.decide_merchant(:'m', 'approve');
select tests.as_user(:'owner', 'aal2'); select public.submit_offer(:'o1');
select tests.as_user(:'padmin', 'aal2'); select public.moderate_offer(:'o1', 'approve');
select tests.as_user(:'ama'); select public.upsert_student_profile(:'gctu');
select tests.as_user(:'kofi'); select public.upsert_student_profile(:'gctu');
select tests.as_postgres();
select tests.verify(:'ama'); select tests.verify(:'kofi');
insert into public.favourites (student_id, merchant_id) values (:'ama', :'m');
insert into public.friendships (user_a, user_b, requested_by, status, responded_at)
values (least(:'ama'::uuid, :'kofi'::uuid), greatest(:'ama'::uuid, :'kofi'::uuid), :'ama', 'accepted', now());
select tests.as_user(:'ama');
select public.share_deal(:'kofi', :'o1', 'Try this') as share1 \gset
select public.start_conversation(:'m') as conv \gset
select public.send_message(:'conv', 'Do you open on Sunday?') as msg1 \gset

-- Baseline with Deals on.
select tests.as_anon();
select is((select count(*)::int from public.deal_preview(:'o1')), 1, 'with Deals on, a shared deal link shows the deal');
select tests.as_user(:'ama');
select ok(private.offer_is_live(:'o1', :'gctu'), 'with Deals on, the offer is live');
select ok((select count(*) from public.list_offers(null, null, null, 50, 0) where offer_id = :'o1') = 1, 'and listed');
select is((select sum(live_offers)::int from public.list_favourite_merchants()), 1, 'the favourite shop shows one live deal');
select tests.as_user(:'kofi');
select is((select count(*)::int from public.list_shared_deals() where live), 1, 'the shared deal shows as live to the friend');
select tests.as_user(:'ama');
select ok(public.get_offer(:'o1') is not null, 'get_offer returns it');
select tests.as_postgres();
select ok(private.offer_redeemable_at(:'o1', :'b1', :'gctu'), 'redeemable at its branch');
select is(jsonb_array_length(private.branch_offers(:'b1', :'ama', :'gctu')), 1, 'and offered at the counter');
select tests.as_user(:'ama');

-- ===== Deals off ===========================================================================
select tests.as_postgres();
select tests.switch('pilot.deals_enabled', false);
select tests.switch('pilot.bookings_enabled', false);

select tests.as_user(:'owner', 'aal2');
select is(tests.null_call(g.fn), 'feature_paused', format('%s is refused while %s is off', g.fn, g.switch))
from tests.guarded g order by g.fn;
select isnt(tests.null_call(u.fn), 'feature_paused', format('%s still runs while Deals and bookings are off', u.fn))
from tests.unguarded u order by u.fn;

-- Every reader of live offers sees nothing.
select tests.as_anon();
select is((select count(*)::int from public.deal_preview(:'o1')), 0, 'deal_preview shows nothing to anonymous visitors');
select tests.as_user(:'ama');
select ok(not private.offer_is_live(:'o1', :'gctu'), 'offer_is_live is false');
select is((select count(*)::int from public.list_offers(null, null, null, 50, 0)), 0, 'list_offers lists nothing');
select tests.as_postgres();
select ok(not private.offer_redeemable_at(:'o1', :'b1', :'gctu'), 'offer_redeemable_at is false (counter and scan)');
select is(jsonb_array_length(private.branch_offers(:'b1', :'ama', :'gctu')), 0, 'branch_offers offers nothing at the counter');
select tests.as_user(:'ama');
select ok(public.get_offer(:'o1') is null, 'get_offer returns nothing');
select throws_ok(format('select public.share_deal(%L, %L, null)', :'kofi', :'o1'), 'P0001', 'offer_not_found', 'share_deal refuses');
select is((select coalesce(sum(live_offers), 0)::int from public.list_favourite_merchants()), 0, 'the favourite shop shows no live deals');
select tests.as_user(:'kofi');
select is((select count(*)::int from public.list_shared_deals() where live), 0, 'the shared deal shows as not live');
select tests.as_user(:'ama');

-- Business chat: history stays readable, nothing new can be sent, the student can still block.
select ok(public.get_conversation(:'conv') is not null, 'the student can still read the business conversation');
select throws_ok(format('select public.send_message(%L, %L)', :'conv', 'Hello?'), 'P0001', 'feature_paused', 'but cannot send in it');
select lives_ok(format('select public.student_set_business_blocked(%L, true)', :'conv'), 'and can still block the business');

-- Database rows are untouched by switching off.
select tests.as_postgres();
select is((select status::text from public.offers where id = :'o1'), 'active', 'the offer keeps its status');
select is((select count(*)::int from public.messages where conversation_id = :'conv'), 1, 'the message is kept');

-- ===== Back on: everything is restored =====================================================
select tests.switch('pilot.deals_enabled', true);
select tests.switch('pilot.bookings_enabled', true);
select tests.as_user(:'owner', 'aal2');
select isnt(tests.null_call(g.fn), 'feature_paused', format('%s passes the switch check once %s is back on', g.fn, g.switch))
from tests.guarded g order by g.fn;
select tests.as_anon();
select is((select count(*)::int from public.deal_preview(:'o1')), 1, 'the shared deal link works again');
select tests.as_user(:'ama');
select ok(private.offer_is_live(:'o1', :'gctu'), 'the offer is live again');
select lives_ok(format('select public.student_set_business_blocked(%L, false)', :'conv'), 'the student unblocks the business');
select lives_ok(format('select public.send_message(%L, %L)', :'conv', 'Back again'), 'and can send again');

-- A switch whose value is anything but the number 1 counts as off.
select tests.as_postgres();
update private.app_settings set value = '"1"'::jsonb where key = 'pilot.deals_enabled';
select tests.as_user(:'ama');
select ok(not private.offer_is_live(:'o1', :'gctu'), 'a malformed Deals value reads as off');

select * from finish();
rollback;
