begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
select set_config('perqly.seed_pilot', 'on', true);

insert into public.institutions (id, slug, name, short_name, status)
values ('dddddddd-0000-0000-0000-000000000001', 'camp-uni', 'Camp Uni', 'CU', 'active');
insert into auth.users (id, email, raw_user_meta_data) values
  ('dddddddd-1111-0000-0000-000000000001', 'm@x.com', '{"full_name":"Member"}'),
  ('dddddddd-1111-0000-0000-000000000002', 'f@x.com', '{"full_name":"Fresher"}');
insert into public.social_profiles (user_id, username, path, institution_id, shs_name, adult_confirmed_at, guidelines_accepted_at, onboarding_completed_at)
values ('dddddddd-1111-0000-0000-000000000001', 'member', 'university', 'dddddddd-0000-0000-0000-000000000001', null, now(), now(), now()),
       ('dddddddd-1111-0000-0000-000000000002', 'fresher', 'shs_graduate', null, 'PRESEC', now(), now(), now());
update private.app_settings set value = '1'::jsonb where key = 'social.onboarding_enabled';

select ok(private.student_verified_at('dddddddd-1111-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001'), 'a member counts as a student of the university they picked');
select ok(not private.student_verified_at('dddddddd-1111-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000001'), 'a fresher is not a student there yet');
update public.profiles set is_suspended = true where id = 'dddddddd-1111-0000-0000-000000000001';
select ok(not private.student_verified_at('dddddddd-1111-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001'), 'suspended members never count');
update public.profiles set is_suspended = false where id = 'dddddddd-1111-0000-0000-000000000001';
update private.app_settings set value = '0'::jsonb where key = 'social.onboarding_enabled';
select ok(not private.student_verified_at('dddddddd-1111-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001'), 'not while social onboarding is off');

select set_config('request.jwt.claims', '{"sub":"dddddddd-1111-0000-0000-000000000001","role":"authenticated"}', true);
select is(private.my_institution(), 'dddddddd-0000-0000-0000-000000000001'::uuid, 'my school is the one picked in setup');

select * from finish();
rollback;
