-- Social app onboarding, part 1 (Dec 2026 plan: "How the new Perqly works").
-- Adds a social profile per account (username, path, badges, privacy choices), the steps that fill it,
-- schoolmate suggestions, and the switch social.onboarding_enabled (off until a super admin turns it on).
-- The campus location check and its admin review come in part 2.
-- Data kept small on purpose: the birthday is checked and never stored; only the time it was confirmed.

create table public.social_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  username extensions.citext unique check (
    username is null
    or (char_length(username) between 3 and 24 and username ~ '^[a-z0-9](?:[a-z0-9._]*[a-z0-9])?$' and username !~ '[._]{2}')
  ),
  path text check (path in ('university', 'shs_graduate')),
  institution_id uuid references public.institutions (id),
  level text check (level in ('L100', 'L200', 'L300', 'L400')),
  shs_name text check (shs_name is null or char_length(btrim(shs_name)) between 2 and 80),
  hall_name text check (hall_name is null or char_length(btrim(hall_name)) between 2 and 80),
  adult_confirmed_at timestamptz,
  guidelines_accepted_at timestamptz,
  dm_policy text not null default 'requests' check (dm_policy in ('requests', 'following', 'friends')),
  findable_by_name boolean not null default false,
  suggest_to_schoolmates boolean not null default true,
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint social_profiles_university_school check (path is distinct from 'university' or institution_id is not null),
  constraint social_profiles_shs_no_uni_badges check (path is distinct from 'shs_graduate' or (level is null and hall_name is null and institution_id is null)),
  constraint social_profiles_complete check (
    onboarding_completed_at is null
    or (username is not null and path is not null and adult_confirmed_at is not null and guidelines_accepted_at is not null)
  )
);
comment on table public.social_profiles is 'Social app profile. Read your own row directly; everything else goes through functions.';
comment on column public.social_profiles.adult_confirmed_at is 'When the person confirmed a birthday of 18 or older. The birthday itself is not stored.';
create index social_profiles_shs on public.social_profiles (lower(shs_name)) where shs_name is not null;
create index social_profiles_hall on public.social_profiles (institution_id, lower(hall_name)) where hall_name is not null;
create trigger social_profiles_updated_at before update on public.social_profiles
  for each row execute function private.set_updated_at();

alter table public.social_profiles enable row level security;
revoke all on table public.social_profiles from anon, authenticated, service_role;
grant select on table public.social_profiles to authenticated;
create policy "read your own social profile" on public.social_profiles
  for select to authenticated using (user_id = (select auth.uid()));

-- Switch: off by default everywhere.
insert into private.app_settings (key, value) values ('social.onboarding_enabled', '0'::jsonb)
on conflict (key) do nothing;

-- Helpers ------------------------------------------------------------------------

create function private.require_signed_in()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = 'P0001'; end if;
  return v_uid;
end;
$$;
revoke all on function private.require_signed_in() from public, anon, authenticated, service_role;

create function private.require_onboarding_on()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.feature_on('social.onboarding_enabled')) then
    raise exception 'feature_paused' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.require_onboarding_on() from public, anon, authenticated, service_role;

create function private.normalise_username(p_username text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(regexp_replace(coalesce(p_username, ''), '^@+', '')));
$$;
revoke all on function private.normalise_username(text) from public, anon, authenticated, service_role;

create function private.username_ok(p_username text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select char_length(p_username) between 3 and 24
     and p_username ~ '^[a-z0-9](?:[a-z0-9._]*[a-z0-9])?$'
     and p_username !~ '[._]{2}'
     and p_username not in ('perqly', 'admin', 'support', 'help', 'official', 'staff', 'moderator', 'security', 'root', 'system');
$$;
revoke all on function private.username_ok(text) from public, anon, authenticated, service_role;

-- Steps --------------------------------------------------------------------------

-- Where the person is in onboarding. Safe to call when the switch is off: it says so.
create function public.my_onboarding()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.social_profiles;
begin
  if v_uid is null then return null; end if;
  select * into v_row from public.social_profiles where user_id = v_uid;
  return jsonb_build_object(
    'enabled', (select private.feature_on('social.onboarding_enabled')),
    'completed', v_row.onboarding_completed_at is not null,
    'adult', v_row.adult_confirmed_at is not null,
    'display_name', (select full_name from public.profiles where id = v_uid),
    'username', v_row.username::text,
    'path', v_row.path,
    'institution_id', v_row.institution_id,
    'level', v_row.level,
    'shs_name', v_row.shs_name,
    'hall_name', v_row.hall_name,
    'guidelines', v_row.guidelines_accepted_at is not null,
    'dm_policy', coalesce(v_row.dm_policy, 'requests'),
    'findable_by_name', coalesce(v_row.findable_by_name, false),
    'suggest_to_schoolmates', coalesce(v_row.suggest_to_schoolmates, true));
end;
$$;
revoke all on function public.my_onboarding() from public, anon, service_role;
grant execute on function public.my_onboarding() to authenticated;

-- Step 1. The birthday is used here and dropped. Under 18 stores nothing.
create function public.confirm_adult(p_birthday date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := private.require_signed_in();
begin
  perform private.require_onboarding_on();
  if p_birthday is null or p_birthday > current_date or p_birthday < date '1900-01-01' then
    raise exception 'birthday_invalid' using errcode = 'P0001';
  end if;
  if p_birthday > (current_date - interval '18 years')::date then
    raise exception 'under_18' using errcode = 'P0001';
  end if;
  insert into public.social_profiles (user_id, adult_confirmed_at) values (v_uid, now())
  on conflict (user_id) do update set adult_confirmed_at = coalesce(public.social_profiles.adult_confirmed_at, now());
end;
$$;
revoke all on function public.confirm_adult(date) from public, anon, service_role;
grant execute on function public.confirm_adult(date) to authenticated;

create function public.username_available(p_username text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
  v_name text := private.normalise_username(p_username);
begin
  if not private.username_ok(v_name) then return false; end if;
  return not exists (select 1 from public.social_profiles where username = v_name::extensions.citext and user_id <> v_uid);
end;
$$;
revoke all on function public.username_available(text) from public, anon, service_role;
grant execute on function public.username_available(text) to authenticated;

-- Step 2. Name people see and username.
create function public.save_social_identity(p_display_name text, p_username text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
  v_name text := btrim(coalesce(p_display_name, ''));
  v_user text := private.normalise_username(p_username);
begin
  perform private.require_onboarding_on();
  if not exists (select 1 from public.social_profiles where user_id = v_uid and adult_confirmed_at is not null) then
    raise exception 'adult_not_confirmed' using errcode = 'P0001';
  end if;
  if char_length(v_name) not between 2 and 60 then raise exception 'name_invalid' using errcode = 'P0001'; end if;
  if not private.username_ok(v_user) then raise exception 'username_invalid' using errcode = 'P0001'; end if;
  perform private.check_rate_limit('social.identity', 30, interval '1 hour', v_uid::text);
  begin
    update public.social_profiles set username = v_user::extensions.citext where user_id = v_uid;
  exception when unique_violation then
    raise exception 'username_taken' using errcode = 'P0001';
  end;
  update public.profiles set full_name = v_name, first_name = split_part(v_name, ' ', 1) where id = v_uid;
  return v_user;
end;
$$;
revoke all on function public.save_social_identity(text, text) from public, anon, service_role;
grant execute on function public.save_social_identity(text, text) to authenticated;

-- Step 3. University (with a school) or just finished SHS.
create function public.save_social_path(p_path text, p_institution_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := private.require_signed_in();
begin
  perform private.require_onboarding_on();
  if p_path not in ('university', 'shs_graduate') or p_path is null then raise exception 'path_invalid' using errcode = 'P0001'; end if;
  if p_path = 'university' and not exists (select 1 from public.institutions where id = p_institution_id and status in ('pilot', 'active')) then
    raise exception 'institution_invalid' using errcode = 'P0001';
  end if;
  update public.social_profiles
     set path = p_path,
         institution_id = case when p_path = 'university' then p_institution_id end,
         level = case when p_path = 'university' then level end,
         hall_name = case when p_path = 'university' then hall_name end
   where user_id = v_uid and adult_confirmed_at is not null;
  if not found then raise exception 'adult_not_confirmed' using errcode = 'P0001'; end if;
end;
$$;
revoke all on function public.save_social_path(text, uuid) from public, anon, service_role;
grant execute on function public.save_social_path(text, uuid) to authenticated;

-- Step 4. Badges: all optional. Freshers keep only their SHS.
create function public.save_social_badges(p_level text, p_shs_name text, p_hall_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
  v_path text;
  v_shs text := nullif(btrim(coalesce(p_shs_name, '')), '');
  v_hall text := nullif(btrim(coalesce(p_hall_name, '')), '');
begin
  perform private.require_onboarding_on();
  select path into v_path from public.social_profiles where user_id = v_uid;
  if v_path is null then raise exception 'path_missing' using errcode = 'P0001'; end if;
  if p_level is not null and p_level not in ('L100', 'L200', 'L300', 'L400') then raise exception 'level_invalid' using errcode = 'P0001'; end if;
  if v_shs is not null and char_length(v_shs) not between 2 and 80 then raise exception 'badge_invalid' using errcode = 'P0001'; end if;
  if v_hall is not null and char_length(v_hall) not between 2 and 80 then raise exception 'badge_invalid' using errcode = 'P0001'; end if;
  if v_path = 'shs_graduate' and (p_level is not null or v_hall is not null) then
    raise exception 'fresher_badges_only_shs' using errcode = 'P0001';
  end if;
  update public.social_profiles set level = p_level, shs_name = v_shs, hall_name = v_hall where user_id = v_uid;
end;
$$;
revoke all on function public.save_social_badges(text, text, text) from public, anon, service_role;
grant execute on function public.save_social_badges(text, text, text) to authenticated;

-- Step 5. House rules.
create function public.accept_guidelines()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := private.require_signed_in();
begin
  perform private.require_onboarding_on();
  update public.social_profiles set guidelines_accepted_at = coalesce(guidelines_accepted_at, now()) where user_id = v_uid;
  if not found then raise exception 'adult_not_confirmed' using errcode = 'P0001'; end if;
end;
$$;
revoke all on function public.accept_guidelines() from public, anon, service_role;
grant execute on function public.accept_guidelines() to authenticated;

-- Step 6. Privacy. Also usable from settings later.
create function public.save_social_privacy(p_dm_policy text, p_findable_by_name boolean, p_suggest_to_schoolmates boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := private.require_signed_in();
begin
  perform private.require_onboarding_on();
  if p_dm_policy not in ('requests', 'following', 'friends') or p_dm_policy is null
     or p_findable_by_name is null or p_suggest_to_schoolmates is null then
    raise exception 'privacy_invalid' using errcode = 'P0001';
  end if;
  update public.social_profiles
     set dm_policy = p_dm_policy, findable_by_name = p_findable_by_name, suggest_to_schoolmates = p_suggest_to_schoolmates
   where user_id = v_uid;
  if not found then raise exception 'adult_not_confirmed' using errcode = 'P0001'; end if;
end;
$$;
revoke all on function public.save_social_privacy(text, boolean, boolean) from public, anon, service_role;
grant execute on function public.save_social_privacy(text, boolean, boolean) to authenticated;

-- Step 8. People who share your SHS, or your school and hall. Only people who opted in,
-- who finished onboarding, and with no block either way.
create function public.people_like_me(p_limit int default 12)
returns table (user_id uuid, display_name text, username text, avatar_path text, match text, level text, path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
  v_me public.social_profiles;
begin
  perform private.require_onboarding_on();
  select * into v_me from public.social_profiles where social_profiles.user_id = v_uid;
  if not found then return; end if;
  return query
  select s.user_id, p.full_name, s.username::text, p.avatar_path,
         case when v_me.shs_name is not null and lower(s.shs_name) = lower(v_me.shs_name) then 'same_shs' else 'same_hall' end,
         s.level, s.path
    from public.social_profiles s
    join public.profiles p on p.id = s.user_id
   where s.user_id <> v_uid
     and s.onboarding_completed_at is not null
     and s.suggest_to_schoolmates
     and not p.is_suspended
     and not private.is_blocked_between(v_uid, s.user_id)
     and ((v_me.shs_name is not null and lower(s.shs_name) = lower(v_me.shs_name))
       or (v_me.hall_name is not null and s.institution_id = v_me.institution_id and lower(s.hall_name) = lower(v_me.hall_name)))
   order by (v_me.shs_name is not null and lower(s.shs_name) = lower(v_me.shs_name)) desc, s.onboarding_completed_at desc
   limit least(greatest(coalesce(p_limit, 12), 1), 30);
end;
$$;
revoke all on function public.people_like_me(int) from public, anon, service_role;
grant execute on function public.people_like_me(int) to authenticated;

create function public.complete_onboarding()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
  v_row public.social_profiles;
begin
  perform private.require_onboarding_on();
  select * into v_row from public.social_profiles where user_id = v_uid for update;
  if not found or v_row.adult_confirmed_at is null then raise exception 'adult_not_confirmed' using errcode = 'P0001'; end if;
  if v_row.username is null then raise exception 'username_missing' using errcode = 'P0001'; end if;
  if v_row.path is null then raise exception 'path_missing' using errcode = 'P0001'; end if;
  if v_row.guidelines_accepted_at is null then raise exception 'guidelines_missing' using errcode = 'P0001'; end if;
  update public.social_profiles set onboarding_completed_at = coalesce(onboarding_completed_at, now()) where user_id = v_uid;
end;
$$;
revoke all on function public.complete_onboarding() from public, anon, service_role;
grant execute on function public.complete_onboarding() to authenticated;

-- Switches: add social_onboarding (copied from 20261211090000 with the new key) ----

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
    'partner_review', private.feature_on('pilot.partner_review_enabled'),
    'social_onboarding', private.feature_on('social.onboarding_enabled'))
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
  if p_key not in ('pilot.friends_enabled', 'pilot.bookings_enabled', 'pilot.deals_enabled', 'pilot.partner_review_enabled',
                   'social.onboarding_enabled')
     or p_on is null then
    raise exception 'setting_not_tunable' using errcode = 'P0001';
  end if;
  select value into v_before from private.app_settings where key = p_key for update;
  insert into private.app_settings (key, value, updated_by)
  values (p_key, to_jsonb(case when p_on then 1 else 0 end), (select auth.uid()))
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by;
  perform private.write_audit('platform.setting_changed', 'platform:super_admin', 'app_setting', null,
    jsonb_build_object('key', p_key, 'value', v_before), jsonb_build_object('key', p_key, 'value', case when p_on then 1 else 0 end));
end;
$$;
