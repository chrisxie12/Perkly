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

-- Fixtures: an active school, two people, a third who stays outside onboarding.
insert into public.institutions (id, slug, name, short_name, status)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'test-uni', 'Test University', 'TU', 'active'),
       ('aaaaaaaa-0000-0000-0000-000000000002', 'closed-uni', 'Closed University', 'CU', 'inactive');
select tests.create_user('ama@example.com', 'Ama') as ama \gset
select tests.create_user('kojo@example.com', 'Kojo') as kojo \gset
select tests.create_user('efua@example.com', 'Efua') as efua \gset
select tests.create_user('yaw@example.com', 'Yaw') as yaw \gset

-- ===== Switch ===================================================================
select is(private.feature_on('social.onboarding_enabled'), false, 'onboarding ships switched off');
select tests.as_user(:'ama');
select is((public.my_onboarding()->>'enabled')::boolean, false, 'my_onboarding says it is off');
select throws_ok($$ select public.confirm_adult('2000-01-01') $$, 'P0001', 'feature_paused', 'steps refuse while off');
select is((public.feature_switches()->>'social_onboarding')::boolean, false, 'feature_switches reports the new key');
select tests.as_postgres();
update private.app_settings set value = '1'::jsonb where key = 'social.onboarding_enabled';

-- ===== Access ===================================================================
select tests.as_anon();
select throws_ok($$ select public.confirm_adult('2000-01-01') $$, '42501', null, 'anon cannot call steps');
select tests.as_postgres();
select is(has_function_privilege('anon', 'public.people_like_me(int)', 'execute'), false, 'anon cannot list people');
select is(has_function_privilege('authenticated', 'private.username_ok(text)', 'execute'), false, 'helpers are private');
select is(has_table_privilege('authenticated', 'public.social_profiles', 'insert'), false, 'no direct inserts');
select is(has_table_privilege('authenticated', 'public.social_profiles', 'update'), false, 'no direct updates');

-- ===== Step 1: birthday ================================================================
select tests.as_user(:'ama');
select throws_ok($$ select public.save_social_identity('Ama Mensah', 'ama') $$, 'P0001', 'adult_not_confirmed', 'identity needs the age step first');
select throws_ok(format('select public.confirm_adult(%L)', (current_date - interval '17 years')::date), 'P0001', 'under_18', 'under 18 is refused');
select tests.as_postgres();
select is((select count(*) from public.social_profiles where user_id = :'ama'), 0::bigint, 'under 18 stores nothing');
select tests.as_user(:'ama');
select throws_ok(format('select public.confirm_adult(%L)', current_date + 1), 'P0001', 'birthday_invalid', 'a future birthday is refused');
select lives_ok(format('select public.confirm_adult(%L)', (current_date - interval '18 years')::date), 'exactly 18 today is allowed');
select tests.as_postgres();
select isnt((select adult_confirmed_at from public.social_profiles where user_id = :'ama'), null, 'the confirmation time is kept');
select hasnt_column('public', 'social_profiles', 'birthday', 'the birthday itself is not stored');

-- ===== Step 2: identity =============================================================
select tests.as_user(:'ama');
select is(public.username_available('@Ama.Codes'), true, 'a free username is available');
select is(public.username_available('perqly'), false, 'reserved names are not available');
select is(public.username_available('a'), false, 'too short is not available');
select is(public.username_available('ama..codes'), false, 'double dots are not allowed');
select throws_ok($$ select public.save_social_identity('Ama Mensah', 'bad name!') $$, 'P0001', 'username_invalid', 'bad characters are refused');
select throws_ok($$ select public.save_social_identity('A', 'ama.codes') $$, 'P0001', 'name_invalid', 'a one-letter name is refused');
select is(public.save_social_identity('  Ama Mensah ', '@Ama.Codes'), 'ama.codes', 'identity saves, lower-cased, @ dropped');
select is((select full_name from public.profiles where id = :'ama'), 'Ama Mensah', 'the display name lands on the profile');
select tests.as_user(:'kojo');
select lives_ok(format('select public.confirm_adult(%L)', date '2000-05-05'), 'Kojo confirms');
select is(public.username_available('AMA.CODES'), false, 'usernames are case-insensitive');
select throws_ok($$ select public.save_social_identity('Kojo', 'ama.codes') $$, 'P0001', 'username_taken', 'a taken username is refused');
select lives_ok($$ select public.save_social_identity('Kojo Owusu', 'kojo') $$, 'Kojo saves a free username');

-- ===== Step 3: path =============================================================
select tests.as_user(:'ama');
select throws_ok($$ select public.save_social_path('university', 'aaaaaaaa-0000-0000-0000-000000000002') $$, 'P0001', 'institution_invalid', 'an inactive school is refused');
select throws_ok($$ select public.save_social_path('university', null) $$, 'P0001', 'institution_invalid', 'university needs a school');
select throws_ok($$ select public.save_social_path('other', null) $$, 'P0001', 'path_invalid', 'unknown paths are refused');
select lives_ok($$ select public.save_social_path('university', 'aaaaaaaa-0000-0000-0000-000000000001') $$, 'Ama picks her university');

-- ===== Step 4: badges ===========================================================
select throws_ok($$ select public.save_social_badges('L500', null, null) $$, 'P0001', 'level_invalid', 'unknown levels are refused');
select lives_ok($$ select public.save_social_badges('L200', 'Presec', 'Hall One') $$, 'Ama saves her badges');
select tests.as_user(:'kojo');
select lives_ok($$ select public.save_social_path('shs_graduate', null) $$, 'Kojo is a Fresher');
select throws_ok($$ select public.save_social_badges('L100', 'Presec', null) $$, 'P0001', 'fresher_badges_only_shs', 'Freshers have no level');
select throws_ok($$ select public.save_social_badges(null, 'Presec', 'Hall One') $$, 'P0001', 'fresher_badges_only_shs', 'Freshers have no hall');
select lives_ok($$ select public.save_social_badges(null, 'PRESEC', null) $$, 'Kojo keeps his SHS badge');

-- ===== Steps 5, 6 and finishing ======================================================
select tests.as_user(:'ama');
select throws_ok($$ select public.complete_onboarding() $$, 'P0001', 'guidelines_missing', 'cannot finish without the house rules');
select lives_ok($$ select public.accept_guidelines() $$, 'Ama accepts the house rules');
select throws_ok($$ select public.save_social_privacy('everyone', false, true) $$, 'P0001', 'privacy_invalid', 'unknown message settings are refused');
select lives_ok($$ select public.save_social_privacy('friends', false, true) $$, 'Ama saves her privacy');
select lives_ok($$ select public.complete_onboarding() $$, 'Ama finishes');
select is((public.my_onboarding()->>'completed')::boolean, true, 'my_onboarding says finished');
select is(public.my_onboarding()->>'dm_policy', 'friends', 'my_onboarding returns the privacy choice');
select tests.as_user(:'kojo');
select lives_ok($$ select public.accept_guidelines() $$, 'Kojo accepts');
select lives_ok($$ select public.complete_onboarding() $$, 'Kojo finishes');

-- ===== Reading rows ===================================================================
select is((select count(*) from public.social_profiles), 1::bigint, 'people read only their own row');

-- ===== Step 8: people like me =======================================================
select is((select count(*) from public.people_like_me() where user_id = :'ama'), 1::bigint, 'Kojo sees Ama (same SHS, any case)');
select is((select match from public.people_like_me() where user_id = :'ama'), 'same_shs', 'the match reason is the SHS');
select tests.as_user(:'ama');
select is((select count(*) from public.people_like_me() where user_id = :'ama'), 0::bigint, 'you never see yourself');
select tests.as_postgres();
update public.social_profiles set suggest_to_schoolmates = false where user_id = :'kojo';
select tests.as_user(:'ama');
select is((select count(*) from public.people_like_me()), 0::bigint, 'people who opted out are hidden');
select tests.as_postgres();
update public.social_profiles set suggest_to_schoolmates = true where user_id = :'kojo';
insert into public.student_blocks (blocker_id, blocked_id) values (:'kojo', :'ama');
select tests.as_user(:'ama');
select is((select count(*) from public.people_like_me()), 0::bigint, 'a block either way hides them');
select tests.as_postgres();
delete from public.student_blocks;
select tests.as_user(:'efua');
select lives_ok(format('select public.confirm_adult(%L)', date '2001-01-01'), 'Efua confirms');
select lives_ok($$ select public.save_social_identity('Efua', 'efua') $$, 'Efua names herself');
select lives_ok($$ select public.save_social_path('shs_graduate', null) $$, 'Efua is a Fresher');
select lives_ok($$ select public.save_social_badges(null, 'Presec', null) $$, 'Efua shares the SHS');
select is((select count(*) from public.people_like_me()), 2::bigint, 'Efua sees both finished Presec people');
select tests.as_user(:'ama');
select is((select count(*) from public.people_like_me() where user_id = :'efua'), 0::bigint, 'unfinished accounts are not suggested');

-- ===== Account deletion cascades =====================================================
select tests.as_postgres();
delete from auth.users where id = :'yaw';
select is((select count(*) from public.social_profiles where user_id = :'yaw'), 0::bigint, 'nothing left after deletion');

-- ===== Switch admin =============================================================
select tests.as_user(:'ama');
select throws_ok($$ select public.admin_set_feature_switch('social.onboarding_enabled', false) $$, 'P0001', 'forbidden', 'only super admins switch it');

select * from finish();
rollback;
