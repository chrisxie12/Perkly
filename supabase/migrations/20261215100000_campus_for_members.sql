-- Campus for the social app: a student "of a school" is now someone verified for Deals at that
-- school (as before) or a member who picked that university in the social setup. Everything in
-- Campus that checks private.student_verified_at (seeing school posts, events, joining
-- organisations) follows. Suspended accounts never count.
create or replace function private.student_verified_at(p_user_id uuid, p_institution_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (coalesce(private.student_state(p_user_id) = 'verified', false)
          and exists (select 1 from public.student_profiles sp where sp.user_id = p_user_id and sp.institution_id = p_institution_id))
      or (private.is_social_member(p_user_id)
          and exists (select 1 from public.social_profiles s
                      where s.user_id = p_user_id and s.path = 'university' and s.institution_id = p_institution_id));
$$;

-- "My school": the Deals profile's school, else the university picked in the social setup.
create or replace function private.my_institution()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select institution_id from public.student_profiles where user_id = (select auth.uid())),
    (select institution_id from public.social_profiles where user_id = (select auth.uid()) and path = 'university'));
$$;
