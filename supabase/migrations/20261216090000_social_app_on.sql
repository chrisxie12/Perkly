-- Perqly is now the student social app: switch on everything the new design uses, so the app
-- shows it without a super admin flipping switches one by one. Super admins can still turn any
-- of these off in Platform settings. Deals are left as they are (the student app no longer
-- shows them either way).
update private.app_settings set value = '1'::jsonb, updated_at = now()
 where key in ('social.onboarding_enabled', 'social.feed_enabled', 'pilot.friends_enabled', 'campus.posts_enabled');

insert into private.app_settings (key, value)
values ('social.onboarding_enabled', '1'::jsonb), ('social.feed_enabled', '1'::jsonb),
       ('pilot.friends_enabled', '1'::jsonb), ('campus.posts_enabled', '1'::jsonb)
on conflict (key) do nothing;
