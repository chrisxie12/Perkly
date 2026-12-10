-- Deactivation PR, M2: Deals and bookings are enforced in the database.
--
-- Until now the pilot switches only hid screens; a signed-in user could still call the
-- functions directly. Here every function that acts on Deals or bookings first checks
-- its switch and raises feature_paused while it is off. Reads stay available, staff-only
-- actions stay available, and nothing is deleted or changed in existing rows.
--
-- Each function below is copied from its latest definition (as of 013d5bd) and changed
-- only by the one feature_on line after "begin". create or replace keeps every grant.
--
-- Not guarded, on purpose: cancel_booking, mark_booking, delete_availability_rule,
-- delete_availability_exception, set_conversation_blocked, mark_conversation_read,
-- student_set_business_blocked (a student can always block a business), all friend-chat
-- functions, delete_my_review, report_review, staff-only actions and every read.

-- Every offer reads as not live while Deals are off. This covers all 12 callers:
-- catalogue and offer lists, redemption, run times, friends sharing and the public
-- deal_preview that anonymous visitors use.
create or replace function private.offer_is_live(p_offer_id uuid, p_institution_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (select private.feature_on('pilot.deals_enabled')) and exists (
    select 1
    from public.offers o
    join public.merchants m on m.id = o.merchant_id and m.status = 'approved'
    left join public.services s on s.id = o.service_id
    left join public.products p on p.id = o.product_id
    where o.id = p_offer_id
      and o.status = 'active' and o.starts_at <= now() and (o.ends_at is null or o.ends_at > now())
      and (o.total_cap is null or o.redemption_count < o.total_cap)
      and coalesce(s.is_active, p.is_active)
      and (o.institution_scope = 'all'
           or (p_institution_id is not null
               and exists (select 1 from public.offer_institutions oi where oi.offer_id = o.id and oi.institution_id = p_institution_id)))
      and exists (
        select 1 from public.merchant_branches b
        where b.merchant_id = o.merchant_id and b.is_active
          and (not exists (select 1 from public.offer_branches ob where ob.offer_id = o.id)
               or exists (select 1 from public.offer_branches ob where ob.offer_id = o.id and ob.branch_id = b.id)))
      and exists (select 1 from private.price_offer(o.id))
  );
$function$

;

-- ===== Deals: refused with feature_paused while pilot.deals_enabled is off =====
create or replace function public.register_merchant(p_display_name text, p_category_id uuid, p_phone text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_description text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_slug text;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if v_uid is null then raise exception 'not_authenticated' using errcode = 'P0001'; end if;
  if (select private.is_suspended()) then raise exception 'account_suspended' using errcode = 'P0001'; end if;
  if (select count(*) from public.merchant_users where user_id = v_uid and role = 'owner' and status = 'active') >= 3 then
    raise exception 'too_many_merchants' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.merchant_categories where id = p_category_id and is_active) then
    raise exception 'category_invalid' using errcode = 'P0001';
  end if;
  perform private.check_rate_limit('merchant.register', 5, interval '1 day');

  v_slug := private.make_merchant_slug(coalesce(p_display_name, ''));
  if v_slug !~ '^[a-z0-9-]{3,80}$' or v_slug like '-%' then v_slug := 'business' || v_slug; end if;

  insert into public.merchants (slug, display_name, category_id, phone, email, description, created_by)
  values (v_slug, btrim(p_display_name), p_category_id, nullif(btrim(coalesce(p_phone, '')), ''),
          nullif(btrim(coalesce(p_email, '')), ''), nullif(btrim(coalesce(p_description, '')), ''), v_uid)
  returning id into v_id;
  insert into public.merchant_users (merchant_id, user_id, role, invited_by) values (v_id, v_uid, 'owner', v_uid);

  perform private.write_audit('merchant.registered', 'merchant:owner', 'merchant', v_id, null,
    jsonb_build_object('display_name', btrim(p_display_name)), '{}'::jsonb, null, v_id);
  return v_id;
end;
$function$;
create or replace function public.submit_merchant_for_review(p_merchant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_status public.merchant_status;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if not (coalesce((select private.merchant_role(p_merchant_id)) = 'owner', false) and (select private.has_mfa())) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  select status into v_status from public.merchants where id = p_merchant_id for update;
  if v_status not in ('draft', 'rejected') then raise exception 'merchant_not_editable' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.merchant_branches where merchant_id = p_merchant_id and is_active) then
    raise exception 'branch_required' using errcode = 'P0001';
  end if;
  update public.merchants set status = 'pending_review', status_reason = null, submitted_at = now() where id = p_merchant_id;
  perform private.write_audit('merchant.submitted', 'merchant:owner', 'merchant', p_merchant_id,
    jsonb_build_object('status', v_status), jsonb_build_object('status', 'pending_review'), '{}'::jsonb, null, p_merchant_id);
end;
$function$;
create or replace function public.update_merchant_profile(p_merchant_id uuid, p_display_name text, p_category_id uuid, p_legal_name text DEFAULT NULL::text, p_description text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_website text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_before public.merchants;
  v_after public.merchants;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if not (select private.can_manage_merchant(p_merchant_id)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  select * into v_before from public.merchants where id = p_merchant_id for update;
  if v_before.status = 'suspended' then raise exception 'merchant_suspended' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.merchant_categories where id = p_category_id and is_active) then
    raise exception 'category_invalid' using errcode = 'P0001';
  end if;

  update public.merchants
  set display_name = btrim(p_display_name), category_id = p_category_id,
      legal_name = nullif(btrim(coalesce(p_legal_name, '')), ''), description = nullif(btrim(coalesce(p_description, '')), ''),
      phone = nullif(btrim(coalesce(p_phone, '')), ''), email = nullif(btrim(coalesce(p_email, '')), ''),
      website = nullif(btrim(coalesce(p_website, '')), '')
  where id = p_merchant_id
  returning * into v_after;

  perform private.write_audit('merchant.profile_updated',
    case (select private.merchant_role(p_merchant_id)) when 'owner' then 'merchant:owner' else 'merchant:manager' end,
    'merchant', p_merchant_id,
    jsonb_build_object('display_name', v_before.display_name, 'description', v_before.description, 'phone', v_before.phone),
    jsonb_build_object('display_name', v_after.display_name, 'description', v_after.description, 'phone', v_after.phone),
    jsonb_build_object('status', v_after.status), null, p_merchant_id);
end;
$function$;
create or replace function public.update_shop_details(p_merchant_id uuid, p_price_range text, p_whatsapp text, p_socials jsonb, p_payment_methods text[], p_amenities text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_key text;
  v_val text;
  v_clean jsonb := '{}'::jsonb;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if not (select private.can_manage_merchant(p_merchant_id)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if exists (select 1 from public.merchants where id = p_merchant_id and status = 'suspended') then
    raise exception 'merchant_suspended' using errcode = 'P0001';
  end if;
  for v_key, v_val in select key, value #>> '{}' from jsonb_each(coalesce(p_socials, '{}'::jsonb)) loop
    if v_key not in ('instagram', 'tiktok', 'facebook', 'x', 'snapchat', 'website') then raise exception 'socials_invalid' using errcode = 'P0001'; end if;
    v_val := btrim(coalesce(v_val, ''));
    if v_val = '' then continue; end if;
    if v_key = 'website' then
      v_val := regexp_replace(v_val, '^https?://', '');
      if v_val !~ '^[a-z0-9.-]+\.[a-z]{2,}(/[^\s]*)?$' or char_length(v_val) > 120 then raise exception 'socials_invalid' using errcode = 'P0001'; end if;
    else
      v_val := ltrim(v_val, '@');
      if v_val !~ '^[A-Za-z0-9._-]{1,40}$' then raise exception 'socials_invalid' using errcode = 'P0001'; end if;
    end if;
    v_clean := v_clean || jsonb_build_object(v_key, v_val);
  end loop;
  begin
    update public.merchants
       set price_range = nullif(btrim(coalesce(p_price_range, '')), ''),
           whatsapp = nullif(btrim(coalesce(p_whatsapp, '')), ''),
           socials = v_clean,
           payment_methods = coalesce(p_payment_methods, '{}'),
           amenities = coalesce(p_amenities, '{}')
     where id = p_merchant_id;
  exception when check_violation then
    raise exception 'details_invalid' using errcode = 'P0001';
  end;
  perform private.write_audit('merchant.shop_details_updated', 'merchant', 'merchant', p_merchant_id, null,
    jsonb_build_object('payments', p_payment_methods, 'amenities', p_amenities), '{}'::jsonb, null, p_merchant_id);
end;
$function$;
create or replace function public.upsert_merchant_branch(p_merchant_id uuid, p_branch_id uuid, p_name text, p_address_line text DEFAULT NULL::text, p_area text DEFAULT NULL::text, p_city text DEFAULT 'Accra'::text, p_digital_address text DEFAULT NULL::text, p_latitude double precision DEFAULT NULL::double precision, p_longitude double precision DEFAULT NULL::double precision, p_phone text DEFAULT NULL::text, p_opening_hours text DEFAULT NULL::text, p_is_active boolean DEFAULT true)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
  v_address text := nullif(upper(btrim(coalesce(p_digital_address, ''))), '');
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if not (select private.can_manage_merchant(p_merchant_id)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if exists (select 1 from public.merchants where id = p_merchant_id and status = 'suspended') then
    raise exception 'merchant_suspended' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 120 then raise exception 'branch_name_invalid' using errcode = 'P0001'; end if;
  if v_address is not null and v_address !~ '^[A-Z]{2}-?[0-9]{3,4}-?[0-9]{3,4}$' then
    raise exception 'digital_address_invalid' using errcode = 'P0001';
  end if;
  if (p_latitude is null) <> (p_longitude is null) or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'location_invalid' using errcode = 'P0001';
  end if;

  begin
    if p_branch_id is null then
      insert into public.merchant_branches (merchant_id, name, address_line, area, city, digital_address, latitude, longitude, phone,
                                            opening_hours, is_active)
      values (p_merchant_id, btrim(p_name), nullif(btrim(coalesce(p_address_line, '')), ''), nullif(btrim(coalesce(p_area, '')), ''),
              coalesce(nullif(btrim(coalesce(p_city, '')), ''), 'Accra'), v_address, p_latitude, p_longitude,
              nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_opening_hours, '')), ''), coalesce(p_is_active, true))
      returning id into v_id;
    else
      update public.merchant_branches
      set name = btrim(p_name), address_line = nullif(btrim(coalesce(p_address_line, '')), ''), area = nullif(btrim(coalesce(p_area, '')), ''),
          city = coalesce(nullif(btrim(coalesce(p_city, '')), ''), 'Accra'), digital_address = v_address, latitude = p_latitude,
          longitude = p_longitude, phone = nullif(btrim(coalesce(p_phone, '')), ''),
          opening_hours = nullif(btrim(coalesce(p_opening_hours, '')), ''), is_active = coalesce(p_is_active, true)
      where id = p_branch_id and merchant_id = p_merchant_id
      returning id into v_id;
      if v_id is null then raise exception 'branch_not_found' using errcode = 'P0001'; end if;
    end if;
  exception
    when unique_violation then raise exception 'branch_name_in_use' using errcode = 'P0001';
    when check_violation then raise exception 'branch_invalid' using errcode = 'P0001';
  end;

  perform private.write_audit(case when p_branch_id is null then 'merchant.branch_added' else 'merchant.branch_updated' end,
    'merchant:manager', 'merchant_branch', v_id, null, jsonb_build_object('name', btrim(p_name), 'is_active', coalesce(p_is_active, true)),
    '{}'::jsonb, null, p_merchant_id);
  return v_id;
end;
$function$;
create or replace function public.set_branch_hours(p_branch_id uuid, p_hours jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_merchant uuid;
  v_row jsonb;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select merchant_id into v_merchant from public.merchant_branches where id = p_branch_id;
  if v_merchant is null or not (select private.can_manage_merchant(v_merchant)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if jsonb_typeof(coalesce(p_hours, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_hours, '[]'::jsonb)) > 7 then
    raise exception 'hours_invalid' using errcode = 'P0001';
  end if;
  delete from public.merchant_branch_hours where branch_id = p_branch_id;
  for v_row in select * from jsonb_array_elements(coalesce(p_hours, '[]'::jsonb)) loop
    begin
      insert into public.merchant_branch_hours (branch_id, weekday, opens, closes)
      values (p_branch_id, (v_row ->> 'weekday')::smallint, (v_row ->> 'opens')::time, (v_row ->> 'closes')::time);
    exception when others then
      raise exception 'hours_invalid' using errcode = 'P0001';
    end;
  end loop;
  perform private.write_audit('merchant.branch_hours_set', 'merchant', 'merchant_branch', p_branch_id, null, p_hours, '{}'::jsonb, null, v_merchant);
end;
$function$;
create or replace function public.set_branch_location(p_branch_id uuid, p_landmark text, p_maps_url text, p_latitude double precision, p_longitude double precision)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_merchant uuid;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select merchant_id into v_merchant from public.merchant_branches where id = p_branch_id;
  if v_merchant is null or not (select private.can_manage_merchant(v_merchant)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  begin
    update public.merchant_branches
       set landmark = nullif(btrim(coalesce(p_landmark, '')), ''),
           maps_url = nullif(btrim(coalesce(p_maps_url, '')), ''),
           latitude = coalesce(p_latitude, latitude),
           longitude = coalesce(p_longitude, longitude)
     where id = p_branch_id;
  exception when check_violation then
    raise exception 'map_link_invalid' using errcode = 'P0001';
  end;
end;
$function$;
create or replace function public.add_merchant_photo(p_merchant_id uuid, p_path text, p_caption text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if not (select private.can_manage_merchant(p_merchant_id)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if private.merchant_photo_merchant(p_path) is distinct from p_merchant_id then raise exception 'path_invalid' using errcode = 'P0001'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'merchant-photos' and name = p_path) then
    raise exception 'photo_missing' using errcode = 'P0001';
  end if;
  if (select count(*) from public.merchant_photos where merchant_id = p_merchant_id) >= 10 then
    raise exception 'too_many_photos' using errcode = 'P0001';
  end if;
  insert into public.merchant_photos (merchant_id, path, caption, sort_order, created_by)
  values (p_merchant_id, p_path, nullif(left(btrim(coalesce(p_caption, '')), 140), ''),
          coalesce((select max(sort_order) + 1 from public.merchant_photos where merchant_id = p_merchant_id), 0), (select auth.uid()))
  returning id into v_id;
  perform private.write_audit('merchant.photo_added', 'merchant', 'merchant', p_merchant_id, null, null, jsonb_build_object('photo_id', v_id), null, p_merchant_id);
  return v_id;
end;
$function$;
create or replace function public.edit_merchant_photo(p_photo_id uuid, p_action text, p_caption text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.merchant_photos;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select * into v from public.merchant_photos where id = p_photo_id;
  if v.id is null or not (select private.can_manage_merchant(v.merchant_id)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_action = 'remove' then
    delete from public.merchant_photos where id = v.id;
    perform private.write_audit('merchant.photo_removed', 'merchant', 'merchant', v.merchant_id, null, null, jsonb_build_object('photo_id', v.id), null, v.merchant_id);
    return v.path;
  elsif p_action = 'cover' then
    update public.merchant_photos set sort_order = sort_order + 1 where merchant_id = v.merchant_id and id <> v.id;
    update public.merchant_photos set sort_order = 0 where id = v.id;
  elsif p_action = 'caption' then
    update public.merchant_photos set caption = nullif(left(btrim(coalesce(p_caption, '')), 140), '') where id = v.id;
  else
    raise exception 'action_invalid' using errcode = 'P0001';
  end if;
  return null;
end;
$function$;
create or replace function public.add_merchant_user(p_merchant_id uuid, p_email text, p_role merchant_user_role, p_branch_ids uuid[] DEFAULT '{}'::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_caller public.merchant_user_role := (select private.merchant_role(p_merchant_id));
  v_user uuid;
  v_id uuid;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if not (select private.can_manage_merchant(p_merchant_id))
     or p_role = 'owner'
     or (v_caller = 'manager' and p_role <> 'cashier') then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if p_role = 'cashier' and coalesce(cardinality(p_branch_ids), 0) = 0 then raise exception 'branch_required' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(coalesce(p_branch_ids, '{}')) b(id)
             where not exists (select 1 from public.merchant_branches where id = b.id and merchant_id = p_merchant_id)) then
    raise exception 'branch_not_found' using errcode = 'P0001';
  end if;
  perform private.check_rate_limit('merchant.add_user', 30, interval '1 hour');

  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if v_user is null or not exists (select 1 from public.profiles where id = v_user and not is_suspended) then
    raise exception 'user_not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.merchant_users where merchant_id = p_merchant_id and user_id = v_user and role = 'owner' and status = 'active') then
    raise exception 'already_owner' using errcode = 'P0001';
  end if;

  insert into public.merchant_users (merchant_id, user_id, role, status, invited_by)
  values (p_merchant_id, v_user, p_role, 'active', (select auth.uid()))
  on conflict (merchant_id, user_id) do update set role = excluded.role, status = 'active', invited_by = excluded.invited_by, removed_at = null
  returning id into v_id;

  delete from public.merchant_user_branches where merchant_user_id = v_id;
  if p_role = 'cashier' then
    insert into public.merchant_user_branches (merchant_user_id, branch_id) select v_id, b from unnest(p_branch_ids) b;
  end if;

  perform private.write_audit('merchant.user_added', 'merchant:' || v_caller::text, 'merchant_user', v_id, null,
    jsonb_build_object('user_id', v_user, 'role', p_role, 'branches', to_jsonb(coalesce(p_branch_ids, '{}'))), '{}'::jsonb, null, p_merchant_id);
  return v_id;
end;
$function$;
create or replace function public.remove_merchant_user(p_merchant_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row public.merchant_users;
  v_caller public.merchant_user_role;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select * into v_row from public.merchant_users where id = p_merchant_user_id for update;
  if v_row.id is null then raise exception 'member_not_found' using errcode = 'P0001'; end if;
  v_caller := (select private.merchant_role(v_row.merchant_id));
  if not (select private.can_manage_merchant(v_row.merchant_id)) or v_row.role = 'owner'
     or (v_caller = 'manager' and v_row.role <> 'cashier') then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  update public.merchant_users set status = 'removed', removed_at = now() where id = p_merchant_user_id;
  delete from public.merchant_user_branches where merchant_user_id = p_merchant_user_id;
  perform private.write_audit('merchant.user_removed', 'merchant:' || v_caller::text, 'merchant_user', p_merchant_user_id,
    jsonb_build_object('role', v_row.role), jsonb_build_object('status', 'removed'), '{}'::jsonb, null, v_row.merchant_id);
end;
$function$;
create or replace function public.upsert_offer(p_merchant_id uuid, p_offer_id uuid, p_item_kind text, p_item_id uuid, p_discount_type discount_type, p_discount_value numeric, p_conditions text, p_title text DEFAULT NULL::text, p_description text DEFAULT NULL::text, p_starts_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_ends_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_per_student_limit integer DEFAULT 1, p_per_student_period limit_period DEFAULT 'month'::limit_period, p_total_cap integer DEFAULT NULL::integer, p_institution_ids uuid[] DEFAULT '{}'::uuid[], p_branch_ids uuid[] DEFAULT '{}'::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.offers;
  v_price numeric;
  v_id uuid;
  v_scope public.institution_scope := case when coalesce(cardinality(p_institution_ids), 0) > 0 then 'selected' else 'all' end;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if not (select private.can_manage_merchant(p_merchant_id)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if exists (select 1 from public.merchants where id = p_merchant_id and status = 'suspended') then
    raise exception 'merchant_suspended' using errcode = 'P0001';
  end if;

  if p_item_kind = 'service' then
    select regular_price into v_price from public.services where id = p_item_id and merchant_id = p_merchant_id;
  elsif p_item_kind = 'product' then
    select regular_price into v_price from public.products where id = p_item_id and merchant_id = p_merchant_id;
  end if;
  if v_price is null then raise exception 'item_not_found' using errcode = 'P0001'; end if;

  if p_discount_type = 'percentage' and (p_discount_value is null or p_discount_value < 1 or p_discount_value > 90) then
    raise exception 'discount_invalid' using errcode = 'P0001';
  end if;
  if p_discount_type <> 'percentage' and (p_discount_value is null or p_discount_value <= 0 or p_discount_value >= v_price) then
    raise exception 'discount_not_below_price' using errcode = 'P0001';
  end if;
  if p_ends_at is not null and p_ends_at <= coalesce(p_starts_at, now()) then raise exception 'dates_invalid' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(coalesce(p_branch_ids, '{}')) b(id)
             where not exists (select 1 from public.merchant_branches where id = b.id and merchant_id = p_merchant_id)) then
    raise exception 'branch_not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(coalesce(p_institution_ids, '{}')) i(id)
             where not exists (select 1 from public.institutions where id = i.id)) then
    raise exception 'institution_not_found' using errcode = 'P0001';
  end if;

  begin
    if p_offer_id is null then
      insert into public.offers (merchant_id, service_id, product_id, title, description, conditions, discount_type, discount_value,
                                 starts_at, ends_at, per_student_limit, per_student_period, total_cap, institution_scope, created_by)
      values (p_merchant_id, case when p_item_kind = 'service' then p_item_id end, case when p_item_kind = 'product' then p_item_id end,
              nullif(btrim(coalesce(p_title, '')), ''), nullif(btrim(coalesce(p_description, '')), ''), btrim(p_conditions),
              p_discount_type, round(p_discount_value, 2), coalesce(p_starts_at, now()), p_ends_at, coalesce(p_per_student_limit, 1),
              coalesce(p_per_student_period, 'month'), p_total_cap, v_scope, (select auth.uid()))
      returning id into v_id;
    else
      select * into v_existing from public.offers where id = p_offer_id and merchant_id = p_merchant_id for update;
      if v_existing.id is null then raise exception 'offer_not_found' using errcode = 'P0001'; end if;
      if v_existing.status not in ('draft', 'rejected', 'paused') then raise exception 'offer_not_editable' using errcode = 'P0001'; end if;
      if p_total_cap is not null and p_total_cap < v_existing.redemption_count then raise exception 'cap_below_used' using errcode = 'P0001'; end if;
      update public.offers
      set service_id = case when p_item_kind = 'service' then p_item_id end, product_id = case when p_item_kind = 'product' then p_item_id end,
          title = nullif(btrim(coalesce(p_title, '')), ''), description = nullif(btrim(coalesce(p_description, '')), ''), conditions = btrim(p_conditions),
          discount_type = p_discount_type, discount_value = round(p_discount_value, 2), starts_at = coalesce(p_starts_at, v_existing.starts_at),
          ends_at = p_ends_at, per_student_limit = coalesce(p_per_student_limit, 1), per_student_period = coalesce(p_per_student_period, 'month'),
          total_cap = p_total_cap, institution_scope = v_scope, status = 'draft', status_reason = null
      where id = p_offer_id
      returning id into v_id;
    end if;
  exception when check_violation then raise exception 'offer_invalid' using errcode = 'P0001';
  end;

  delete from public.offer_branches where offer_id = v_id;
  insert into public.offer_branches (offer_id, branch_id) select v_id, b from unnest(coalesce(p_branch_ids, '{}')) b;
  delete from public.offer_institutions where offer_id = v_id;
  insert into public.offer_institutions (offer_id, institution_id) select v_id, i from unnest(coalesce(p_institution_ids, '{}')) i;

  perform private.write_audit(case when p_offer_id is null then 'offer.created' else 'offer.updated' end, 'merchant:manager', 'offer', v_id,
    case when v_existing.id is null then null else jsonb_build_object('status', v_existing.status, 'discount_type', v_existing.discount_type, 'discount_value', v_existing.discount_value) end,
    jsonb_build_object('status', 'draft', 'discount_type', p_discount_type, 'discount_value', round(p_discount_value, 2)), '{}'::jsonb, null, p_merchant_id);
  return v_id;
end;
$function$;
create or replace function public.submit_offer(p_offer_id uuid)
 RETURNS offer_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_offer public.offers;
  v_new public.offer_status;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select * into v_offer from public.offers where id = p_offer_id for update;
  if v_offer.id is null or not (select private.can_manage_merchant(v_offer.merchant_id)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if v_offer.status not in ('draft', 'rejected') then raise exception 'offer_not_editable' using errcode = 'P0001'; end if;
  if not (select private.merchant_is_listed(v_offer.merchant_id)) then raise exception 'merchant_not_approved' using errcode = 'P0001'; end if;
  if not exists (select 1 from private.price_offer(p_offer_id)) then raise exception 'discount_not_below_price' using errcode = 'P0001'; end if;

  v_new := case when (select count(*) from public.offers where merchant_id = v_offer.merchant_id and published_at is not null) >= 3
                then 'active' else 'pending_review' end;
  update public.offers
  set status = v_new, status_reason = null, published_at = case when v_new = 'active' then coalesce(published_at, now()) else published_at end
  where id = p_offer_id;
  perform private.write_audit('offer.submitted', 'merchant:manager', 'offer', p_offer_id, jsonb_build_object('status', v_offer.status),
    jsonb_build_object('status', v_new), '{}'::jsonb, null, v_offer.merchant_id);
  return v_new;
end;
$function$;
create or replace function public.set_offer_state(p_offer_id uuid, p_action text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_offer public.offers;
  v_new public.offer_status;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select * into v_offer from public.offers where id = p_offer_id for update;
  if v_offer.id is null or not (select private.can_manage_merchant(v_offer.merchant_id)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  v_new := case
    when p_action = 'pause' and v_offer.status = 'active' then 'paused'
    when p_action = 'resume' and v_offer.status = 'paused' then 'active'
    when p_action = 'archive' and v_offer.status <> 'archived' then 'archived'
  end::public.offer_status;
  if v_new is null then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  if v_new = 'active' and not (select private.merchant_is_listed(v_offer.merchant_id)) then raise exception 'merchant_not_approved' using errcode = 'P0001'; end if;
  update public.offers set status = v_new where id = p_offer_id;
  perform private.write_audit('offer.' || case p_action when 'pause' then 'paused' when 'resume' then 'resumed' else 'archived' end,
    'merchant:manager', 'offer', p_offer_id, jsonb_build_object('status', v_offer.status), jsonb_build_object('status', v_new), '{}'::jsonb, null, v_offer.merchant_id);
end;
$function$;
create or replace function public.set_offer_run_times(p_offer_id uuid, p_days smallint[], p_from time without time zone, p_until time without time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_offer public.offers;
  v_days smallint[];
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select * into v_offer from public.offers where id = p_offer_id for update;
  if v_offer.id is null or not (select private.can_manage_merchant(v_offer.merchant_id)) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if v_offer.status = 'archived' then raise exception 'offer_not_editable' using errcode = 'P0001'; end if;

  -- Sorted, without repeats; all seven days is the same as every day.
  select array_agg(distinct d order by d) into v_days from unnest(coalesce(p_days, '{}'::smallint[])) d;
  if p_days is not null and (v_days is null or not v_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]) then
    raise exception 'run_days_invalid' using errcode = 'P0001';
  end if;
  if cardinality(v_days) = 7 then v_days := null; end if;
  if (p_from is null) <> (p_until is null) or (p_from is not null and p_until <= p_from) then
    raise exception 'run_times_invalid' using errcode = 'P0001';
  end if;

  update public.offers set run_days = v_days, run_from = p_from, run_until = p_until where id = p_offer_id;
  perform private.write_audit('offer.run_times_set', 'merchant:manager', 'offer', p_offer_id,
    jsonb_build_object('days', v_offer.run_days, 'from', v_offer.run_from, 'until', v_offer.run_until),
    jsonb_build_object('days', v_days, 'from', p_from, 'until', p_until), '{}'::jsonb, null, v_offer.merchant_id);
end;
$function$;
create or replace function public.upsert_catalogue_item(p_merchant_id uuid, p_kind text, p_item_id uuid, p_name text, p_regular_price numeric, p_description text DEFAULT NULL::text, p_duration_minutes integer DEFAULT NULL::integer, p_sku text DEFAULT NULL::text, p_is_active boolean DEFAULT true)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if not (select private.can_manage_merchant(p_merchant_id)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if exists (select 1 from public.merchants where id = p_merchant_id and status = 'suspended') then
    raise exception 'merchant_suspended' using errcode = 'P0001';
  end if;
  if p_kind not in ('service', 'product') then raise exception 'item_kind_invalid' using errcode = 'P0001'; end if;
  if p_regular_price is null or p_regular_price <= 0 or p_regular_price >= 1000000 then raise exception 'price_invalid' using errcode = 'P0001'; end if;

  begin
    if p_kind = 'service' then
      if p_item_id is null then
        insert into public.services (merchant_id, name, description, duration_minutes, regular_price, is_active)
        values (p_merchant_id, btrim(p_name), nullif(btrim(coalesce(p_description, '')), ''), p_duration_minutes, round(p_regular_price, 2), coalesce(p_is_active, true))
        returning id into v_id;
      else
        update public.services set name = btrim(p_name), description = nullif(btrim(coalesce(p_description, '')), ''),
          duration_minutes = p_duration_minutes, regular_price = round(p_regular_price, 2), is_active = coalesce(p_is_active, true)
        where id = p_item_id and merchant_id = p_merchant_id returning id into v_id;
      end if;
    else
      if p_item_id is null then
        insert into public.products (merchant_id, name, description, sku, regular_price, is_active)
        values (p_merchant_id, btrim(p_name), nullif(btrim(coalesce(p_description, '')), ''), nullif(btrim(coalesce(p_sku, '')), ''), round(p_regular_price, 2), coalesce(p_is_active, true))
        returning id into v_id;
      else
        update public.products set name = btrim(p_name), description = nullif(btrim(coalesce(p_description, '')), ''),
          sku = nullif(btrim(coalesce(p_sku, '')), ''), regular_price = round(p_regular_price, 2), is_active = coalesce(p_is_active, true)
        where id = p_item_id and merchant_id = p_merchant_id returning id into v_id;
      end if;
    end if;
  exception
    when unique_violation then raise exception 'sku_in_use' using errcode = 'P0001';
    when check_violation then raise exception 'item_invalid' using errcode = 'P0001';
  end;
  if v_id is null then raise exception 'item_not_found' using errcode = 'P0001'; end if;

  perform private.write_audit(case when p_item_id is null then 'catalogue.item_added' else 'catalogue.item_updated' end,
    'merchant:manager', p_kind, v_id, null, jsonb_build_object('name', btrim(p_name), 'regular_price', round(p_regular_price, 2)),
    '{}'::jsonb, null, p_merchant_id);
  return v_id;
end;
$function$;
create or replace function public.open_redemption_session(p_token text, p_short_code text, p_client_request_id uuid, p_distance_hint jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_sp public.student_profiles;
  v_inst_status public.institution_status;
  v_qr public.merchant_qr_codes;
  v_branch public.merchant_branches;
  v_existing public.redemption_sessions;
  v_id uuid;
  v_ref text;
  v_distance int;
  v_signal text := 'unknown';
  v_lat double precision;
  v_lng double precision;
  v_acc double precision;
  v_code text := upper(btrim(coalesce(p_short_code, '')));
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if v_uid is null then return private.session_error('not_authenticated'); end if;
  if (select private.is_suspended()) then return private.session_error('account_suspended'); end if;
  if p_client_request_id is null then return private.session_error('request_invalid'); end if;

  -- Idempotency: the same request returns the same session.
  select * into v_existing from public.redemption_sessions where student_id = v_uid and client_request_id = p_client_request_id;
  if v_existing.id is not null then
    return jsonb_build_object('ok', true, 'session_id', v_existing.id, 'resumed', true);
  end if;

  begin
    perform private.check_rate_limit('qr.scan', private.setting_int('qr.max_scans_per_minute', 6), interval '1 minute');
    if v_code <> '' then
      perform private.check_rate_limit('qr.short_code', private.setting_int('qr.max_short_code_attempts_per_10_min', 5), interval '10 minutes');
    end if;
  exception when sqlstate 'P0001' then
    return private.session_error('rate_limited');
  end;

  select * into v_sp from public.student_profiles where user_id = v_uid;
  if v_sp.user_id is null or v_sp.verification_status <> 'verified' then
    return private.session_error(case when v_sp.verification_status = 'expired' then 'verification_expired' else 'not_verified' end);
  end if;
  if v_sp.verified_until <= now() then return private.session_error('verification_expired'); end if;
  select status into v_inst_status from public.institutions where id = v_sp.institution_id;
  if v_inst_status is null or v_inst_status not in ('pilot', 'active') then return private.session_error('institution_inactive'); end if;

  if coalesce(p_token, '') ~ '^[A-Za-z0-9_-]{22}$' then
    select * into v_qr from public.merchant_qr_codes where token = p_token and status = 'active';
  elsif v_code ~ '^[0-9A-HJKMNP-TV-Z]{8}$' then
    select * into v_qr from public.merchant_qr_codes where short_code = v_code and status = 'active';
  end if;
  if v_qr.id is null then
    -- Sampled: only codes that exist are logged by id; the token is never written.
    return private.session_error('qr_invalid');
  end if;
  update public.merchant_qr_codes set last_scanned_at = now() where id = v_qr.id;

  select * into v_branch from public.merchant_branches where id = v_qr.branch_id;
  if not v_branch.is_active or not exists (select 1 from public.merchants where id = v_branch.merchant_id and status = 'approved') then
    return private.session_error('merchant_unavailable');
  end if;

  -- One live session per student: expire stale ones, resume one at this branch.
  for v_existing in
    select * from public.redemption_sessions
    where student_id = v_uid and status in ('open', 'awaiting_merchant', 'awaiting_student') for update
  loop
    if v_existing.expires_at <= now() then
      perform private.expire_session(v_existing.id);
    elsif v_existing.branch_id = v_branch.id then
      return jsonb_build_object('ok', true, 'session_id', v_existing.id, 'resumed', true);
    else
      return private.session_error('session_in_progress', jsonb_build_object(
        'session_id', v_existing.id,
        'merchant_name', (select display_name from public.merchants where id = v_existing.merchant_id)));
    end if;
  end loop;

  if not exists (select 1 from jsonb_array_elements(private.branch_offers(v_branch.id, v_uid, v_sp.institution_id)) e
                 where (e ->> 'uses_left')::int > 0) then
    return private.session_error('no_eligible_offers');
  end if;

  begin
    perform private.check_rate_limit('redemption.session', private.setting_int('redemption.max_sessions_per_hour', 10), interval '1 hour');
  exception when sqlstate 'P0001' then
    return private.session_error('rate_limited');
  end;

  -- Distance, if the student shared location. Coordinates are not stored.
  if p_distance_hint is not null and v_branch.latitude is not null and v_branch.longitude is not null then
    begin
      v_lat := (p_distance_hint ->> 'lat')::double precision;
      v_lng := (p_distance_hint ->> 'lng')::double precision;
      v_acc := coalesce((p_distance_hint ->> 'accuracy_m')::double precision, 0);
      if v_lat between -90 and 90 and v_lng between -180 and 180 then
        v_distance := round(2 * 6371000 * asin(sqrt(
          power(sin(radians(v_lat - v_branch.latitude) / 2), 2)
          + cos(radians(v_branch.latitude)) * cos(radians(v_lat)) * power(sin(radians(v_lng - v_branch.longitude) / 2), 2))));
        v_signal := case when v_distance <= private.setting_int('redemption.near_metres', 300) + least(greatest(v_acc, 0), 500)
                         then 'near' else 'far' end;
      end if;
    exception when others then
      v_distance := null; v_signal := 'unknown';
    end;
  end if;

  loop
    v_ref := 'PQ-' || private.random_crockford(8);
    exit when not exists (select 1 from public.redemption_sessions where public_ref = v_ref);
  end loop;
  insert into public.redemption_sessions (public_ref, student_id, client_request_id, qr_code_id, branch_id, merchant_id, institution_id,
                                          expires_at, distance_m, location_signal)
  values (v_ref, v_uid, p_client_request_id, v_qr.id, v_branch.id, v_branch.merchant_id, v_sp.institution_id,
          now() + make_interval(secs => private.setting_int('redemption.select_window_seconds', 300)), v_distance, v_signal)
  returning id into v_id;
  perform private.write_audit('redemption.session_opened', 'student', 'redemption_session', v_id, null, null,
    jsonb_build_object('qr_code_id', v_qr.id, 'branch_id', v_branch.id, 'location_signal', v_signal, 'via', case when v_code <> '' then 'short_code' else 'qr' end),
    v_sp.institution_id, v_branch.merchant_id);
  return jsonb_build_object('ok', true, 'session_id', v_id, 'resumed', false);
end;
$function$;
create or replace function public.record_payment(p_redemption_id uuid, p_method payment_method, p_status payment_status)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.redemptions;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select * into r from public.redemptions where id = p_redemption_id for update;
  if r.id is null or not (select private.can_operate_branch(r.branch_id)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if r.voided_at is not null then raise exception 'redemption_voided' using errcode = 'P0001'; end if;
  if r.redeemed_at < now() - make_interval(days => private.setting_int('redemption.payment_record_days', 7)) then
    raise exception 'payment_window_closed' using errcode = 'P0001';
  end if;
  if p_method is null or p_status is null then raise exception 'payment_invalid' using errcode = 'P0001'; end if;
  perform private.check_rate_limit('redemption.payment', private.setting_int('redemption.payment_records_per_hour', 120), interval '1 hour');
  update public.redemptions
     set payment_method = p_method, payment_status = p_status, payment_recorded_at = now(), payment_recorded_by = (select auth.uid())
   where id = r.id;
  perform private.write_audit('redemption.payment_recorded', 'merchant', 'redemption', r.id,
    jsonb_build_object('method', r.payment_method, 'status', r.payment_status), jsonb_build_object('method', p_method, 'status', p_status),
    '{}'::jsonb, r.institution_id, r.merchant_id);
end;
$function$;
create or replace function public.void_redemption(p_redemption_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.redemptions;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if not (select private.is_staff('support')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  select * into r from public.redemptions where id = p_redemption_id for update;
  if r.id is null then raise exception 'redemption_not_found' using errcode = 'P0001'; end if;
  if r.voided_at is not null then raise exception 'redemption_voided' using errcode = 'P0001'; end if;
  update public.redemptions set voided_at = now(), voided_by = (select auth.uid()), void_reason = left(btrim(p_reason), 500) where id = r.id;
  update public.offers set redemption_count = greatest(redemption_count - 1, 0) where id = r.offer_id;
  update public.student_savings
     set total_saved = greatest(total_saved - r.discount_amount, 0),
         total_spent_at_student_price = greatest(total_spent_at_student_price - r.final_price, 0),
         redemption_count = greatest(redemption_count - 1, 0), updated_at = now()
   where student_id = r.student_id;
  perform private.write_audit('redemption.voided', 'staff', 'redemption', r.id, null, null,
    jsonb_build_object('reason', left(btrim(p_reason), 500), 'discount_amount', r.discount_amount), r.institution_id, r.merchant_id);
  insert into public.notifications (user_id, kind, title, body, link)
  values (r.student_id, 'redemption.voided', 'A redemption was cancelled by Perqly support', r.item_name || ' (' || r.transaction_ref || ').', '/student/history');
end;
$function$;
create or replace function public.record_qr_download(p_qr_code_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_merchant uuid;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select merchant_id into v_merchant from public.merchant_qr_codes where id = p_qr_code_id and status = 'active';
  if v_merchant is null or not (select private.can_manage_merchant(v_merchant)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  perform private.write_audit('qr.downloaded', 'merchant', 'merchant_qr_code', p_qr_code_id, null, null, '{}'::jsonb, null, v_merchant);
end;
$function$;
create or replace function public.reissue_branch_qr(p_branch_id uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_merchant uuid;
  v_old uuid;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select merchant_id into v_merchant from public.merchant_branches where id = p_branch_id;
  if v_merchant is null or not (select private.can_manage_merchant(v_merchant)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.merchants where id = v_merchant and status = 'approved') then
    raise exception 'merchant_not_approved' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  perform private.check_rate_limit('qr.reissue', private.setting_int('qr.max_reissues_per_day', 5), interval '1 day', 'branch:' || p_branch_id);
  update public.merchant_qr_codes
     set status = 'revoked', revoked_at = now(), revoked_by = (select auth.uid()), revoked_reason = left(btrim(p_reason), 300)
   where branch_id = p_branch_id and status = 'active'
   returning id into v_old;
  if v_old is not null then
    perform private.write_audit('qr.revoked', 'merchant', 'merchant_qr_code', v_old, null, null,
      jsonb_build_object('reason', left(btrim(p_reason), 300), 'reissued', true), null, v_merchant);
  end if;
  return private.ensure_branch_qr(p_branch_id, left(btrim(p_reason), 300));
end;
$function$;
create or replace function public.start_conversation(p_merchant_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if v_uid is null then raise exception 'not_authenticated' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.student_profiles where user_id = v_uid) then
    raise exception 'not_a_student' using errcode = 'P0001';
  end if;
  if not private.merchant_is_listed(p_merchant_id) then
    raise exception 'merchant_not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.merchant_users where merchant_id = p_merchant_id and user_id = v_uid and status = 'active') then
    raise exception 'own_business' using errcode = 'P0001';
  end if;
  insert into public.conversations (merchant_id, student_id)
  values (p_merchant_id, v_uid)
  on conflict (merchant_id, student_id) do nothing;
  select id into v_id from public.conversations where merchant_id = p_merchant_id and student_id = v_uid;
  return v_id;
end;
$function$;
create or replace function public.send_message(p_conversation_id uuid, p_body text, p_reply_to uuid DEFAULT NULL::uuid, p_photo_path text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_side text := private.chat_side(p_conversation_id);
  v_body text := btrim(coalesce(p_body, ''));
  v_preview text;
  v_conv public.conversations;
  v_shop text;
  v_name text;
  v_id uuid;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if v_uid is null then raise exception 'not_authenticated' using errcode = 'P0001'; end if;
  if v_side is null then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if char_length(v_body) > 1000 or (char_length(v_body) = 0 and p_photo_path is null) then
    raise exception 'message_invalid' using errcode = 'P0001';
  end if;
  select * into v_conv from public.conversations where id = p_conversation_id for update;
  if v_side = 'student' and v_conv.blocked_at is not null then raise exception 'chat_blocked' using errcode = 'P0001'; end if;
  if v_conv.student_blocked_at is not null then
    raise exception '%', case when v_side = 'student' then 'chat_blocked_by_you' else 'chat_blocked_by_student' end using errcode = 'P0001';
  end if;
  if v_side = 'student' and not private.merchant_is_listed(v_conv.merchant_id) then
    raise exception 'merchant_not_found' using errcode = 'P0001';
  end if;
  if p_reply_to is not null and not exists (select 1 from public.messages where id = p_reply_to and conversation_id = p_conversation_id) then
    raise exception 'reply_invalid' using errcode = 'P0001';
  end if;
  perform private.check_chat_photo('shop', p_conversation_id, p_photo_path);
  perform private.check_rate_limit('chat.send', 20, interval '1 minute', v_uid::text);

  insert into public.messages (conversation_id, sender_id, sender_side, body, reply_to, photo_path)
  values (p_conversation_id, v_uid, v_side, v_body, p_reply_to, p_photo_path)
  returning id into v_id;

  v_preview := case when v_body = '' then 'Photo' else left(v_body, 140) end;
  update public.conversations
     set last_message_at = clock_timestamp(),
         last_message_preview = v_preview,
         last_sender = v_side,
         student_read_at = case when v_side = 'student' then clock_timestamp() else student_read_at end,
         merchant_read_at = case when v_side = 'merchant' then clock_timestamp() else merchant_read_at end
   where id = p_conversation_id;

  select display_name into v_shop from public.merchants where id = v_conv.merchant_id;
  if v_side = 'student' then
    select coalesce(nullif(btrim(first_name), ''), 'A student') into v_name from public.profiles where id = v_uid;
    perform private.notify_chat(mu.user_id, 'Message from ' || coalesce(v_name, 'a student'),
      case when v_body = '' then 'Sent a photo' else left(v_body, 140) end, '/merchant/messages/' || p_conversation_id)
    from public.merchant_users mu
    where mu.merchant_id = v_conv.merchant_id and mu.status = 'active' and mu.role in ('owner', 'manager') and mu.user_id <> v_uid;
  else
    perform private.notify_chat(v_conv.student_id, coalesce(v_shop, 'A business') || ' replied',
      case when v_body = '' then 'Sent a photo' else left(v_body, 140) end, '/student/messages/' || p_conversation_id);
  end if;
  return v_id;
end;
$function$;
create or replace function public.react_to_message(p_message_id uuid, p_emoji text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_conv uuid;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select conversation_id into v_conv from public.messages where id = p_message_id;
  if v_conv is null or private.chat_side(v_conv) is null then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_emoji is not null and not private.is_emoji(p_emoji) then
    raise exception 'reaction_invalid' using errcode = 'P0001';
  end if;
  perform private.check_rate_limit('chat.react', 60, interval '1 minute', (select auth.uid())::text);
  insert into public.message_reactions (message_id, user_id, emoji) values (p_message_id, (select auth.uid()), p_emoji)
  on conflict (message_id, user_id) do update set emoji = excluded.emoji, updated_at = now();
end;
$function$;
create or replace function public.open_dispute(p_redemption_id uuid, p_booking_id uuid, p_reason text, p_details text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_party text;
  v_merchant uuid;
  v_branch uuid;
  v_student uuid;
  v_id uuid;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if v_uid is null then raise exception 'not_authenticated' using errcode = 'P0001'; end if;
  if num_nonnulls(p_redemption_id, p_booking_id) <> 1 then raise exception 'subject_required' using errcode = 'P0001'; end if;
  if p_redemption_id is not null then
    select merchant_id, branch_id, student_id into v_merchant, v_branch, v_student from public.redemptions where id = p_redemption_id;
  else
    select merchant_id, branch_id, student_id into v_merchant, v_branch, v_student from public.bookings where id = p_booking_id;
  end if;
  if v_merchant is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if v_student = v_uid then v_party := 'student';
  elsif (select private.can_operate_branch(v_branch)) then v_party := 'merchant';
  else raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not coalesce(p_reason = any (case v_party
       when 'student' then array['wrong_price', 'discount_refused', 'charged_twice', 'service_not_received', 'staff_behaviour', 'booking_problem', 'other']
       else array['not_a_student', 'wrong_item', 'left_without_paying', 'booking_problem', 'other'] end), false) then
    raise exception 'reason_invalid' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_details, ''))) not between 10 and 2000 then raise exception 'details_invalid' using errcode = 'P0001'; end if;
  perform private.check_rate_limit('dispute.open', 5, interval '1 day');
  begin
    insert into public.disputes (redemption_id, booking_id, merchant_id, opened_by, opened_by_party, reason, details)
    values (p_redemption_id, p_booking_id, v_merchant, v_uid, v_party, p_reason, btrim(p_details))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'dispute_already_open' using errcode = 'P0001';
  end;
  insert into public.dispute_events (dispute_id, actor_id, actor_party, kind, body, status)
  values (v_id, v_uid, v_party, 'opened', null, 'open');
  perform private.write_audit('dispute.opened', v_party, 'dispute', v_id,
    p_after => jsonb_build_object('reason', p_reason, 'redemption_id', p_redemption_id, 'booking_id', p_booking_id),
    p_merchant_id => v_merchant);
  perform private.notify_staff('support', 'review.dispute', 'New problem report',
    case v_party when 'student' then 'A student' else 'A business' end || ' reported a problem.', '/admin/disputes/' || v_id);
  return v_id;
end;
$function$;
create or replace function public.submit_merchant_review(p_merchant_id uuid, p_rating integer, p_comment text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_new boolean;
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if v_uid is null then raise exception 'not_authenticated' using errcode = 'P0001'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'rating_invalid' using errcode = 'P0001'; end if;
  if v_comment is not null and char_length(v_comment) > 500 then raise exception 'comment_too_long' using errcode = 'P0001'; end if;
  if not private.merchant_is_listed(p_merchant_id) then raise exception 'merchant_not_found' using errcode = 'P0001'; end if;
  if not private.has_visited(p_merchant_id) then raise exception 'visit_required' using errcode = 'P0001'; end if;
  perform private.check_rate_limit('review.submit', 10, interval '1 hour', v_uid::text);

  v_new := not exists (select 1 from public.merchant_reviews where merchant_id = p_merchant_id and student_id = v_uid);
  insert into public.merchant_reviews (merchant_id, student_id, rating, comment)
  values (p_merchant_id, v_uid, p_rating, v_comment)
  on conflict (merchant_id, student_id) do update
    set rating = excluded.rating, comment = excluded.comment, updated_at = now();

  if v_new then
    perform private.notify_business_team(p_merchant_id, 'merchant.review',
      'New rating: ' || p_rating || ' out of 5',
      coalesce(left(v_comment, 140), 'A student rated your business after a visit.'), '/merchant/reviews');
  end if;
end;
$function$;
create or replace function public.set_pass_photo(p_path text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.feature_on('pilot.deals_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if (select auth.uid()) is null or (select private.is_suspended()) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_path is not null then
    if private.pass_photo_owner(p_path) is distinct from (select auth.uid()) then raise exception 'path_invalid' using errcode = 'P0001'; end if;
    if not exists (select 1 from storage.objects where bucket_id = 'pass-photos' and name = p_path) then
      raise exception 'photo_missing' using errcode = 'P0001';
    end if;
  end if;
  update public.profiles set avatar_path = p_path where id = (select auth.uid());
  perform private.write_audit(case when p_path is null then 'account.pass_photo_removed' else 'account.pass_photo_set' end,
    'self', 'profile', (select auth.uid()));
end;
$function$;

-- ===== Bookings: refused with feature_paused while pilot.bookings_enabled is off =====
create or replace function public.request_booking(p_branch_id uuid, p_service_id uuid, p_starts_at timestamp with time zone, p_offer_id uuid, p_note text, p_client_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_merchant uuid;
  v_ends timestamptz;
  v_id uuid;
  v_service text;
begin
  if not (select private.feature_on('pilot.bookings_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  perform private.require_verified_student();
  if p_client_request_id is null then raise exception 'request_invalid' using errcode = 'P0001'; end if;
  select id into v_id from public.bookings where student_id = v_uid and client_request_id = p_client_request_id;
  if v_id is not null then return v_id; end if;
  if not private.booking_bookable(p_branch_id, p_service_id) then raise exception 'not_bookable' using errcode = 'P0001'; end if;
  select merchant_id, name into v_merchant, v_service from public.services where id = p_service_id;
  if p_offer_id is not null and not exists (
    select 1 from public.offers o where o.id = p_offer_id and o.service_id = p_service_id
      and private.offer_is_live(p_offer_id, private.my_institution())
      and private.offer_runs_at(p_offer_id, p_starts_at)
      and exists (select 1 from public.merchant_branches b where b.id = p_branch_id and b.merchant_id = o.merchant_id and b.is_active
                  and (not exists (select 1 from public.offer_branches ob where ob.offer_id = o.id)
                       or exists (select 1 from public.offer_branches ob where ob.offer_id = o.id and ob.branch_id = b.id)))) then
    raise exception 'offer_not_available' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception 'note_too_long' using errcode = 'P0001'; end if;
  if (select count(*) from public.bookings
      where student_id = v_uid and status in ('pending', 'confirmed', 'reschedule_requested') and starts_at > now())
     >= private.setting_int('booking.max_open_per_student', 5) then
    raise exception 'too_many_bookings' using errcode = 'P0001';
  end if;
  perform private.check_rate_limit('booking.request', 20, interval '1 day');
  perform private.lock_booking_slot(p_branch_id, p_service_id, p_starts_at);
  v_ends := private.booking_free_slot(p_branch_id, p_service_id, p_starts_at);
  if v_ends is null then raise exception 'slot_unavailable' using errcode = 'P0001'; end if;
  insert into public.bookings (student_id, merchant_id, branch_id, service_id, offer_id, starts_at, ends_at, student_note, client_request_id)
  values (v_uid, v_merchant, p_branch_id, p_service_id, p_offer_id, p_starts_at, v_ends, nullif(btrim(p_note), ''), p_client_request_id)
  returning id into v_id;
  perform private.write_audit('booking.requested', 'student', 'booking', v_id, p_merchant_id => v_merchant);
  perform private.notify_business_team(v_merchant, 'booking.requested', 'New booking request',
    v_service || ' on ' || to_char(p_starts_at at time zone 'UTC', 'Dy DD Mon, HH24:MI'), '/merchant/bookings');
  perform private.notify(mu.user_id, 'booking.requested', 'New booking request',
    v_service || ' on ' || to_char(p_starts_at at time zone 'UTC', 'Dy DD Mon, HH24:MI'), '/merchant/bookings')
  from public.merchant_users mu
  join public.merchant_user_branches mub on mub.merchant_user_id = mu.id
  where mu.merchant_id = v_merchant and mu.status = 'active' and mu.role = 'cashier' and mub.branch_id = p_branch_id;
  return v_id;
end;
$function$;
create or replace function public.respond_to_booking(p_booking_id uuid, p_action text, p_proposed_starts_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_b public.bookings;
  v_ends timestamptz;
  v_service text;
begin
  if not (select private.feature_on('pilot.bookings_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select * into v_b from public.bookings where id = p_booking_id for update;
  if v_b.id is null or not (select private.can_operate_branch(v_b.branch_id)) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if v_b.status <> 'pending' or v_b.starts_at <= now() then raise exception 'booking_not_open' using errcode = 'P0001'; end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception 'note_too_long' using errcode = 'P0001'; end if;
  select name into v_service from public.services where id = v_b.service_id;
  case p_action
    when 'confirm' then
      update public.bookings set status = 'confirmed', confirmed_at = now(), merchant_note = coalesce(nullif(btrim(p_note), ''), merchant_note)
      where id = v_b.id;
      perform private.notify(v_b.student_id, 'booking.confirmed', 'Booking confirmed',
        v_service || ' on ' || to_char(v_b.starts_at at time zone 'UTC', 'Dy DD Mon, HH24:MI'), '/student/bookings');
    when 'reject' then
      update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()),
        cancelled_by_party = 'merchant', cancel_reason = coalesce(nullif(btrim(p_note), ''), 'Not available'),
        merchant_note = nullif(btrim(p_note), '')
      where id = v_b.id;
      perform private.notify(v_b.student_id, 'booking.rejected', 'Booking not accepted',
        v_service || ': the shop couldn''t take this booking.', '/student/bookings');
    when 'propose' then
      if p_proposed_starts_at is null or p_proposed_starts_at = v_b.starts_at then raise exception 'slot_unavailable' using errcode = 'P0001'; end if;
      perform private.lock_booking_slot(v_b.branch_id, v_b.service_id, p_proposed_starts_at);
      v_ends := private.booking_free_slot(v_b.branch_id, v_b.service_id, p_proposed_starts_at);
      if v_ends is null then raise exception 'slot_unavailable' using errcode = 'P0001'; end if;
      update public.bookings set status = 'reschedule_requested', proposed_starts_at = p_proposed_starts_at,
        proposed_ends_at = v_ends, merchant_note = nullif(btrim(p_note), '')
      where id = v_b.id;
      perform private.notify(v_b.student_id, 'booking.proposed', 'The shop proposed another time',
        v_service || ': ' || to_char(p_proposed_starts_at at time zone 'UTC', 'Dy DD Mon, HH24:MI') || '. Accept or decline it.', '/student/bookings');
    else
      raise exception 'action_invalid' using errcode = 'P0001';
  end case;
  perform private.write_audit('booking.' || p_action, 'merchant', 'booking', v_b.id, p_merchant_id => v_b.merchant_id);
end;
$function$;
create or replace function public.respond_to_reschedule(p_booking_id uuid, p_accept boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_b public.bookings;
  v_ends timestamptz;
begin
  if not (select private.feature_on('pilot.bookings_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select * into v_b from public.bookings where id = p_booking_id and student_id = (select auth.uid()) for update;
  if v_b.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if v_b.status <> 'reschedule_requested' then raise exception 'booking_not_open' using errcode = 'P0001'; end if;
  if p_accept then
    if v_b.proposed_starts_at <= now() then raise exception 'slot_unavailable' using errcode = 'P0001'; end if;
    perform private.lock_booking_slot(v_b.branch_id, v_b.service_id, v_b.proposed_starts_at);
    update public.bookings set status = 'confirmed', starts_at = proposed_starts_at, ends_at = proposed_ends_at,
      proposed_starts_at = null, proposed_ends_at = null, confirmed_at = now()
    where id = v_b.id;
    perform private.write_audit('booking.reschedule_accepted', 'student', 'booking', v_b.id, p_merchant_id => v_b.merchant_id);
    perform private.notify_business_team(v_b.merchant_id, 'booking.rescheduled', 'New time accepted',
      'A student accepted the time you proposed.', '/merchant/bookings');
  else
    update public.bookings set status = 'cancelled', proposed_starts_at = null, proposed_ends_at = null,
      cancelled_at = now(), cancelled_by = (select auth.uid()), cancelled_by_party = 'student', cancel_reason = 'Declined the new time'
    where id = v_b.id;
    perform private.write_audit('booking.reschedule_declined', 'student', 'booking', v_b.id, p_merchant_id => v_b.merchant_id);
    perform private.notify_business_team(v_b.merchant_id, 'booking.cancelled', 'Booking cancelled',
      'A student declined the time you proposed.', '/merchant/bookings');
  end if;
end;
$function$;
create or replace function public.save_availability_rule(p_rule_id uuid, p_branch_id uuid, p_service_id uuid, p_weekday integer, p_start time without time zone, p_end time without time zone, p_slot_minutes integer, p_capacity integer DEFAULT 1, p_is_active boolean DEFAULT true)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_merchant uuid;
  v_id uuid;
begin
  if not (select private.feature_on('pilot.bookings_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select s.merchant_id into v_merchant from public.services s
  join public.merchant_branches b on b.merchant_id = s.merchant_id
  where s.id = p_service_id and b.id = p_branch_id;
  if v_merchant is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform private.require_booking_manager(v_merchant);
  begin
    if p_rule_id is null then
      insert into public.branch_availability_rules (merchant_id, branch_id, service_id, weekday, start_time, end_time, slot_minutes, capacity, is_active)
      values (v_merchant, p_branch_id, p_service_id, p_weekday, p_start, p_end, p_slot_minutes, coalesce(p_capacity, 1), coalesce(p_is_active, true))
      returning id into v_id;
    else
      update public.branch_availability_rules
      set branch_id = p_branch_id, service_id = p_service_id, weekday = p_weekday, start_time = p_start, end_time = p_end,
          slot_minutes = p_slot_minutes, capacity = coalesce(p_capacity, 1), is_active = coalesce(p_is_active, true)
      where id = p_rule_id and merchant_id = v_merchant
      returning id into v_id;
      if v_id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
    end if;
  exception when check_violation or not_null_violation then
    raise exception 'hours_invalid' using errcode = 'P0001';
  end;
  return v_id;
end;
$function$;
create or replace function public.add_availability_exception(p_branch_id uuid, p_service_id uuid, p_date date, p_is_closed boolean, p_start time without time zone DEFAULT NULL::time without time zone, p_end time without time zone DEFAULT NULL::time without time zone, p_reason text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_merchant uuid;
  v_id uuid;
begin
  if not (select private.feature_on('pilot.bookings_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select merchant_id into v_merchant from public.merchant_branches where id = p_branch_id;
  if v_merchant is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform private.require_booking_manager(v_merchant);
  if p_service_id is not null and not exists (select 1 from public.services where id = p_service_id and merchant_id = v_merchant) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_date is null or p_date < current_date or p_date > current_date + 365 then raise exception 'date_invalid' using errcode = 'P0001'; end if;
  begin
    insert into public.availability_exceptions (merchant_id, branch_id, service_id, date, is_closed, start_time, end_time, reason)
    values (v_merchant, p_branch_id, p_service_id, p_date, coalesce(p_is_closed, true),
            case when coalesce(p_is_closed, true) then null else p_start end,
            case when coalesce(p_is_closed, true) then null else p_end end, nullif(btrim(p_reason), ''))
    returning id into v_id;
  exception when check_violation then
    raise exception 'hours_invalid' using errcode = 'P0001';
  end;
  return v_id;
end;
$function$;
create or replace function public.set_service_bookable(p_service_id uuid, p_bookable boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_merchant uuid;
begin
  if not (select private.feature_on('pilot.bookings_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  select merchant_id into v_merchant from public.services where id = p_service_id;
  if v_merchant is null then raise exception 'service_not_found' using errcode = 'P0001'; end if;
  perform private.require_booking_manager(v_merchant);
  update public.services set is_bookable = coalesce(p_bookable, false) where id = p_service_id;
  perform private.write_audit('service.bookable', 'merchant', 'service', p_service_id,
    p_after => jsonb_build_object('bookable', coalesce(p_bookable, false)), p_merchant_id => v_merchant);
end;
$function$;
