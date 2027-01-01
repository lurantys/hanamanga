"use client";

import { slimAnime, type Anime } from "./types";

/**
 * Everything Hana Anime remembers lives in this browser, and sync.ts copies it
 * to the account when signed in. Reads are cached by raw string so
 * useSyncExternalStore always gets the same reference until the data really
 * changes.
 */
export const LIBRARY = "hana-anime:library";
export const HISTORY = "hana-anime:history";
export const PROGRESS = "hana-anime:progress";
export const WATCHED = "hana-anime:watched";
export const FINISHED = "hana-anime:finished";
export const PLAYER = "hana-anime:player";
const HERO = "hana-anime:hero";
/** Whose data is showing. Stored, so the right lists are there before sign-in is confirmed. */
const ACCOUNT = "hana-anime:account";
/** Set once the lists made before accounts existed have been given to one. */
const CLAIMED = "hana-anime:claimed";

/** Past this point an episode counts as watched. */
const WATCHED_AT = 0.9;

export type WatchStatus = "to_watch" | "watching" | "finished";
/** Both extra fields are missing on titles saved before accounts were added. */
export type SavedAnime = Anime & { addedAt?: number; watchStatus?: WatchStatus };

export type ProgressEntry = {
  animeKey: string;
  title: string;
  coverUrl?: string | null;
  /** Tell a movie from a series. Missing on entries saved before this was added. */
  format?: string | null;
  episodes?: number | null;
  episode: number;
  fraction: number; // 0..1 within the episode
  seconds: number;
  updatedAt: number;
};
/** Episode number -> how much of it was watched (1 = done) and where to resume. */
export type WatchedMap = Record<string, { f: number; s: number }>;

const EMPTY_LIBRARY: SavedAnime[] = [];
const EMPTY_PROGRESS: ProgressEntry[] = [];
const EMPTY_WATCHED: WatchedMap = {};
const EMPTY_FINISHED: Record<string, number> = {};
export const EMPTY = { library: EMPTY_LIBRARY, progress: EMPTY_PROGRESS, watched: EMPTY_WATCHED, finished: EMPTY_FINISHED };

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
export function subscribe(fn: () => void) {
  if (!listeners.size && typeof window !== "undefined") window.addEventListener("storage", emit);
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
    if (!listeners.size) window.removeEventListener("storage", emit);
  };
}

const cache = new Map<string, { raw: string | null; value: unknown }>();
export function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    const hit = cache.get(key);
    if (hit && hit.raw === raw) return hit.value as T;
    const value = (raw ? JSON.parse(raw) : fallback) as T;
    cache.set(key, { raw, value });
    return value;
  } catch { return fallback; }
}
/** False when the browser refused to store it (private mode, or full). */
export function write(key: string, value: unknown): boolean {
  let stored = true;
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { stored = false; }
  emit();
  return stored;
}

/* Accounts: each has its own copy of every list, and signed-out use has another. */
const currentAccount = () => { try { return localStorage.getItem(ACCOUNT); } catch { return null; } };
export const accountKey = (key: string, userId = currentAccount()) => (userId ? `${key}:${userId}` : key);

export function setAnimeAccount(userId: string | null) {
  if (currentAccount() === userId) return;
  try {
    if (userId) localStorage.setItem(ACCOUNT, userId);
    else localStorage.removeItem(ACCOUNT);
  } catch { /* private mode */ }
  emit();
}

/** Lists made before accounts existed go to the first account that signs in here. */
export function claimLocalLists(userId: string) {
  try {
    if (localStorage.getItem(CLAIMED)) return;
    for (const key of [LIBRARY, HISTORY, PROGRESS, WATCHED, FINISHED, HERO]) {
      const raw = localStorage.getItem(key);
      const own = accountKey(key, userId);
      if (raw === null || localStorage.getItem(own) !== null) continue;
      localStorage.setItem(own, raw);
      localStorage.removeItem(key);
    }
    const library = read<SavedAnime[]>(accountKey(LIBRARY, userId), EMPTY_LIBRARY);
    const now = Date.now();
    // Newest first, so the position gives the order they were added in.
    if (library.length) localStorage.setItem(accountKey(LIBRARY, userId), JSON.stringify(library.map((a, i) => ({ ...a, addedAt: a.addedAt ?? now - i }))));
    localStorage.setItem(CLAIMED, "1");
  } catch { /* private mode */ }
  emit();
}

/** Signing out leaves nothing of the account behind in this browser. */
export function forgetAccount(userId: string) {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const key of keys) if (key?.startsWith("hana-anime:") && key.endsWith(`:${userId}`)) localStorage.removeItem(key);
  } catch { /* private mode */ }
  setAnimeAccount(null);
  emit();
}

/* Library */
export const getLibrary = () => read<SavedAnime[]>(accountKey(LIBRARY), EMPTY_LIBRARY);
const setLibrary = (library: SavedAnime[]) => write(accountKey(LIBRARY), library);
export const isInLibrary = (key: string) => getLibrary().some((a) => a.key === key);
export function addToLibrary(anime: Anime) {
  if (isInLibrary(anime.key)) return;
  const watchStatus = isFinished(anime.key) ? "finished" : getProgress(anime.key) ? "watching" : "to_watch";
  setLibrary([{ ...slimAnime(anime), addedAt: Date.now(), watchStatus }, ...getLibrary()]);
}
export function removeFromLibrary(key: string) {
  setLibrary(getLibrary().filter((a) => a.key !== key));
}
export function toggleLibrary(anime: Anime) {
  if (isInLibrary(anime.key)) removeFromLibrary(anime.key);
  else addToLibrary(anime);
}

function setWatchStatus(key: string, watchStatus: WatchStatus) {
  const library = getLibrary();
  if (library.some((a) => a.key === key && a.watchStatus !== watchStatus)) {
    setLibrary(library.map((a) => (a.key === key ? { ...a, watchStatus } : a)));
  }
}
/** Where a saved title stands. */
export const watchStatusOf = (anime: SavedAnime, finished: boolean, started: boolean): WatchStatus =>
  finished ? "finished" : anime.watchStatus && anime.watchStatus !== "finished" ? anime.watchStatus : started ? "watching" : "to_watch";

/* Continue watching: one entry per title, newest first */
export const getProgressList = () => read<ProgressEntry[]>(accountKey(PROGRESS), EMPTY_PROGRESS);
export const getProgress = (key: string) => getProgressList().find((p) => p.animeKey === key) ?? null;
function putProgress(entry: ProgressEntry) {
  write(accountKey(PROGRESS), [entry, ...getProgressList().filter((p) => p.animeKey !== entry.animeKey)]);
  // Watching moves a saved title along, but a rewatch leaves it finished.
  if (!isFinished(entry.animeKey)) setWatchStatus(entry.animeKey, "watching");
}
export function clearProgress(key: string) {
  write(accountKey(PROGRESS), getProgressList().filter((p) => p.animeKey !== key));
}

/* Per-episode history */
export type WatchedLists = Record<string, WatchedMap>;
const EMPTY_LISTS: WatchedLists = {};
export const getAllWatched = () => read<WatchedLists>(accountKey(WATCHED), EMPTY_LISTS);
export const getWatched = (key: string): WatchedMap => getAllWatched()[key] ?? EMPTY_WATCHED;
export const isWatched = (map: WatchedMap, episode: number) => (map[episode]?.f ?? 0) >= WATCHED_AT;
function patchWatched(key: string, patch: WatchedMap) {
  write(accountKey(WATCHED), { ...getAllWatched(), [key]: { ...getWatched(key), ...patch } });
}
export function setEpisodesWatched(key: string, episodes: number[], watched: boolean) {
  patchWatched(key, Object.fromEntries(episodes.map((n) => [n, { f: watched ? 1 : 0, s: 0 }])));
}

/* Finished titles */
export const getFinished = () => read<Record<string, number>>(accountKey(FINISHED), EMPTY_FINISHED);
export const isFinished = (key: string) => Boolean(getFinished()[key]);
export function setFinished(key: string, finished: boolean) {
  const next = { ...getFinished() };
  if (finished) next[key] = Date.now();
  else delete next[key];
  write(accountKey(FINISHED), next);
  setWatchStatus(key, finished ? "finished" : getProgress(key) ? "watching" : "to_watch");
  if (finished) clearProgress(key);
}

export const readPlayerPrefs = <T,>() => read<T | null>(accountKey(PLAYER), null) ?? read<T | null>(PLAYER, null);

export type HistoryEntry = ProgressEntry & { artwork?: string | null; duration?: number };
export const emptyHistory: HistoryEntry[] = [];
export const getHistory = () => read(accountKey(HISTORY), emptyHistory);
export function startViewing(anime: Anime, episode: number, seconds: number, duration: number, thumbnail?: string | null) {
  if (!Number.isFinite(duration) || duration <= 0) return;
  recordHistory(anime, episode, Math.min(seconds / duration, 1), seconds, duration, thumbnail);
}

export function removeHistory(entry?: HistoryEntry) {
  return write(accountKey(HISTORY), entry ? getHistory().filter((item) => item !== entry) : []);
}

// Keep the most recent viewing of each episode independently of the autoplay queue.
function recordHistory(anime: Anime, episode: number, fraction: number, seconds: number, duration?: number, thumbnail?: string | null) {
  if (readPlayerPrefs<{ historyPaused?: boolean }>()?.historyPaused) return;
  const entry: HistoryEntry = {
    animeKey: anime.key, title: anime.title, format: anime.format, episodes: anime.episodes,
    artwork: thumbnail || anime.bannerUrl || anime.coverUrl, episode, fraction,
    seconds: Math.round(seconds), duration: duration ? Math.round(duration) : undefined, updatedAt: Date.now(),
  };
  write(accountKey(HISTORY), [entry, ...getHistory().filter((item) => item.animeKey !== anime.key || item.episode !== episode)]);
}

/** `finishedAt` replaces the usual 90% when a scene follows the ending. */
type Position = { episode: number; seconds: number; duration: number; thumbnail?: string | null; finishedAt?: number };
export function savePosition(anime: Anime, { episode, seconds, duration, thumbnail, finishedAt }: Position) {
  if (!duration) return;
  const fraction = Math.min(1, seconds / duration);
  recordHistory(anime, episode, fraction, seconds, duration, thumbnail);
  // Rewatching a finished episode must not lose its check mark.
  const done = isWatched(getWatched(anime.key), episode) || (finishedAt === undefined ? fraction >= WATCHED_AT : seconds >= finishedAt);
  patchWatched(anime.key, { [episode]: { f: done ? 1 : Math.min(fraction, WATCHED_AT - 0.01), s: Math.round(seconds) } });
  putProgress({
    animeKey: anime.key, title: anime.title, coverUrl: anime.coverUrl, format: anime.format, episodes: anime.episodes,
    episode, fraction, seconds: Math.round(seconds), updatedAt: Date.now(),
  });
}

/** An episode played to the end: queue the next one, or finish the title. */
export function completeEpisode(anime: Anime, episode: number, next: number | null, duration?: number, thumbnail?: string | null) {
  recordHistory(anime, episode, 1, duration || 0, duration, thumbnail);
  patchWatched(anime.key, { [episode]: { f: 1, s: 0 } });
  if (next !== null) {
    putProgress({
      animeKey: anime.key, title: anime.title, coverUrl: anime.coverUrl, format: anime.format, episodes: anime.episodes,
      episode: next, fraction: 0, seconds: 0, updatedAt: Date.now(),
    });
  } else if (anime.status === "FINISHED") {
    setFinished(anime.key, true);
  } else {
    clearProgress(anime.key);
  }
}

/** Saved or started, and how far along; null for anything else. */
export function getWatchStatus(key: string): WatchStatus | null {
  const saved = getLibrary().find((a) => a.key === key);
  const started = getProgress(key) !== null;
  return saved ? watchStatusOf(saved, isFinished(key), started) : isFinished(key) ? "finished" : started ? "watching" : null;
}

/* Artwork and synopsis for the "continue" hero */
export const getHeroSnapshot = () => read<Anime | null>(accountKey(HERO), null);
export const saveHeroSnapshot = (anime: Anime) => write(accountKey(HERO), slimAnime(anime));

export const watchHref = (key: string, progress?: Pick<ProgressEntry, "episode"> | null) =>
  `/watch/${key}?episode=${progress?.episode ?? 1}`;
