export type BrowseFilters = {
  sort: string; genres: string[]; status: string; format: string;
  season: string; year: string; minScore: string;
};

type Option = { key: string; label: string };
export const SORTS: Option[] = [
  { key: "popular", label: "Popular" }, { key: "trending", label: "Trending" },
  { key: "top", label: "Top Rated" }, { key: "newest", label: "Newest" },
];
export const STATUS_OPTIONS: Option[] = [
  { key: "", label: "Any status" }, { key: "RELEASING", label: "Ongoing" },
  { key: "FINISHED", label: "Completed" }, { key: "NOT_YET_RELEASED", label: "Upcoming" },
];
export const FORMAT_OPTIONS: Option[] = [
  { key: "", label: "Any format" }, { key: "TV", label: "TV" }, { key: "MOVIE", label: "Movie" },
  { key: "OVA", label: "OVA" }, { key: "ONA", label: "ONA" }, { key: "SPECIAL", label: "Special" },
  { key: "TV_SHORT", label: "TV Short" },
];
export const SEASON_OPTIONS: Option[] = [
  { key: "", label: "Any season" }, { key: "WINTER", label: "Winter" }, { key: "SPRING", label: "Spring" },
  { key: "SUMMER", label: "Summer" }, { key: "FALL", label: "Fall" },
];
export const MIN_SCORE_OPTIONS: Option[] = [
  { key: "", label: "Any score" }, { key: "6", label: "6+" }, { key: "7", label: "7+" },
  { key: "8", label: "8+" }, { key: "9", label: "9+" },
];

type Params = Record<string, string | string[] | undefined>;

export function parseFilters(params: Params): BrowseFilters {
  const one = (name: string) => {
    const v = params[name];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const pick = (name: string, options: Option[]) => (options.some((o) => o.key === one(name)) ? one(name) : "");
  return {
    sort: pick("sort", SORTS) || "popular",
    genres: (one("genres") || one("genre")).split(",").map((g) => g.trim()).filter(Boolean),
    status: pick("status", STATUS_OPTIONS),
    format: pick("format", FORMAT_OPTIONS),
    season: pick("season", SEASON_OPTIONS),
    year: /^\d{4}$/.test(one("year")) ? one("year") : "",
    minScore: pick("minScore", MIN_SCORE_OPTIONS),
  };
}

export function filterParams(f: BrowseFilters): URLSearchParams {
  const qs = new URLSearchParams({ sort: f.sort });
  if (f.genres.length) qs.set("genres", f.genres.join(","));
  for (const key of ["status", "format", "season", "year", "minScore"] as const) if (f[key]) qs.set(key, f[key]);
  return qs;
}
