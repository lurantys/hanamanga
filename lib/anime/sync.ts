import { createClient } from "../supabase/client";
import { DEFAULTS, type PlayerPrefs } from "./player-prefs";
import {
  accountKey, claimLocalLists, FINISHED, HISTORY, type HistoryEntry, forgetAccount, LIBRARY, PLAYER, PROGRESS, read, setAnimeAccount, subscribe,
  WATCHED, watchStatusOf, write, type ProgressEntry, type SavedAnime, type WatchedLists, type WatchStatus,
} from "./storage";
import type { Anime } from "./types";
import { isAnimeUnlocked } from "./unlocked";

/**
 * Keeps the anime lists in this browser and in the account the same.
 *
 * For every row it remembers a fingerprint of the version both sides last agreed
 * on. That tells who changed what: a row missing here but still agreed on was
 * removed here, and one missing in the account was removed on another device.
 */

type Row = Record<string, unknown>;
/** null means the row is gone. */
type Changes = Map<string, Row | null>;
type Table = {
  name: string;
  columns: string[];
  /** Columns that tell a user's rows apart. */
  id: string[];
  read: (userId: string) => Row[];
  /** False when the browser could not store it. */
  apply: (userId: string, changes: Changes) => boolean;
  /** Both sides changed the same row: whether to keep the one from this browser. */
  keepLocal: (local: Row, remote: Row) => boolean;
};

const round = (value: number) => Math.round(value * 10_000) / 10_000;
const RANK: Record<WatchStatus, number> = { to_watch: 0, watching: 1, finished: 2 };

const library: Table = {
  name: "hana_anime_library",
  columns: ["anime_id", "anime", "added_at", "library_status"],
  id: ["anime_id"],
  read(userId) {
    const finished = read<Record<string, number>>(accountKey(FINISHED, userId), {});
    const started = new Set(read<ProgressEntry[]>(accountKey(PROGRESS, userId), []).map((p) => p.animeKey));
    return read<SavedAnime[]>(accountKey(LIBRARY, userId), []).map((saved) => {
      const { addedAt, watchStatus, ...anime } = saved;
      void watchStatus;
      return {
        anime_id: anime.key, anime, added_at: addedAt ?? 0,
        library_status: watchStatusOf(saved, Boolean(finished[anime.key]), started.has(anime.key)),
      };
    });
  },
  apply(userId, changes) {
    const finished = { ...read<Record<string, number>>(accountKey(FINISHED, userId), {}) };
    const saved = read<SavedAnime[]>(accountKey(LIBRARY, userId), []).filter((a) => !changes.has(a.key));
    for (const [key, row] of changes) {
      if (row?.library_status === "finished") finished[key] ??= Date.now();
      else delete finished[key];
      if (row) saved.push({ ...(row.anime as Anime), key, addedAt: row.added_at as number, watchStatus: row.library_status as WatchStatus });
    }
    saved.sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
    return write(accountKey(FINISHED, userId), finished) && write(accountKey(LIBRARY, userId), saved);
  },
  keepLocal: (local, remote) => RANK[local.library_status as WatchStatus] > RANK[remote.library_status as WatchStatus],
};

const progress: Table = {
  name: "hana_anime_progress",
  columns: ["anime_id", "title", "cover_url", "format", "episodes", "episode", "fraction", "seconds", "updated_at"],
  id: ["anime_id"],
  read: (userId) => read<ProgressEntry[]>(accountKey(PROGRESS, userId), []).map((p) => ({
    anime_id: p.animeKey, title: p.title, cover_url: p.coverUrl ?? null, format: p.format ?? null, episodes: p.episodes ?? null,
    episode: p.episode, fraction: round(p.fraction), seconds: Math.round(p.seconds), updated_at: p.updatedAt,
  })),
  apply(userId, changes) {
    const list = read<ProgressEntry[]>(accountKey(PROGRESS, userId), []).filter((p) => !changes.has(p.animeKey));
    for (const [animeKey, row] of changes) {
      if (row) list.push({
        animeKey, title: row.title as string, coverUrl: row.cover_url as string | null, format: row.format as string | null,
        episodes: row.episodes as number | null, episode: row.episode as number, fraction: row.fraction as number,
        seconds: row.seconds as number, updatedAt: row.updated_at as number,
      });
    }
    return write(accountKey(PROGRESS, userId), list.sort((a, b) => b.updatedAt - a.updatedAt));
  },
  keepLocal: (local, remote) => (local.updated_at as number) > (remote.updated_at as number),
};

const history: Table = {
  name: "hana_anime_history",
  columns: ["anime_id", "episode", "entry"],
  id: ["anime_id", "episode"],
  read: (userId) => read<HistoryEntry[]>(accountKey(HISTORY, userId), []).map((entry) => ({
    anime_id: entry.animeKey, episode: entry.episode, entry,
  })),
  apply(userId, changes) {
    const key = accountKey(HISTORY, userId);
    const list = read<HistoryEntry[]>(key, []).filter((item) => !changes.has(JSON.stringify([item.animeKey, item.episode])));
    for (const row of changes.values()) if (row) list.push(row.entry as HistoryEntry);
    return write(key, list.sort((a, b) => b.updatedAt - a.updatedAt));
  },
  keepLocal: (local, remote) => (local.entry as HistoryEntry).updatedAt > (remote.entry as HistoryEntry).updatedAt,
};

const watched: Table = {
  name: "hana_anime_watched",
  columns: ["anime_id", "episode", "fraction", "seconds"],
  id: ["anime_id", "episode"],
  read: (userId) => Object.entries(read<WatchedLists>(accountKey(WATCHED, userId), {})).flatMap(([key, episodes]) =>
    Object.entries(episodes)
      // Marked as unwatched: the same as never started.
      .filter(([, { f, s }]) => f > 0 || s > 0)
      .map(([episode, { f, s }]) => ({ anime_id: key, episode: Number(episode), fraction: round(f), seconds: f >= 1 ? 0 : Math.round(s) }))),
  apply(userId, changes) {
    const all = { ...read<WatchedLists>(accountKey(WATCHED, userId), {}) };
    const copied = new Set<string>();
    for (const [id, row] of changes) {
      const [key, episode] = JSON.parse(id) as [string, number];
      if (!copied.has(key)) { all[key] = { ...all[key] }; copied.add(key); }
      if (row) all[key][episode] = { f: row.fraction as number, s: row.seconds as number };
      else delete all[key][episode];
    }
    return write(accountKey(WATCHED, userId), all);
  },
  keepLocal: (local, remote) => local.fraction === remote.fraction
    ? (local.seconds as number) > (remote.seconds as number) : (local.fraction as number) > (remote.fraction as number),
};

/** Volume, picture quality and upscaling depend on the device, so they stay on it. */
const SHARED_PREFS = ["speed", "track", "audioLanguage", "source", "subtitles", "style", "autoplayNext", "autoSkip", "historyPaused"] as const;

const settings: Table = {
  name: "hana_anime_settings",
  columns: ["settings"],
  id: [],
  read(userId) {
    const stored = read<Partial<PlayerPrefs> | null>(accountKey(PLAYER, userId), null);
    if (!stored) return [];
    const prefs = { ...DEFAULTS, ...stored };
    return [{ settings: Object.fromEntries(SHARED_PREFS.map((name) => [name, prefs[name]])) }];
  },
  apply(userId, changes) {
    const key = accountKey(PLAYER, userId);
    for (const row of changes.values()) {
      if (row) return write(key, { ...(read<object | null>(key, null) ?? read<object | null>(PLAYER, null)), ...(row.settings as object) });
    }
    return true;
  },
  keepLocal: () => false,
};

const TABLES = [library, progress, watched, settings, history];

/* ---------- fingerprints ---------- */

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical)}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}:${canonical(v)}`)}}`;
}

/** Short enough to keep one for every episode (cyrb53). */
function fingerprint(table: Table, row: Row): string {
  const text = canonical(table.columns.map((column) => row[column]));
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const keyOf = (table: Table, row: Row) =>
  table.id.length > 1 ? JSON.stringify(table.id.map((column) => row[column])) : String(row[table.id[0]] ?? "");
const titleOf = (table: Table, key: string) => (table.id.length > 1 ? (JSON.parse(key) as [string])[0] : key);

type Agreed = Record<string, string>;
const agreedKey = (table: Table, userId: string) => accountKey(`hana-anime:synced:${table.name}`, userId);
const getAgreed = (table: Table, userId: string) => read<Agreed>(agreedKey(table, userId), {});

/* ---------- one sync at a time ---------- */

type Session = {
  userId: string;
  /** Row id in the database -> title, because a deleted row is announced by id only. */
  rows: Map<string, { table: Table; title: string }>;
  lastPush: number;
  /** The library or a finished episode reached the account. */
  onSent: () => void;
  dispose: () => void;
};
let session: Session | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** Pulls and pushes never overlap, so neither can act on half of the other. */
function enqueue(work: (current: Session) => Promise<unknown>): Promise<void> {
  const current = session;
  const run = queue.then(async () => { if (current && current === session) await work(current); });
  queue = run.catch((error) => console.warn("[anime sync]", error));
  return queue as Promise<void>;
}

const PAGE = 1000;
const CHUNK = 200;
const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

/** `titles` limits it to those; everything otherwise. */
async function pull(current: Session, table: Table, titles?: string[]) {
  const { userId } = current;
  const remote = new Map<string, Row>();
  for (let from = 0; ; from += PAGE) {
    let query = createClient().from(table.name).select(["id", ...table.columns].join(", ")).eq("user_id", userId);
    if (titles && table.id.length) query = query.in("anime_id", titles);
    for (const column of table.id) query = query.order(column);
    const { data, error } = await query.range(from, from + PAGE - 1);
    if (error || !data) throw new Error(`${table.name}: ${error?.message ?? "no data"}`);
    if (current !== session) return;
    for (const row of data as unknown as Row[]) {
      const key = keyOf(table, row);
      remote.set(key, row);
      current.rows.set(String(row.id), { table, title: titleOf(table, key) });
    }
    if (data.length < PAGE) break;
  }

  const inScope = (key: string) => !titles || !table.id.length || titles.includes(titleOf(table, key));
  const local = new Map(table.read(userId).map((row) => [keyOf(table, row), row]));
  const agreed = getAgreed(table, userId);
  const next: Agreed = { ...agreed };
  const changes: Changes = new Map();
  for (const key of new Set([...local.keys(), ...remote.keys(), ...Object.keys(agreed)])) {
    if (!inScope(key)) continue;
    const mine = local.get(key), theirs = remote.get(key);
    const a = mine && fingerprint(table, mine), b = theirs && fingerprint(table, theirs);
    if (b) next[key] = b;
    else delete next[key];
    if (a === b || b === agreed[key]) continue; // the same, or only changed here
    if (a !== agreed[key] && (!theirs || (mine && table.keepLocal(mine, theirs)))) continue;
    changes.set(key, theirs ?? null);
  }
  // Without the lists stored, remembering them would look like the user removed everything.
  if (changes.size && !table.apply(userId, changes)) return;
  if (canonical(agreed) !== canonical(next)) write(agreedKey(table, userId), next);
}

async function push(current: Session, table: Table) {
  const { userId, onSent } = current;
  const rows = table.read(userId);
  const agreed = getAgreed(table, userId);
  const sent: Record<string, string | null> = {};
  const kept = new Set(rows.map((row) => keyOf(table, row)));
  const changed = rows.filter((row) => fingerprint(table, row) !== agreed[keyOf(table, row)]);
  const removed = table.id.length ? Object.keys(agreed).filter((key) => !kept.has(key)) : [];
  if (!changed.length && !removed.length) return;
  current.lastPush = Date.now();

  const db = createClient();
  const check = ({ error }: { error: { message: string } | null }) => { if (error) throw new Error(`${table.name}: ${error.message}`); };
  try {
    for (const part of chunks(changed)) {
      check(await db.from(table.name).upsert(part.map((row) => ({ ...row, user_id: userId })), { onConflict: ["user_id", ...table.id].join(",") }));
      for (const row of part) sent[keyOf(table, row)] = fingerprint(table, row);
    }
    if (table === library ? changed.length : table === watched && changed.some((row) => row.fraction === 1)) onSent();
    const byTitle = new Map<string, string[]>();
    for (const key of removed) byTitle.set(titleOf(table, key), [...(byTitle.get(titleOf(table, key)) ?? []), key]);
    if (table.id.length === 1) {
      for (const part of chunks(removed)) {
        check(await db.from(table.name).delete().eq("user_id", userId).in("anime_id", part));
        for (const key of part) sent[key] = null;
      }
    } else {
      for (const [title, keys] of byTitle) for (const part of chunks(keys)) {
        check(await db.from(table.name).delete().eq("user_id", userId).eq("anime_id", title).in("episode", part.map((key) => (JSON.parse(key) as [string, number])[1])));
        for (const key of part) sent[key] = null;
      }
    }
  } finally {
    // Signing out may have cleared this account while the request was running.
    // Another tab may have updated the list too, so only touch these rows.
    if (session?.userId === userId && Object.keys(sent).length) {
      const latest = { ...getAgreed(table, userId), ...sent };
      write(agreedKey(table, userId), Object.fromEntries(Object.entries(latest).filter(([, value]) => value !== null)));
    }
  }
}

async function forEachTable(work: (table: Table) => Promise<void>) {
  const results = await Promise.allSettled(TABLES.map(work));
  for (const result of results) if (result.status === "rejected") console.warn("[anime sync]", result.reason);
}

export const pushAnime = () => enqueue((current) => forEachTable((table) => push(current, table)));

/** Takes what changed in the account, then sends what changed here. */
export const pullAnime = () => enqueue((current) => forEachTable(async (table) => {
  await pull(current, table);
  if (current === session) await push(current, table);
}));

/* ---------- staying in step ---------- */

const PUSH_DELAY = 800;
/** The player saves every few seconds; the account doesn't need each one. */
const PUSH_EVERY = 10_000;
const PULL_DELAY = 400;
let channels = 0;

/** Shows this account's lists and keeps them synced until `stopAnimeSync`. */
export function startAnimeSync(userId: string, onSent: () => void) {
  setAnimeAccount(userId);
  if (!isAnimeUnlocked()) return;
  claimLocalLists(userId);

  let pushTimer: ReturnType<typeof setTimeout> | undefined;
  let pullTimer: ReturnType<typeof setTimeout> | undefined;
  let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | null = null;
  const changedElsewhere = new Map<Table, Set<string>>();

  const flush = () => {
    if (!pushTimer) return;
    clearTimeout(pushTimer);
    pushTimer = undefined;
    void pushAnime();
  };
  const onLocalChange = () => {
    pushTimer ??= setTimeout(flush, Math.max(PUSH_DELAY, current.lastPush + PUSH_EVERY - Date.now()));
  };

  // Reads the rows again instead of trusting the event, which can arrive late.
  const refresh = (table: Table, title: string) => {
    changedElsewhere.set(table, (changedElsewhere.get(table) ?? new Set()).add(title));
    pullTimer ??= setTimeout(() => {
      pullTimer = undefined;
      const pending = [...changedElsewhere];
      changedElsewhere.clear();
      void enqueue((current) => Promise.all(pending.map(([changed, titles]) =>
        pull(current, changed, titles.size > 100 ? undefined : [...titles]))));
    }, PULL_DELAY);
  };
  const listen = () => {
    if (channel || document.visibilityState === "hidden") return;
    channel = createClient().channel(`hana-anime-${userId}-${++channels}`);
    for (const table of TABLES) {
      channel = channel!.on("postgres_changes", { event: "*", schema: "public", table: table.name },
        (event: { eventType: string; new: Row; old: Row }) => {
          if (session !== current) return;
          if (event.eventType === "DELETE") {
            const row = current.rows.get(String(event.old.id));
            if (row) refresh(row.table, row.title);
            return;
          }
          const key = keyOf(table, event.new);
          current.rows.set(String(event.new.id), { table, title: titleOf(table, key) });
          // Usually this browser's own change coming back.
          if (getAgreed(table, userId)[key] !== fingerprint(table, event.new)) refresh(table, titleOf(table, key));
        });
    }
    channel!.subscribe();
  };
  const unlisten = () => {
    if (channel) void createClient().removeChannel(channel);
    channel = null;
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") { flush(); unlisten(); }
    // Changes made while the page was hidden were not announced.
    else { listen(); void pullAnime(); }
  };

  const unsubscribe = subscribe(onLocalChange);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", flush);
  const current: Session = {
    userId, onSent, rows: new Map(), lastPush: 0,
    dispose: () => {
      clearTimeout(pushTimer);
      clearTimeout(pullTimer);
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      unlisten();
    },
  };
  session = current;
  listen();
  void pullAnime();
}

/** Sends what is left, then stops. */
export async function stopAnimeSync() {
  if (!session) return;
  const stopping = session;
  await pushAnime();
  if (session !== stopping) return;
  stopping.dispose();
  session = null;
}

/** Signing out. The last changes were sent before the session ended. */
export async function forgetAnimeAccount(userId: string) {
  if (session?.userId === userId) {
    session.dispose();
    session = null;
  }
  await queue;
  forgetAccount(userId);
}
