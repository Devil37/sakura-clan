begin;

alter table public.profiles add column if not exists game_role text
  check (game_role is null or game_role in ('rifler', 'sniper', 'entry', 'support', 'universal'));
grant select (game_role) on public.profiles to anon, authenticated;
grant update (game_role) on public.profiles to authenticated;

create table if not exists public.sakura_player_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade default auth.uid(),
  time_zone text check (time_zone is null or length(time_zone) between 1 and 100),
  notify_applications boolean not null default true,
  notify_awards boolean not null default true,
  follow_news boolean not null default false,
  follow_tournaments boolean not null default false,
  follow_wars boolean not null default false,
  feed_seen_at timestamptz not null default now()
);
alter table public.sakura_player_settings enable row level security;
revoke all on public.sakura_player_settings from public, anon, authenticated;
grant select, insert, update on public.sakura_player_settings to authenticated;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and
    tablename = 'sakura_player_settings' and policyname = 'sakura_settings_owner') then
    create policy sakura_settings_owner on public.sakura_player_settings for all to authenticated
      using (user_id = (select auth.uid()))
      with check (user_id = (select auth.uid()) and (select public.sakura_can_write('regular')));
  end if;
end;
$$;

create or replace function public.sakura_clan_feed()
returns table (title text, category text, created_at timestamptz, href text, unread boolean, unread_count bigint)
language sql stable set search_path = '' as $$
  with settings as (
    select s.* from public.sakura_player_settings s where s.user_id = auth.uid()
  ), events as (
    select n.title::text, n.category::text, n.created_at, '#news'::text as href,
      n.created_at > s.feed_seen_at as unread
    from settings s cross join public.clan_news n
    where (n.category = 'Турнир' and s.follow_tournaments)
      or (n.category <> 'Турнир' and s.follow_news)
    union all
    select 'Сакура ' || w.sakura_score || ':' || w.opponent_score || ' ' || w.opponent,
      'Клановые войны', w.published_at, '#wars/' || w.id,
      w.published_at > s.feed_seen_at
    from settings s cross join public.clan_war_matches w
    where s.follow_wars and w.published_at is not null
  )
  select e.*, count(*) filter (where e.unread) over ()
  from events e order by e.created_at desc, e.href, e.title limit 20;
$$;
revoke all on function public.sakura_clan_feed() from public, anon;
grant execute on function public.sakura_clan_feed() to authenticated;

create or replace function public.sakura_war_medals(target uuid)
returns table (code text, awarded_at timestamptz)
language sql stable set search_path = '' as $$
  with games as (
    select w.id, w.published_at,
      max((entry->>'kills')::integer) as kills
    from public.clan_war_matches w
    cross join lateral jsonb_array_elements(w.players) entry
    where w.published_at is not null
      and w.players @> jsonb_build_array(jsonb_build_object('team', 'sakura', 'profile_id', target::text))
      and entry->>'team' = 'sakura' and entry->>'profile_id' = target::text
    group by w.id, w.published_at
  ), ranked as (
    select g.*, row_number() over (order by g.published_at, g.id) as game from games g
  )
  select 'first_war'::text, r.published_at from ranked r where r.game = 1
  union all select 'ten_wars', r.published_at from ranked r where r.game = 10
  union all select 'twenty_kills', min(r.published_at) from ranked r where r.kills >= 20 having count(*) > 0;
$$;
revoke all on function public.sakura_war_medals(uuid) from public;
grant execute on function public.sakura_war_medals(uuid) to anon, authenticated;

create or replace function public.sakura_set_player_rpo(target uuid, player_id text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not public.sakura_can_moderate() then
    raise exception using errcode = '42501', message = 'sakura_staff_required';
  end if;
  if player_id is not null and player_id !~ '^[1-9][0-9]{0,17}$' then
    raise exception using errcode = '23514', message = 'invalid_rpo_player_id';
  end if;
  update public.profiles p set rpo_player_id = player_id where p.id = target;
  if not found then raise exception using errcode = 'P0002', message = 'profile_not_found'; end if;
  insert into public.sakura_moderation_log (actor_id, user_id, action, reason)
  values (auth.uid(), target, 'edit_profile', 'Изменена привязка RPO Fire');
  return player_id;
end;
$$;
revoke all on function public.sakura_set_player_rpo(uuid, text) from public, anon;
grant execute on function public.sakura_set_player_rpo(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
