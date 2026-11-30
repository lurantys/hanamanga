-- Performance and hardening fixes from the Supabase advisors (2026-11-30).
--
-- 1. Wrap auth.uid() in a sub-select so Postgres evaluates it once per query
--    instead of once per row (lint auth_rls_initplan), and scope the per-user
--    policies to the authenticated role (anon can never match them anyway).
-- 2. Drop the "service role write" policies: service_role bypasses RLS, so they
--    only added a second permissive SELECT policy to evaluate on every read.
-- 3. Pin the search_path of the search-vector trigger function.

drop policy if exists "users read own library" on public.hana_library;
drop policy if exists "users write own library" on public.hana_library;
drop policy if exists "users update own library" on public.hana_library;
drop policy if exists "users delete own library" on public.hana_library;
create policy "users read own library" on public.hana_library
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "users write own library" on public.hana_library
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "users update own library" on public.hana_library
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "users delete own library" on public.hana_library
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "users read own progress" on public.hana_progress;
drop policy if exists "users write own progress" on public.hana_progress;
drop policy if exists "users update own progress" on public.hana_progress;
drop policy if exists "users delete own progress" on public.hana_progress;
create policy "users read own progress" on public.hana_progress
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "users write own progress" on public.hana_progress
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "users update own progress" on public.hana_progress
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "users delete own progress" on public.hana_progress
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "users read own read state" on public.hana_read_state;
drop policy if exists "users write own read state" on public.hana_read_state;
drop policy if exists "users update own read state" on public.hana_read_state;
drop policy if exists "users delete own read state" on public.hana_read_state;
create policy "users read own read state" on public.hana_read_state
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "users write own read state" on public.hana_read_state
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "users update own read state" on public.hana_read_state
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "users delete own read state" on public.hana_read_state
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "users read own settings" on public.hana_reader_settings;
drop policy if exists "users write own settings" on public.hana_reader_settings;
drop policy if exists "users update own settings" on public.hana_reader_settings;
drop policy if exists "users delete own settings" on public.hana_reader_settings;
create policy "users read own settings" on public.hana_reader_settings
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "users write own settings" on public.hana_reader_settings
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "users update own settings" on public.hana_reader_settings
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "users delete own settings" on public.hana_reader_settings
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "users read own scanlator prefs" on public.hana_scanlator_preference;
drop policy if exists "users write own scanlator prefs" on public.hana_scanlator_preference;
drop policy if exists "users update own scanlator prefs" on public.hana_scanlator_preference;
drop policy if exists "users delete own scanlator prefs" on public.hana_scanlator_preference;
create policy "users read own scanlator prefs" on public.hana_scanlator_preference
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "users write own scanlator prefs" on public.hana_scanlator_preference
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "users update own scanlator prefs" on public.hana_scanlator_preference
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "users delete own scanlator prefs" on public.hana_scanlator_preference
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "users read own oauth" on public.hana_oauth;
drop policy if exists "users write own oauth" on public.hana_oauth;
drop policy if exists "users update own oauth" on public.hana_oauth;
drop policy if exists "users delete own oauth" on public.hana_oauth;
create policy "users read own oauth" on public.hana_oauth
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "users write own oauth" on public.hana_oauth
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "users update own oauth" on public.hana_oauth
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "users delete own oauth" on public.hana_oauth
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "service role write manga" on public.hana_manga;
drop policy if exists "service role write manga sources" on public.hana_manga_sources;

alter function public.update_hana_manga_search_vector() set search_path = '';
