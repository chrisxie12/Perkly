-- GCTU verification, Stage 2 PR 1: every institution reviewer needs two-factor.
--
-- Before: an institution `reviewer` could read the queue, open ID documents and
-- approve or reject with an email-code (aal1) session. Only institution admins
-- and Perqly staff needed two-factor (Phase 0 audit finding H2; Stage 1, D7).
--
-- After: private.can_review_institution() requires an aal2 session for every
-- route to review. It is the single gate behind the queue (RLS on
-- student_verifications), document paths and the Storage read policy, decisions,
-- applicant names, the students list and the overview, so a direct RPC or
-- Storage call can't skip it.
--
-- Unchanged: Perqly admins (two-factor) may still decide any institution
-- (decision D1); Perqly reviewers below admin still need delegation; suspended
-- accounts get nothing (institution_role() and is_staff() already exclude them);
-- self-review is still refused in decide_verification().
-- Same signature, so existing grants and every policy that calls it are kept.
--
-- Defence in depth for the institution branch (PR 1 review, L3): an aal2 token
-- alone isn't enough. The caller must also still have a verified authenticator
-- (TOTP) factor right now. An access token stays aal2 until it expires (up to
-- an hour) even after the factor is removed, and a factor deleted outside
-- Supabase Auth doesn't downgrade sessions at all; this check makes either
-- removal take effect at once. Staff (is_staff) and every other aal2 check in
-- the database are unchanged.

-- True when the signed-in caller has a verified authenticator-app factor now.
-- Reads auth.mfa_factors as the definer, only for the caller's own user id.
create function private.has_verified_totp()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.mfa_factors f
    where f.user_id = (select auth.uid())
      and f.factor_type = 'totp'
      and f.status = 'verified'
  );
$$;
-- Only other definer functions use it; nobody calls it directly.
revoke execute on function private.has_verified_totp() from public, anon, authenticated, service_role;

create or replace function private.can_review_institution(p_institution_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
           (select private.institution_role(p_institution_id)) is not null
           and (select private.has_mfa())
           and (select private.has_verified_totp())
         )
      or (select private.is_staff('admin'))
      or (
        (select private.is_staff('reviewer'))
        and exists (select 1 from public.institutions where id = p_institution_id and review_mode = 'delegated')
      );
$$;

revoke execute on function private.can_review_institution(uuid) from public, anon, service_role;
grant execute on function private.can_review_institution(uuid) to authenticated;
