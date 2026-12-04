begin;

alter table public.profiles
  add column if not exists rpo_player_id text
  constraint profiles_rpo_player_id_format
  check (rpo_player_id is null or rpo_player_id ~ '^[1-9][0-9]{0,17}$');

grant select (rpo_player_id) on table public.profiles to anon, authenticated;
grant update (rpo_player_id) on table public.profiles to authenticated;

notify pgrst, 'reload schema';
commit;
