-- Events & Conferences PR B: what the event editor needs that event_json keeps private (the
-- online link and settings), and the door helpers. Managers of the event only.

create function public.event_for_editor(p_post_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'online_link', e.online_link,
    'online_instructions', e.online_instructions,
    'online_link_lead_minutes', e.online_link_lead_minutes,
    'cancel_until_hours', e.cancel_until_hours,
    'campus_id', e.campus_id,
    'remind_7d', e.remind_7d,
    'remind_24h', e.remind_24h,
    'remind_1h', e.remind_1h,
    'sessions_no_clash', e.sessions_no_clash,
    'helpers', case when private.event_can_see_people(e.post_id) then coalesce((
      select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', coalesce(p.full_name, p.first_name, 'Student')) order by s.created_at)
      from public.event_staff s join public.profiles p on p.id = s.user_id where s.post_id = e.post_id), '[]'::jsonb) end)
  from public.campus_events e
  where e.post_id = p_post_id and private.event_can_manage(e.post_id);
$$;

revoke execute on function public.event_for_editor(uuid) from public, anon, service_role;
grant execute on function public.event_for_editor(uuid) to authenticated;
