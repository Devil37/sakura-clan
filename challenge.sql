begin;
create schema if not exists sakura_challenge;
revoke all on schema sakura_challenge from public, anon, authenticated;

create table if not exists sakura_challenge.scores (
  period date not null, player uuid references public.profiles(id) on delete cascade,
  points integer not null check(points >= 0), active boolean not null,
  updated timestamptz not null default now(), editor uuid not null,
  primary key(period, player)
);
create table if not exists sakura_challenge.votes (
  period date not null, voter uuid references public.profiles(id) on delete cascade,
  nominee uuid not null references public.profiles(id) on delete cascade,
  primary key(period, voter), check(voter <> nominee)
);
create table if not exists sakura_challenge.results (
  period date primary key, board jsonb not null, winners jsonb not null,
  finished timestamptz not null default now(), editor uuid not null
);
revoke all on all tables in schema sakura_challenge from public, anon, authenticated;
alter table sakura_challenge.scores enable row level security;
alter table sakura_challenge.votes enable row level security;
alter table sakura_challenge.results enable row level security;

create table if not exists sakura_challenge.owner_account (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null
);
alter table sakura_challenge.owner_account enable row level security;
revoke all on sakura_challenge.owner_account from public, anon, authenticated;
-- Provision the single verified account UUID privately. No owner means no management.

create or replace function public.sakura_challenge_month(
  month_key text default null, action text default 'read', target uuid default null,
  score integer default null, confirmed boolean default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  today_month date := date_trunc('month', now() at time zone 'Europe/Moscow')::date;
  m date := today_month;
  actor uuid := auth.uid();
  admin_ok boolean := false;
  board jsonb;
  prizes jsonb;
  closed_at timestamptz;
  first_id uuid;
  second_id uuid;
  third_id uuid;
  can_vote boolean;
  choices jsonb;
begin
  if month_key is not null then
    if month_key !~ '^[1-9][0-9]{3}-(0[1-9]|1[012])$' then raise exception 'invalid_month'; end if;
    m := (month_key || '-01')::date;
  end if;
  if m > today_month then raise exception 'invalid_month'; end if;
  if actor is not null then
    admin_ok := coalesce(exists(select 1 from sakura_challenge.owner_account where user_id=actor)
      and public.sakura_can_write('regular'),false);
  end if;
  if action <> 'read' then
    if actor is null or not coalesce(public.sakura_can_write('regular'),false)
       or (action <> 'vote' and not admin_ok) then raise exception 'forbidden'; end if;
    perform pg_advisory_xact_lock(4031, m - date '2000-01-01');
  end if;
  select r.board,r.winners,r.finished into board,prizes,closed_at
    from sakura_challenge.results r where r.period=m;
  if closed_at is not null then
    if action not in ('read','finish') then raise exception 'closed'; end if;
  else
    if m < today_month - interval '1 month' and not exists(select from sakura_challenge.scores where period=m) then raise exception 'invalid_month'; end if;
    if action = 'save' then
      if not exists(select from public.profiles where id=target) then raise exception 'invalid_player'; end if;
      insert into sakura_challenge.scores values(m,target,score,confirmed,now(),actor)
      on conflict(period,player) do update set points=excluded.points,active=excluded.active,
        updated=excluded.updated,editor=excluded.editor;
    end if;
    -- Staff confirms current clan membership against the clan roster for this period.
    can_vote := exists(select from sakura_challenge.scores where period=m and player=actor and active)
      and coalesce(public.sakura_can_write('regular'),false);
    if action='vote' then
      if not can_vote or actor=target or not exists(
        select from sakura_challenge.scores where period=m and player=target and active and points>=50
      ) then raise exception 'invalid_vote'; end if;
      insert into sakura_challenge.votes values(m,actor,target)
        on conflict(period,voter) do update set nominee=excluded.nominee;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.nickname,
      'points',s.points,'updated',s.updated,'votes',(
        select count(*) from sakura_challenge.votes v join sakura_challenge.scores vs
          on vs.period=v.period and vs.player=v.voter and vs.active
        where v.period=m and v.nominee=s.player
      )) order by s.points desc,p.nickname,p.id),'[]'::jsonb)
      into board from sakura_challenge.scores s join public.profiles p on p.id=s.player
      where s.period=m and s.active;
    if action='finish' then
      if m>=today_month then raise exception 'too_early'; end if;
      if (select count(*) from jsonb_array_elements(board) b where (b->>'points')::int>=50)<3
        then raise exception 'too_few'; end if;
      -- Random tie breaks and a uniform draw without replacement.
      select (b->>'id')::uuid into first_id from jsonb_array_elements(board) b
        order by (b->>'points')::int desc,gen_random_uuid() limit 1;
      select (b->>'id')::uuid into second_id from jsonb_array_elements(board) b
        where (b->>'id')::uuid<>first_id and (b->>'points')::int>=50 and (b->>'votes')::int>0
        order by (b->>'votes')::int desc,gen_random_uuid() limit 1;
      if second_id is null then raise exception 'no_votes'; end if;
      select (b->>'id')::uuid into third_id from jsonb_array_elements(board) b
        where (b->>'id')::uuid not in (first_id,second_id) and (b->>'points')::int>=50
        order by gen_random_uuid() limit 1;
      prizes := jsonb_build_array(first_id,second_id,third_id);
      closed_at := now();
      insert into sakura_challenge.results values(m,board,prizes,closed_at,actor);
    elsif admin_ok then
      select jsonb_agg(jsonb_build_object('id',p.id,'name',p.nickname,
        'points',s.points,'active',s.active) order by p.nickname,p.id)
        into choices from public.profiles p left join sakura_challenge.scores s on s.player=p.id and s.period=m;
    end if;
  end if;
  return jsonb_build_object('month',to_char(m,'YYYY-MM'),'current',to_char(today_month,'YYYY-MM'),
    'previous',to_char(today_month-interval '1 month','YYYY-MM'),
    'board',board,'prizes',prizes,'finished',closed_at,'admin',admin_ok,'choices',choices,
    'canVote',closed_at is null and can_vote,'vote',(select nominee from sakura_challenge.votes where period=m and voter=actor),
    'pending',(select jsonb_agg(to_char(q.period,'YYYY-MM') order by q.period desc) from (
      select period from sakura_challenge.scores except select period from sakura_challenge.results
    ) q),
    'history',(select jsonb_agg(to_char(period,'YYYY-MM') order by period desc) from sakura_challenge.results));
end; $$;
revoke all on function public.sakura_challenge_month(text,text,uuid,integer,boolean) from public;
grant execute on function public.sakura_challenge_month(text,text,uuid,integer,boolean) to anon, authenticated;
commit;
