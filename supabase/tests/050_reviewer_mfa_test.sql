begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Stage 2 PR 1: every institution reviewer needs two-factor (aal2) to see the
-- queue, open documents or decide. Perqly admins keep their authority with
-- two-factor; nobody reviews their own application.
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
create function tests.apply(p_student uuid, p_institution uuid, p_number text)
returns uuid language plpgsql as $$
declare v_app uuid;
begin
  perform tests.as_user(p_student);
  perform public.upsert_student_profile(p_institution);
  v_app := public.start_verification_application();
  execute 'reset role';
  insert into storage.objects (bucket_id, name) values
    ('verification-documents', p_student || '/' || v_app || '/id-card.webp'),
    ('verification-documents', p_student || '/' || v_app || '/selfie.webp');
  perform tests.as_user(p_student);
  perform public.submit_verification_application(v_app, p_number, p_student || '/' || v_app || '/id-card.webp', p_student || '/' || v_app || '/selfie.webp');
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v_app;
end;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select plan(26);

select id as gctu from public.institutions where slug = 'gctu' \gset
select tests.create_user('ama@personal.example', 'Ama Student') as ama \gset
select tests.create_user('kofi@personal.example', 'Kofi Student') as kofi \gset
select tests.create_user('yaa@personal.example', 'Yaa Student') as yaa \gset
select tests.create_user('primary@src.example', 'SRC Primary') as rev \gset
select tests.create_user('iadmin@src.example', 'GCTU Admin') as iadmin \gset
select tests.create_user('selfrev@src.example', 'SRC Student Reviewer') as selfrev \gset
select tests.create_user('gone@src.example', 'Removed Reviewer') as gone \gset
select tests.create_user('padmin@perqly.example', 'Perqly Admin') as padmin \gset
insert into public.institution_reviewers (institution_id, user_id, role, status) values
  (:'gctu', :'rev', 'reviewer', 'active'), (:'gctu', :'iadmin', 'admin', 'active'),
  (:'gctu', :'selfrev', 'reviewer', 'active'), (:'gctu', :'gone', 'reviewer', 'removed');
insert into public.platform_staff (user_id, role) values (:'padmin', 'admin');

select tests.apply(:'ama', :'gctu', 'GCTU/2024/0001') as ama_app \gset
select tests.apply(:'kofi', :'gctu', 'GCTU/2024/0002') as kofi_app \gset
select tests.apply(:'yaa', :'gctu', 'GCTU/2024/0003') as yaa_app \gset
select tests.apply(:'selfrev', :'gctu', 'GCTU/2024/0004') as self_app \gset

-- 1. A reviewer without two-factor gets nothing ------------------------------------
select tests.as_user(:'rev', 'aal1');
select ok(not private.can_review_institution(:'gctu'), 'a reviewer without two-factor cannot review');
select is_empty($$ select id from public.student_verifications $$, 'nor read the application queue (RLS)');
select is_empty(format('select * from public.get_verification_applicant_names(array[%L]::uuid[])', :'ama_app'), 'nor applicants'' names');
select throws_ok(format('select public.get_verification_document_paths(%L)', :'ama_app'), 'P0001', 'forbidden',
  'nor get document paths by calling the function directly');
select is((select count(*)::int from storage.objects where bucket_id = 'verification-documents'), 0,
  'nor read the document files from Storage');
select throws_ok(format('select public.decide_verification(%L, %L)', :'ama_app', 'approve'), 'P0001', 'forbidden',
  'nor approve');
select throws_ok(format('select public.decide_verification(%L, %L, %L)', :'ama_app', 'reject', 'not_enrolled'), 'P0001', 'forbidden',
  'nor reject');
select throws_ok(format('select * from public.institution_students(%L)', :'gctu'), 'P0001', 'forbidden', 'nor list verified students');
select is_empty($$ select * from public.institution_overview() $$, 'nor see the institution overview');
select is_empty($$ select * from public.my_reviewable_institutions() $$, 'nor appear as able to review anywhere');
select ok((public.get_my_context() -> 'institution_roles') @> jsonb_build_array(jsonb_build_object('institution_id', :'gctu', 'role', 'reviewer')),
  'routing still knows the role, so the app can ask for two-factor');
select tests.as_postgres();
select is((select count(*)::int from public.audit_logs where action = 'verification.documents_viewed' and actor_id = :'rev'), 0,
  'the refused attempts left no document-view record');

-- 2. The same reviewer with two-factor can do the job ------------------------------
select tests.as_user(:'rev', 'aal2');
select ok(private.can_review_institution(:'gctu'), 'with two-factor the reviewer can review');
select is((select count(*)::int from public.student_verifications where institution_id = :'gctu'), 4, 'and reads the queue');
select is(jsonb_typeof(public.get_verification_document_paths(:'ama_app') -> 'id_card'), 'string', 'and gets the document paths');
select is((select count(*)::int from storage.objects where name like :'ama' || '/%'), 2, 'and can then read the files');
select lives_ok(format('select public.decide_verification(%L, %L)', :'ama_app', 'approve'), 'and approves');
select lives_ok(format('select public.decide_verification(%L, %L, %L)', :'kofi_app', 'reject', 'not_enrolled'), 'and rejects');
select tests.as_postgres();
select is((select count(*)::int from public.audit_logs where action in ('verification.approved', 'verification.rejected') and actor_id = :'rev'), 2,
  'both decisions are audited against the reviewer');

-- 3. Institution admins and Perqly admins --------------------------------------------
select tests.as_user(:'iadmin', 'aal1');
select ok(not private.can_review_institution(:'gctu'), 'an institution admin still needs two-factor');
select tests.as_user(:'padmin', 'aal1');
select throws_ok(format('select public.decide_verification(%L, %L)', :'yaa_app', 'approve'), 'P0001', 'forbidden',
  'a Perqly admin without two-factor cannot decide');
select tests.as_user(:'padmin', 'aal2');
select lives_ok(format('select public.decide_verification(%L, %L)', :'yaa_app', 'approve'), 'a Perqly admin with two-factor keeps the authority to decide');

-- 4. Self-review, removed and suspended reviewers -----------------------------------
select tests.as_user(:'selfrev', 'aal2');
select throws_ok(format('select public.decide_verification(%L, %L)', :'self_app', 'approve'), 'P0001', 'cannot_review_own',
  'a reviewer with two-factor still cannot approve their own application');
select tests.as_user(:'gone', 'aal2');
select ok(not private.can_review_institution(:'gctu'), 'a removed reviewer cannot review, even with two-factor');
select tests.as_postgres();
update public.profiles set is_suspended = true where id = :'selfrev';
select tests.as_user(:'selfrev', 'aal2');
select ok(not private.can_review_institution(:'gctu'), 'a suspended reviewer cannot review, even with two-factor');
select tests.as_user(:'selfrev', 'aal1');
select is_empty($$ select id from public.student_verifications where student_id <> (select auth.uid()) $$,
  'and reads no other applications');

select * from finish();
rollback;
