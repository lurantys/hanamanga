import { aniListWaitMs, assertNotRateLimited, fetchAniListViewerId, noteRateLimit } from "@/lib/anilist";
import { getMalAccessToken, malEnabled, type OAuthRow, type ProviderSyncResult } from "@/lib/provider-sync";
import { createClient } from "@/lib/supabase/server";
import { SLIM_FIELDS, toAnime, type RawAnime } from "./anilist";
import type { WatchStatus } from "./storage";
import { slimAnime, type Anime } from "./types";

/** Two-way sync of the anime list with AniList and MyAnimeList. */

type Provider = "anilist" | "mal";
type LinkState = {
  /** What the provider had last time, in its own words. */
  status?: string;
  progress?: number;
  /** The provider refused the title, or the user removed it there: leave it alone. */
  error?: string;
};
type Row = {
  anime_id: string;
  anime: Anime;
  added_at: number;
  library_status: WatchStatus;
  provider_state: Partial<Record<Provider, LinkState>>;
};
type Entry = { id: number; status: string; progress: number; anime?: Anime };

const LIBRARY = "hana_anime_library";
const RANK: Record<WatchStatus, number> = { to_watch: 0, watching: 1, finished: 2 };

/** Paused, dropped and rewatching have no match here, so they stay as they are there until the title moves here. */
export const toLocal = (status?: string): WatchStatus => {
  switch (status?.toLowerCase()) {
    case "completed": case "repeating": return "finished";
    case "current": case "watching": case "paused": case "on_hold": return "watching";
    default: return "to_watch";
  }
};
const TO_PROVIDER: Record<Provider, Record<WatchStatus, string>> = {
  anilist: { to_watch: "PLANNING", watching: "CURRENT", finished: "COMPLETED" },
  mal: { to_watch: "plan_to_watch", watching: "watching", finished: "completed" },
};

/** The status after hearing from the provider: whoever changed it since last time wins. */
export function mergeStatus(local: WatchStatus, last: string | undefined, now: string): WatchStatus {
  const remote = toLocal(now);
  // First time both know the title: keep whichever is further along.
  if (last === undefined) return RANK[remote] > RANK[local] ? remote : local;
  return local !== toLocal(last) || last === now ? local : remote;
}

/** What to send, or null when the provider is up to date. Progress is never lowered. */
export function outgoing(provider: Provider, status: WatchStatus, watched: number, link?: LinkState) {
  const newStatus = !link || toLocal(link.status) !== status ? TO_PROVIDER[provider][status] : null;
  const newProgress = watched > (link?.progress ?? 0) ? watched : null;
  return newStatus || newProgress !== null ? { status: newStatus ?? link!.status!, progress: newProgress, statusChanged: newStatus !== null } : null;
}

/* ---------- AniList ---------- */

class Refused extends Error {}

async function anilist<T>(token: string | null, query: string, variables: Record<string, unknown>): Promise<T> {
  assertNotRateLimited();
  const res = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }), "User-Agent": "Hana/1.0" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 429) noteRateLimit(res);
  const json = (await res.json().catch(() => null)) as { data?: T; errors?: { message?: string }[] } | null;
  if (res.status === 400 || res.status === 404) throw new Refused(json?.errors?.[0]?.message ?? `AniList ${res.status}`);
  if (!res.ok || json?.errors?.length || !json?.data) throw new Error(json?.errors?.[0]?.message ?? `AniList ${res.status}`);
  return json.data;
}

type AniListEntry = { status?: string | null; progress?: number | null; media?: RawAnime | null };

async function anilistEntries(token: string): Promise<Entry[]> {
  const userId = await fetchAniListViewerId(token);
  const data = await anilist<{ MediaListCollection?: { lists?: { entries?: AniListEntry[] | null }[] | null } | null }>(token, /* GraphQL */ `
    query AnimeLists($userId: Int) {
      MediaListCollection(userId: $userId, type: ANIME) {
        lists { entries { status progress media { ${SLIM_FIELDS} isAdult } } }
      }
    }`, { userId });
  if (!data.MediaListCollection) throw new Error("AniList returned no list");
  // A title in a custom list is listed twice.
  const entries = new Map<number, Entry>();
  for (const { status, progress, media } of data.MediaListCollection.lists?.flatMap((list) => list.entries ?? []) ?? []) {
    if (media) entries.set(media.id, { id: media.id, status: status ?? "PLANNING", progress: progress ?? 0, anime: media.isAdult ? undefined : slimAnime(toAnime(media)) });
  }
  return [...entries.values()];
}

const saveToAniList = (token: string, mediaId: number, status: string, progress: number | null) =>
  anilist(token, /* GraphQL */ `
    mutation ($mediaId: Int, $status: MediaListStatus, $progress: Int) {
      SaveMediaListEntry(mediaId: $mediaId, status: $status, progress: $progress) { id }
    }`, { mediaId, status, ...(progress !== null && { progress }) });

/** AniList's details for these ids, fifty per request. Adult titles are left out. */
async function lookUp(by: "id_in" | "idMal_in", ids: number[]): Promise<Anime[]> {
  const found: Anime[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const data = await anilist<{ Page?: { media?: RawAnime[] | null } }>(null, /* GraphQL */ `
      query AnimeLookup($ids: [Int]) { Page(perPage: 50) { media(${by}: $ids, type: ANIME, isAdult: false) { ${SLIM_FIELDS} } } }`,
    { ids: ids.slice(i, i + 50) });
    found.push(...(data.Page?.media ?? []).map((media) => slimAnime(toAnime(media))));
  }
  return found;
}

/* ---------- MyAnimeList ---------- */

async function mal(token: string, url: string, body?: URLSearchParams): Promise<unknown> {
  const res = await fetch(url, {
    method: body ? "PATCH" : "GET", body,
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 400 || res.status === 404) throw new Refused(`MAL ${res.status}`);
  if (!res.ok) throw new Error(`MAL ${res.status}`);
  return res.json();
}

type MalPage = {
  data?: { node?: { id?: number }; list_status?: { status?: string; num_episodes_watched?: number } }[];
  paging?: { next?: string };
};

async function malEntries(token: string): Promise<Entry[]> {
  const entries: Entry[] = [];
  // Without nsfw=true MAL leaves titles out, which would look like the user removed them.
  let next: string | undefined = "https://api.myanimelist.net/v2/users/@me/animelist?fields=list_status&nsfw=true&limit=500";
  for (let pages = 0; next; pages++) {
    if (pages === 20) throw new Error("MAL list is too long");
    const page = (await mal(token, next)) as MalPage;
    for (const { node, list_status: status } of page.data ?? []) {
      if (node?.id) entries.push({ id: node.id, status: status?.status ?? "plan_to_watch", progress: status?.num_episodes_watched ?? 0 });
    }
    next = page.paging?.next;
  }
  return entries;
}

const saveToMal = (token: string, id: number, status: string, progress: number | null) =>
  mal(token, `https://api.myanimelist.net/v2/anime/${id}/my_list_status`,
    new URLSearchParams({ status, ...(progress !== null && { num_watched_episodes: String(progress) }) }));

/* ---------- the account ---------- */

type Db = Awaited<ReturnType<typeof createClient>>;

/** Every row, past the API's limit of 1000 a request. */
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as T[]));
    if (((data as T[] | null)?.length ?? 0) < 1000) return rows;
  }
}

const readLibrary = (db: Db, userId: string) => readAll<Row>((from, to) => db.from(LIBRARY)
  .select("anime_id, anime, added_at, library_status, provider_state").eq("user_id", userId).order("anime_id").range(from, to));

async function readWatched(db: Db, userId: string): Promise<Map<string, number>> {
  const rows = await readAll<{ anime_id: string; episode: number }>((from, to) => db.from("hana_anime_watched")
    .select("anime_id, episode").eq("user_id", userId).gte("fraction", 0.9).order("anime_id").order("episode").range(from, to));
  const last = new Map<string, number>();
  for (const { anime_id, episode } of rows) last.set(anime_id, Math.max(last.get(anime_id) ?? 0, Math.floor(episode)));
  return last;
}

async function setLink(db: Db, userId: string, row: Row, provider: Provider, link: LinkState) {
  row.provider_state = { ...row.provider_state, [provider]: link };
  const { error } = await db.from(LIBRARY).update({ provider_state: row.provider_state }).eq("user_id", userId).eq("anime_id", row.anime_id);
  if (error) throw new Error(error.message);
}

const providerId = (provider: Provider, anime: Anime) => (provider === "anilist" ? anime.id : anime.idMal) || null;

async function pull(db: Db, userId: string, provider: Provider, entries: Entry[]) {
  const library = await readLibrary(db, userId);
  const byId = new Map(library.map((row) => [row.anime_id, row]));
  const byProviderId = new Map(library.map((row) => [providerId(provider, row.anime), row]));
  const missing = entries.filter((e) => !e.anime && !byProviderId.has(e.id) && e.status !== "dropped").map((e) => e.id);
  const described = new Map((missing.length && provider === "mal" ? await lookUp("idMal_in", missing) : []).map((anime) => [anime.idMal, anime]));

  const upserts: (Row & { user_id: string })[] = [];
  const listed = new Set<string>();
  let unmatched = 0;
  const now = Date.now();
  for (const entry of entries) {
    const anime = entry.anime ?? described.get(entry.id);
    const row = byProviderId.get(entry.id) ?? (anime && byId.get(anime.key));
    if (listed.has(row?.anime_id ?? anime?.key ?? "")) continue;
    if (row) {
      listed.add(row.anime_id);
      const last = row.provider_state[provider];
      const status = mergeStatus(row.library_status, last?.status, entry.status);
      if (status === row.library_status && last?.status === entry.status && last.progress === entry.progress) continue;
      upserts.push({
        ...row, user_id: userId, library_status: status,
        provider_state: { ...row.provider_state, [provider]: { status: entry.status, progress: entry.progress } },
      });
    } else if (entry.status.toLowerCase() === "dropped") {
      continue; // nothing to watch here
    } else if (anime) {
      listed.add(anime.key);
      upserts.push({
        user_id: userId, anime_id: anime.key, anime, added_at: now - upserts.length, library_status: toLocal(entry.status),
        provider_state: { [provider]: { status: entry.status, progress: entry.progress } },
      });
    } else if (provider === "mal") unmatched++; // AniList only leaves out adult titles
  }
  for (let i = 0; i < upserts.length; i += 200) {
    const { error } = await db.from(LIBRARY).upsert(upserts.slice(i, i + 200), { onConflict: "user_id,anime_id" });
    if (error) throw new Error(error.message);
  }

  // Linked before and gone from the provider: removed there.
  const other: Provider = provider === "anilist" ? "mal" : "anilist";
  const gone = library.filter((row) => row.provider_state[provider] && !row.provider_state[provider].error && !listed.has(row.anime_id));
  const removed = gone.filter((row) => !row.provider_state[other]).map((row) => row.anime_id);
  for (const row of gone) if (row.provider_state[other]) await setLink(db, userId, row, provider, { error: "removed remotely" });
  for (let i = 0; i < removed.length; i += 200) {
    const { error } = await db.from(LIBRARY).delete().eq("user_id", userId).in("anime_id", removed.slice(i, i + 200));
    if (error) throw new Error(error.message);
  }
  return { pulled: upserts.length, removed: removed.length, unmatched: unmatched || undefined };
}

/** AniList allows 30 requests a minute for the whole site. The rest goes out with the next sync. */
const MAX_SAVES: Record<Provider, number> = { anilist: 12, mal: 60 };

async function push(db: Db, userId: string, provider: Provider, token: string) {
  const [library, watched] = await Promise.all([readLibrary(db, userId), readWatched(db, userId)]);
  const save = provider === "anilist" ? saveToAniList : saveToMal;
  const result = { additions: 0, progressUpdates: 0, statusUpdates: 0 };
  let saves = 0;
  for (const row of library) {
    const id = providerId(provider, row.anime);
    const link = row.provider_state[provider];
    if (!id || link?.error) continue;
    const total = row.anime.episodes ?? 0;
    const seen = row.library_status === "finished" && total ? total : watched.get(row.anime_id) ?? 0;
    const next = outgoing(provider, row.library_status, total ? Math.min(seen, total) : seen, link);
    if (!next) continue;
    if (saves++ === MAX_SAVES[provider] || (provider === "anilist" && aniListWaitMs())) break;
    try {
      await save(token, id, next.status, next.progress);
    } catch (error) {
      // Anything else would fail for the next title too.
      if (!(error instanceof Refused)) throw error;
      if (!link) await setLink(db, userId, row, provider, { error: error.message.slice(0, 200) });
      continue;
    }
    await setLink(db, userId, row, provider, { status: next.status, progress: next.progress ?? link?.progress ?? 0 });
    if (!link) result.additions++;
    else {
      if (next.statusChanged) result.statusUpdates++;
      if (next.progress !== null) result.progressUpdates++;
    }
  }
  return result;
}

/** Titles saved before MAL ids were stored get theirs now. */
async function addMalIds(db: Db, userId: string) {
  const rows = (await readLibrary(db, userId)).filter((row) => row.anime.idMal === undefined && row.anime.id);
  if (!rows.length) return;
  const found = new Map((await lookUp("id_in", rows.map((row) => row.anime.id))).map((anime) => [anime.id, anime.idMal ?? null]));
  for (const row of rows) {
    const { error } = await db.from(LIBRARY).update({ anime: { ...row.anime, idMal: found.get(row.anime.id) ?? null } })
      .eq("user_id", userId).eq("anime_id", row.anime_id);
    if (error) throw new Error(error.message);
  }
}

async function syncAll(userId: string): Promise<ProviderSyncResult[]> {
  const db = await createClient();
  const { data } = await db.from("hana_oauth").select("user_id, provider, access_token, refresh_token, expires_at").eq("user_id", userId);
  const accounts = (data ?? []) as OAuthRow[];
  const results: ProviderSyncResult[] = [];
  // AniList first, so MAL follows it when both changed.
  for (const provider of ["anilist", "mal"] as const) {
    const account = accounts.find((row) => row.provider === provider);
    if (!account || (provider === "mal" && !malEnabled())) continue;
    const result: ProviderSyncResult = { provider, additions: 0, progressUpdates: 0, statusUpdates: 0, pulled: 0, removed: 0 };
    results.push(result);
    try {
      const token = provider === "mal" ? await getMalAccessToken(userId, account) : account.access_token;
      if (provider === "mal") await addMalIds(db, userId);
      const entries = provider === "mal" ? await malEntries(token) : await anilistEntries(token);
      Object.assign(result, await pull(db, userId, provider, entries));
      Object.assign(result, await push(db, userId, provider, token));
    } catch (error) {
      console.error(`[anime provider-sync] ${provider} failed`, error);
      result.error = error instanceof Error ? error.message : "sync failed";
    }
  }
  return results;
}

const running = new Map<string, Promise<ProviderSyncResult[]>>();

export function syncAnimeProviders(userId: string): Promise<ProviderSyncResult[]> {
  const current = running.get(userId);
  if (current) return current;
  const task = syncAll(userId).finally(() => running.delete(userId));
  running.set(userId, task);
  return task;
}

/** One result per provider for the account page. */
export function combineResults(manga: ProviderSyncResult[], anime: ProviderSyncResult[]): ProviderSyncResult[] {
  return manga.map((a) => {
    const b = anime.find((result) => result.provider === a.provider);
    if (!b) return a;
    const unmatched = (a.unmatched ?? 0) + (b.unmatched ?? 0);
    return {
      provider: a.provider,
      additions: a.additions + b.additions, progressUpdates: a.progressUpdates + b.progressUpdates,
      statusUpdates: a.statusUpdates + b.statusUpdates, pulled: a.pulled + b.pulled, removed: a.removed + b.removed,
      unmatched: unmatched || undefined,
      error: [a.error, b.error && `anime: ${b.error}`].filter(Boolean).join("; ") || undefined,
    };
  });
}
