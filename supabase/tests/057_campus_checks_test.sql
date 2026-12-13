begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Social onboarding, part 2: campus areas, the location check (no coordinates kept) and its review.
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

insert into public.institutions (id, slug, name, short_name, status, academic_year_end_month, academic_year_end_day)
values ('bbbbbbbb-0000-0000-0000-000000000001', 'campus-uni', 'Campus University', 'CamU', 'active', 7, 31),
       ('bbbbbbbb-0000-0000-0000-000000000002', 'no-area-uni', 'No Area University', 'NAU', 'active', null, null);
select tests.create_user('stu@example.com', 'Stu') as stu \gset
select tests.create_user('far@example.com', 'Far') as far \gset
select tests.create_user('fresh@example.com', 'Fresh') as fresh \gset
select tests.create_user('rev@example.com', 'Rev') as rev \gset
select tests.create_user('adm@example.com', 'Adm') as adm \gset
select tests.create_user('sup@example.com', 'Sup') as sup \gset
insert into public.platform_staff (user_id, role) values (:'rev', 'reviewer'), (:'adm', 'admin'), (:'sup', 'support');
update private.app_settings set value = '1'::jsonb where key = 'social.onboarding_enabled';
insert into public.social_profiles (user_id, username, path, institution_id, adult_confirmed_at)
values (:'stu', 'stu', 'university', 'bbbbbbbb-0000-0000-0000-000000000001', now()),
       (:'far', 'far', 'university', 'bbbbbbbb-0000-0000-0000-000000000002', now()),
       (:'fresh', 'fresh', 'shs_graduate', null, now());

-- ===== No coordinates anywhere ==================================================================
select is((select count(*) from information_schema.columns where table_schema in ('public', 'private')
             and table_name in ('campus_checks', 'campus_check_attempts') and column_name ~ '(lat|lng|lon|coord|location)'),
          0::bigint, 'check tables have no coordinate columns');
select is(has_table_privilege('authenticated', 'public.campus_checks', 'select'), false, 'people cannot read check rows directly');
select is(has_table_privilege('authenticated', 'public.campus_areas', 'select'), false, 'campus areas are not readable directly');

-- ===== Campus areas (admins) ================================================================
select tests.as_user(:'rev', 'aal2');
select throws_ok($$ select public.admin_set_campus_area('bbbbbbbb-0000-0000-0000-000000000001', 5.6, -0.2, 800) $$, 'P0001', 'forbidden', 'reviewers cannot set areas');
select tests.as_user(:'adm', 'aal1');
select throws_ok($$ select public.admin_set_campus_area('bbbbbbbb-0000-0000-0000-000000000001', 5.6, -0.2, 800) $$, 'P0001', 'forbidden', 'admins need two-step');
select tests.as_user(:'adm', 'aal2');
select throws_ok($$ select public.admin_set_campus_area('bbbbbbbb-0000-0000-0000-000000000001', 5.6, -0.2, 50) $$, 'P0001', 'radius_invalid', 'a tiny radius is refused');
select throws_ok($$ select public.admin_set_campus_area('bbbbbbbb-0000-0000-0000-000000000001', 95, -0.2, 800) $$, 'P0001', 'location_invalid', 'a bad latitude is refused');
select lives_ok($$ select public.admin_set_campus_area('bbbbbbbb-0000-0000-0000-000000000001', 5.556000, -0.196000, 800) $$, 'an admin sets an area');
select is((select radius_m from public.admin_campus_areas() where institution_id = 'bbbbbbbb-0000-0000-0000-000000000001'), 800, 'the area lists back');
select is((select radius_m from public.admin_campus_areas() where institution_id = 'bbbbbbbb-0000-0000-0000-000000000002'), null, 'schools without an area are listed too');

-- ===== Submitting ===========================================================================
select tests.as_user(:'fresh');
select throws_ok($$ select public.submit_campus_check(5.556, -0.196, 20) $$, 'P0001', 'school_missing', 'Freshers have no school to check');
select tests.as_user(:'far');
select throws_ok($$ select public.submit_campus_check(5.556, -0.196, 20) $$, 'P0001', 'campus_area_missing', 'a school with no area cannot be checked');
select tests.as_user(:'stu');
select throws_ok($$ select public.submit_campus_check(5.556, -0.196, 500) $$, 'P0001', 'accuracy_low', 'a fuzzy location is refused');
select throws_ok($$ select public.submit_campus_check(null, -0.196, 20) $$, 'P0001', 'location_invalid', 'missing coordinates are refused');
select is(public.submit_campus_check(5.600, -0.196, 20), 'outside', 'about 4.9 km away is outside');
select tests.as_postgres();
select is((select count(*) from public.campus_checks), 0::bigint, 'an outside result creates no check');
select is((select count(*) from private.campus_check_attempts where user_id = :'stu' and not inside), 1::bigint, 'only the attempt is counted');
select tests.as_user(:'stu');
select is(public.submit_campus_check(5.561, -0.196, 30), 'pending', 'about 560 m from the centre is inside');
select is(public.submit_campus_check(5.556, -0.196, 30), 'pending', 'a second try while pending changes nothing');
select tests.as_postgres();
select is((select count(*) from public.campus_checks where user_id = :'stu'), 1::bigint, 'one pending check per person');
select is((select outside_attempts from public.campus_checks where user_id = :'stu'), 1::smallint, 'earlier outside tries are flagged on the check');
select is((select count(*) from public.notifications where kind = 'verification.campus_check'), 3::bigint, 'reviewers, admins and support are told (3 staff)');
select tests.as_user(:'stu');
select is(public.my_campus_check()->>'status', 'pending', 'the person sees pending');

-- ===== The queue ===========================================================================
select tests.as_user(:'stu');
select throws_ok($$ select * from public.admin_campus_checks() $$, 'P0001', 'forbidden', 'students cannot see the queue');
select tests.as_user(:'sup', 'aal2');
select throws_ok($$ select * from public.admin_campus_checks() $$, 'P0001', 'forbidden', 'support cannot see the queue');
select tests.as_user(:'rev', 'aal1');
select throws_ok($$ select * from public.admin_campus_checks() $$, 'P0001', 'forbidden', 'reviewers need two-step');
select tests.as_user(:'rev', 'aal2');
select is((select count(*) from public.admin_campus_checks()), 1::bigint, 'a reviewer sees the queue');
select is((select username from public.admin_campus_checks()), 'stu', 'the queue shows the username');
select id as chk from public.admin_campus_checks() \gset
select throws_ok(format('select public.admin_decide_campus_check(%L, false, null)', :'chk'), 'P0001', 'reason_required', 'a rejection needs a reason');
select lives_ok(format('select public.admin_decide_campus_check(%L, false, %L)', :'chk', 'Outside the campus area'), 'the reviewer rejects with a reason');
select throws_ok(format('select public.admin_decide_campus_check(%L, true, null)', :'chk'), 'P0001', 'check_decided', 'a decided check cannot be decided again');
select tests.as_postgres();
select is((select accuracy_m from public.campus_checks where id = :'chk'), null, 'accuracy is cleared once decided');
select tests.as_user(:'stu');
select is(public.my_campus_check()->>'reason', 'Outside the campus area', 'the person sees the reason');

-- Try again and approve
select is(public.submit_campus_check(5.556, -0.196, 10), 'pending', 'a new check after a rejection');
select tests.as_user(:'adm', 'aal2');
select id as chk2 from public.admin_campus_checks() \gset
select is((select past_rejections from public.admin_campus_checks()), 1::bigint, 'the queue shows past rejections');
select lives_ok(format('select public.admin_decide_campus_check(%L, true)', :'chk2'), 'an admin approves');
select tests.as_postgres();
select isnt((select school_verified_until from public.social_profiles where user_id = :'stu'), null, 'the badge is set');
select ok((select extract(month from school_verified_until at time zone 'Africa/Accra') = 7 and extract(day from school_verified_until at time zone 'Africa/Accra') = 31
             from public.social_profiles where user_id = :'stu'), 'it lasts until the school year ends (31 July)');
select is((select count(*) from public.notifications where user_id = :'stu' and kind = 'verification.campus_approved'), 1::bigint, 'the student is told');
select tests.as_user(:'stu');
select is(public.submit_campus_check(5.556, -0.196, 10), 'already_verified', 'verified people do not check again');
select isnt(public.my_campus_check()->>'verified_until', null, 'my_campus_check shows the badge');

-- Own check
select tests.as_postgres();
insert into public.social_profiles (user_id, username, path, institution_id, adult_confirmed_at)
values (:'rev', 'rev', 'university', 'bbbbbbbb-0000-0000-0000-000000000001', now());
select tests.as_user(:'rev', 'aal2');
select is(public.submit_campus_check(5.556, -0.196, 10), 'pending', 'a reviewer can check in as a student');
select id as own from public.admin_campus_checks() where user_id = :'rev' \gset
select throws_ok(format('select public.admin_decide_campus_check(%L, true)', :'own'), 'P0001', 'cannot_review_own', 'nobody approves their own check');

-- Switch off
select tests.as_postgres();
update private.app_settings set value = '0'::jsonb where key = 'social.onboarding_enabled';
select tests.as_user(:'far');
select throws_ok($$ select public.submit_campus_check(5.556, -0.196, 10) $$, 'P0001', 'feature_paused', 'checks stop while onboarding is off');

select * from finish();
rollback;
