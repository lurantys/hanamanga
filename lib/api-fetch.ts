import type { Manga } from "./mangadex";

// Session-scoped GET JSON cache for internal /api calls.
//
// Identical in-flight requests share one promise, and repeat reads within the
// TTL are served from memory — so component remounts and progress/library
// events don't re-hit Vercel functions. The edge (s-maxage) cache remains the
// cross-user layer; this only cuts redundant same-session requests.
const memory = new Map<string, { expires: number; data: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
let cacheGeneration = 0;

export function clearFetchJsonCache(): void {
  cacheGeneration++;
  memory.clear();
  inflight.clear();
}

function remember(url: string, data: unknown, expires: number) {
  memory.set(url, { expires, data });
  if (memory.size > 200) {
    const oldest = memory.keys().next();
    if (!oldest.done) memory.delete(oldest.value);
  }
}

export function fetchJsonCached<T>(
  url: string,
  ttlMs = 120_000,
): Promise<T | null> {
  const hit = memory.get(url);
  if (hit && hit.expires > Date.now()) {
    return Promise.resolve(hit.data as T);
  }
  const ongoing = inflight.get(url);
  if (ongoing) return ongoing as Promise<T | null>;

  const generation = cacheGeneration;
  const task = fetch(url, ttlMs === 0 ? { cache: "no-store" } : undefined)
    .then((res) => (res.ok ? res.json() : null) as Promise<T | null>)
    .then((json) => {
      if (ttlMs > 0 && json !== null && json !== undefined) {
        if (generation !== cacheGeneration) return json;
        remember(url, json, Date.now() + ttlMs);
      }
      return json;
    })
    .catch(() => null);

  inflight.set(url, task);
  const cleanup = () => {
    if (inflight.get(url) === task) inflight.delete(url);
  };
  task.then(cleanup, cleanup);
  return task;
}

// Recommendations need proof from the rendered images, so share in-flight
// work but defer the memory write until every cover has loaded.
export type RecommendationRow = {
  data: Manga[];
  coverResult: (id: string, loaded: boolean) => void;
};

export async function fetchRecommendations(url: string): Promise<RecommendationRow> {
  const generation = cacheGeneration;
  const response = await fetchJsonCached<{ data?: Manga[] }>(url, 0);
  const data = response?.data ?? [];
  const eligible = data.length > 0 && data.every(
    (item) => item.id.startsWith("al:") && item.coverUrl?.startsWith("https://"),
  );
  const remaining = new Set(data.map((item) => item.id));
  const expires = Date.now() + 120_000;
  let failed = false;
  function coverResult(id: string, loaded: boolean) {
    if (!eligible || failed || generation !== cacheGeneration) return;
    const current = memory.get(url);
    if (!loaded) {
      failed = true;
      if (current?.data === response) memory.delete(url);
      return;
    }
    if (!remaining.delete(id) || remaining.size || current?.data === response) return;
    if (expires > Date.now() && (!current || current.expires <= Date.now())) {
      remember(url, response, expires);
    }
  }
  return { data, coverResult };
}
