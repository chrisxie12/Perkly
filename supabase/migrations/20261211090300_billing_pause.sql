-- Deactivation PR, M4: pausing and resuming merchant billing (Scope A, decided 10 Dec 2026).
--
-- While Deals are paused, merchants must not be charged and must not lose the cover they
-- had already paid for. This migration gives billing a recorded lifecycle:
--
--   admin_pause_billing()      switches billing off and snapshots every merchant's cover;
--   admin_extend_cover(pause)  at reactivation, gives eligible merchants back the cover
--                              they had at the pause, plus any month paid during it, and
--                              closes the pause;
--   admin_resume_billing()     switches billing on again (only once no pause is open).
--
-- admin_set_billing keeps changing the fee, free month and grace days, but can no longer
-- switch billing on or off for anyone, super admin included: those two moves go only
-- through pause and resume, so every pause is recorded and every pause ends in an
-- extension.
--
-- Nothing here pauses billing. Billing stays exactly as it is until a super admin runs
-- admin_pause_billing, which is a separately approved step after release.

-- One row per pause. Only one can be open; a pause closes only through a successful
-- extension, and a closed pause can never be changed.
create table private.billing_pauses (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  started_by uuid,
  extended_at timestamptz,
  ended_at timestamptz,
  ended_by uuid,
  constraint billing_pauses_close_with_extension check ((ended_at is null) = (extended_at is null)),
  constraint billing_pauses_end_after_start check (ended_at is null or ended_at >= started_at)
);
create unique index billing_pauses_one_open on private.billing_pauses ((true)) where ended_at is null;

-- Each merchant's status and cover at the moment billing was paused. Written once.
create table private.billing_pause_snapshots (
  pause_id uuid not null references private.billing_pauses (id),
  merchant_id uuid not null references public.merchants (id),
  status_at_pause public.merchant_status not null,
  trial_ends_at timestamptz,
  paid_until timestamptz,
  covered_until timestamptz,
  primary key (pause_id, merchant_id)
);

-- What each extension did: its inputs, and the cover before and after. Written once.
create table private.cover_extensions (
  pause_id uuid not null references private.billing_pauses (id),
  merchant_id uuid not null references public.merchants (id),
  paused_at timestamptz not null,
  resumed_at timestamptz not null,
  snapshot_trial_ends_at timestamptz,
  snapshot_paid_until timestamptz,
  months_paid_during_pause int not null,
  remaining_paid_cover interval not null,
  before_trial_ends_at timestamptz,
  before_paid_until timestamptz,
  after_trial_ends_at timestamptz,
  after_paid_until timestamptz,
  created_at timestamptz not null default now(),
  primary key (pause_id, merchant_id)
);

-- Every time billing is switched on through admin_resume_billing. Written once.
create table private.billing_resumptions (
  id uuid primary key default gen_random_uuid(),
  pause_id uuid references private.billing_pauses (id),
  resumed_at timestamptz not null default now(),
  resumed_by uuid
);

revoke all on private.billing_pauses, private.billing_pause_snapshots, private.cover_extensions, private.billing_resumptions
  from public, anon, authenticated, service_role;

-- Records that must not change once written.
create function private.refuse_record_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'record_immutable' using errcode = 'P0001', detail = tg_table_name;
end;
$$;

-- A pause may be updated only while it is open (that update is the extension closing it).
create function private.refuse_closed_pause_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.ended_at is not null then
    raise exception 'pause_closed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function private.refuse_record_change(), private.refuse_closed_pause_change() from public, anon, authenticated, service_role;

create trigger billing_pauses_closed_immutable before update on private.billing_pauses
  for each row execute function private.refuse_closed_pause_change();
create trigger billing_pauses_no_delete before delete on private.billing_pauses
  for each row execute function private.refuse_record_change();
create trigger billing_pause_snapshots_immutable before update or delete on private.billing_pause_snapshots
  for each row execute function private.refuse_record_change();
create trigger cover_extensions_immutable before update or delete on private.cover_extensions
  for each row execute function private.refuse_record_change();
create trigger billing_resumptions_immutable before update or delete on private.billing_resumptions
  for each row execute function private.refuse_record_change();

-- The cover each eligible merchant should have when billing resumes at p_as_of (R).
-- Pure: it only reads, and takes R as a parameter so tests can use fixed times.
--
-- How cover works (20261114090025_merchant_billing.sql): cover lasts until the later of
-- trial_ends_at and paid_until, and paid cover always starts where the trial ends. A
-- payment confirmed at time t starts at the later of t and the cover end at that moment.
--
-- Rule, with P = the pause start and the snapshot values T (trial end) and U (paid until):
--   eligible:   merchants whose status at P was approved (later changes don't matter);
--   payments:   status success and paid_at in [P, R), whenever checkout began;
--   trial:      if T > P, the new trial end is R + (T - P); otherwise unchanged;
--   paid cover: remaining = max(U - max(P, T), 0); months = the months of those payments;
--               if either is above zero, the new paid_until is
--               max(R, new trial end) + remaining, then + months (calendar months);
--               otherwise unchanged.
-- So at R every eligible merchant has exactly the unused cover they had at P, plus every
-- month paid during the pause, starting no earlier than R. Nothing is lost or counted twice.
create function private.compute_cover_extension(p_pause_id uuid, p_as_of timestamptz)
returns table (
  merchant_id uuid,
  paused_at timestamptz,
  snapshot_trial_ends_at timestamptz,
  snapshot_paid_until timestamptz,
  months_paid_during_pause int,
  remaining_paid_cover interval,
  new_trial_ends_at timestamptz,
  new_paid_until timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with pause as (
    select p.id, p.started_at as p_at from private.billing_pauses p where p.id = p_pause_id
  ),
  base as (
    select s.merchant_id, pause.p_at, s.trial_ends_at as t, s.paid_until as u,
           coalesce((select sum(mp.months)::int from public.merchant_payments mp
                     where mp.merchant_id = s.merchant_id and mp.status = 'success'
                       and mp.paid_at >= pause.p_at and mp.paid_at < p_as_of), 0) as months
    from private.billing_pause_snapshots s
    join pause on pause.id = s.pause_id
    where s.status_at_pause = 'approved'
  ),
  calc as (
    select b.*,
           case when b.t > b.p_at then p_as_of + (b.t - b.p_at) else b.t end as new_t,
           greatest(coalesce(b.u - greatest(b.p_at, coalesce(b.t, b.p_at)), interval '0'), interval '0') as remaining
    from base b
  )
  select c.merchant_id, c.p_at, c.t, c.u, c.months, c.remaining, c.new_t,
         case when c.remaining > interval '0' or c.months > 0
              then (greatest(p_as_of, coalesce(c.new_t, p_as_of)) + c.remaining) + make_interval(months => c.months)
              else c.u end
  from calc c;
$$;

revoke execute on function private.compute_cover_extension(uuid, timestamptz) from public, anon, authenticated, service_role;

-- The only way to switch billing off.
create function public.admin_pause_billing()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_pause uuid;
  v_count int;
begin
  if not (select private.is_staff('super_admin')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  -- One pause at a time, even when two admins press the button together.
  perform pg_advisory_xact_lock(hashtextextended('billing.pause_lifecycle', 0));

  if exists (select 1 from private.billing_pauses where ended_at is null) then
    raise exception 'pause_open' using errcode = 'P0001';
  end if;
  if private.setting_int('billing.enabled', 0) <> 1 then
    raise exception 'billing_already_off' using errcode = 'P0001';
  end if;
  -- A payment still waiting for Paystack must be settled first (confirmed, failed or abandoned).
  if exists (select 1 from public.merchant_payments where status = 'pending') then
    raise exception 'payments_pending' using errcode = 'P0001';
  end if;

  update private.app_settings set value = '0'::jsonb, updated_by = v_uid where key = 'billing.enabled';
  -- As switching off always has: lift every hold and put paused deals back.
  update public.offers o set status = 'active', status_reason = null
   where o.status = 'paused' and o.status_reason = 'billing_overdue';
  update public.merchant_billing set on_hold = false, held_at = null where on_hold;

  insert into private.billing_pauses (started_by) values (v_uid) returning id into v_pause;
  insert into private.billing_pause_snapshots (pause_id, merchant_id, status_at_pause, trial_ends_at, paid_until, covered_until)
  select v_pause, m.id, m.status, b.trial_ends_at, b.paid_until, greatest(b.trial_ends_at, b.paid_until)
  from public.merchants m left join public.merchant_billing b on b.merchant_id = m.id;
  get diagnostics v_count = row_count;

  perform private.write_audit('billing.paused', 'platform:super_admin', 'billing_pause', v_pause, null,
    jsonb_build_object('enabled', false, 'merchants_snapshotted', v_count));
  return v_pause;
end;
$$;

-- At reactivation: give eligible merchants their cover back and close the pause.
-- One transaction: if anything fails, no merchant is changed and the pause stays open.
create function public.admin_extend_cover(p_pause_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_pause private.billing_pauses;
  v_now timestamptz := now();
  r record;
  v_count int := 0;
begin
  if not (select private.is_staff('super_admin')) then raise exception 'forbidden' using errcode = 'P0001'; end if;

  select * into v_pause from private.billing_pauses where id = p_pause_id for update;
  if v_pause.id is null then raise exception 'pause_not_found' using errcode = 'P0001'; end if;
  if v_pause.ended_at is not null then raise exception 'pause_closed' using errcode = 'P0001'; end if;

  for r in select * from private.compute_cover_extension(p_pause_id, v_now) loop
    insert into private.cover_extensions (pause_id, merchant_id, paused_at, resumed_at, snapshot_trial_ends_at,
      snapshot_paid_until, months_paid_during_pause, remaining_paid_cover, before_trial_ends_at, before_paid_until,
      after_trial_ends_at, after_paid_until)
    select p_pause_id, r.merchant_id, r.paused_at, v_now, r.snapshot_trial_ends_at, r.snapshot_paid_until,
           r.months_paid_during_pause, r.remaining_paid_cover, b.trial_ends_at, b.paid_until,
           r.new_trial_ends_at, r.new_paid_until
    from (select 1) x left join public.merchant_billing b on b.merchant_id = r.merchant_id;

    update public.merchant_billing
       set trial_ends_at = r.new_trial_ends_at, paid_until = r.new_paid_until
     where merchant_id = r.merchant_id;
    v_count := v_count + 1;
  end loop;

  update private.billing_pauses set extended_at = v_now, ended_at = v_now, ended_by = v_uid where id = p_pause_id;
  perform private.write_audit('billing.cover_extended', 'platform:super_admin', 'billing_pause', p_pause_id, null,
    jsonb_build_object('merchants_extended', v_count, 'paused_at', v_pause.started_at, 'resumed_at', v_now));
  return v_count;
end;
$$;

-- The only way to switch billing on, including the first time.
create function public.admin_resume_billing()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_trial int := private.setting_int('billing.trial_days', 30);
  v_last_pause uuid;
begin
  if not (select private.is_staff('super_admin')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('billing.pause_lifecycle', 0));

  -- A pause closes only through a successful extension, so no open pause means it finished.
  if exists (select 1 from private.billing_pauses where ended_at is null) then
    raise exception 'pause_open' using errcode = 'P0001';
  end if;
  if private.setting_int('billing.enabled', 0) = 1 then raise exception 'billing_already_on' using errcode = 'P0001'; end if;
  if private.setting_int('billing.monthly_fee_pesewas', 0) <= 0 then raise exception 'billing_fee_required' using errcode = 'P0001'; end if;

  update private.app_settings set value = '1'::jsonb, updated_by = v_uid where key = 'billing.enabled';
  -- As switching on always has: every approved business without a free month gets one from today.
  insert into public.merchant_billing (merchant_id) select id from public.merchants where status = 'approved'
  on conflict (merchant_id) do nothing;
  update public.merchant_billing b set trial_ends_at = now() + make_interval(days => v_trial)
   where b.trial_ends_at is null and b.paid_until is null
     and exists (select 1 from public.merchants m where m.id = b.merchant_id and m.status = 'approved');

  select id into v_last_pause from private.billing_pauses where ended_at is not null order by ended_at desc limit 1;
  insert into private.billing_resumptions (pause_id, resumed_by) values (v_last_pause, v_uid);
  perform private.write_audit('billing.resumed', 'platform:super_admin', 'app_setting', null, null,
    jsonb_build_object('enabled', true, 'pause_id', v_last_pause));
end;
$$;

revoke execute on function public.admin_pause_billing(), public.admin_extend_cover(uuid), public.admin_resume_billing()
  from public, anon, service_role;
grant execute on function public.admin_pause_billing(), public.admin_extend_cover(uuid), public.admin_resume_billing()
  to authenticated;

-- Fee, free month and grace days only. Switching billing on or off is refused for every
-- caller (use_pause_or_resume); p_enabled must match the current state.
create or replace function public.admin_set_billing(p_enabled boolean, p_fee_ghs numeric, p_trial_days integer, p_grace_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_on boolean := private.setting_int('billing.enabled', 0) = 1;
begin
  if not (select private.is_staff('super_admin')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_enabled is null or p_fee_ghs is null or p_fee_ghs < 0 or p_fee_ghs > 100000
     or p_trial_days is null or p_trial_days not between 0 and 365 or p_grace_days is null or p_grace_days not between 0 and 60 then
    raise exception 'billing_settings_invalid' using errcode = 'P0001';
  end if;
  if p_enabled is distinct from v_on then raise exception 'use_pause_or_resume' using errcode = 'P0001'; end if;
  if v_on and p_fee_ghs = 0 then raise exception 'billing_fee_required' using errcode = 'P0001'; end if;

  select jsonb_object_agg(key, value) into v_before from private.app_settings where key like 'billing.%';
  update private.app_settings set value = to_jsonb(round(p_fee_ghs * 100)::int), updated_by = (select auth.uid()) where key = 'billing.monthly_fee_pesewas';
  update private.app_settings set value = to_jsonb(p_trial_days), updated_by = (select auth.uid()) where key = 'billing.trial_days';
  update private.app_settings set value = to_jsonb(p_grace_days), updated_by = (select auth.uid()) where key = 'billing.grace_days';

  perform private.write_audit('platform.billing_changed', 'platform:super_admin', 'app_setting', null, v_before,
    jsonb_build_object('enabled', v_on, 'fee_ghs', p_fee_ghs, 'trial_days', p_trial_days, 'grace_days', p_grace_days));
end;
$$;

-- The billing settings screen also needs to know whether a pause is open (to offer Extend
-- instead of Pause). Same permission as before (Perqly admins); read-only.
create or replace function public.admin_get_billing_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pause private.billing_pauses;
begin
  if not (select private.is_staff('admin')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  select * into v_pause from private.billing_pauses where ended_at is null;
  return jsonb_build_object(
    'enabled', private.setting_int('billing.enabled', 0) = 1,
    'monthly_fee_pesewas', private.setting_int('billing.monthly_fee_pesewas', 0),
    'trial_days', private.setting_int('billing.trial_days', 30),
    'grace_days', private.setting_int('billing.grace_days', 7),
    'open_pause_id', v_pause.id,
    'open_pause_started_at', v_pause.started_at);
end;
$$;
