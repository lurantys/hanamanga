import { stableCache } from "@/lib/stable-cache";

/** Community list that links the ids of every anime database. */
const SOURCE = "https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json";

export type IdRow = {
  type?: string; anilist_id?: number;
  themoviedb_id?: { tv?: number | number[]; movie?: number | number[] } | null;
  season?: { tmdb?: number }; episode_offset?: { tmdb?: number };
};
export type IdMap = {
  /** TMDB id -> [AniList id of its first season, how many AniList entries it has]. */
  tv: Record<number, [number, number]>; movie: Record<number, [number, number]>;
  /** AniList id -> its show or movie on TMDB. */
  tmdb: Record<number, ["tv" | "movie", number]>;
};

/** TMDB keeps a show's seasons together; AniList has an entry for each. */
export function buildIdMap(rows: IdRow[]): IdMap {
  const tmdb: IdMap["tmdb"] = {};
  const groups = { tv: new Map<number, IdRow[]>(), movie: new Map<number, IdRow[]>() };
  for (const row of rows) {
    if (!row.anilist_id || !row.themoviedb_id) continue;
    for (const type of ["tv", "movie"] as const) {
      for (const id of [row.themoviedb_id[type] ?? []].flat()) {
        groups[type].set(id, [...(groups[type].get(id) ?? []), row]);
        tmdb[row.anilist_id] ??= [type, id];
      }
    }
  }
  // Specials are season 0: only use one when there is nothing else.
  const order = (row: IdRow) => [
    row.type === "TV" || row.type === "MOVIE" ? 0 : 1,
    row.season?.tmdb || (row.season?.tmdb === 0 ? 1000 : 1),
    row.episode_offset?.tmdb ?? 0,
    row.anilist_id!,
  ];
  const before = (a: IdRow, b: IdRow) => {
    const [x, y] = [order(a), order(b)];
    const i = x.findIndex((value, at) => value !== y[at]);
    return i < 0 ? 0 : x[i] - y[i];
  };
  const pick = (group: Map<number, IdRow[]>) => Object.fromEntries([...group].map(([id, list]) => {
    const [first] = list.sort(before);
    return [id, [first.anilist_id!, list.filter((row) => row.type === "TV").length || 1] as [number, number]];
  }));
  return { tv: pick(groups.tv), movie: pick(groups.movie), tmdb };
}

const download = stableCache(async (): Promise<IdMap> => {
  const res = await fetch(SOURCE, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!res.ok) throw new Error(`Id list ${res.status}`);
  return buildIdMap((await res.json()) as IdRow[]);
}, ["anime-id-map-v2"], { revalidate: 24 * 60 * 60 });

let current: Promise<IdMap> | undefined;
let loadedAt = 0;

/** Kept in memory for an hour, on disk after that. */
export function loadIdMap(): Promise<IdMap> {
  if (!current || Date.now() - loadedAt > 3_600_000) {
    loadedAt = Date.now();
    current = download();
    current.catch(() => { current = undefined; });
  }
  return current;
}
