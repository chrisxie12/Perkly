begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Deactivation PR, M3: the role boundary for student documents (gate 4).
-- Each role is checked against a delegated institution (DU) and a partner institution
-- (GCTU) four ways at once: the document-path RPC, the application table (RLS), the
-- Storage read policy, and the applicant-names RPC. A case passes only if all four agree.
-- Allowed: a Perqly reviewer at aal2 (delegated institutions only), a Perqly admin at aal2
-- (all), and an institution reviewer at their own institution with the switch on, aal2 and
-- a verified TOTP. Support staff reach nothing; they get only the masked summary.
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
-- All four routes to one application, as the current caller. 'allowed' only if every route
-- gives access; 'denied' only if none does; anything else is reported as it is.
create function tests.routes(p_app uuid, p_student uuid)
returns text language plpgsql as $$
declare
  v_paths boolean;
  v_rls boolean;
  v_storage boolean;
  v_names boolean;
begin
  begin
    perform public.get_verification_document_paths(p_app);
    v_paths := true;
  exception when others then
    v_paths := false;
  end;
  v_rls := exists (select 1 from public.student_verifications where id = p_app);
  v_storage := (select count(*) from storage.objects where bucket_id = 'verification-documents' and name like p_student || '/%') = 2;
  v_names := exists (select 1 from public.get_verification_applicant_names(array[p_app]));
  if v_paths and v_rls and v_storage and v_names then return 'allowed'; end if;
  if not (v_paths or v_rls or v_storage or v_names) then return 'denied'; end if;
  return format('mixed: paths=%s rls=%s storage=%s names=%s', v_paths, v_rls, v_storage, v_names);
end;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
select no_plan();
select set_config('perqly.seed_pilot', 'on', true);

select id as gctu from public.institutions where slug = 'gctu' \gset
insert into public.institutions (slug, name, short_name, status, review_mode, review_delegated_at)
values ('deleg-u', 'Delegated University', 'DU', 'active', 'delegated', current_date) returning id as deleg \gset
select tests.create_user('ama@roles.example', 'Ama Student') as ama \gset
select tests.create_user('esi@roles.example', 'Esi Student') as esi \gset
select tests.create_user('supp@perqly.example', 'Perqly Support') as supp \gset
select tests.create_user('supp2@perqly.example', 'Perqly Support Two') as supp2 \gset
select tests.create_user('suspsupp@perqly.example', 'Suspended Support') as suspsupp \gset
select tests.create_user('prev@perqly.example', 'Perqly Reviewer') as prev \gset
select tests.create_user('susprev@perqly.example', 'Suspended Reviewer') as susprev \gset
select tests.create_user('padmin@perqly.example', 'Perqly Admin') as padmin \gset
select tests.create_user('irev@src.example', 'SRC Reviewer') as irev \gset
select tests.create_user('nototp@src.example', 'SRC Reviewer Without TOTP') as nototp \gset
insert into public.platform_staff (user_id, role) values
  (:'supp', 'support'), (:'supp2', 'support'), (:'suspsupp', 'support'), (:'prev', 'reviewer'), (:'susprev', 'reviewer'), (:'padmin', 'admin');
insert into public.institution_reviewers (institution_id, user_id, role, status) values (:'gctu', :'irev', 'reviewer', 'active'), (:'gctu', :'nototp', 'reviewer', 'active');
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), :'irev', 'totp', 'verified', now(), now());
update public.profiles set is_suspended = true where id in (:'susprev', :'suspsupp');
select tests.apply(:'ama', :'gctu', 'GCTU/2024/7781') as gctu_app \gset
select tests.apply(:'esi', :'deleg', 'DU/2024/0042') as du_app \gset

-- ===== The matrix ==========================================================================
select tests.as_user(:'supp', 'aal2');
select is(tests.routes(:'du_app', :'esi'), 'denied', 'support (aal2), delegated institution: denied on every route');
select is(tests.routes(:'gctu_app', :'ama'), 'denied', 'support (aal2), partner institution: denied on every route');
select throws_ok(format('select public.decide_verification(%L, %L, %L)', :'du_app', 'reject', 'not_enrolled'), 'P0001', 'forbidden', 'support cannot decide');
select throws_ok(format('select * from public.institution_students(%L)', :'deleg'), 'P0001', 'forbidden', 'support cannot list verified students');
select is_empty($$ select * from public.my_reviewable_institutions() $$, 'support reviews no institution');

select tests.as_user(:'prev', 'aal2');
select is(tests.routes(:'du_app', :'esi'), 'allowed', 'Perqly reviewer (aal2), delegated institution: allowed on every route');
select is(tests.routes(:'gctu_app', :'ama'), 'denied', 'Perqly reviewer (aal2), partner institution: denied on every route');
select throws_ok(format('select public.decide_verification(%L, %L, %L)', :'gctu_app', 'reject', 'not_enrolled'), 'P0001', 'forbidden', 'and cannot decide there');

select tests.as_user(:'susprev', 'aal2');
select is(tests.routes(:'du_app', :'esi'), 'denied', 'suspended Perqly reviewer, delegated institution: denied');
select is(tests.routes(:'gctu_app', :'ama'), 'denied', 'suspended Perqly reviewer, partner institution: denied');

select tests.as_user(:'prev', 'aal1');
select is(tests.routes(:'du_app', :'esi'), 'denied', 'Perqly reviewer at aal1, delegated institution: denied');
select is(tests.routes(:'gctu_app', :'ama'), 'denied', 'Perqly reviewer at aal1, partner institution: denied');

select tests.as_user(:'padmin', 'aal2');
select is(tests.routes(:'du_app', :'esi'), 'allowed', 'Perqly admin (aal2), delegated institution: allowed');
select is(tests.routes(:'gctu_app', :'ama'), 'allowed', 'Perqly admin (aal2), partner institution: allowed');

select tests.as_user(:'irev', 'aal2');
select is(tests.routes(:'gctu_app', :'ama'), 'allowed', 'institution reviewer, switch on + aal2 + TOTP, own institution: allowed');
select is(tests.routes(:'du_app', :'esi'), 'denied', 'the same reviewer, another institution: denied');

select tests.as_user(:'irev', 'aal1');
select is(tests.routes(:'gctu_app', :'ama'), 'denied', 'institution reviewer at aal1: denied');
select is(tests.routes(:'du_app', :'esi'), 'denied', 'institution reviewer at aal1, other institution: denied');

select tests.as_user(:'nototp', 'aal2');
select is(tests.routes(:'gctu_app', :'ama'), 'denied', 'institution reviewer without a verified TOTP: denied');
select is(tests.routes(:'du_app', :'esi'), 'denied', 'institution reviewer without a verified TOTP, other institution: denied');

select tests.as_postgres(); select tests.switch(false);
select tests.as_user(:'irev', 'aal2');
select is(tests.routes(:'gctu_app', :'ama'), 'denied', 'institution reviewer with the switch off (aal2 + TOTP): denied');
select is(tests.routes(:'du_app', :'esi'), 'denied', 'institution reviewer with the switch off, other institution: denied');
select tests.as_user(:'prev', 'aal2');
select is(tests.routes(:'du_app', :'esi'), 'allowed', 'the switch does not affect the Perqly reviewer''s delegated access');
select tests.as_postgres(); select tests.switch(true);

-- ===== The support summary ================================================================
select tests.as_user(:'supp', 'aal2');
select is((select count(*)::int from public.support_application_summary(:'gctu_app')), 1, 'support at aal2 gets one summary row');
select is((select status::text from public.support_application_summary(:'gctu_app')), 'submitted', 'with the application status');
select is((select institution_short_name from public.support_application_summary(:'gctu_app')), 'GCTU', 'and the institution');
select is((select id_number_last2 from public.support_application_summary(:'gctu_app')), '81', 'and only the last 2 characters of the ID number');
select ok((select has_id_card and has_selfie from public.support_application_summary(:'gctu_app')), 'and whether the documents are there');
select ok((select (to_jsonb(s)::text not like '%7781%') and (to_jsonb(s)::text not like '%GCTU/2024%') and (to_jsonb(s)::text not like '%.webp%')
           from public.support_application_summary(:'gctu_app') s), 'no full ID number and no document path in the output');
select tests.as_postgres();
select is((select count(*)::int from public.audit_logs where action = 'verification.support_viewed' and actor_id = :'supp' and entity_id = :'gctu_app'), 6,
  'one audit row per call');
select tests.as_user(:'supp', 'aal1');
select throws_ok(format('select * from public.support_application_summary(%L)', :'gctu_app'), 'P0001', 'forbidden', 'support at aal1 is refused');
select tests.as_user(:'suspsupp', 'aal2');
select throws_ok(format('select * from public.support_application_summary(%L)', :'gctu_app'), 'P0001', 'forbidden', 'suspended support is refused');
select tests.as_user(:'prev', 'aal2');
select throws_ok(format('select * from public.support_application_summary(%L)', :'gctu_app'), 'P0001', 'forbidden', 'a platform reviewer is refused');
select tests.as_user(:'ama');
select throws_ok(format('select * from public.support_application_summary(%L)', :'gctu_app'), 'P0001', 'forbidden', 'a student is refused');
select tests.as_anon();
select throws_ok(format('select * from public.support_application_summary(%L)', :'gctu_app'), '42501', null, 'anon cannot call it');
select tests.as_user(:'supp2', 'aal2');
select throws_ok(format('select * from public.support_application_summary(%L)', gen_random_uuid()), 'P0001', 'not_found', 'an unknown application is not found');
select tests.as_postgres();
select tests.create_user('draft@roles.example', 'Draft Student') as drafty \gset
select tests.as_user(:'drafty');
select public.upsert_student_profile(:'gctu');
select public.start_verification_application() as draft_app \gset
select tests.as_user(:'supp2', 'aal2');
select throws_ok(format('select * from public.support_application_summary(%L)', :'draft_app'), 'P0001', 'not_found', 'drafts are excluded');
-- Rate limit: 60 calls an hour. (supp2's two refused lookups above rolled back with their errors.)
select is((select count(*)::int from generate_series(1, 60) g cross join lateral public.support_application_summary(case when g > 0 then :'gctu_app'::uuid end) s), 60, 'calls up to 60 in an hour are answered');
select throws_ok(format('select * from public.support_application_summary(%L)', :'gctu_app'), 'P0001', 'rate_limited', 'call 61 in an hour is refused');
select is(has_function_privilege('service_role', 'public.support_application_summary(uuid)', 'execute'), false, 'the service role cannot call it');
select ok((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.support_application_summary(uuid)'::regprocedure),
  'it is security definer with an empty search path');

select * from finish();
rollback;
