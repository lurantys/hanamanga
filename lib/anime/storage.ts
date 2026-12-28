"use client";

import { slimAnime, type Anime } from "./types";

/**
 * Everything Hana Anime remembers lives in this browser. Reads are cached by
 * raw string so useSyncExternalStore always gets the same reference until the
 * data really changes.
 */
const LIBRARY = "hana-anime:library";
const PROGRESS = "hana-anime:progress";
const WATCHED = "hana-anime:watched";
const FINISHED = "hana-anime:finished";
const HERO = "hana-anime:hero";

/** Past this point an episode counts as watched. */
const WATCHED_AT = 0.9;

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

const EMPTY_LIBRARY: Anime[] = [];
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
export function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
  emit();
}

/* Library */
export const getLibrary = () => read<Anime[]>(LIBRARY, EMPTY_LIBRARY);
export const isInLibrary = (key: string) => getLibrary().some((a) => a.key === key);
export function addToLibrary(anime: Anime) {
  if (!isInLibrary(anime.key)) write(LIBRARY, [slimAnime(anime), ...getLibrary()]);
}
export function removeFromLibrary(key: string) {
  write(LIBRARY, getLibrary().filter((a) => a.key !== key));
}
export function toggleLibrary(anime: Anime) {
  if (isInLibrary(anime.key)) removeFromLibrary(anime.key);
  else addToLibrary(anime);
}

/* Continue watching: one entry per title, newest first */
export const getProgressList = () => read<ProgressEntry[]>(PROGRESS, EMPTY_PROGRESS);
export const getProgress = (key: string) => getProgressList().find((p) => p.animeKey === key) ?? null;
function putProgress(entry: ProgressEntry) {
  write(PROGRESS, [entry, ...getProgressList().filter((p) => p.animeKey !== entry.animeKey)].slice(0, 48));
}
export function clearProgress(key: string) {
  write(PROGRESS, getProgressList().filter((p) => p.animeKey !== key));
}

/* Per-episode history */
const watchedAll = () => read<Record<string, WatchedMap>>(WATCHED, {});
export const getWatched = (key: string): WatchedMap => watchedAll()[key] ?? EMPTY_WATCHED;
export const isWatched = (map: WatchedMap, episode: number) => (map[episode]?.f ?? 0) >= WATCHED_AT;
function patchWatched(key: string, patch: WatchedMap) {
  write(WATCHED, { ...watchedAll(), [key]: { ...getWatched(key), ...patch } });
}
export function setEpisodesWatched(key: string, episodes: number[], watched: boolean) {
  patchWatched(key, Object.fromEntries(episodes.map((n) => [n, { f: watched ? 1 : 0, s: 0 }])));
}

/* Finished titles */
export const getFinished = () => read<Record<string, number>>(FINISHED, EMPTY_FINISHED);
export const isFinished = (key: string) => Boolean(getFinished()[key]);
export function setFinished(key: string, finished: boolean) {
  const next = { ...getFinished() };
  if (finished) next[key] = Date.now();
  else delete next[key];
  write(FINISHED, next);
  if (finished) clearProgress(key);
}

/** `finishedAt` replaces the usual 90% when a scene follows the ending. */
type Position = { episode: number; seconds: number; duration: number; finishedAt?: number };
export function savePosition(anime: Anime, { episode, seconds, duration, finishedAt }: Position) {
  if (!duration) return;
  const fraction = Math.min(1, seconds / duration);
  // Rewatching a finished episode must not lose its check mark.
  const done = isWatched(getWatched(anime.key), episode) || (finishedAt === undefined ? fraction >= WATCHED_AT : seconds >= finishedAt);
  patchWatched(anime.key, { [episode]: { f: done ? 1 : Math.min(fraction, WATCHED_AT - 0.01), s: Math.round(seconds) } });
  putProgress({
    animeKey: anime.key, title: anime.title, coverUrl: anime.coverUrl, format: anime.format, episodes: anime.episodes,
    episode, fraction, seconds: Math.round(seconds), updatedAt: Date.now(),
  });
}

/** An episode played to the end: queue the next one, or finish the title. */
export function completeEpisode(anime: Anime, episode: number, next: number | null) {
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

/* Artwork and synopsis for the "continue" hero */
export const getHeroSnapshot = () => read<Anime | null>(HERO, null);
export const saveHeroSnapshot = (anime: Anime) => write(HERO, slimAnime(anime));

export type WatchStatus = "to_watch" | "watching" | "finished";
export const watchHref = (key: string, progress?: Pick<ProgressEntry, "episode"> | null) =>
  `/watch/${key}?episode=${progress?.episode ?? 1}`;
