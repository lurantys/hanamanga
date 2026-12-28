-- Anime and movie accounts: the same data the manga side syncs, in its own tables.
-- Safe to re-run.

create table if not exists public.hana_anime_library (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  anime_id text not null,
  anime jsonb not null,
  added_at bigint not null,
  library_status text not null default 'to_watch'
    check (library_status in ('to_watch', 'watching', 'finished')),
  -- AniList / MyAnimeList sync state, written only by the server.
  provider_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, anime_id)
);

-- Continue watching: one row per title.
create table if not exists public.hana_anime_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  anime_id text not null,
  title text not null,
  cover_url text,
  format text,
  episodes integer,
  episode double precision not null,
  fraction double precision not null default 0,
  seconds integer not null default 0,
  updated_at bigint not null,
  created_at timestamptz not null default now(),
  unique (user_id, anime_id)
);

-- Every episode started or watched. fraction 1 = watched; seconds = where to resume.
create table if not exists public.hana_anime_watched (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  anime_id text not null,
  episode double precision not null,
  fraction double precision not null,
  seconds integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, anime_id, episode)
);

-- Player preferences that make sense on every device.
create table if not exists public.hana_anime_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  settings jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id)
);

do $$
declare
  _table text;
begin
  foreach _table in array array[
    'hana_anime_library', 'hana_anime_progress', 'hana_anime_watched', 'hana_anime_settings'
  ]
  loop
    execute format('alter table public.%I enable row level security', _table);
    execute format('drop policy if exists "users read own rows" on public.%I', _table);
    execute format('drop policy if exists "users write own rows" on public.%I', _table);
    execute format('drop policy if exists "users update own rows" on public.%I', _table);
    execute format('drop policy if exists "users delete own rows" on public.%I', _table);
    execute format('create policy "users read own rows" on public.%I
      for select to authenticated using ((select auth.uid()) = user_id)', _table);
    execute format('create policy "users write own rows" on public.%I
      for insert to authenticated with check ((select auth.uid()) = user_id)', _table);
    execute format('create policy "users update own rows" on public.%I
      for update to authenticated using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id)', _table);
    execute format('create policy "users delete own rows" on public.%I
      for delete to authenticated using ((select auth.uid()) = user_id)', _table);
    -- An expired sign-in must fail, not look like an account with empty lists.
    execute format('revoke all on public.%I from anon', _table);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', _table);
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = _table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', _table);
    end if;
  end loop;
end $$;
