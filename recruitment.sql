begin;

create table if not exists public.sakura_recruitment (
  id smallint primary key default 1 check (id = 1),
  is_open boolean not null default true,
  requirements text not null default '' check (char_length(requirements) <= 1500)
);
insert into public.sakura_recruitment (id) values (1) on conflict do nothing;
alter table public.sakura_recruitment enable row level security;
revoke all on public.sakura_recruitment from public, anon, authenticated;
grant select on public.sakura_recruitment to anon, authenticated;
grant update (is_open, requirements) on public.sakura_recruitment to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and
      tablename = 'sakura_recruitment' and policyname = 'sakura_recruitment_read') then
    create policy sakura_recruitment_read on public.sakura_recruitment
      for select to anon, authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and
      tablename = 'sakura_recruitment' and policyname = 'sakura_recruitment_staff_update') then
    create policy sakura_recruitment_staff_update on public.sakura_recruitment
      for update to authenticated
      using ((select public.is_staff()) and (select public.sakura_can_write('regular')))
      with check ((select public.is_staff()) and (select public.sakura_can_write('regular')));
  end if;
end;
$$;

create or replace function public.sakura_guard_recruitment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  accepts_applications boolean;
begin
  select is_open into accepts_applications
    from public.sakura_recruitment where id = 1 for share;
  if accepts_applications is distinct from true then
    raise exception using errcode = 'P0001', message = 'sakura_recruitment_closed';
  end if;
  return new;
end;
$$;
revoke all on function public.sakura_guard_recruitment() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'sakura_guard_recruitment' and
      tgrelid = 'public.clan_applications'::regclass and not tgisinternal) then
    create trigger sakura_guard_recruitment
      before insert on public.clan_applications
      for each row execute function public.sakura_guard_recruitment();
  end if;
end;
$$;

commit;
