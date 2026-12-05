begin;

create table if not exists public.sakura_moderation (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  ban_until timestamptz,
  mute_until timestamptz,
  ban_reason text check (length(ban_reason) <= 240),
  mute_reason text check (length(mute_reason) <= 240),
  updated_at timestamptz not null default now()
);
alter table public.sakura_moderation enable row level security;

create table if not exists public.sakura_moderation_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  user_id uuid not null,
  action text not null check (action in ('ban', 'unban', 'mute', 'unmute', 'edit_profile')),
  reason text,
  created_at timestamptz not null default now()
);
alter table public.sakura_moderation_log enable row level security;
create index if not exists sakura_moderation_log_target on public.sakura_moderation_log (user_id, id desc);

create or replace function public.sakura_can_moderate()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'leader')
    and not exists (select 1 from public.sakura_moderation where user_id = auth.uid() and ban_until > now());
$$;

create or replace function public.sakura_account_status()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce((select jsonb_build_object(
    'banned', coalesce(ban_until > now(), false),
    'muted', coalesce(mute_until > now(), false),
    'ban_until', case when isfinite(ban_until) then ban_until end,
    'mute_until', mute_until, 'ban_reason', ban_reason, 'mute_reason', mute_reason
  ) from public.sakura_moderation where user_id = auth.uid()), '{}'::jsonb);
$$;

create or replace function public.sakura_public_presence(targets uuid[])
returns table (id uuid, online_status text, last_seen timestamptz)
language sql stable security definer set search_path = ''
as $$
  select p.id,
    case when not coalesce(p.show_presence, false) then 'hidden'
      when p.last_seen > now() - interval '2 minutes' then 'online' else 'offline' end,
    case when p.show_presence then p.last_seen else null end
  from public.profiles p
  where auth.uid() is not null and cardinality(targets) <= 100 and p.id = any(targets);
$$;

create or replace function public.sakura_moderation_detail(target uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.sakura_can_moderate() then raise exception using errcode = '42501', message = 'Forbidden'; end if;
  return jsonb_build_object(
    'banned', exists (select 1 from public.sakura_moderation m where m.user_id = target and m.ban_until > now()),
    'muted', exists (select 1 from public.sakura_moderation m where m.user_id = target and m.mute_until > now()),
    'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at desc) from (
      select action, reason, created_at from public.sakura_moderation_log where user_id = target order by id desc limit 8
    ) h), '[]'::jsonb)
  );
end;
$$;

create or replace function public.sakura_moderate_player(target uuid, operation text, hours integer, explanation text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  reason text := nullif(btrim(explanation), '');
  expiry timestamptz;
begin
  if not public.sakura_can_moderate() then raise exception using errcode = '42501', message = 'Forbidden'; end if;
  if target is null or target = auth.uid() or not exists (
    select 1 from public.profiles p where p.id = target and p.role not in ('leader', 'commander')
  ) then raise exception using errcode = '42501', message = 'Only player accounts can be restricted'; end if;
  if operation is null or operation not in ('ban','unban','mute','unmute') or
    (hours is not null and hours not between 1 and 8760) or
    (operation = 'mute' and hours is null) or length(reason) > 240 then
    raise exception using errcode = '22023', message = 'Invalid restriction';
  end if;
  expiry := case when hours is null then 'infinity'::timestamptz else now() + make_interval(hours => hours) end;
  insert into public.sakura_moderation (user_id) values (target) on conflict (user_id) do nothing;
  if operation in ('ban','unban') then
    update public.sakura_moderation set
      ban_until = case when operation = 'ban' then expiry end,
      ban_reason = case when operation = 'ban' then reason end, updated_at = now()
    where user_id = target;
  else
    update public.sakura_moderation set
      mute_until = case when operation = 'mute' then expiry end,
      mute_reason = case when operation = 'mute' then reason end, updated_at = now()
    where user_id = target;
  end if;
  insert into public.sakura_moderation_log (actor_id,user_id,action,reason) values (auth.uid(),target,operation,reason);
end;
$$;

create or replace function public.sakura_edit_player(target uuid, fields jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  new_nickname text := btrim(fields->>'nickname');
  clan_name text := btrim(fields->>'clan');
  tagline text := btrim(fields->>'status');
  biography text := btrim(fields->>'bio');
  portrait text := nullif(btrim(fields->>'avatar_url'), '');
  banner text := nullif(btrim(fields->>'banner_url'), '');
begin
  if not public.sakura_can_moderate() then raise exception using errcode = '42501', message = 'Forbidden'; end if;
  if not exists (select 1 from public.profiles where id = target) then
    raise exception using errcode = '22023', message = 'Profile not found';
  end if;
  if new_nickname is null or length(new_nickname) not between 1 and 50 or
    length(clan_name) > 80 or length(tagline) > 120 or length(biography) > 1000 or
    (portrait is not null and (portrait !~* '^https://[^[:space:]]+$' or length(portrait) > 2048)) or
    (banner is not null and (banner !~* '^https://[^[:space:]]+$' or length(banner) > 2048)) then
    raise exception using errcode = '22023', message = 'Invalid profile fields';
  end if;
  update public.profiles p set nickname = new_nickname, clan = coalesce(clan_name, ''),
    status = coalesce(tagline, ''), bio = coalesce(biography, ''), avatar_url = portrait, banner_url = banner
  where p.id = target;
  insert into public.sakura_moderation_log (actor_id,user_id,action) values (auth.uid(),target,'edit_profile');
end;
$$;

create or replace function public.sakura_can_write(action text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select not exists (select 1 from public.sakura_moderation m where m.user_id = auth.uid() and
    (m.ban_until > now() or (action = 'message' and m.mute_until > now())));
$$;

create or replace function public.sakura_guard_mutation()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if not public.sakura_can_write('regular') then
    raise exception using errcode = 'P0001', message = 'sakura_banned';
  end if;
  if tg_table_name in ('gallery_posts','gallery_comments') and tg_op <> 'DELETE' and
    not public.sakura_can_write('message') then
    raise exception using errcode = 'P0001', message = 'sakura_muted';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

do $$
declare
  relation text;
begin
  foreach relation in array array['profiles','gallery_posts','gallery_comments','gallery_likes',
    'clan_applications','notifications','clan_news','user_achievements','clan_war_matches'] loop
    if to_regclass('public.' || relation) is not null then
      execute format('create or replace trigger sakura_account_guard before insert or update or delete on public.%I
        for each row execute function public.sakura_guard_mutation()', relation);
    end if;
  end loop;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='sakura_moderation_storage_upload') then
    create policy sakura_moderation_storage_upload on storage.objects as restrictive for insert to authenticated
      with check (bucket_id not in ('avatars','banners','gallery','clan-war-screenshots') or
        (select public.sakura_can_write(case when bucket_id = 'gallery' then 'message' else 'regular' end)));
    create policy sakura_moderation_storage_update on storage.objects as restrictive for update to authenticated
      using (bucket_id not in ('avatars','banners','gallery','clan-war-screenshots') or
        (select public.sakura_can_write(case when bucket_id = 'gallery' then 'message' else 'regular' end)))
      with check (bucket_id not in ('avatars','banners','gallery','clan-war-screenshots') or
        (select public.sakura_can_write(case when bucket_id = 'gallery' then 'message' else 'regular' end)));
    create policy sakura_moderation_storage_delete on storage.objects as restrictive for delete to authenticated
      using (bucket_id not in ('avatars','banners','gallery','clan-war-screenshots') or
        (select public.sakura_can_write('regular')));
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
