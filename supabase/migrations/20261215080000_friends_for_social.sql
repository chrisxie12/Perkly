-- Friends for the social app.
--
-- Until now only students verified for Deals (ID review) could find classmates, add friends
-- and chat with them. Deals are paused and the social app has no ID review, so people who
-- finished the social setup (/setup) were locked out. This opens Friends to "members":
--
--   * a student verified for Deals, as before, or
--   * someone who finished the social setup (or reached its "Your people" step), while social
--     onboarding is switched on.
--
-- Suspended accounts are never members. Who can find whom follows each person's own choice:
--   * new members: "people can find me by name" (findable_by_name) lets anyone search for them
--     by name or @username; "suggest me to schoolmates" lets people send them a request from
--     the suggestions in setup;
--   * Deals-verified students: the old "findable" setting, by classmates at the same school.
-- Two Deals-only students still need to be at the same school, as before. Requests still need
-- the other person to accept, and blocks still win everywhere.

-- Helpers ------------------------------------------------------------------------------------
create function private.is_social_member(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.feature_on('social.onboarding_enabled')
     and exists (
       select 1 from public.social_profiles s
       join public.profiles p on p.id = s.user_id
       where s.user_id = p_user_id
         and not p.is_suspended
         -- Finished setup, or far enough to be on its "Your people" step (named, 18+, guidelines accepted).
         and (s.onboarding_completed_at is not null
              or (s.username is not null and s.path is not null and s.adult_confirmed_at is not null
                  and s.guidelines_accepted_at is not null)));
$$;

create function private.is_friend_member(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.student_state(p_user_id) = 'verified', false) or private.is_social_member(p_user_id);
$$;

-- Same errors as require_verified_student, so the app's messages keep working.
create function private.require_friend_member()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_state public.student_verification_state;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = 'P0001'; end if;
  v_state := private.student_state(v_uid);
  if v_state = 'suspended' then raise exception 'account_suspended' using errcode = 'P0001'; end if;
  if private.is_friend_member(v_uid) then return; end if;
  if v_state = 'expired' then raise exception 'verification_expired' using errcode = 'P0001'; end if;
  raise exception 'not_verified' using errcode = 'P0001';
end;
$$;

-- The line under a name in lists: their programme (Deals profile), else "GCTU" or "Fresher · PRESEC".
create function private.member_line(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select nullif(btrim(sp.programme), '') from public.student_profiles sp where sp.user_id = p_user_id),
    (select case so.path
              when 'university' then i.short_name
              when 'shs_graduate' then 'Fresher' || coalesce(' · ' || so.shs_name, '')
            end
       from public.social_profiles so
       left join public.institutions i on i.id = so.institution_id
      where so.user_id = p_user_id));
$$;

revoke execute on function private.is_social_member(uuid), private.is_friend_member(uuid), private.require_friend_member(),
  private.member_line(uuid) from public, anon, authenticated, service_role;
grant execute on function private.require_friend_member() to authenticated;

-- A Deals profile's school, else the school chosen in the social setup.
create or replace function private.student_institution(p_user_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select institution_id from public.student_profiles where user_id = p_user_id),
    (select institution_id from public.social_profiles where user_id = p_user_id));
$$;

-- Members who haven't blocked each other. Two Deals-only students still need the same school.
create or replace function private.can_connect(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_a <> p_b
     and private.is_friend_member(p_a)
     and private.is_friend_member(p_b)
     and not private.is_blocked_between(p_a, p_b)
     and (
       private.is_social_member(p_a)
       or private.is_social_member(p_b)
       or (private.student_institution(p_a) is not null
           and private.student_institution(p_a) is not distinct from private.student_institution(p_b)));
$$;

-- Can someone send this person a request? Their own choice decides.
create function private.accepts_requests(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select findable from public.student_social_settings where user_id = p_user_id), false)
      or (private.is_social_member(p_user_id)
          and exists (select 1 from public.social_profiles s
                      where s.user_id = p_user_id and (s.findable_by_name or s.suggest_to_schoolmates)));
$$;
revoke execute on function private.accepts_requests(uuid) from public, anon, authenticated, service_role;

-- Finding people --------------------------------------------------------------------------------
create or replace function public.search_classmates(p_query text)
returns table (user_id uuid, name text, programme text, level text, relation text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_q text := btrim(coalesce(p_query, ''));
  v_handle text;
  v_inst uuid;
begin
  perform private.require_friend_member();
  if char_length(v_q) < 2 or char_length(v_q) > 60 then raise exception 'query_invalid' using errcode = 'P0001'; end if;
  v_inst := private.student_institution(v_uid);
  v_q := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  v_handle := lower(ltrim(v_q, '@'));
  return query
  select p.id,
         private.student_name(p.id),
         private.member_line(p.id),
         coalesce(sp.level, so.level),
         case
           when f.status = 'accepted' then 'friends'
           when f.status = 'pending' and f.requested_by = v_uid then 'requested'
           when f.status = 'pending' then 'incoming'
           else 'none'
         end
  from public.profiles p
  left join public.student_profiles sp on sp.user_id = p.id
  left join public.student_social_settings s on s.user_id = p.id
  left join public.social_profiles so on so.user_id = p.id
  left join public.friendships f on f.user_a = least(v_uid, p.id) and f.user_b = greatest(v_uid, p.id)
  where p.id <> v_uid
    and not private.is_blocked_between(v_uid, p.id)
    and (
      -- New members who chose "people can find me by name": by name or @username.
      (coalesce(so.findable_by_name, false) and private.is_social_member(p.id)
        and (p.full_name ilike '%' || v_q || '%' or p.first_name ilike '%' || v_q || '%'
             or so.username::text like v_handle || '%'))
      -- Deals-verified students who chose "findable": by classmates at their school, by name.
      or (coalesce(s.findable, false) and private.student_state(p.id) = 'verified'
          and v_inst is not null and sp.institution_id = v_inst
          and (p.full_name ilike '%' || v_q || '%' or p.first_name ilike '%' || v_q || '%')))
  order by private.student_name(p.id)
  limit 20;
end;
$$;

-- Requests ---------------------------------------------------------------------------------------
create or replace function public.send_friend_request(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.friendships;
begin
  perform private.require_friend_member();
  if p_user_id is null or not private.can_connect(v_uid, p_user_id) then
    raise exception 'student_not_found' using errcode = 'P0001';
  end if;
  select * into v_row from public.friendships
   where user_a = least(v_uid, p_user_id) and user_b = greatest(v_uid, p_user_id) for update;
  if found then
    if v_row.status = 'accepted' then return 'friends'; end if;
    if v_row.requested_by = v_uid then return 'requested'; end if;
    -- They already asked you: sending back accepts.
    update public.friendships set status = 'accepted', responded_at = now()
     where user_a = v_row.user_a and user_b = v_row.user_b;
    perform private.notify(p_user_id, 'friend.accepted', private.student_name(v_uid) || ' accepted your friend request',
      null, '/student/friends');
    return 'friends';
  end if;
  if not private.accepts_requests(p_user_id) then
    raise exception 'student_not_found' using errcode = 'P0001';
  end if;
  perform private.check_rate_limit('friends.request', 30, interval '1 day', v_uid::text);
  insert into public.friendships (user_a, user_b, requested_by, status)
  values (least(v_uid, p_user_id), greatest(v_uid, p_user_id), v_uid, 'pending');
  perform private.notify(p_user_id, 'friend.request', private.student_name(v_uid) || ' sent you a friend request',
    null, '/student/friends');
  return 'requested';
end;
$$;

create or replace function public.list_friends()
returns table (user_id uuid, name text, programme text, level text, since timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, private.student_name(o.id), private.member_line(o.id),
         coalesce(sp.level, so.level), coalesce(f.responded_at, f.created_at)
  from public.friendships f
  cross join lateral (select case when f.user_a = (select auth.uid()) then f.user_b else f.user_a end as id) o
  left join public.student_profiles sp on sp.user_id = o.id
  left join public.social_profiles so on so.user_id = o.id
  where (select auth.uid()) in (f.user_a, f.user_b)
    and f.status = 'accepted'
    and not private.is_blocked_between(f.user_a, f.user_b)
  order by 2
  limit 500;
$$;

create or replace function public.list_friend_requests()
returns table (user_id uuid, name text, programme text, direction text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, private.student_name(o.id), private.member_line(o.id),
         case when f.requested_by = (select auth.uid()) then 'outgoing' else 'incoming' end,
         f.created_at
  from public.friendships f
  cross join lateral (select case when f.user_a = (select auth.uid()) then f.user_b else f.user_a end as id) o
  where (select auth.uid()) in (f.user_a, f.user_b)
    and f.status = 'pending'
    and not private.is_blocked_between(f.user_a, f.user_b)
  order by f.created_at desc
  limit 200;
$$;

-- The same functions as before, now open to members (was: verified Deals students only).
create or replace function public.respond_friend_request(p_user_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.friendships;
begin
  perform private.require_friend_member();
  select * into v_row from public.friendships
   where user_a = least(v_uid, p_user_id) and user_b = greatest(v_uid, p_user_id) for update;
  if not found or v_row.status <> 'pending' or v_row.requested_by = v_uid then
    raise exception 'request_not_found' using errcode = 'P0001';
  end if;
  if coalesce(p_accept, false) then
    if not private.can_connect(v_uid, p_user_id) then raise exception 'student_not_found' using errcode = 'P0001'; end if;
    update public.friendships set status = 'accepted', responded_at = now()
     where user_a = v_row.user_a and user_b = v_row.user_b;
    perform private.notify(p_user_id, 'friend.accepted', private.student_name(v_uid) || ' accepted your friend request',
      null, '/student/friends');
  else
    delete from public.friendships where user_a = v_row.user_a and user_b = v_row.user_b;
  end if;
end;
$$;

create or replace function public.start_friend_chat(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  perform private.require_friend_member();
  if not private.are_friends(v_uid, p_user_id) then raise exception 'not_friends' using errcode = 'P0001'; end if;
  insert into public.friend_chats (user_a, user_b) values (least(v_uid, p_user_id), greatest(v_uid, p_user_id))
  on conflict (user_a, user_b) do nothing;
  select id into v_id from public.friend_chats where user_a = least(v_uid, p_user_id) and user_b = greatest(v_uid, p_user_id);
  return v_id;
end;
$$;

create or replace function public.send_friend_message(p_chat_id uuid, p_body text, p_reply_to uuid default null, p_photo_path text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_body text := btrim(coalesce(p_body, ''));
  v_chat public.friend_chats;
  v_other uuid;
  v_id uuid;
  v_preview text;
begin
  perform private.require_friend_member();
  select * into v_chat from public.friend_chats where id = p_chat_id for update;
  if not found or v_uid not in (v_chat.user_a, v_chat.user_b) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  v_other := case when v_chat.user_a = v_uid then v_chat.user_b else v_chat.user_a end;
  if not private.are_friends(v_uid, v_other) then raise exception 'not_friends' using errcode = 'P0001'; end if;
  if char_length(v_body) > 1000 or (char_length(v_body) = 0 and p_photo_path is null) then
    raise exception 'message_invalid' using errcode = 'P0001';
  end if;
  if p_reply_to is not null and not exists (
       select 1 from public.friend_messages
       where id = p_reply_to and chat_id = p_chat_id and (pinned_at is not null or expires_at > now())) then
    raise exception 'reply_invalid' using errcode = 'P0001';
  end if;
  perform private.check_chat_photo('friend', p_chat_id, p_photo_path);
  perform private.check_rate_limit('friends.chat', 20, interval '1 minute', v_uid::text);

  insert into public.friend_messages (chat_id, sender_id, body, reply_to, photo_path)
  values (p_chat_id, v_uid, v_body, p_reply_to, p_photo_path)
  returning id into v_id;
  v_preview := case when v_chat.disappear = 'seen' then 'New message'
                    when v_body = '' then 'Photo'
                    else left(v_body, 140) end;
  update public.friend_chats
     set last_message_at = clock_timestamp(),
         last_message_preview = v_preview,
         last_sender = v_uid,
         a_read_at = case when user_a = v_uid then clock_timestamp() else a_read_at end,
         b_read_at = case when user_b = v_uid then clock_timestamp() else b_read_at end
   where id = p_chat_id;

  if v_chat.last_message_at is null or v_chat.last_sender is distinct from v_uid
     or v_chat.last_message_at < now() - interval '10 minutes' then
    perform private.notify(v_other, 'friendchat.message', 'Message from ' || private.student_name(v_uid),
      case when v_chat.disappear = 'seen' then 'Sent you a message'
           when v_body = '' then 'Sent a photo'
           else left(v_body, 140) end,
      '/student/friends/chat/' || p_chat_id);
  end if;
  return v_id;
end;
$$;

create or replace function public.react_to_friend_message(p_message_id uuid, p_emoji text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_chat public.friend_chats;
begin
  perform private.require_friend_member();
  select c.* into v_chat from public.friend_messages m join public.friend_chats c on c.id = m.chat_id where m.id = p_message_id;
  if v_chat.id is null or (select auth.uid()) not in (v_chat.user_a, v_chat.user_b) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if not private.are_friends(v_chat.user_a, v_chat.user_b) then raise exception 'not_friends' using errcode = 'P0001'; end if;
  if p_emoji is not null and not private.is_emoji(p_emoji) then
    raise exception 'reaction_invalid' using errcode = 'P0001';
  end if;
  perform private.check_rate_limit('chat.react', 60, interval '1 minute', (select auth.uid())::text);
  insert into public.friend_message_reactions (message_id, user_id, emoji) values (p_message_id, (select auth.uid()), p_emoji)
  on conflict (message_id, user_id) do update set emoji = excluded.emoji, updated_at = now();
end;
$$;

create or replace function public.set_friend_chat_disappear(p_chat_id uuid, p_mode text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_chat public.friend_chats;
begin
  perform private.require_friend_member();
  if p_mode is null or p_mode not in ('24h', '12h', 'seen') then raise exception 'mode_invalid' using errcode = 'P0001'; end if;
  select * into v_chat from public.friend_chats where id = p_chat_id for update;
  if not found or v_uid not in (v_chat.user_a, v_chat.user_b) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if not private.are_friends(v_chat.user_a, v_chat.user_b) then raise exception 'not_friends' using errcode = 'P0001'; end if;
  if v_chat.disappear = p_mode then return; end if;
  perform private.check_rate_limit('friends.disappear', 10, interval '1 hour', v_uid::text);
  update public.friend_chats set disappear = p_mode, disappear_set_by = v_uid, disappear_set_at = clock_timestamp()
   where id = p_chat_id;
end;
$$;

create or replace function public.set_social_settings(p_findable boolean, p_share_activity boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = 'P0001'; end if;
  if p_findable is null or p_share_activity is null then raise exception 'settings_invalid' using errcode = 'P0001'; end if;
  if (p_findable or p_share_activity) then perform private.require_friend_member(); end if;
  insert into public.student_social_settings (user_id, findable, share_activity)
  values (v_uid, p_findable, p_share_activity)
  on conflict (user_id) do update
    set findable = excluded.findable, share_activity = excluded.share_activity, updated_at = now();
end;
$$;

-- Members may have no Deals profile: any account can be reported.
create or replace function public.report_student(p_user_id uuid, p_reason text, p_note text default null, p_chat_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = 'P0001'; end if;
  if p_user_id is null or p_user_id = v_uid or not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'student_not_found' using errcode = 'P0001';
  end if;
  if p_reason is null or p_reason not in ('harassment', 'spam', 'fake_profile', 'inappropriate', 'other') then
    raise exception 'reason_invalid' using errcode = 'P0001';
  end if;
  if v_note is not null and char_length(v_note) > 500 then raise exception 'note_invalid' using errcode = 'P0001'; end if;
  if p_chat_id is not null and not exists (
       select 1 from public.friend_chats c
       where c.id = p_chat_id and v_uid in (c.user_a, c.user_b) and p_user_id in (c.user_a, c.user_b)) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  perform private.check_rate_limit('friends.report', 10, interval '1 day', v_uid::text);
  insert into public.student_reports (reporter_id, reported_id, chat_id, reason, note)
  values (v_uid, p_user_id, p_chat_id, p_reason, v_note)
  returning id into v_id;
  perform private.write_audit('student_report.opened', 'student', 'student_report', v_id,
    p_after => jsonb_build_object('reason', p_reason, 'reported_id', p_user_id));
  perform private.notify_staff('support', 'review.student_report', 'New report about a student',
    null, '/admin/student-reports/' || v_id);
  return v_id;
end;
$$;
