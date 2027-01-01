create table public.hana_anime_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  anime_id text not null,
  episode double precision not null,
  entry jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, anime_id, episode)
);
alter table public.hana_anime_history enable row level security;
create policy "manage own history" on public.hana_anime_history
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
revoke all on public.hana_anime_history from anon;
grant select, insert, update, delete on public.hana_anime_history to authenticated, service_role;
alter publication supabase_realtime add table public.hana_anime_history;
