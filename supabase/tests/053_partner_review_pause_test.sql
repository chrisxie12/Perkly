begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Deactivation PR, M3: pausing partner (SRC) review (gates 1 and 2).
-- With pilot.partner_review_enabled off, an institution reviewer who has everything PR #55
-- requires (aal2 session, verified authenticator) still reaches no document path, no
-- application, no decision and no file; institution admins lose reviewer management, the
-- audit rows and the institution-only reads. Perqly staff are unaffected. Switching back
-- on restores all of it.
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
create function tests.switch(p_on boolean)
returns void language sql security definer set search_path = '' as $$
  update private.app_settings set value = to_jsonb(case when p_on then 1 else 0 end) where key = 'pilot.partner_review_enabled';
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
select no_plan();
select set_config('perqly.seed_pilot', 'on', true);

select id as gctu from public.institutions where slug = 'gctu' \gset
insert into public.institutions (slug, name, short_name, status) values ('hidden-u', 'Hidden University', 'HU', 'inactive') returning id as hidden \gset
insert into public.institution_email_domains (institution_id, domain) values (:'hidden', 'hidden.example');
select tests.create_user('ama@partner.example', 'Ama Student') as ama \gset
select tests.create_user('kofi@partner.example', 'Kofi Student') as kofi \gset
select tests.create_user('rev@src.example', 'SRC Reviewer') as rev \gset
select tests.create_user('iadmin@src.example', 'GCTU Admin') as iadmin \gset
select tests.create_user('hadmin@src.example', 'Hidden Admin') as hadmin \gset
select tests.create_user('newrev@src.example', 'New Reviewer') as newrev \gset
select tests.create_user('padmin@perqly.example', 'Perqly Admin') as padmin \gset
insert into public.institution_reviewers (institution_id, user_id, role, status) values
  (:'gctu', :'rev', 'reviewer', 'active'), (:'gctu', :'iadmin', 'admin', 'active'), (:'hidden', :'hadmin', 'admin', 'active');
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
select gen_random_uuid(), u, 'totp', 'verified', now(), now() from unnest(array[:'rev', :'iadmin', :'hadmin']::uuid[]) as u;
insert into public.platform_staff (user_id, role) values (:'padmin', 'admin');
select tests.apply(:'ama', :'gctu', 'GCTU/2024/0101') as ama_app \gset
select tests.apply(:'kofi', :'gctu', 'GCTU/2024/0102') as kofi_app \gset
insert into public.audit_logs (actor_id, actor_context, action, entity_type, entity_id, institution_id)
values (:'padmin', 'platform:admin', 'institution.note_added', 'institution', :'gctu', :'gctu');

-- ===== partner_role itself ===================================================================
select is((select pg_get_userbyid(proowner) from pg_proc where oid = 'private.partner_role(uuid)'::regprocedure), 'postgres', 'partner_role is owned by postgres');
select ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'private.partner_role(uuid)'::regprocedure),
  'partner_role is security definer with an empty search path');
select is(has_function_privilege('authenticated', 'private.partner_role(uuid)', 'execute'), true, 'signed-in users can call partner_role (policies need it)');
select is(has_function_privilege('anon', 'private.partner_role(uuid)', 'execute'), false, 'anon cannot');
select is(has_function_privilege('service_role', 'private.partner_role(uuid)', 'execute'), false, 'nor the service role');
select is(has_function_privilege('public', 'private.partner_role(uuid)', 'execute'), false, 'nor PUBLIC');

select tests.as_user(:'rev', 'aal2');
select is(private.partner_role(:'gctu')::text, 'reviewer', 'switch on: a reviewer gets their role at their own institution');
select is(private.partner_role(:'hidden'), null, 'and no role at another institution');
select tests.as_postgres(); select tests.switch(false); select tests.as_user(:'rev', 'aal2');
select is(private.partner_role(:'gctu'), null, 'switch off: no role, even at their own institution');
select tests.as_postgres();
delete from private.app_settings where key = 'pilot.partner_review_enabled';
select tests.as_user(:'rev', 'aal2');
select is(private.partner_role(:'gctu'), null, 'a missing switch counts as off');
select tests.as_postgres();
insert into private.app_settings (key, value) values ('pilot.partner_review_enabled', '1');

-- ===== Gate 1: document and application paths, switch on ======================================
select tests.as_user(:'rev', 'aal2');
select ok(private.can_review_institution(:'gctu'), 'on: the reviewer (aal2 + verified TOTP) can review');
select is((select count(*)::int from public.student_verifications where institution_id = :'gctu'), 2, 'on: reads the queue (RLS)');
select is(jsonb_typeof(public.get_verification_document_paths(:'ama_app') -> 'id_card'), 'string', 'on: gets document paths');
select is((select count(*)::int from storage.objects where bucket_id = 'verification-documents' and name like :'ama' || '/%'), 2,
  'on: can read the files after the audited view');
select is((select count(*)::int from public.get_verification_applicant_names(array[:'ama_app', :'kofi_app']::uuid[])), 2, 'on: sees applicants'' names');
select lives_ok(format('select * from public.institution_students(%L)', :'gctu'), 'on: can list verified students');
select is((select string_agg(short_name, ',') from public.my_reviewable_institutions()), 'GCTU', 'on: GCTU is reviewable');

-- ===== Gate 1: switch off ======================================================================
select tests.as_postgres(); select tests.switch(false); select tests.as_user(:'rev', 'aal2');
select ok(not private.can_review_institution(:'gctu'), 'off: the same reviewer cannot review');
select is_empty($$ select id from public.student_verifications $$, 'off: the queue is empty (RLS)');
select throws_ok(format('select public.get_verification_document_paths(%L)', :'kofi_app'), 'P0001', 'forbidden', 'off: no document paths');
select is((select count(*)::int from storage.objects where bucket_id = 'verification-documents'), 0,
  'off: no files, even with a document view recorded minutes ago');
select is_empty(format('select * from public.get_verification_applicant_names(array[%L]::uuid[])', :'kofi_app'), 'off: no applicants'' names');
select throws_ok(format('select * from public.institution_students(%L)', :'gctu'), 'P0001', 'forbidden', 'off: no verified-student list');
select is_empty($$ select * from public.my_reviewable_institutions() $$, 'off: nothing is reviewable');
select throws_ok(format('select public.decide_verification(%L, %L)', :'kofi_app', 'approve'), 'P0001', 'forbidden', 'off: cannot approve');
select throws_ok(format('select public.decide_verification(%L, %L, %L)', :'kofi_app', 'reject', 'not_enrolled'), 'P0001', 'forbidden', 'off: cannot reject');
select tests.as_user(:'padmin', 'aal2');
select ok(private.can_review_institution(:'gctu'), 'off: a Perqly admin still reviews');
select is(jsonb_typeof(public.get_verification_document_paths(:'kofi_app') -> 'id_card'), 'string', 'off: and opens documents');

-- ===== Gate 2: partner-admin paths =============================================================
select tests.as_user(:'iadmin', 'aal2');
select throws_ok(format('select * from public.get_institution_reviewers(%L)', :'gctu'), 'P0001', 'forbidden', 'off: an institution admin cannot list reviewers');
select throws_ok(format('select public.appoint_institution_reviewer(%L, %L)', :'gctu', :'newrev'), 'P0001', null, 'off: nor appoint one');
select throws_ok(format('select public.appoint_institution_reviewer_by_email(%L, %L)', :'gctu', 'newrev@src.example'), 'P0001', null, 'off: nor appoint by email');
select throws_ok(format('select public.remove_institution_reviewer(%L)', (select id from public.institution_reviewers where user_id = :'rev')), 'P0001', null,
  'off: nor remove one');
select is_empty(format('select id from public.audit_logs where institution_id = %L', :'gctu'), 'off: no institution audit rows');
select is((select count(*)::int from public.institution_reviewers), 1, 'off: sees only their own reviewer row');
select tests.as_user(:'hadmin', 'aal2');
select is_empty(format('select id from public.institutions where id = %L', :'hidden'), 'off: an unlisted institution is hidden from its admin');
select is_empty(format('select id from public.institution_email_domains where institution_id = %L', :'hidden'), 'off: and its domains');
select tests.as_user(:'padmin', 'aal2');
select ok((select count(*) from public.get_institution_reviewers(:'gctu')) >= 2, 'off: a Perqly admin still manages reviewers');

-- ===== Back on: everything returns =============================================================
select tests.as_postgres(); select tests.switch(true);
select tests.as_user(:'rev', 'aal2');
select ok(private.can_review_institution(:'gctu'), 'on again: the reviewer reviews');
select is(jsonb_typeof(public.get_verification_document_paths(:'kofi_app') -> 'id_card'), 'string', 'on again: documents open');
select is((select count(*)::int from storage.objects where bucket_id = 'verification-documents' and name like :'kofi' || '/%'), 2, 'on again: files are readable');
select lives_ok(format('select public.decide_verification(%L, %L)', :'kofi_app', 'approve'), 'on again: decisions work');
select tests.as_user(:'iadmin', 'aal2');
select ok((select count(*) from public.get_institution_reviewers(:'gctu')) >= 2, 'on again: the institution admin lists reviewers');
select lives_ok(format('select public.appoint_institution_reviewer(%L, %L)', :'gctu', :'newrev'), 'on again: and appoints one');
select ok(exists (select 1 from public.audit_logs where institution_id = :'gctu'), 'on again: sees institution audit rows');
select is((select count(*)::int from public.institution_reviewers where institution_id = :'gctu'), 3, 'on again: sees the institution''s reviewers');
select tests.as_user(:'hadmin', 'aal2');
select is((select count(*)::int from public.institutions where id = :'hidden'), 1, 'on again: the unlisted institution is visible to its admin');
select is((select count(*)::int from public.institution_email_domains where institution_id = :'hidden'), 1, 'on again: and its domains');
select tests.as_user(:'iadmin', 'aal2');
select is_empty(format('select id from public.institution_email_domains where institution_id = %L', :'hidden'), 'an admin of one institution never sees another''s unlisted domains');

select * from finish();
rollback;
