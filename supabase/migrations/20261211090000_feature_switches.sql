-- Deactivation PR, M1: a fail-closed switch reader and two new switches.
--
-- Perqly is pausing Deals (with Pass, bookings and merchant tools) and partner (SRC)
-- review while it becomes a chat and social app. Each pause is a switch a super admin
-- turns off in Platform settings; nothing is deleted, and turning a switch back on
-- restores the feature exactly as it was.
--
-- Both new switches are inserted at 1, so releasing this migration changes nothing
-- until a super admin turns one off.

-- True only when the stored value is exactly the number 1. A missing row or any other
-- value (0, "1", true, 2, malformed) reads as off. It never casts, so it never raises.
-- No role may call it directly: it is only used inside security-definer functions,
-- which run as their owner.
create function private.feature_on(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.value = '1'::jsonb from private.app_settings s where s.key = p_key), false);
$$;

revoke execute on function private.feature_on(text) from public, anon, authenticated, service_role;

-- The caller's institution role, but only while partner review is switched on.
-- Policies and functions that serve institution partners call this instead of
-- private.institution_role, so switching partner review off closes all of them at once.
create function private.partner_role(p_institution_id uuid)
returns public.institution_reviewer_role
language sql
stable
security definer
set search_path = ''
as $$
  select case when (select private.feature_on('pilot.partner_review_enabled'))
              then (select private.institution_role(p_institution_id)) end;
$$;

revoke execute on function private.partner_role(uuid) from public, anon, service_role;
grant execute on function private.partner_role(uuid) to authenticated;

insert into private.app_settings (key, value) values
  ('pilot.deals_enabled', '1'),
  ('pilot.partner_review_enabled', '1')
on conflict (key) do nothing;

-- What's switched on, for the app's menus and pages. Adds Deals and partner review;
-- the three existing keys are read exactly as before.
create or replace function public.feature_switches()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'friends', private.setting_int('pilot.friends_enabled', 0) >= 1,
    'bookings', private.setting_int('pilot.bookings_enabled', 0) >= 1,
    'campus', private.setting_int('campus.posts_enabled', 0) >= 1,
    'deals', private.feature_on('pilot.deals_enabled'),
    'partner_review', private.feature_on('pilot.partner_review_enabled'))
  where (select auth.uid()) is not null;
$$;

create or replace function public.admin_set_feature_switch(p_key text, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_before jsonb;
begin
  if not (select private.is_staff('super_admin')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_key not in ('pilot.friends_enabled', 'pilot.bookings_enabled', 'pilot.deals_enabled', 'pilot.partner_review_enabled')
     or p_on is null then
    raise exception 'setting_not_tunable' using errcode = 'P0001';
  end if;
  select value into v_before from private.app_settings where key = p_key for update;
  -- Upsert, so a switch whose row was removed can still be set (it reads as off until then).
  insert into private.app_settings (key, value, updated_by)
  values (p_key, to_jsonb(case when p_on then 1 else 0 end), (select auth.uid()))
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by;
  perform private.write_audit('platform.setting_changed', 'platform:super_admin', 'app_setting', null,
    jsonb_build_object('key', p_key, 'value', v_before), jsonb_build_object('key', p_key, 'value', case when p_on then 1 else 0 end));
end;
$$;
