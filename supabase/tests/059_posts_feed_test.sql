begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
-- These tests start from everything switched off (the release turns the social app on: 20261216090000).
update private.app_settings set value = '0'::jsonb
 where key in ('social.onboarding_enabled', 'social.feed_enabled', 'pilot.friends_enabled', 'campus.posts_enabled');

-- Social app phase 2: posts, the feed, likes, comments, reports and the switch.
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

insert into public.institutions (id, slug, name, short_name, status)
values ('cccccccc-0000-0000-0000-000000000001', 'feed-uni', 'Feed University', 'FU', 'active'),
       ('cccccccc-0000-0000-0000-000000000002', 'other-uni', 'Other University', 'OU', 'active');
select tests.create_user('ama@x.com', 'Ama') as ama \gset
select tests.create_user('kojo@x.com', 'Kojo') as kojo \gset
select tests.create_user('esi@x.com', 'Esi') as esi \gset
select tests.create_user('fresh@x.com', 'Fresh') as fresh \gset
select tests.create_user('new@x.com', 'Newbie') as newbie \gset
select tests.create_user('sup@x.com', 'Sup') as sup \gset
insert into public.platform_staff (user_id, role) values (:'sup', 'support');
-- Ama and Kojo: at Feed U. Esi: at Other U. Fresh: a fresher (no university). Newbie: not finished.
insert into public.social_profiles (user_id, username, path, institution_id, adult_confirmed_at, guidelines_accepted_at, onboarding_completed_at) values
  (:'ama', 'ama', 'university', 'cccccccc-0000-0000-0000-000000000001', now(), now(), now()),
  (:'kojo', 'kojo', 'university', 'cccccccc-0000-0000-0000-000000000001', now(), now(), now()),
  (:'esi', 'esi', 'university', 'cccccccc-0000-0000-0000-000000000002', now(), now(), now());
insert into public.social_profiles (user_id, username, path, adult_confirmed_at, guidelines_accepted_at, onboarding_completed_at)
values (:'fresh', 'fresh', 'shs_graduate', now(), now(), now());
insert into public.social_profiles (user_id, username, path, adult_confirmed_at) values (:'newbie', 'newbie', 'shs_graduate', now());

-- ===== Switch and access =====================================================================
select is(private.feature_on('social.feed_enabled'), false, 'the feed ships switched off');
select tests.as_user(:'ama');
select throws_ok($$ select public.create_social_post('hi') $$, 'P0001', 'feature_paused', 'posting refuses while off');
select throws_ok($$ select public.social_feed() $$, 'P0001', 'feature_paused', 'the feed refuses while off');
select tests.as_postgres();
update private.app_settings set value = '1'::jsonb where key = 'social.feed_enabled';
select is(has_table_privilege('authenticated', 'public.social_posts', 'select'), false, 'posts are closed to direct reads');
select is(has_table_privilege('authenticated', 'public.social_post_likes', 'insert'), false, 'likes are closed to direct writes');
select is(has_function_privilege('anon', 'public.social_feed(text, timestamptz, int)', 'execute'), false, 'anon cannot read the feed');

-- ===== Who can post ========================================================================
select tests.as_user(:'newbie');
select throws_ok($$ select public.social_feed() $$, 'P0001', 'setup_required', 'unfinished setup cannot read the feed');
select tests.as_user(:'fresh');
select throws_ok($$ select public.create_social_post('hello', 'campus') $$, 'P0001', 'no_school', 'Freshers cannot post to My campus');
select public.create_social_post('Fresher hello') as p_fresh \gset
select tests.as_postgres();
delete from public.social_posts where id = :'p_fresh';
select tests.as_user(:'fresh');
select is(jsonb_array_length(public.social_feed()), 0, 'Freshers can read the feed');
select tests.as_user(:'ama');
select throws_ok($$ select public.create_social_post('   ') $$, 'P0001', 'post_invalid', 'empty posts are refused');
select throws_ok(format('select public.create_social_post(%L)', repeat('x', 1001)), 'P0001', 'post_invalid', 'over 1,000 characters is refused');
select public.create_social_post('Everyone post', 'everyone') as p_all \gset
select public.create_social_post('Campus post', 'campus') as p_campus \gset
select public.create_social_post('Friends post', 'friends', false) as p_friends \gset
select tests.as_postgres();
-- Posts made in one test transaction share a clock; spread them out.
update public.social_posts set created_at = now() - interval '3 minutes' where id = :'p_all';
update public.social_posts set created_at = now() - interval '2 minutes' where id = :'p_campus';
update public.social_posts set created_at = now() - interval '1 minute' where id = :'p_friends';
select is((select institution_id from public.social_posts where id = :'p_all'), 'cccccccc-0000-0000-0000-000000000001'::uuid, 'posts carry the author''s school');

-- ===== Who sees what ==========================================================================
select tests.as_user(:'kojo');
select is((select count(*) from jsonb_array_elements(public.social_feed()) e where e->>'body' in ('Everyone post', 'Campus post')), 2::bigint, 'a schoolmate sees everyone and campus posts');
select is((select count(*) from jsonb_array_elements(public.social_feed()) e where e->>'body' = 'Friends post'), 0::bigint, 'not friends: no friends post');
select tests.as_user(:'esi');
select is((select count(*) from jsonb_array_elements(public.social_feed())), 1::bigint, 'another school sees only the everyone post');
select is(jsonb_array_length(public.social_feed('campus')), 0, 'My campus shows only your school');
select tests.as_user(:'fresh');
select is((select count(*) from jsonb_array_elements(public.social_feed())), 1::bigint, 'a Fresher sees only everyone posts');
select throws_ok(format('select public.get_social_post(%L)', :'p_campus'), 'P0001', 'post_not_found', 'a hidden post reads as not found');
select tests.as_postgres();
insert into public.friendships (user_a, user_b, requested_by, status) values (least(:'ama'::uuid, :'esi'::uuid), greatest(:'ama'::uuid, :'esi'::uuid), :'ama', 'accepted');
select tests.as_user(:'esi');
select is((select count(*) from jsonb_array_elements(public.social_feed()) e where e->>'body' = 'Friends post'), 1::bigint, 'friends see friends posts');
select is((select e->'author'->>'school' from jsonb_array_elements(public.social_feed()) e limit 1), 'FU', 'the author''s school shows');
select tests.as_user(:'ama');
select is(jsonb_array_length(public.social_feed()), 3, 'you always see your own posts');
select is((select count(*) from jsonb_array_elements(public.social_feed()) e where (e->>'mine')::boolean and (e->>'can_edit')::boolean), 3::bigint, 'fresh posts are yours to edit');

-- Blocks and suspensions
select tests.as_postgres();
insert into public.student_blocks (blocker_id, blocked_id) values (:'ama', :'kojo');
select tests.as_user(:'kojo');
select is(jsonb_array_length(public.social_feed()), 0, 'blocked: Kojo sees none of Ama''s posts');
select tests.as_postgres();
delete from public.student_blocks;
update public.profiles set is_suspended = true where id = :'ama';
select tests.as_user(:'kojo');
select is(jsonb_array_length(public.social_feed()), 0, 'suspended authors disappear');
select tests.as_postgres();
update public.profiles set is_suspended = false where id = :'ama';

-- Paging
select tests.as_user(:'ama');
select is(jsonb_array_length(public.social_feed('for_you', null, 2)), 2, 'the limit holds');
select is(jsonb_array_length(public.social_feed('for_you', ((public.social_feed('for_you', null, 2))->1->>'created_at')::timestamptz, 2)), 1, 'paging continues after the last post');
select throws_ok($$ select public.social_feed('everything') $$, 'P0001', 'view_invalid', 'unknown views are refused');

-- ===== Editing =============================================================================
select lives_ok(format('select public.edit_social_post(%L, %L)', :'p_all', 'Everyone post (edited)'), 'edit within 15 minutes');
select is((public.get_social_post(:'p_all')->>'edited')::boolean, true, 'edited posts say so');
select tests.as_postgres();
update public.social_posts set created_at = now() - interval '16 minutes' where id = :'p_all';
select tests.as_user(:'ama');
select throws_ok(format('select public.edit_social_post(%L, %L)', :'p_all', 'late'), 'P0001', 'post_not_editable', 'no edits after 15 minutes');
select tests.as_user(:'kojo');
select throws_ok(format('select public.edit_social_post(%L, %L)', :'p_campus', 'hijack'), 'P0001', 'post_not_editable', 'nobody edits someone else''s post');
select throws_ok(format('select public.delete_social_post(%L)', :'p_campus'), 'P0001', 'post_not_found', 'nobody deletes someone else''s post');

-- ===== Likes ==============================================================================
select is(public.toggle_social_post_like(:'p_campus'), true, 'like');
select is((public.get_social_post(:'p_campus')->>'likes')::int, 1, 'the like counts');
select is((public.get_social_post(:'p_campus')->>'liked')::boolean, true, 'it shows as liked by me');
select is(public.toggle_social_post_like(:'p_campus'), false, 'tap again to unlike');
select tests.as_user(:'esi');
select throws_ok(format('select public.toggle_social_post_like(%L)', :'p_campus'), 'P0001', 'post_not_found', 'cannot like what you cannot see');

-- ===== Comments ===========================================================================
select tests.as_user(:'kojo');
select public.add_social_comment(:'p_campus', 'Nice one') as c1 \gset
select public.add_social_comment(:'p_campus', 'Reply', :'c1') as c2 \gset
select public.add_social_comment(:'p_campus', 'Reply to reply', :'c2') as c3 \gset
select tests.as_postgres();
select is((select parent_id from public.social_post_comments where id = :'c3'), :'c1'::uuid, 'replies stay one level deep');
select is((select count(*) from public.notifications where user_id = :'ama' and kind = 'social.comment'), 3::bigint, 'the author hears about comments');
select tests.as_user(:'fresh');
select throws_ok(format('select public.add_social_comment(%L, %L)', :'p_campus', 'hi'), 'P0001', 'post_not_found', 'cannot comment on what you cannot see');
select tests.as_user(:'esi');
select throws_ok(format('select public.add_social_comment(%L, %L)', :'p_friends', 'hi'), 'P0001', 'comments_off', 'comments can be switched off');
select tests.as_user(:'ama');
select is(jsonb_array_length(public.list_social_comments(:'p_campus')), 3, 'the author reads the comments');
select is((public.get_social_post(:'p_campus')->>'comments')::int, 3, 'the post counts them');
select lives_ok(format('select public.delete_social_comment(%L)', :'c2'), 'the post author can remove a comment');
select is(jsonb_array_length(public.list_social_comments(:'p_campus')), 2, 'removed comments disappear');
select tests.as_user(:'esi');
select throws_ok(format('select public.delete_social_comment(%L)', :'c1'), 'P0001', 'comment_not_found', 'others cannot remove comments');

-- ===== Reports ============================================================================
select tests.as_user(:'kojo');
select lives_ok(format('select public.report_social_post(%L, %L)', :'p_campus', 'spam'), 'report a post');
select lives_ok(format('select public.report_social_post(%L, %L)', :'p_campus', 'spam'), 'reporting twice is harmless');
select throws_ok($$ select * from public.admin_social_post_reports() $$, 'P0001', 'forbidden', 'students cannot see reports');
select tests.as_user(:'sup', 'aal1');
select throws_ok($$ select * from public.admin_social_post_reports() $$, 'P0001', 'forbidden', 'support needs two-step');
select tests.as_user(:'sup', 'aal2');
select is(jsonb_array_length(public.admin_social_post_reports()), 1, 'one open report');
select (public.admin_social_post_reports()->0->>'id') as rep \gset
select lives_ok(format('select public.admin_handle_social_post_report(%L, true)', :'rep'), 'support removes the post');
select is(jsonb_array_length(public.admin_social_post_reports()), 0, 'the report is closed');
select tests.as_user(:'kojo');
select is((select count(*) from jsonb_array_elements(public.social_feed()) e where e->>'body' = 'Campus post'), 0::bigint, 'removed posts leave the feed');
select tests.as_user(:'ama');
select is((public.get_social_post(:'p_campus')->>'removed')::boolean, true, 'the author sees it was removed');

-- ===== Delete and cascade =================================================================
select lives_ok(format('select public.delete_social_post(%L)', :'p_friends'), 'the author deletes a post');
select tests.as_postgres();
select is((select count(*) from public.social_posts where id = :'p_friends'), 0::bigint, 'deleted posts are gone');
delete from auth.users where id = :'ama';
select is((select count(*) from public.social_posts where author_id = :'ama'), 0::bigint, 'account deletion removes posts');

-- ===== Polls ================================================================================
select tests.as_user(:'kojo');
select throws_ok($$ select public.create_social_post('Pick one', 'everyone', true, array['Only one']) $$, 'P0001', 'poll_invalid', 'a poll needs 2 options');
select throws_ok($$ select public.create_social_post('Pick one', 'everyone', true, array['a','b','c','d','e']) $$, 'P0001', 'poll_invalid', 'at most 4 options');
select public.create_social_post('Best study spot?', 'everyone', true, array['Library', ' Hall room ', '']) as p_poll \gset
select is((public.get_social_post(:'p_poll')->'poll'->>'open')::boolean, true, 'the poll is open');
select is(jsonb_array_length(public.get_social_post(:'p_poll')->'poll'->'options'), 2, 'blank options are dropped');
select is(public.get_social_post(:'p_poll')->'poll'->'options'->1->>'label', 'Hall room', 'options are trimmed and in order');
select (public.get_social_post(:'p_poll')->'poll'->'options'->0->>'id') as opt1 \gset
select tests.as_user(:'esi');
select lives_ok(format('select public.vote_social_poll(%L, %L)', :'p_poll', :'opt1'), 'vote');
select throws_ok(format('select public.vote_social_poll(%L, %L)', :'p_poll', :'opt1'), 'P0001', 'already_voted', 'one vote each');
select is((public.get_social_post(:'p_poll')->'poll'->>'total')::int, 1, 'the vote counts');
select is(public.get_social_post(:'p_poll')->'poll'->>'voted', :'opt1', 'it shows my vote');
select throws_ok(format('select public.vote_social_poll(%L, %L)', :'p_poll', gen_random_uuid()), 'P0001', 'option_invalid', 'only this poll''s options');
select tests.as_postgres();
update public.social_posts set poll_closes_at = now() - interval '1 minute' where id = :'p_poll';
select tests.as_user(:'fresh');
select throws_ok(format('select public.vote_social_poll(%L, %L)', :'p_poll', :'opt1'), 'P0001', 'poll_closed', 'closed polls take no votes');
select is(jsonb_array_length(public.social_user_posts(:'kojo')), 1, 'a profile lists that person''s posts');

select * from finish();
rollback;
