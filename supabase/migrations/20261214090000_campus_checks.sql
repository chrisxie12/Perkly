-- Social onboarding, part 2: the one-time campus location check and its review.
-- Privacy (decided 10 Dec): the phone's coordinates are used once to decide inside or outside and are never
-- stored. A check that lands inside waits for a Perqly reviewer; outside results store nothing but an attempt count.
-- Each school's campus area is a centre point and radius that Perqly admins set.

alter table public.social_profiles
  add column school_verified_at timestamptz,
  add column school_verified_until timestamptz,
  add constraint social_profiles_school_dates check ((school_verified_at is null) = (school_verified_until is null));
comment on column public.social_profiles.school_verified_until is 'School badge valid until the end of the academic year (or 12 months when the school has no year end set).';

create table public.campus_areas (
  institution_id uuid primary key references public.institutions (id) on delete cascade,
  center_lat numeric(9, 6) not null check (center_lat between -90 and 90),
  center_lng numeric(9, 6) not null check (center_lng between -180 and 180),
  radius_m integer not null check (radius_m between 100 and 5000),
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.campus_areas is 'Where a school is: a circle that a campus check must fall inside. Perqly admins set it.';
create trigger campus_areas_updated_at before update on public.campus_areas
  for each row execute function private.set_updated_at();
alter table public.campus_areas enable row level security;
revoke all on table public.campus_areas from anon, authenticated, service_role;

create type public.campus_check_status as enum ('pending', 'approved', 'rejected');

create table public.campus_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  status public.campus_check_status not null default 'pending',
  accuracy_m integer check (accuracy_m is null or accuracy_m between 0 and 100000),
  outside_attempts smallint not null default 0,
  checked_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  reason text check (reason is null or char_length(btrim(reason)) between 3 and 300),
  constraint campus_checks_decided check ((status = 'pending') = (decided_at is null)),
  constraint campus_checks_reason check (status <> 'rejected' or reason is not null),
  constraint campus_checks_accuracy_cleared check (status = 'pending' or accuracy_m is null)
);
comment on table public.campus_checks is 'A campus check that landed inside the area. No coordinates are ever stored; accuracy is cleared once decided.';
create unique index campus_checks_one_pending on public.campus_checks (user_id) where status = 'pending';
create index campus_checks_queue on public.campus_checks (checked_at) where status = 'pending';
create index campus_checks_user on public.campus_checks (user_id, checked_at desc);
alter table public.campus_checks enable row level security;
revoke all on table public.campus_checks from anon, authenticated, service_role;

-- Outside attempts, per person, so repeat tries can be flagged without keeping any location.
create table private.campus_check_attempts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  attempted_at timestamptz not null default now(),
  inside boolean not null
);
create index campus_check_attempts_user on private.campus_check_attempts (user_id, attempted_at desc);
revoke all on table private.campus_check_attempts from public, anon, authenticated, service_role;

-- Distance: private.distance_m from 20261114090013_student_app.sql (haversine, metres).

create function private.is_campus_reviewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_staff('reviewer')) and (select private.platform_role()) in ('reviewer', 'admin', 'super_admin');
$$;
revoke all on function private.is_campus_reviewer() from public, anon, authenticated, service_role;

-- The person ------------------------------------------------------------------------

-- Inside the area: a pending check for a reviewer. Outside: nothing stored but the attempt.
-- Returns 'pending', 'outside' or 'already_verified'. The coordinates are not kept anywhere.
create function public.submit_campus_check(p_lat double precision, p_lng double precision, p_accuracy_m integer)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
  v_me public.social_profiles;
  v_area public.campus_areas;
  v_inside boolean;
  v_outside smallint;
begin
  perform private.require_onboarding_on();
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'location_invalid' using errcode = 'P0001';
  end if;
  if p_accuracy_m is null or p_accuracy_m < 0 or p_accuracy_m > 200 then
    raise exception 'accuracy_low' using errcode = 'P0001';
  end if;
  select * into v_me from public.social_profiles where user_id = v_uid;
  if not found or v_me.path is distinct from 'university' or v_me.institution_id is null then
    raise exception 'school_missing' using errcode = 'P0001';
  end if;
  if v_me.school_verified_until > now() then return 'already_verified'; end if;
  if exists (select 1 from public.campus_checks where user_id = v_uid and status = 'pending') then return 'pending'; end if;
  select * into v_area from public.campus_areas where institution_id = v_me.institution_id;
  if not found then raise exception 'campus_area_missing' using errcode = 'P0001'; end if;
  perform private.check_rate_limit('campus.check', 10, interval '1 day', v_uid::text);

  v_inside := private.distance_m(p_lat, p_lng, v_area.center_lat::double precision, v_area.center_lng::double precision)
              <= v_area.radius_m + least(p_accuracy_m, 100);
  delete from private.campus_check_attempts where user_id = v_uid and attempted_at < now() - interval '30 days';
  insert into private.campus_check_attempts (user_id, inside) values (v_uid, v_inside);
  if not v_inside then return 'outside'; end if;

  select count(*) into v_outside from private.campus_check_attempts
   where user_id = v_uid and not inside and attempted_at > now() - interval '7 days';
  insert into public.campus_checks (user_id, institution_id, accuracy_m, outside_attempts)
  values (v_uid, v_me.institution_id, p_accuracy_m, v_outside);
  perform private.notify_staff('reviewer', 'verification.campus_check', 'New campus check to review', null, '/admin/campus-checks');
  return 'pending';
end;
$$;
revoke all on function public.submit_campus_check(double precision, double precision, integer) from public, anon, service_role;
grant execute on function public.submit_campus_check(double precision, double precision, integer) to authenticated;

-- Your latest check and badge.
create function public.my_campus_check()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_check public.campus_checks;
  v_me public.social_profiles;
begin
  if v_uid is null then return null; end if;
  select * into v_me from public.social_profiles where user_id = v_uid;
  select * into v_check from public.campus_checks where user_id = v_uid order by checked_at desc limit 1;
  return jsonb_build_object(
    'has_area', exists (select 1 from public.campus_areas where institution_id = v_me.institution_id),
    'status', v_check.status,
    'reason', case when v_check.status = 'rejected' then v_check.reason end,
    'checked_at', v_check.checked_at,
    'verified_until', case when v_me.school_verified_until > now() then v_me.school_verified_until end);
end;
$$;
revoke all on function public.my_campus_check() from public, anon, service_role;
grant execute on function public.my_campus_check() to authenticated;

-- Reviewers ------------------------------------------------------------------------

create function public.admin_campus_checks()
returns table (id uuid, user_id uuid, display_name text, username text, school text, checked_at timestamptz,
               accuracy_m integer, outside_attempts smallint, past_rejections bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_campus_reviewer()) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  return query
  select c.id, c.user_id, p.full_name, s.username::text, i.name, c.checked_at, c.accuracy_m, c.outside_attempts,
         (select count(*) from public.campus_checks r where r.user_id = c.user_id and r.status = 'rejected')
    from public.campus_checks c
    join public.profiles p on p.id = c.user_id
    join public.institutions i on i.id = c.institution_id
    left join public.social_profiles s on s.user_id = c.user_id
   where c.status = 'pending'
   order by c.checked_at
   limit 200;
end;
$$;
revoke all on function public.admin_campus_checks() from public, anon, service_role;
grant execute on function public.admin_campus_checks() to authenticated;

create function public.admin_decide_campus_check(p_check_id uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_check public.campus_checks;
  v_until timestamptz;
  v_inst public.institutions;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not (select private.is_campus_reviewer()) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_approve is null then raise exception 'decision_missing' using errcode = 'P0001'; end if;
  select * into v_check from public.campus_checks where id = p_check_id for update;
  if not found then raise exception 'check_not_found' using errcode = 'P0001'; end if;
  if v_check.status <> 'pending' then raise exception 'check_decided' using errcode = 'P0001'; end if;
  if v_check.user_id = v_uid then raise exception 'cannot_review_own' using errcode = 'P0001'; end if;
  if not p_approve and (v_reason is null or char_length(v_reason) < 3) then raise exception 'reason_required' using errcode = 'P0001'; end if;

  update public.campus_checks
     set status = case when p_approve then 'approved' else 'rejected' end::public.campus_check_status,
         decided_by = v_uid, decided_at = now(), accuracy_m = null,
         reason = case when p_approve then null else left(v_reason, 300) end
   where id = p_check_id;

  if p_approve then
    select * into v_inst from public.institutions where id = v_check.institution_id;
    if v_inst.academic_year_end_month is not null then
      v_until := make_timestamptz(extract(year from now())::int, v_inst.academic_year_end_month, v_inst.academic_year_end_day, 23, 59, 59, 'Africa/Accra');
      if v_until <= now() then v_until := v_until + interval '1 year'; end if;
    else
      v_until := now() + interval '12 months';
    end if;
    update public.social_profiles set school_verified_at = now(), school_verified_until = v_until
     where user_id = v_check.user_id and institution_id = v_check.institution_id;
    perform private.notify(v_check.user_id, 'verification.campus_approved', 'Your school badge is approved', null, '/student');
  else
    perform private.notify(v_check.user_id, 'verification.campus_rejected', 'Your campus check wasn''t approved', left(v_reason, 300), '/setup?step=campus');
  end if;
  perform private.write_audit(case when p_approve then 'campus_check.approved' else 'campus_check.rejected' end,
    'platform:reviewer', 'campus_check', p_check_id, null, null,
    jsonb_build_object('user_id', v_check.user_id, 'reason', case when p_approve then null else left(v_reason, 300) end),
    v_check.institution_id);
end;
$$;
revoke all on function public.admin_decide_campus_check(uuid, boolean, text) from public, anon, service_role;
grant execute on function public.admin_decide_campus_check(uuid, boolean, text) to authenticated;

-- Admins: campus areas ------------------------------------------------------------------

create function public.admin_campus_areas()
returns table (institution_id uuid, name text, short_name text, center_lat numeric, center_lng numeric, radius_m integer, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_staff('admin')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  return query
  select i.id, i.name, i.short_name, a.center_lat, a.center_lng, a.radius_m, a.updated_at
    from public.institutions i
    left join public.campus_areas a on a.institution_id = i.id
   where i.status in ('pilot', 'active')
   order by i.name;
end;
$$;
revoke all on function public.admin_campus_areas() from public, anon, service_role;
grant execute on function public.admin_campus_areas() to authenticated;

create function public.admin_set_campus_area(p_institution_id uuid, p_lat numeric, p_lng numeric, p_radius_m integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_before jsonb;
begin
  if not (select private.is_staff('admin')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.institutions where id = p_institution_id and status in ('pilot', 'active')) then
    raise exception 'institution_invalid' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'location_invalid' using errcode = 'P0001';
  end if;
  if p_radius_m is null or p_radius_m not between 100 and 5000 then raise exception 'radius_invalid' using errcode = 'P0001'; end if;
  select to_jsonb(a) into v_before from public.campus_areas a where institution_id = p_institution_id;
  insert into public.campus_areas (institution_id, center_lat, center_lng, radius_m, updated_by)
  values (p_institution_id, round(p_lat, 6), round(p_lng, 6), p_radius_m, (select auth.uid()))
  on conflict (institution_id) do update
    set center_lat = excluded.center_lat, center_lng = excluded.center_lng, radius_m = excluded.radius_m, updated_by = excluded.updated_by;
  perform private.write_audit('campus_area.set', 'platform:admin', 'institution', p_institution_id, v_before,
    jsonb_build_object('center_lat', round(p_lat, 6), 'center_lng', round(p_lng, 6), 'radius_m', p_radius_m), '{}'::jsonb, p_institution_id);
end;
$$;
revoke all on function public.admin_set_campus_area(uuid, numeric, numeric, integer) from public, anon, service_role;
grant execute on function public.admin_set_campus_area(uuid, numeric, numeric, integer) to authenticated;
