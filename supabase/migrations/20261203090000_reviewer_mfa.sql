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
         )
      or (select private.is_staff('admin'))
      or (
        (select private.is_staff('reviewer'))
        and exists (select 1 from public.institutions where id = p_institution_id and review_mode = 'delegated')
      );
$$;

revoke execute on function private.can_review_institution(uuid) from public, anon;
grant execute on function private.can_review_institution(uuid) to authenticated;
