begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Stage 2 PR 1: every institution reviewer needs two-factor (an aal2 session AND
-- a verified authenticator factor right now) to see the queue, open documents or
-- decide. Perqly admins and delegated Perqly reviewers keep their own rules;
-- nobody reviews their own application. Includes attack cases from the PR 1
-- review: malformed claims, losing two-factor mid-session, forged audit rows,
-- direct table writes, removed/suspended/other-institution reviewers, anon.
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
-- Arbitrary claims, to test malformed or missing assurance levels.
create function tests.as_claims(p_claims jsonb)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', p_claims::text, true);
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
-- An audit "documents viewed" row written as the database owner: what an
-- attacker would need to forge to satisfy the Storage read policy.
create function tests.view_row(p_actor uuid, p_app uuid)
returns void language sql as $$
  insert into public.audit_logs (actor_id, actor_context, action, entity_type, entity_id, institution_id)
  select p_actor, 'institution:reviewer', 'verification.documents_viewed', 'student_verification', v.id, v.institution_id
  from public.student_verifications v where v.id = p_app;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select plan(79);
select set_config('perqly.seed_pilot', 'on', true);

select id as gctu from public.institutions where slug = 'gctu' \gset
insert into public.institutions (slug, name, short_name, status) values ('other-u', 'Other University', 'OU', 'active') returning id as other \gset
insert into public.institutions (slug, name, short_name, status, review_mode, review_delegated_at)
values ('deleg-u', 'Delegated University', 'DU', 'active', 'delegated', current_date) returning id as deleg \gset

select tests.create_user('ama@personal.example', 'Ama Student') as ama \gset
select tests.create_user('kofi@personal.example', 'Kofi Student') as kofi \gset
select tests.create_user('yaa@personal.example', 'Yaa Student') as yaa \gset
select tests.create_user('ben@personal.example', 'Ben Student') as ben \gset
select tests.create_user('esi@personal.example', 'Esi Student') as esi \gset
select tests.create_user('primary@src.example', 'SRC Primary') as rev \gset
select tests.create_user('lost@src.example', 'Lost Phone Reviewer') as lostrev \gset
select tests.create_user('nofactor@src.example', 'No Factor Reviewer') as nofactor \gset
select tests.create_user('iadmin@src.example', 'GCTU Admin') as iadmin \gset
select tests.create_user('selfrev@src.example', 'SRC Student Reviewer') as selfrev \gset
select tests.create_user('gone@src.example', 'Removed Reviewer') as gone \gset
select tests.create_user('susp@src.example', 'Suspended Reviewer') as susp \gset
select tests.create_user('other@other.example', 'Other Reviewer') as orev \gset
select tests.create_user('padmin@perqly.example', 'Perqly Admin') as padmin \gset
select tests.create_user('prev@perqly.example', 'Perqly Reviewer') as prev \gset
select tests.create_user('psup@perqly.example', 'Perqly Support') as psup \gset
insert into public.institution_reviewers (institution_id, user_id, role, status) values
  (:'gctu', :'rev', 'reviewer', 'active'), (:'gctu', :'lostrev', 'reviewer', 'active'), (:'gctu', :'nofactor', 'reviewer', 'active'),
  (:'gctu', :'iadmin', 'admin', 'active'), (:'gctu', :'selfrev', 'reviewer', 'active'), (:'gctu', :'gone', 'reviewer', 'removed'),
  (:'gctu', :'susp', 'reviewer', 'active'), (:'other', :'orev', 'reviewer', 'active');
-- Everyone who reviews has a verified authenticator, except the "no factor" reviewer.
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
select gen_random_uuid(), u, 'totp', 'verified', now(), now() from unnest(array[:'rev', :'lostrev', :'iadmin', :'selfrev', :'gone', :'susp', :'orev']::uuid[]) as u;
insert into public.platform_staff (user_id, role) values (:'padmin', 'admin'), (:'prev', 'reviewer'), (:'psup', 'support');
update public.profiles set is_suspended = true where id = :'susp';

select tests.apply(:'ama', :'gctu', 'GCTU/2024/0001') as ama_app \gset
select tests.apply(:'kofi', :'gctu', 'GCTU/2024/0002') as kofi_app \gset
select tests.apply(:'yaa', :'gctu', 'GCTU/2024/0003') as yaa_app \gset
select tests.apply(:'ben', :'gctu', 'GCTU/2024/0005') as ben_app \gset
select tests.apply(:'selfrev', :'gctu', 'GCTU/2024/0004') as self_app \gset
select tests.apply(:'iadmin', :'gctu', 'GCTU/2024/0006') as iadmin_app \gset
select tests.apply(:'esi', :'deleg', 'DU/0001') as esi_app \gset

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

-- 2. Malformed or missing assurance levels count as no two-factor -------------------
select tests.as_claims(jsonb_build_object('sub', :'rev', 'role', 'authenticated'));
select ok(not private.can_review_institution(:'gctu'), 'no aal claim: refused');
select is_empty($$ select id from public.student_verifications $$, 'no aal claim: the queue stays empty');
select tests.as_claims(jsonb_build_object('sub', :'rev', 'role', 'authenticated', 'aal', ''));
select ok(not private.can_review_institution(:'gctu'), 'an empty aal claim: refused');
select tests.as_claims(jsonb_build_object('sub', :'rev', 'role', 'authenticated', 'aal', 'aal3'));
select ok(not private.can_review_institution(:'gctu'), 'an unknown aal value: refused');
select tests.as_claims(jsonb_build_object('sub', :'rev', 'role', 'authenticated', 'aal', 'AAL2'));
select ok(not private.can_review_institution(:'gctu'), 'a wrong-case aal2: refused');
select throws_ok(format('select public.decide_verification(%L, %L)', :'ama_app', 'approve'), 'P0001', 'forbidden', 'and cannot decide');
select tests.as_claims(jsonb_build_object('sub', :'rev', 'role', 'authenticated', 'aal', 2));
select ok(not private.can_review_institution(:'gctu'), 'a non-string aal: refused');
select tests.as_postgres();

-- 3. An aal2 session also needs a verified authenticator factor now -----------------
select tests.as_user(:'nofactor', 'aal2');
select ok(not private.can_review_institution(:'gctu'), 'aal2 without any authenticator factor: refused');
select is_empty($$ select id from public.student_verifications $$, 'and the queue stays empty');
select throws_ok(format('select public.get_verification_document_paths(%L)', :'ama_app'), 'P0001', 'forbidden', 'and no document paths');
select tests.as_postgres();
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), :'nofactor', 'totp', 'unverified', now(), now());
select tests.as_user(:'nofactor', 'aal2');
select ok(not private.can_review_institution(:'gctu'), 'an unverified (abandoned) setup does not count');
select tests.as_postgres();
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), :'nofactor', 'phone', 'verified', now(), now());
select tests.as_user(:'nofactor', 'aal2');
select ok(not private.can_review_institution(:'gctu'), 'only an authenticator app (TOTP) counts');
select tests.as_postgres();
select tests.as_user(:'rev', 'aal2');
select throws_ok($$ select private.has_verified_totp() $$, '42501', null, 'the factor check cannot be called directly');
select tests.as_postgres();

-- A verified non-TOTP factor doesn't count, even beside an abandoned TOTP setup:
-- a fresh reviewer with only an unverified TOTP and a verified WebAuthn factor.
select tests.create_user('webauthn@src.example', 'WebAuthn Reviewer') as wanrev \gset
insert into public.institution_reviewers (institution_id, user_id, role, status) values (:'gctu', :'wanrev', 'reviewer', 'active');
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values
  (gen_random_uuid(), :'wanrev', 'totp', 'unverified', now(), now()),
  (gen_random_uuid(), :'wanrev', 'webauthn', 'verified', now(), now());
select tests.as_user(:'wanrev', 'aal2');
select ok(not private.can_review_institution(:'gctu'), 'an unverified TOTP plus a verified WebAuthn factor: refused (only a verified TOTP counts)');
select tests.as_postgres();

-- 3b. A verified TOTP still counts when an abandoned, unverified one sits beside it --
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), :'rev', 'totp', 'unverified', now(), now());
select tests.as_user(:'rev', 'aal2');
select ok(private.can_review_institution(:'gctu'), 'a verified TOTP plus an unverified TOTP, aal2: allowed');
select tests.as_user(:'rev', 'aal1');
select ok(not private.can_review_institution(:'gctu'), 'the same factors with an aal1 session: refused');
select tests.as_postgres();

-- 4. The same reviewer with two-factor can do the job ------------------------------
select tests.as_user(:'rev', 'aal2');
select ok(private.can_review_institution(:'gctu'), 'with two-factor the reviewer can review');
select is((select count(*)::int from public.student_verifications where institution_id = :'gctu'), 6, 'and reads the queue');
select is(jsonb_typeof(public.get_verification_document_paths(:'ama_app') -> 'id_card'), 'string', 'and gets the document paths');
select is((select count(*)::int from storage.objects where bucket_id = 'verification-documents' and name like :'ama' || '/%'), 2, 'and can then read the files');
select lives_ok(format('select public.decide_verification(%L, %L)', :'ama_app', 'approve'), 'and approves');
select lives_ok(format('select public.decide_verification(%L, %L, %L)', :'kofi_app', 'reject', 'not_enrolled'), 'and rejects');
select tests.as_postgres();
select is((select count(*)::int from public.audit_logs where action in ('verification.approved', 'verification.rejected') and actor_id = :'rev'), 2,
  'both decisions are audited against the reviewer');

-- 5. Losing two-factor mid-session --------------------------------------------------
select tests.as_user(:'lostrev', 'aal2');
select is(jsonb_typeof(public.get_verification_document_paths(:'yaa_app') -> 'id_card'), 'string', 'a reviewer records an audited view with two-factor');
select tests.as_user(:'lostrev', 'aal1');
select is((select count(*)::int from storage.objects where bucket_id = 'verification-documents' and name like :'yaa' || '/%'), 0,
  'a session without two-factor cannot use that recent view to read the files');
select throws_ok(format('select public.get_verification_document_paths(%L)', :'yaa_app'), 'P0001', 'forbidden', 'nor get the paths again');
select throws_ok(format('select public.decide_verification(%L, %L)', :'yaa_app', 'approve'), 'P0001', 'forbidden', 'nor decide');
select tests.as_postgres();
delete from auth.mfa_factors where user_id = :'lostrev';
select tests.as_user(:'lostrev', 'aal2');
select ok(not private.can_review_institution(:'gctu'), 'once the factor is removed, an unexpired aal2 token is refused at once');
select is((select count(*)::int from storage.objects where bucket_id = 'verification-documents' and name like :'yaa' || '/%'), 0,
  'even within 10 minutes of the earlier view');
select throws_ok(format('select public.decide_verification(%L, %L)', :'yaa_app', 'approve'), 'P0001', 'forbidden', 'and cannot decide');
select tests.as_postgres();

-- 6. Institution admins ---------------------------------------------------------------
select tests.as_user(:'iadmin', 'aal1');
select ok(not private.can_review_institution(:'gctu'), 'an institution admin still needs two-factor');
select tests.as_user(:'iadmin', 'aal2');
select lives_ok(format('select public.decide_verification(%L, %L)', :'ben_app', 'approve'), 'an institution admin with two-factor approves');
select throws_ok(format('select public.decide_verification(%L, %L)', :'iadmin_app', 'approve'), 'P0001', 'cannot_review_own',
  'but not their own application');
select throws_ok(format('select public.appoint_institution_reviewer(%L, %L, %L)', :'gctu', :'ben', 'admin'), 'P0001', 'forbidden',
  'and still cannot appoint another institution admin');
select tests.as_postgres();
select is((select actor_context from public.audit_logs where action = 'verification.approved' and entity_id = :'ben_app'), 'institution:admin',
  'the approval is audited as the institution admin');

-- 7. Perqly admins -------------------------------------------------------------------
select tests.as_user(:'padmin', 'aal1');
select throws_ok(format('select public.decide_verification(%L, %L)', :'yaa_app', 'approve'), 'P0001', 'forbidden',
  'a Perqly admin without two-factor cannot decide');
select tests.as_user(:'padmin', 'aal2');
select lives_ok(format('select public.decide_verification(%L, %L)', :'yaa_app', 'approve'),
  'a Perqly admin with two-factor keeps the authority to decide (their rule is unchanged)');
-- Pinned on purpose: the staff branch checks the aal2 session and suspension
-- (is_staff), not a current verified factor. Changing that is a separate decision.
select tests.as_postgres();
select is((select count(*)::int from auth.mfa_factors where user_id = :'padmin'), 0, 'the Perqly admin fixture has no factor at all');
select tests.as_user(:'padmin', 'aal2');
select ok(private.can_review_institution(:'gctu'), 'a Perqly admin with aal2 and no factor row can review: the staff rule is unchanged by this PR');
select tests.as_postgres();

-- 8. Delegated Perqly reviewers and support -----------------------------------------
select tests.as_user(:'prev', 'aal1');
select ok(not private.can_review_institution(:'deleg'), 'a Perqly reviewer without two-factor cannot review a delegated institution');
select tests.as_user(:'prev', 'aal2');
select ok(private.can_review_institution(:'deleg'), 'with two-factor they can');
select is((select count(*)::int from public.student_verifications where institution_id = :'deleg'), 1, 'and read its queue');
select lives_ok(format('select public.decide_verification(%L, %L)', :'esi_app', 'approve'), 'and decide');
select ok(not private.can_review_institution(:'gctu'), 'but not GCTU, which has not delegated review');
select tests.as_user(:'psup', 'aal2');
select throws_ok(format('select public.decide_verification(%L, %L)', :'self_app', 'approve'), 'P0001', 'forbidden', 'support staff cannot decide');

-- 9. Direct writes are refused even with full two-factor --------------------------
select tests.as_user(:'rev', 'aal2');
select throws_ok(format($q$ update public.student_verifications set status = 'approved' where id = %L $q$, :'self_app'), '42501', null,
  'a reviewer cannot change an application row directly');
select throws_ok(format($q$ insert into public.student_verifications (student_id, institution_id) values (%L, %L) $q$, :'rev', :'gctu'), '42501', null,
  'nor insert one');
select throws_ok(format('delete from public.student_verifications where id = %L', :'self_app'), '42501', null, 'nor delete one');
select throws_ok(format($q$ update public.student_profiles set verification_status = 'verified' where user_id = %L $q$, :'selfrev'), '42501', null,
  'nor mark a student verified');
select throws_ok(format($q$ insert into public.audit_logs (actor_id, action, entity_type, entity_id) values (%L, 'verification.documents_viewed', 'student_verification', %L) $q$, :'rev', :'self_app'),
  '42501', null, 'nor forge a document-view audit row');
select throws_ok(format($q$ select private.write_audit('verification.documents_viewed', 'institution:reviewer', 'student_verification', %L) $q$, :'self_app'),
  '42501', null, 'nor call the audit writer');

-- 10. Self-review, removed, suspended and other-institution reviewers -------------
select tests.as_user(:'selfrev', 'aal2');
select throws_ok(format('select public.decide_verification(%L, %L)', :'self_app', 'approve'), 'P0001', 'cannot_review_own',
  'a reviewer with two-factor still cannot approve their own application');
select tests.as_postgres();
select tests.view_row(:'gone', :'self_app');
select tests.view_row(:'susp', :'self_app');
select tests.view_row(:'orev', :'self_app');
select tests.as_user(:'gone', 'aal2');
select ok(not private.can_review_institution(:'gctu'), 'a removed reviewer cannot review, even with two-factor');
select is((select count(*)::int from storage.objects where bucket_id = 'verification-documents' and name like :'selfrev' || '/%'), 0,
  'and a fresh view record does not let them read the files');
select throws_ok(format('select public.get_verification_document_paths(%L)', :'self_app'), 'P0001', 'forbidden', 'nor get the paths');
select tests.as_user(:'susp', 'aal2');
select ok(not private.can_review_institution(:'gctu'), 'a suspended reviewer cannot review, even with two-factor');
select is((select count(*)::int from storage.objects where bucket_id = 'verification-documents' and name like :'selfrev' || '/%'), 0,
  'nor read the files with a fresh view record');
select tests.as_user(:'orev', 'aal2');
select is((select count(*)::int from storage.objects where bucket_id = 'verification-documents' and name like :'selfrev' || '/%'), 0,
  'another institution''s reviewer cannot read GCTU files, even with two-factor and a view record');
select throws_ok(format('select public.get_verification_document_paths(%L)', :'self_app'), 'P0001', 'forbidden', 'nor get their paths');
select tests.as_postgres();

-- 11. Anonymous visitors -----------------------------------------------------------
set local role anon;
select throws_ok(format('select private.can_review_institution(%L)', :'gctu'), '42501', null, 'anonymous visitors cannot run the review check');
select throws_ok($$ select id from public.student_verifications $$, '42501', null, 'nor read applications');
reset role;

-- 12. Who can run the two functions ------------------------------------------------
select ok(not has_function_privilege('anon', 'private.has_verified_totp()', 'execute'), 'anon cannot run has_verified_totp()');
select ok(not has_function_privilege('authenticated', 'private.has_verified_totp()', 'execute'), 'authenticated cannot run has_verified_totp()');
select ok(not has_function_privilege('service_role', 'private.has_verified_totp()', 'execute'), 'service_role cannot run has_verified_totp()');
select ok(has_function_privilege('authenticated', 'private.can_review_institution(uuid)', 'execute'), 'authenticated can run can_review_institution()');
select ok(not has_function_privilege('anon', 'private.can_review_institution(uuid)', 'execute'), 'anon cannot run can_review_institution()');
select ok(not has_function_privilege('service_role', 'private.can_review_institution(uuid)', 'execute'), 'service_role cannot run can_review_institution()');

select * from finish();
rollback;
