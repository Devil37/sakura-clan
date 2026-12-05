begin;

create or replace function public.clan_war_players_valid(entries jsonb, published boolean)
returns boolean
language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  player jsonb;
  field text;
  seen text[] := array[]::text[];
  player_key text;
  has_sakura boolean := false;
begin
  if jsonb_typeof(entries) is distinct from 'array' then return false; end if;
  if jsonb_array_length(entries) > 40 then return false; end if;
  for player in select value from jsonb_array_elements(entries) loop
    if jsonb_typeof(player) is distinct from 'object'
      or coalesce(player->>'team', '') not in ('sakura', 'opponent')
      or jsonb_typeof(player->'nickname') is distinct from 'string'
      or length(btrim(player->>'nickname')) > 80 then
      return false;
    end if;
    if player->>'profile_id' is not null and
      (player->>'team' <> 'sakura' or player->>'profile_id' !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') then
      return false;
    end if;
    foreach field in array array['kills', 'deaths', 'assists'] loop
      if player->>field is null then
        if published then return false; end if;
      elsif jsonb_typeof(player->field) <> 'number' or player->>field !~ '^[0-9]{1,3}$' then
        return false;
      end if;
    end loop;
    if published then
      if btrim(player->>'nickname') = '' then return false; end if;
      player_key := (player->>'team') || '/' || lower(btrim(player->>'nickname'));
      if player_key = any(seen) then return false; end if;
      seen := array_append(seen, player_key);
      has_sakura := has_sakura or player->>'team' = 'sakura';
    end if;
  end loop;
  return not published or has_sakura;
end;
$$;

create table if not exists public.clan_war_matches (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null default auth.uid(),
  played_on date not null default current_date,
  opponent text not null default '' check (length(opponent) <= 80),
  map_name text not null default '' check (length(map_name) <= 80),
  sakura_score integer check (sakura_score between 0 and 99),
  opponent_score integer check (opponent_score between 0 and 99),
  players jsonb not null default '[]'::jsonb,
  screenshot_path text check (screenshot_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  constraint clan_war_player_values check (public.clan_war_players_valid(players, published_at is not null)),
  constraint clan_war_complete_publication check (
    published_at is null or (btrim(opponent) <> '' and btrim(map_name) <> '' and
      sakura_score is not null and opponent_score is not null and screenshot_path is not null)
  )
);

create index if not exists clan_wars_public_date on public.clan_war_matches
  (played_on desc, published_at desc, id desc) where published_at is not null;
create index if not exists clan_wars_public_players on public.clan_war_matches
  using gin (players jsonb_path_ops) where published_at is not null;

create or replace function public.touch_clan_war()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists clan_war_touch on public.clan_war_matches;
create trigger clan_war_touch before update on public.clan_war_matches
  for each row execute function public.touch_clan_war();

alter table public.clan_war_matches enable row level security;
revoke all on public.clan_war_matches from public, anon, authenticated;
grant select on public.clan_war_matches to anon, authenticated;
grant insert (id, played_on, opponent, map_name, sakura_score, opponent_score, players, screenshot_path, published_at)
  on public.clan_war_matches to authenticated;
grant update (played_on, opponent, map_name, sakura_score, opponent_score, players, screenshot_path, published_at)
  on public.clan_war_matches to authenticated;

drop policy if exists clan_wars_public_read on public.clan_war_matches;
create policy clan_wars_public_read on public.clan_war_matches for select
  to anon, authenticated using (published_at is not null);
drop policy if exists clan_wars_staff_read on public.clan_war_matches;
create policy clan_wars_staff_read on public.clan_war_matches for select
  to authenticated using ((select public.is_staff()));
drop policy if exists clan_wars_staff_insert on public.clan_war_matches;
create policy clan_wars_staff_insert on public.clan_war_matches for insert to authenticated
  with check ((select public.is_staff()) and created_by = (select auth.uid()));
drop policy if exists clan_wars_staff_update on public.clan_war_matches;
create policy clan_wars_staff_update on public.clan_war_matches for update to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clan-war-screenshots', 'clan-war-screenshots', false, 10485760,
  array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists clan_war_screenshots_public_read on storage.objects;
create policy clan_war_screenshots_public_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'clan-war-screenshots' and exists (
    select 1 from public.clan_war_matches war
    where war.screenshot_path = name and war.published_at is not null
  ));
drop policy if exists clan_war_screenshots_staff_read on storage.objects;
create policy clan_war_screenshots_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'clan-war-screenshots' and (select public.is_staff()));
drop policy if exists clan_war_screenshots_anon_visibility on storage.objects;
create policy clan_war_screenshots_anon_visibility on storage.objects as restrictive for select to anon
  using (bucket_id <> 'clan-war-screenshots' or exists (
    select 1 from public.clan_war_matches war
    where war.screenshot_path = name and war.published_at is not null
  ));
drop policy if exists clan_war_screenshots_member_visibility on storage.objects;
create policy clan_war_screenshots_member_visibility on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'clan-war-screenshots' or (select public.is_staff()) or exists (
    select 1 from public.clan_war_matches war
    where war.screenshot_path = name and war.published_at is not null
  ));
drop policy if exists clan_war_screenshots_staff_upload on storage.objects;
create policy clan_war_screenshots_staff_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'clan-war-screenshots' and (select public.is_staff()) and
    (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists clan_war_screenshots_staff_cleanup on storage.objects;
create policy clan_war_screenshots_staff_cleanup on storage.objects for delete to authenticated
  using (bucket_id = 'clan-war-screenshots' and (select public.is_staff()) and
    (storage.foldername(name))[1] = (select auth.uid())::text and not exists (
      select 1 from public.clan_war_matches war where war.screenshot_path = name
    ));

notify pgrst, 'reload schema';
commit;
