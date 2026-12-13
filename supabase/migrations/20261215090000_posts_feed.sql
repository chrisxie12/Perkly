-- Social app, phase 2: text and poll posts, the feed, likes, comments and reports.
-- Rules:
--   * Anyone who finished setup can post, like, comment and vote.
--   * Each post is for Everyone, My campus (people who picked the author's school in setup) or Friends.
--     Freshers (no university yet) can't post to My campus.
--   * A poll has 2 to 4 options, stays open for a day, and each person votes once.
--   * Blocks hide everything both ways; suspended authors disappear.
-- All reads and writes go through functions; the tables are closed to clients.
-- Switch social.feed_enabled, off until a super admin turns it on.

create type public.social_post_audience as enum ('everyone', 'campus', 'friends');
create type public.social_post_report_reason as enum ('harassment', 'hate', 'sexual', 'spam', 'under_18', 'danger', 'other');

create table public.social_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  institution_id uuid references public.institutions (id) on delete set null,
  audience public.social_post_audience not null default 'everyone',
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  comments_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  removed_at timestamptz,
  removed_by uuid references public.profiles (id) on delete set null
);
create index social_posts_feed on public.social_posts (created_at desc) where removed_at is null;
create index social_posts_author on public.social_posts (author_id, created_at desc);
create index social_posts_school on public.social_posts (institution_id, created_at desc) where removed_at is null;
alter table public.social_posts add column poll_closes_at timestamptz;

create table public.social_post_poll_options (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.social_posts (id) on delete cascade,
  position smallint not null check (position between 1 and 4),
  label text not null check (char_length(btrim(label)) between 1 and 60),
  unique (post_id, position)
);

create table public.social_post_poll_votes (
  post_id uuid not null references public.social_posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  option_id uuid not null references public.social_post_poll_options (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index social_post_poll_votes_option on public.social_post_poll_votes (option_id);

create table public.social_post_likes (
  post_id uuid not null references public.social_posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index social_post_likes_user on public.social_post_likes (user_id);

create table public.social_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.social_posts (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  parent_id uuid references public.social_post_comments (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index social_post_comments_post on public.social_post_comments (post_id, created_at);

create table public.social_post_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.social_posts (id) on delete cascade,
  comment_id uuid references public.social_post_comments (id) on delete cascade,
  reporter_id uuid references public.profiles (id) on delete set null,
  reason public.social_post_report_reason not null,
  details text check (details is null or char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'removed', 'dismissed')),
  created_at timestamptz not null default now(),
  handled_by uuid references public.profiles (id) on delete set null,
  handled_at timestamptz
);
create unique index social_post_reports_once on public.social_post_reports (reporter_id, post_id, coalesce(comment_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'open';
create index social_post_reports_queue on public.social_post_reports (created_at) where status = 'open';

alter table public.social_posts enable row level security;
alter table public.social_post_likes enable row level security;
alter table public.social_post_comments enable row level security;
alter table public.social_post_reports enable row level security;
alter table public.social_post_poll_options enable row level security;
alter table public.social_post_poll_votes enable row level security;
revoke all on table public.social_posts, public.social_post_likes, public.social_post_comments, public.social_post_reports,
  public.social_post_poll_options, public.social_post_poll_votes from anon, authenticated, service_role;

insert into private.app_settings (key, value) values ('social.feed_enabled', '0'::jsonb) on conflict (key) do nothing;

-- Helpers ----------------------------------------------------------------------------

create function private.require_feed_on()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.feature_on('social.feed_enabled')) then raise exception 'feature_paused' using errcode = 'P0001'; end if;
end;
$$;
revoke all on function private.require_feed_on() from public, anon, authenticated, service_role;

-- Finished setup and not suspended. Returns the caller.
create function private.require_member()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_uid uuid := private.require_signed_in();
begin
  if not exists (select 1 from public.social_profiles s join public.profiles p on p.id = s.user_id
                  where s.user_id = v_uid and s.onboarding_completed_at is not null and not p.is_suspended) then
    raise exception 'setup_required' using errcode = 'P0001';
  end if;
  return v_uid;
end;
$$;
revoke all on function private.require_member() from public, anon, authenticated, service_role;

-- The university someone picked in setup (none for freshers).
create function private.member_school(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select institution_id from public.social_profiles
   where user_id = p_user and path = 'university' and onboarding_completed_at is not null;
$$;
revoke all on function private.member_school(uuid) from public, anon, authenticated, service_role;

create function private.can_see_social_post(p_viewer uuid, p_post public.social_posts)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_post.author_id = p_viewer
      or (p_post.removed_at is null
          and not private.is_blocked_between(p_viewer, p_post.author_id)
          and not coalesce((select is_suspended from public.profiles where id = p_post.author_id), true)
          and case p_post.audience
                when 'everyone' then true
                when 'campus' then p_post.institution_id is not null and private.member_school(p_viewer) = p_post.institution_id
                when 'friends' then private.are_friends(p_viewer, p_post.author_id)
              end), false);
$$;
revoke all on function private.can_see_social_post(uuid, public.social_posts) from public, anon, authenticated, service_role;

create function private.social_post_json(p_viewer uuid, p_post public.social_posts)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_post.id,
    'body', p_post.body,
    'audience', p_post.audience,
    'comments_enabled', p_post.comments_enabled,
    'created_at', p_post.created_at,
    'edited', p_post.edited_at is not null,
    'removed', p_post.removed_at is not null,
    'mine', p_post.author_id = p_viewer,
    'can_edit', p_post.author_id = p_viewer and p_post.removed_at is null and p_post.created_at > now() - interval '15 minutes',
    'author', jsonb_build_object(
      'id', p_post.author_id,
      'name', pr.full_name,
      'username', s.username::text,
      'avatar_path', pr.avatar_path,
      'level', s.level,
      'shs', s.shs_name,
      'fresher', s.path = 'shs_graduate',
      'school', case when s.path = 'university' then i.short_name end),
    'likes', (select count(*) from public.social_post_likes l where l.post_id = p_post.id),
    'liked', exists (select 1 from public.social_post_likes l where l.post_id = p_post.id and l.user_id = p_viewer),
    'comments', (select count(*) from public.social_post_comments c where c.post_id = p_post.id and c.removed_at is null),
    'poll', case when p_post.poll_closes_at is not null then jsonb_build_object(
      'closes_at', p_post.poll_closes_at,
      'open', p_post.poll_closes_at > now(),
      'total', (select count(*) from public.social_post_poll_votes v where v.post_id = p_post.id),
      'voted', (select v.option_id from public.social_post_poll_votes v where v.post_id = p_post.id and v.user_id = p_viewer),
      'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
                    'votes', (select count(*) from public.social_post_poll_votes v where v.option_id = o.id)) order by o.position)
                  from public.social_post_poll_options o where o.post_id = p_post.id)) end)
  from public.profiles pr
  left join public.social_profiles s on s.user_id = pr.id
  left join public.institutions i on i.id = s.institution_id
  where pr.id = p_post.author_id;
$$;
revoke all on function private.social_post_json(uuid, public.social_posts) from public, anon, authenticated, service_role;

-- Posts ------------------------------------------------------------------------------

create function public.create_social_post(p_body text, p_audience public.social_post_audience default 'everyone',
  p_comments_enabled boolean default true, p_poll_options text[] default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_school uuid;
  v_id uuid;
  v_body text := btrim(coalesce(p_body, ''));
  v_options text[];
begin
  perform private.require_feed_on();
  v_uid := private.require_member();
  v_school := private.member_school(v_uid);
  if p_audience = 'campus' and v_school is null then raise exception 'no_school' using errcode = 'P0001'; end if;
  if char_length(v_body) not between 1 and 1000 then raise exception 'post_invalid' using errcode = 'P0001'; end if;
  if p_poll_options is not null then
    select array_agg(btrim(o) order by n) into v_options
      from unnest(p_poll_options) with ordinality as t(o, n) where btrim(coalesce(o, '')) <> '';
    if coalesce(array_length(v_options, 1), 0) not between 2 and 4
       or exists (select 1 from unnest(v_options) o where char_length(o) > 60) then
      raise exception 'poll_invalid' using errcode = 'P0001';
    end if;
  end if;
  perform private.check_rate_limit('posts.create', 20, interval '1 day', v_uid::text);
  insert into public.social_posts (author_id, institution_id, audience, body, comments_enabled, poll_closes_at)
  values (v_uid, v_school, coalesce(p_audience, 'everyone'), v_body, coalesce(p_comments_enabled, true),
          case when v_options is not null then now() + interval '1 day' end)
  returning id into v_id;
  if v_options is not null then
    insert into public.social_post_poll_options (post_id, position, label)
    select v_id, n, o from unnest(v_options) with ordinality as t(o, n);
  end if;
  return v_id;
end;
$$;

create function public.edit_social_post(p_post_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_member();
  v_body text := btrim(coalesce(p_body, ''));
begin
  perform private.require_feed_on();
  if char_length(v_body) not between 1 and 1000 then raise exception 'post_invalid' using errcode = 'P0001'; end if;
  update public.social_posts set body = v_body, edited_at = now()
   where id = p_post_id and author_id = v_uid and removed_at is null and created_at > now() - interval '15 minutes';
  if not found then raise exception 'post_not_editable' using errcode = 'P0001'; end if;
end;
$$;

create function public.delete_social_post(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := private.require_signed_in();
begin
  delete from public.social_posts where id = p_post_id and author_id = v_uid;
  if not found then raise exception 'post_not_found' using errcode = 'P0001'; end if;
end;
$$;

create function public.set_social_post_comments(p_post_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := private.require_signed_in();
begin
  update public.social_posts set comments_enabled = coalesce(p_enabled, true) where id = p_post_id and author_id = v_uid;
  if not found then raise exception 'post_not_found' using errcode = 'P0001'; end if;
end;
$$;

-- One vote each, while the poll is open.
create function public.vote_social_poll(p_post_id uuid, p_option_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_post public.social_posts;
begin
  perform private.require_feed_on();
  v_uid := private.require_member();
  select * into v_post from public.social_posts where id = p_post_id;
  if not found or not private.can_see_social_post(v_uid, v_post) or v_post.removed_at is not null then
    raise exception 'post_not_found' using errcode = 'P0001';
  end if;
  if v_post.poll_closes_at is null or v_post.poll_closes_at <= now() then raise exception 'poll_closed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.social_post_poll_options where id = p_option_id and post_id = p_post_id) then
    raise exception 'option_invalid' using errcode = 'P0001';
  end if;
  insert into public.social_post_poll_votes (post_id, user_id, option_id) values (p_post_id, v_uid, p_option_id)
  on conflict (post_id, user_id) do nothing;
  if not found then raise exception 'already_voted' using errcode = 'P0001'; end if;
end;
$$;

-- The feed: 'for_you' (everything you may see) or 'campus' (posts from your school).
-- Newest first; page with p_before (the last created_at you have).
create function public.social_feed(p_view text default 'for_you', p_before timestamptz default null, p_limit int default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_school uuid;
begin
  perform private.require_feed_on();
  v_uid := private.require_member();
  if p_view not in ('for_you', 'campus') then raise exception 'view_invalid' using errcode = 'P0001'; end if;
  v_school := (select institution_id from public.social_profiles where user_id = v_uid);
  return coalesce((
    select jsonb_agg(private.social_post_json(v_uid, x) order by x.created_at desc)
    from (
      select p.* from public.social_posts p
       where (p_before is null or p.created_at < p_before)
         and (p_view = 'for_you' or (v_school is not null and p.institution_id = v_school))
         and p.removed_at is null
         and private.can_see_social_post(v_uid, p)
       order by p.created_at desc
       limit least(greatest(coalesce(p_limit, 20), 1), 50)
    ) x), '[]'::jsonb);
end;
$$;

-- One person's posts (the ones you may see), for their profile.
create function public.social_user_posts(p_user_id uuid, p_before timestamptz default null, p_limit int default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  perform private.require_feed_on();
  v_uid := private.require_member();
  return coalesce((
    select jsonb_agg(private.social_post_json(v_uid, x) order by x.created_at desc)
    from (
      select p.* from public.social_posts p
       where p.author_id = p_user_id
         and (p_before is null or p.created_at < p_before)
         and p.removed_at is null
         and private.can_see_social_post(v_uid, p)
       order by p.created_at desc
       limit least(greatest(coalesce(p_limit, 20), 1), 50)
    ) x), '[]'::jsonb);
end;
$$;

create function public.get_social_post(p_post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_post public.social_posts;
begin
  perform private.require_feed_on();
  v_uid := private.require_member();
  select * into v_post from public.social_posts where id = p_post_id;
  if not found or not private.can_see_social_post(v_uid, v_post) then raise exception 'post_not_found' using errcode = 'P0001'; end if;
  return private.social_post_json(v_uid, v_post);
end;
$$;

create function public.toggle_social_post_like(p_post_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_post public.social_posts;
begin
  perform private.require_feed_on();
  v_uid := private.require_member();
  select * into v_post from public.social_posts where id = p_post_id;
  if not found or v_post.removed_at is not null or not private.can_see_social_post(v_uid, v_post) then
    raise exception 'post_not_found' using errcode = 'P0001';
  end if;
  delete from public.social_post_likes where post_id = p_post_id and user_id = v_uid;
  if found then return false; end if;
  perform private.check_rate_limit('posts.like', 500, interval '1 day', v_uid::text);
  insert into public.social_post_likes (post_id, user_id) values (p_post_id, v_uid);
  return true;
end;
$$;

-- Comments ---------------------------------------------------------------------------

create function public.add_social_comment(p_post_id uuid, p_body text, p_parent_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_post public.social_posts;
  v_parent public.social_post_comments;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  perform private.require_feed_on();
  v_uid := private.require_member();
  select * into v_post from public.social_posts where id = p_post_id;
  if not found or v_post.removed_at is not null or not private.can_see_social_post(v_uid, v_post) then
    raise exception 'post_not_found' using errcode = 'P0001';
  end if;
  if not v_post.comments_enabled then raise exception 'comments_off' using errcode = 'P0001'; end if;
  if char_length(v_body) not between 1 and 500 then raise exception 'comment_invalid' using errcode = 'P0001'; end if;
  if p_parent_id is not null then
    select * into v_parent from public.social_post_comments where id = p_parent_id and post_id = p_post_id and removed_at is null;
    if not found then raise exception 'comment_not_found' using errcode = 'P0001'; end if;
    -- One level of replies: a reply to a reply hangs under the same top comment.
    p_parent_id := coalesce(v_parent.parent_id, v_parent.id);
  end if;
  perform private.check_rate_limit('posts.comment', 100, interval '1 day', v_uid::text);
  insert into public.social_post_comments (post_id, author_id, parent_id, body) values (p_post_id, v_uid, p_parent_id, v_body) returning id into v_id;
  if v_post.author_id <> v_uid then
    perform private.notify(v_post.author_id, 'social.comment', coalesce((select full_name from public.profiles where id = v_uid), 'Someone') || ' commented on your post',
      left(v_body, 140), '/student/post/' || p_post_id);
  end if;
  return v_id;
end;
$$;

create function public.delete_social_comment(p_comment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := private.require_signed_in();
begin
  -- Your own comment, or any comment on your post.
  update public.social_post_comments c set removed_at = now()
   where c.id = p_comment_id and c.removed_at is null
     and (c.author_id = v_uid or exists (select 1 from public.social_posts p where p.id = c.post_id and p.author_id = v_uid));
  if not found then raise exception 'comment_not_found' using errcode = 'P0001'; end if;
end;
$$;

create function public.list_social_comments(p_post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_post public.social_posts;
begin
  perform private.require_feed_on();
  v_uid := private.require_member();
  select * into v_post from public.social_posts where id = p_post_id;
  if not found or not private.can_see_social_post(v_uid, v_post) then raise exception 'post_not_found' using errcode = 'P0001'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'parent_id', c.parent_id, 'body', c.body, 'created_at', c.created_at,
             'mine', c.author_id = v_uid, 'can_delete', c.author_id = v_uid or v_post.author_id = v_uid,
             'author', jsonb_build_object('id', c.author_id, 'name', pr.full_name, 'username', s.username::text, 'avatar_path', pr.avatar_path))
           order by coalesce(par.created_at, c.created_at), c.parent_id nulls first, c.created_at)
      from public.social_post_comments c
      join public.profiles pr on pr.id = c.author_id
      left join public.social_profiles s on s.user_id = c.author_id
      left join public.social_post_comments par on par.id = c.parent_id
     where c.post_id = p_post_id and c.removed_at is null
       and not pr.is_suspended
       and not private.is_blocked_between(v_uid, c.author_id)), '[]'::jsonb);
end;
$$;

-- Reports ----------------------------------------------------------------------------

create function public.report_social_post(p_post_id uuid, p_reason public.social_post_report_reason, p_details text default null, p_comment_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
  v_post public.social_posts;
begin
  select * into v_post from public.social_posts where id = p_post_id;
  if not found or not private.can_see_social_post(v_uid, v_post) then raise exception 'post_not_found' using errcode = 'P0001'; end if;
  if p_reason is null then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if p_comment_id is not null and not exists (select 1 from public.social_post_comments where id = p_comment_id and post_id = p_post_id) then
    raise exception 'comment_not_found' using errcode = 'P0001';
  end if;
  perform private.check_rate_limit('posts.report', 30, interval '1 day', v_uid::text);
  insert into public.social_post_reports (post_id, comment_id, reporter_id, reason, details)
  values (p_post_id, p_comment_id, v_uid, p_reason, left(nullif(btrim(coalesce(p_details, '')), ''), 500))
  on conflict do nothing;
  perform private.notify_staff('support', 'social.report', 'New post report to review', null, '/admin/post-reports');
end;
$$;

create function public.admin_social_post_reports()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_staff('support')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id, 'reason', r.reason, 'details', r.details, 'created_at', r.created_at,
             'post_id', r.post_id, 'post_body', p.body, 'post_removed', p.removed_at is not null,
             'comment_id', r.comment_id, 'comment_body', c.body,
             'author_name', (select full_name from public.profiles where id = coalesce(c.author_id, p.author_id)),
             'reporter_name', (select full_name from public.profiles where id = r.reporter_id))
           order by r.created_at)
      from public.social_post_reports r
      join public.social_posts p on p.id = r.post_id
      left join public.social_post_comments c on c.id = r.comment_id
     where r.status = 'open'), '[]'::jsonb);
end;
$$;

create function public.admin_handle_social_post_report(p_report_id uuid, p_remove boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.social_post_reports;
begin
  if not (select private.is_staff('support')) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  select * into v_r from public.social_post_reports where id = p_report_id and status = 'open' for update;
  if not found then raise exception 'report_not_found' using errcode = 'P0001'; end if;
  if coalesce(p_remove, false) then
    if v_r.comment_id is not null then
      update public.social_post_comments set removed_at = coalesce(removed_at, now()) where id = v_r.comment_id;
    else
      update public.social_posts set removed_at = coalesce(removed_at, now()), removed_by = v_uid where id = v_r.post_id;
    end if;
  end if;
  -- Close every open report about the same thing.
  update public.social_post_reports set status = case when coalesce(p_remove, false) then 'removed' else 'dismissed' end,
         handled_by = v_uid, handled_at = now()
   where status = 'open' and post_id = v_r.post_id and comment_id is not distinct from v_r.comment_id;
  perform private.write_audit(case when coalesce(p_remove, false) then 'post_report.removed' else 'post_report.dismissed' end,
    'platform:support', case when v_r.comment_id is null then 'post' else 'post_comment' end, coalesce(v_r.comment_id, v_r.post_id),
    null, null, jsonb_build_object('reason', v_r.reason));
end;
$$;

-- Grants -----------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.create_social_post(text, public.social_post_audience, boolean, text[])', 'public.vote_social_poll(uuid, uuid)',
    'public.social_user_posts(uuid, timestamptz, int)', 'public.edit_social_post(uuid, text)', 'public.delete_social_post(uuid)',
    'public.set_social_post_comments(uuid, boolean)', 'public.social_feed(text, timestamptz, int)', 'public.get_social_post(uuid)',
    'public.toggle_social_post_like(uuid)', 'public.add_social_comment(uuid, text, uuid)', 'public.delete_social_comment(uuid)',
    'public.list_social_comments(uuid)', 'public.report_social_post(uuid, public.social_post_report_reason, text, uuid)',
    'public.admin_social_post_reports()', 'public.admin_handle_social_post_report(uuid, boolean)']
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- Switches: add social_feed (copied from 20261213090000 with the new key) ----------------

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
    'social_onboarding', private.feature_on('social.onboarding_enabled'),
    'social_feed', private.feature_on('social.feed_enabled'))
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
                   'social.onboarding_enabled', 'social.feed_enabled')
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
