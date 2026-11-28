-- Events fix: online-only events couldn't be created.
--
-- save_event inserted the event row without its format, so it started as "physical" with no
-- venue and failed the campus_events_venue_needed check ("event_invalid") before the format was
-- set. Editing an in-person event to online failed the same way, because the venue was cleared
-- before the format changed. The format now goes in the same statement as the venue, in both
-- paths. Nothing else in the function changes; grants stay as they were.

create or replace function public.save_event(p_post_id uuid, p_organisation_id uuid, p_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org public.campus_organisations;
  v_post public.campus_posts;
  v_event public.campus_events;
  v_type text := coalesce(private.payload_text(p_data, 'event_type'), 'event');
  v_starts timestamptz := private.payload_time(p_data, 'starts_at');
  v_ends timestamptz := private.payload_time(p_data, 'ends_at');
  v_category uuid;
  v_before jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = 'P0001'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'event_invalid' using errcode = 'P0001'; end if;
  if private.payload_text(p_data, 'category') is not null then
    select id into v_category from public.event_categories where slug = p_data ->> 'category' and active;
    if v_category is null then raise exception 'category_invalid' using errcode = 'P0001'; end if;
  end if;

  if p_post_id is null then
    select * into v_org from public.campus_organisations where id = p_organisation_id;
    if v_org.id is null or not (private.can_publish(v_org.id) or private.is_staff('admin')) or v_org.status <> 'verified' then
      raise exception 'organisation_not_found' using errcode = 'P0001';
    end if;
    if v_starts is null then raise exception 'event_invalid' using errcode = 'P0001'; end if;
    perform private.check_rate_limit('events.create', 30, interval '1 day');
    begin
      insert into public.campus_posts (institution_id, organisation_id, author_id, kind, title, body, link_url, visibility, status)
      values (v_org.institution_id, v_org.id, v_uid, private.event_post_kind(v_type),
              btrim(coalesce(p_data ->> 'title', '')), btrim(coalesce(p_data ->> 'description', '')),
              private.payload_text(p_data, 'link_url'), 'school', 'draft')
      returning * into v_post;
      -- The format goes in with the venue: "online" has no venue, and the row must pass the
      -- "in person needs a venue" check on insert.
      insert into public.campus_events (post_id, institution_id, starts_at, ends_at, format, venue, lifecycle, created_by)
      values (v_post.id, v_post.institution_id, v_starts, v_ends, coalesce(p_data ->> 'format', 'physical'),
              private.payload_text(p_data, 'venue'), 'draft', v_uid);
    exception when check_violation or not_null_violation then
      raise exception 'event_invalid' using errcode = 'P0001';
    end;
  else
    if not private.event_can_manage(p_post_id) then raise exception 'not_found' using errcode = 'P0001'; end if;
    select * into v_post from public.campus_posts where id = p_post_id for update;
    select * into v_event from public.campus_events where post_id = p_post_id for update;
    if v_event.post_id is null then raise exception 'event_not_found' using errcode = 'P0001'; end if;
    if v_event.lifecycle in ('cancelled', 'completed', 'archived') then raise exception 'event_closed' using errcode = 'P0001'; end if;
    if v_event.lifecycle = 'published'
       and ((p_data ? 'starts_at' and v_starts is distinct from v_event.starts_at)
            or (p_data ? 'ends_at' and v_ends is distinct from v_event.ends_at)) then
      raise exception 'use_reschedule' using errcode = 'P0001';
    end if;
    v_before := to_jsonb(v_event);
    begin
      update public.campus_posts
         set title = coalesce(nullif(btrim(p_data ->> 'title'), ''), title),
             body = coalesce(nullif(btrim(p_data ->> 'description'), ''), body),
             link_url = case when p_data ? 'link_url' then private.payload_text(p_data, 'link_url') else link_url end,
             kind = case when p_data ? 'event_type' then private.event_post_kind(v_type) else kind end
       where id = p_post_id;
      update public.campus_events
         set starts_at = case when p_data ? 'starts_at' then v_starts else starts_at end,
             ends_at = case when p_data ? 'ends_at' then v_ends else ends_at end,
             -- Format and venue change together, so switching to online can clear the venue.
             format = case when p_data ? 'format' then p_data ->> 'format' else format end,
             venue = case when p_data ? 'venue' then private.payload_text(p_data, 'venue') else venue end
       where post_id = p_post_id;
    exception when check_violation or not_null_violation then
      raise exception 'event_invalid' using errcode = 'P0001';
    end;
  end if;

  -- Everything else, for both create and edit: only the keys given change.
  begin
    update public.campus_events e set
      category_id = case when p_data ? 'category' then v_category else e.category_id end,
      event_type = case when p_data ? 'event_type' then v_type else e.event_type end,
      format = case when p_data ? 'format' then p_data ->> 'format' else e.format end,
      timezone = case when p_data ? 'timezone' then coalesce(private.payload_text(p_data, 'timezone'), 'Africa/Accra') else e.timezone end,
      registration_opens_at = case when p_data ? 'registration_opens_at' then private.payload_time(p_data, 'registration_opens_at') else e.registration_opens_at end,
      registration_closes_at = case when p_data ? 'registration_closes_at' then private.payload_time(p_data, 'registration_closes_at') else e.registration_closes_at end,
      venue_address = case when p_data ? 'venue_address' then private.payload_text(p_data, 'venue_address') else e.venue_address end,
      campus_id = case when p_data ? 'campus_id' then (p_data ->> 'campus_id')::uuid else e.campus_id end,
      city = case when p_data ? 'city' then private.payload_text(p_data, 'city') else e.city end,
      map_lat = case when p_data ? 'map_lat' then (p_data ->> 'map_lat')::numeric else e.map_lat end,
      map_lng = case when p_data ? 'map_lng' then (p_data ->> 'map_lng')::numeric else e.map_lng end,
      venue_instructions = case when p_data ? 'venue_instructions' then private.payload_text(p_data, 'venue_instructions') else e.venue_instructions end,
      online_platform = case when p_data ? 'online_platform' then private.payload_text(p_data, 'online_platform') else e.online_platform end,
      online_link = case when p_data ? 'online_link' then private.payload_text(p_data, 'online_link') else e.online_link end,
      online_instructions = case when p_data ? 'online_instructions' then private.payload_text(p_data, 'online_instructions') else e.online_instructions end,
      online_link_lead_minutes = case when p_data ? 'online_link_lead_minutes' then (p_data ->> 'online_link_lead_minutes')::int else e.online_link_lead_minutes end,
      capacity = case when p_data ? 'capacity' then (p_data ->> 'capacity')::int else e.capacity end,
      approval_required = case when p_data ? 'approval_required' then (p_data ->> 'approval_required')::boolean else e.approval_required end,
      waitlist_enabled = case when p_data ? 'waitlist_enabled' then (p_data ->> 'waitlist_enabled')::boolean else e.waitlist_enabled end,
      cancellation_allowed = case when p_data ? 'cancellation_allowed' then (p_data ->> 'cancellation_allowed')::boolean else e.cancellation_allowed end,
      cancel_until_hours = case when p_data ? 'cancel_until_hours' then (p_data ->> 'cancel_until_hours')::int else e.cancel_until_hours end,
      session_registration = case when p_data ? 'session_registration' then (p_data ->> 'session_registration')::boolean else e.session_registration end,
      sessions_no_clash = case when p_data ? 'sessions_no_clash' then (p_data ->> 'sessions_no_clash')::boolean else e.sessions_no_clash end,
      theme = case when p_data ? 'theme' then private.payload_text(p_data, 'theme') else e.theme end,
      summary = case when p_data ? 'summary' then private.payload_text(p_data, 'summary') else e.summary end,
      poster_path = case when p_data ? 'poster_path' then private.payload_text(p_data, 'poster_path') else e.poster_path end,
      featured = case when p_data ? 'featured' and private.is_staff('admin') then (p_data ->> 'featured')::boolean else e.featured end,
      contact_name = case when p_data ? 'contact_name' then private.payload_text(p_data, 'contact_name') else e.contact_name end,
      contact_email = case when p_data ? 'contact_email' then private.payload_text(p_data, 'contact_email') else e.contact_email end,
      contact_phone = case when p_data ? 'contact_phone' then private.payload_text(p_data, 'contact_phone') else e.contact_phone end,
      remind_7d = case when p_data ? 'remind_7d' then (p_data ->> 'remind_7d')::boolean else e.remind_7d end,
      remind_24h = case when p_data ? 'remind_24h' then (p_data ->> 'remind_24h')::boolean else e.remind_24h end,
      remind_1h = case when p_data ? 'remind_1h' then (p_data ->> 'remind_1h')::boolean else e.remind_1h end,
      rsvp_open = case when p_data ? 'rsvp_open' then (p_data ->> 'rsvp_open')::boolean else e.rsvp_open end
    where e.post_id = coalesce(p_post_id, v_post.id)
    returning * into v_event;
  exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range
                 or foreign_key_violation or datetime_field_overflow then
    raise exception 'event_invalid' using errcode = 'P0001';
  end;

  -- The timezone must be one Postgres knows.
  perform now() at time zone v_event.timezone;
  -- Poster images must belong to this school and organisation.
  if v_event.poster_path is not null and split_part(v_event.poster_path, '/', 1) <> v_event.institution_id::text then
    raise exception 'event_invalid' using errcode = 'P0001';
  end if;
  if v_event.capacity is not null and v_event.capacity < private.event_taken(v_event.post_id) then
    raise exception 'capacity_below_going' using errcode = 'P0001';
  end if;
  if v_event.campus_id is not null and not exists (select 1 from public.campuses where id = v_event.campus_id and institution_id = v_event.institution_id) then
    raise exception 'event_invalid' using errcode = 'P0001';
  end if;
  -- More places may free the waitlist.
  perform private.promote_waitlist(v_event.post_id);

  perform private.event_audit(v_event.post_id, case when p_post_id is null then 'event.created' else 'event.updated' end,
    v_before, to_jsonb(v_event) - 'online_link');
  return v_event.post_id;
exception when invalid_parameter_value then
  raise exception 'timezone_invalid' using errcode = 'P0001';
end;
$$;
