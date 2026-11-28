begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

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
     set verification_status = 'verified', verified_at = now() - interval '1 month', verified_until = now() + interval '1 year'
   where user_id = p_user;
$$;
create function tests.switch(p_key text, p_on boolean)
returns void language sql as $$
  update private.app_settings set value = to_jsonb(case when p_on then 1 else 0 end) where key = p_key;
$$;
-- Move an event's times as if time had passed (tests only).
create function tests.move_event(p_post uuid, p_starts interval, p_ends interval default null)
returns void language sql as $$
  update public.campus_events set starts_at = now() + p_starts, ends_at = case when p_ends is null then null else now() + p_ends end
   where post_id = p_post;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select plan(12);

select id as gctu from public.institutions where slug = 'gctu' \gset
select tests.create_user('admin@perqly.example', 'Perqly Admin') as padmin \gset
select tests.create_user('super@perqly.example', 'Perqly Super') as psuper \gset
select tests.create_user('kofi@student.example', 'Kofi Owner') as s1 \gset
insert into public.platform_staff (user_id, role) values (:'padmin', 'admin'), (:'psuper', 'super_admin');
select tests.as_user(:'s1'); select public.upsert_student_profile(:'gctu');
select tests.as_postgres();
select tests.verify(:'s1');

select tests.as_user(:'psuper', 'aal2');
select public.admin_set_campus_switch('campus.posts_enabled', true);
select tests.as_user(:'padmin', 'aal2');
select public.admin_create_organisation(:'gctu', 'club', 'GCTU Tech Club', 'tech') as org \gset
select public.admin_set_organisation_status(:'org', 'verified');
select public.admin_set_organisation_member(:'org', :'s1', 'owner', 'President');

create temporary table ev_base as select jsonb_build_object(
  'title', 'Career talk', 'description', 'A talk about first jobs after school.', 'category', 'career',
  'event_type', 'event', 'starts_at', now() + interval '3 days', 'ends_at', now() + interval '3 days 2 hours') as data;
grant select on ev_base to authenticated;

-- Online events can be created: no venue needed ----------------------------------------------------
select tests.as_user(:'s1');
select lives_ok(
  format('select public.save_event(null, %L, %L)', :'org', (select data from ev_base) || '{"format": "online", "online_platform": "Google Meet", "online_link": "https://meet.example/abc"}'),
  'an organiser can create an online event without a venue');
select public.save_event(null, :'org', (select data from ev_base) || '{"title": "Online one", "format": "online", "online_link": "https://meet.example/xyz"}') as online \gset
select tests.as_postgres();
select is((select format from public.campus_events where post_id = :'online'), 'online', 'it is stored as online');
select is((select venue from public.campus_events where post_id = :'online'), null, 'with no venue');
select tests.as_user(:'s1');
select lives_ok(format('select public.publish_event(%L)', :'online'), 'and it can be published');

-- Perqly admins too.
select tests.as_user(:'padmin', 'aal2');
select lives_ok(
  format('select public.save_event(null, %L, %L)', :'org', (select data from ev_base) || '{"title": "Admin online", "format": "online", "online_link": "https://meet.example/adm"}'),
  'a Perqly admin can create an online event');

-- The venue rule still holds ------------------------------------------------------------------------
select tests.as_user(:'s1');
select throws_ok(
  format('select public.save_event(null, %L, %L)', :'org', (select data from ev_base) || '{"format": "physical"}'),
  'P0001', 'event_invalid', 'an in-person event still needs a venue');
select throws_ok(
  format('select public.save_event(null, %L, %L)', :'org', (select data from ev_base) || '{"format": "hybrid"}'),
  'P0001', 'event_invalid', 'so does a hybrid one');
select throws_ok(
  format('select public.save_event(null, %L, %L)', :'org', (select data from ev_base) || '{"format": "teleport", "venue": "Hall"}'),
  'P0001', 'event_invalid', 'an unknown format is refused');
select lives_ok(
  format('select public.save_event(null, %L, %L)', :'org', (select data from ev_base) || '{"title": "No format given", "venue": "Hall"}'),
  'leaving the format out still makes an in-person event');

-- Switching format on an existing event --------------------------------------------------------------
select public.save_event(null, :'org', (select data from ev_base) || '{"title": "Switcher", "format": "physical", "venue": "Main hall"}') as sw \gset
select lives_ok(
  format('select public.save_event(%L, null, %L)', :'sw', '{"format": "online", "venue": null, "online_link": "https://meet.example/sw"}'),
  'an in-person event can be switched to online, clearing the venue');
select tests.as_postgres();
select is((select format || '/' || coalesce(venue, '-') from public.campus_events where post_id = :'sw'), 'online/-', 'it is online with no venue');
select tests.as_user(:'s1');
select throws_ok(
  format('select public.save_event(%L, null, %L)', :'sw', '{"format": "physical"}'),
  'P0001', 'event_invalid', 'switching back to in person needs a venue');

select * from finish();
rollback;
