begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
-- These tests start from everything switched off (the release turns the social app on: 20261216090000).
update private.app_settings set value = '0'::jsonb
 where key in ('social.onboarding_enabled', 'social.feed_enabled', 'pilot.friends_enabled', 'campus.posts_enabled');

-- Social onboarding, part 1: social profiles, the steps, schoolmate suggestions and the switch.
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

-- Fixtures: two schools; three people who finished the social setup, one who didn't.
insert into public.institutions (id, slug, name, short_name, status)
values ('bbbbbbbb-0000-0000-0000-000000000001', 'uni-one', 'Uni One', 'U1', 'active'),
       ('bbbbbbbb-0000-0000-0000-000000000002', 'uni-two', 'Uni Two', 'U2', 'active');
select tests.create_user('ama@s.example', 'Ama Mensah') as ama \gset
select tests.create_user('kojo@s.example', 'Kojo Owusu') as kojo \gset
select tests.create_user('efua@s.example', 'Efua Asante') as efua \gset
select tests.create_user('half@s.example', 'Halfway Person') as half \gset
insert into public.social_profiles (user_id, username, path, institution_id, level, shs_name, adult_confirmed_at,
  guidelines_accepted_at, findable_by_name, suggest_to_schoolmates, onboarding_completed_at)
values (:'ama', 'ama', 'university', 'bbbbbbbb-0000-0000-0000-000000000001', 'L200', null, now(), now(), true, true, now()),
       (:'kojo', 'kojo.o', 'university', 'bbbbbbbb-0000-0000-0000-000000000002', 'L100', null, now(), now(), true, false, now()),
       (:'efua', 'efua', 'shs_graduate', null, null, 'PRESEC', now(), now(), false, false, now()),
       (:'half', 'halfway', 'university', 'bbbbbbbb-0000-0000-0000-000000000001', null, null, now(), null, true, true, null);

-- ===== While social onboarding is off, nobody here is a member =========================
select tests.as_user(:'ama');
select throws_ok($$ select public.search_classmates('Kojo') $$, 'P0001', 'not_verified', 'switched off: not a member');
select tests.as_postgres();
update private.app_settings set value = '1'::jsonb where key = 'social.onboarding_enabled';

-- ===== Helpers stay private ===========================================================
select is(has_function_privilege('authenticated', 'private.is_friend_member(uuid)', 'execute'), false, 'member check is private');
select is(has_function_privilege('authenticated', 'private.accepts_requests(uuid)', 'execute'), false, 'request check is private');

-- ===== Membership ===================================================================
select ok(private.is_friend_member(:'ama'), 'finished setup: a member');
select ok(not private.is_friend_member(:'half'), 'guidelines not accepted yet: not a member');
-- On the "Your people" step (guidelines accepted, not finished yet): a member, so Add friend works there.
select tests.create_user('step@s.example', 'Step Person') as step \gset
insert into public.social_profiles (user_id, username, path, institution_id, adult_confirmed_at, guidelines_accepted_at)
values (:'step', 'step', 'university', 'bbbbbbbb-0000-0000-0000-000000000001', now(), now());
select ok(private.is_friend_member(:'step'), 'on the Your people step: a member');
update public.profiles set is_suspended = true where id = :'efua';
select ok(not private.is_friend_member(:'efua'), 'suspended: not a member');
update public.profiles set is_suspended = false where id = :'efua';
select is(private.member_line(:'ama'), 'U1', 'a university member shows their school');
select is(private.member_line(:'efua'), 'Fresher · PRESEC', 'a fresher shows their SHS');

-- ===== Search ===================================================================
select tests.as_user(:'ama');
select is((select array_agg(name) from public.search_classmates('Kojo')), array['Kojo Owusu'], 'found by name across schools');
select is((select array_agg(name) from public.search_classmates('@kojo')), array['Kojo Owusu'], 'found by @username');
select is((select programme from public.search_classmates('kojo')), 'U2', 'with their school');
select is((select count(*)::int from public.search_classmates('Efua')), 0, 'not findable by name: not found');
select is((select count(*)::int from public.search_classmates('Halfway')), 0, 'not far enough in setup: not found');
select tests.as_user(:'half');
select throws_ok($$ select public.search_classmates('Ama') $$, 'P0001', 'not_verified', 'not far enough in setup: cannot search');

-- ===== Requests and chat ==========================================================
select tests.as_user(:'efua');
select is(public.send_friend_request(:'ama'), 'requested', 'Efua asks Ama (Ama is suggested to schoolmates)');
select throws_ok(format('select public.send_friend_request(%L)', :'half'), 'P0001', 'student_not_found', 'not to someone not far enough in setup');
select tests.as_user(:'ama');
select is((select direction from public.list_friend_requests()), 'incoming', 'Ama sees the request');
select is((select programme from public.list_friend_requests()), 'Fresher · PRESEC', 'with where Efua is from');
select lives_ok(format('select public.respond_friend_request(%L, true)', :'efua'), 'Ama accepts');
select is((select array_agg(name) from public.list_friends()), array['Efua Asante'], 'they are friends');
select public.start_friend_chat(:'efua') as chat \gset
select ok(:'chat' is not null, 'Ama opens a chat with Efua');
select lives_ok(format('select public.send_friend_message(%L, %L)', :'chat', 'Hi Efua!'), 'and sends a message');

-- Kojo doesn't accept suggestion requests, but is findable by name: requests are allowed.
select is(public.send_friend_request(:'kojo'), 'requested', 'Ama asks Kojo, who is findable by name');

-- Blocks still win.
select tests.as_postgres();
insert into public.student_blocks (blocker_id, blocked_id) values (:'kojo', :'ama');
select tests.as_user(:'ama');
select is((select count(*)::int from public.search_classmates('Kojo')), 0, 'a block hides Kojo');

-- Reporting works for members without a Deals profile.
select tests.as_user(:'efua');
select lives_ok(format('select public.report_student(%L, %L)', :'ama', 'spam'), 'members can be reported');

select * from finish();
rollback;
