-- Deactivation PR, M3: partner (SRC) review can be paused, and support staff no longer
-- see raw ID numbers or any route to student documents.
--
-- 1. private.can_review_institution, the single gate in front of every document path,
--    application read, decision and the Storage read policy:
--    - the institution (partner) branch uses private.partner_role, so it is closed while
--      pilot.partner_review_enabled is off; PR #55's rule (aal2 session and a verified
--      authenticator) is kept unchanged;
--    - the delegated branch admits only the reviewer, admin and super_admin platform
--      roles. Support staff sit above reviewer in the role order, so is_staff('reviewer')
--      used to admit them too (decided 10 Dec 2026: support staff are removed).
-- 2. The four reviewer-management functions use partner_role in their institution-admin
--    branch. Perqly admins keep their branch.
-- 3. Four policies that served institution partners are recreated with partner_role.
-- 4. The "support reads all applications" policy is dropped. Support staff get one
--    masked, audited, rate-limited summary function instead.
-- Functions are copied from their latest definitions (013d5bd) and changed only as stated.

create or replace function private.can_review_institution(p_institution_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
           (select private.partner_role(p_institution_id)) is not null
           and (select private.has_mfa())
           and (select private.has_verified_totp())
         )
      or (select private.is_staff('admin'))
      or (
        (select private.is_staff('reviewer'))
        and (select private.platform_role()) in ('reviewer', 'admin', 'super_admin')
        and exists (select 1 from public.institutions where id = p_institution_id and review_mode = 'delegated')
      );
$$;
create or replace function public.appoint_institution_reviewer(p_institution_id uuid, p_user_id uuid, p_role institution_reviewer_role DEFAULT 'reviewer'::institution_reviewer_role)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_is_platform_admin boolean := (select private.is_staff('admin'));
  v_is_institution_admin boolean := coalesce((select private.partner_role(p_institution_id)) = 'admin', false) and (select private.has_mfa());
  v_id uuid;
begin
  if not (v_is_platform_admin or (v_is_institution_admin and p_role = 'reviewer')) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.institutions where id = p_institution_id) then
    raise exception 'institution_not_found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id and not is_suspended) then
    raise exception 'user_not_found' using errcode = 'P0001';
  end if;

  insert into public.institution_reviewers (institution_id, user_id, role, status, appointed_by)
  values (p_institution_id, p_user_id, p_role, 'active', (select auth.uid()))
  on conflict (institution_id, user_id)
    do update set role = excluded.role, status = 'active', appointed_by = excluded.appointed_by, removed_at = null
  returning id into v_id;

  perform private.write_audit('institution.reviewer_appointed',
    case when v_is_platform_admin then 'platform:admin' else 'institution:admin' end,
    'institution_reviewer', v_id, null, jsonb_build_object('user_id', p_user_id, 'role', p_role), '{}'::jsonb, p_institution_id);
  return v_id;
end;
$function$
;

create or replace function public.appoint_institution_reviewer_by_email(p_institution_id uuid, p_email text, p_role institution_reviewer_role DEFAULT 'reviewer'::institution_reviewer_role)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_is_platform_admin boolean := (select private.is_staff('admin'));
  v_is_institution_admin boolean := coalesce((select private.partner_role(p_institution_id)) = 'admin', false) and (select private.has_mfa());
  v_user_id uuid;
begin
  if not (v_is_platform_admin or (v_is_institution_admin and p_role = 'reviewer')) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if p_email is null or char_length(btrim(p_email)) not between 3 and 254 then
    raise exception 'user_not_found' using errcode = 'P0001';
  end if;

  select u.id into v_user_id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;
  if v_user_id is null then
    raise exception 'user_not_found' using errcode = 'P0001';
  end if;

  return public.appoint_institution_reviewer(p_institution_id, v_user_id, p_role);
end;
$function$
;

create or replace function public.remove_institution_reviewer(p_reviewer_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row public.institution_reviewers;
  v_is_platform_admin boolean := (select private.is_staff('admin'));
begin
  select * into v_row from public.institution_reviewers where id = p_reviewer_id for update;
  if not found then
    raise exception 'reviewer_not_found' using errcode = 'P0001';
  end if;
  if not (v_is_platform_admin
          or (coalesce((select private.partner_role(v_row.institution_id)) = 'admin', false) and (select private.has_mfa())
              and v_row.role = 'reviewer' and v_row.user_id <> (select auth.uid()))) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  update public.institution_reviewers set status = 'removed', removed_at = now() where id = p_reviewer_id;

  perform private.write_audit('institution.reviewer_removed',
    case when v_is_platform_admin then 'platform:admin' else 'institution:admin' end,
    'institution_reviewer', p_reviewer_id, jsonb_build_object('status', v_row.status), jsonb_build_object('status', 'removed'),
    '{}'::jsonb, v_row.institution_id);
end;
$function$
;

create or replace function public.get_institution_reviewers(p_institution_id uuid)
 RETURNS TABLE(reviewer_id uuid, user_id uuid, full_name text, role institution_reviewer_role, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not ((select private.is_staff('support'))
          or (coalesce((select private.partner_role(p_institution_id)) = 'admin', false) and (select private.has_mfa()))) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  return query
    select r.id, r.user_id, coalesce(p.full_name, 'Name not given'), r.role, r.created_at
    from public.institution_reviewers r
    join public.profiles p on p.id = r.user_id
    where r.institution_id = p_institution_id and r.status = 'active'
    order by r.role desc, p.full_name;
end;
$function$
;

-- Policies that served institution partners: same rules, through partner_role.
drop policy "institution admins read their institution's audit rows" on public.audit_logs;
create policy "institution admins read their institution's audit rows" on public.audit_logs
  for select to authenticated
  using (institution_id is not null
         and coalesce((select private.partner_role(institution_id)) = 'admin', false)
         and (select private.has_mfa()));

drop policy "reviewers read their institution's reviewers" on public.institution_reviewers;
create policy "reviewers read their institution's reviewers" on public.institution_reviewers
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.partner_role(institution_id)) is not null);

drop policy "institution staff read their institution" on public.institutions;
create policy "institution staff read their institution" on public.institutions
  for select to authenticated
  using ((select private.partner_role(id)) is not null);

drop policy "institution staff read their domains" on public.institution_email_domains;
create policy "institution staff read their domains" on public.institution_email_domains
  for select to authenticated
  using ((select private.partner_role(institution_id)) is not null);

-- Support staff no longer read application rows (which carry the raw ID number until
-- the 30-day redaction). Decided 10 Dec 2026.
drop policy "support reads all applications" on public.student_verifications;

-- The only support-facing view of an application: where it stands, never who the
-- student is. No raw ID number, no document path, no signed link.
create function public.support_application_summary(p_application_id uuid)
returns table (
  status public.verification_request_status,
  institution_short_name text,
  submitted_at timestamptz,
  decided_at timestamptz,
  decision_reason text,
  has_id_card boolean,
  has_selfie boolean,
  id_number_last2 text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_app public.student_verifications;
begin
  -- is_staff already requires an aal2 session and a profile that isn't suspended.
  if not (select private.is_staff('support')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  perform private.check_rate_limit('support.application_summary', 60, interval '1 hour', v_uid::text);

  select * into v_app from public.student_verifications v where v.id = p_application_id and v.status <> 'draft';
  if v_app.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;

  perform private.write_audit('verification.support_viewed', 'platform:support', 'student_verification', v_app.id,
    null, null, '{}'::jsonb, v_app.institution_id);

  return query
  select v_app.status,
         (select i.short_name from public.institutions i where i.id = v_app.institution_id),
         v_app.submitted_at,
         v_app.decided_at,
         v_app.decision_reason,
         v_app.id_card_path is not null and v_app.documents_deleted_at is null,
         v_app.selfie_path is not null and v_app.documents_deleted_at is null,
         case when v_app.student_id_number is null then null else right(v_app.student_id_number, 2) end;
end;
$$;

revoke execute on function public.support_application_summary(uuid) from public, anon, service_role;
grant execute on function public.support_application_summary(uuid) to authenticated;
