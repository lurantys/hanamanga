/* eslint-disable @typescript-eslint/no-require-imports -- Run the TypeScript modules with stub data. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(file, mocks = {}, globals = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function('exports', 'require', ...Object.keys(globals), code)(exports, id => mocks[id] ?? require(id), ...Object.values(globals));
  return exports;
}

(async () => {
  const { adaptations } = load('lib/adaptations.ts');
  const edge = (id, type, format, relationType = 'ADAPTATION', extra = {}) =>
    ({ relationType, node: { id, type, format, ...extra } });
  const relations = { edges: [
    null, edge(1, 'ANIME', 'SPECIAL'), edge(2, 'ANIME', 'TV'), edge(2, 'ANIME', 'TV'),
    edge(3, 'MANGA', 'NOVEL', 'SOURCE'), edge(4, 'MANGA', 'ONE_SHOT'),
    edge(5, 'MANGA', 'MANGA', 'SOURCE'), edge(6, 'MANGA', 'MANGA', 'OTHER'),
    edge(7, 'ANIME', 'TV', 'ADAPTATION', { isAdult: true }),
    edge(8, 'MANGA', 'MANGA', 'ADAPTATION', { popularity: 100 }),
  ] };
  assert.deepEqual(adaptations(relations, 'ANIME').map(item => item.id), [2, 1]);
  assert.deepEqual(adaptations(relations, 'MANGA').map(item => item.id), [8, 5]);
  assert.deepEqual(adaptations(null, 'ANIME'), []);

  // The Apothecary Diaries has two manga editions and an anime based on a novel.
  const novel = edge(99026, 'MANGA', 'NOVEL', 'SOURCE');
  const editions = [99022, 113322].map(id => edge(id, 'MANGA', 'MANGA', 'ALTERNATIVE'));
  const seasons = [161645, 176301, 195516].map(id => edge(id, 'ANIME', 'TV', 'ALTERNATIVE'));
  assert.deepEqual(adaptations({ edges: [novel, ...editions] }, 'MANGA').map(item => item.id), [99022, 113322]);
  assert.deepEqual(adaptations({ edges: [novel, ...editions, ...seasons] }, 'ANIME').map(item => item.id),
    [161645, 176301, 195516]);

  const skips = load('lib/anime/skips.ts');
  const ending = (start, end) => ({ kind: 'ending', start, end });
  const opening = { kind: 'opening', start: 55, end: 145 };

  // Jujutsu Kaisen episode 1: the servers have no ending and one source puts it at 2:50.
  assert.deepEqual(
    skips.mergeSkips([[opening], [ending(1338, 1428)], [ending(170, 260)]], 1435).map(s => s.start), [55, 1338]);
  assert.deepEqual(skips.mergeSkips([[opening, ending(170, 260)]], 1435), [opening]);

  assert.equal(skips.finishedAt([ending(1335, 1425)], 1435), undefined, 'nothing but a logo after the ending');
  assert.equal(skips.finishedAt([ending(1180, 1270)], 1435), 1425, 'a scene after the ending');
  assert.equal(skips.finishedAt([ending(1310, 1400), { kind: 'preview', start: 1400, end: 1435 }], 1435), undefined, 'only a preview');
  assert.equal(skips.finishedAt([], 1435), undefined);

  const store = new Map();
  const storage = load('lib/anime/storage.ts', { './types': { slimAnime: a => a } }, {
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
  });
  const anime = { key: 'al:1', title: 'A' };
  const at = (seconds, finishedAt) => {
    storage.savePosition(anime, { episode: 1, seconds, duration: 1435, finishedAt });
    return storage.isWatched(storage.getWatched('al:1'), 1);
  };
  assert.equal(at(1400, 1425), false, 'the last scene is still to come');
  assert.equal(at(1426, 1425), true);
  storage.setEpisodesWatched('al:1', [1], false);
  assert.equal(at(1200), false);
  assert.equal(at(1300), true);

  // 1 - 2 - 3 - 4, where AniList stops nesting after two steps.
  const links = { 1: [2, 9], 2: [1, 3], 3: [2, 4], 4: [3] };
  const media = id => ({ id, type: 'ANIME', format: 'TV', title: { romaji: `S${id}` }, startDate: { year: id === 4 ? null : 2000 + id } });
  const edges = (id, deep) => ({ edges: links[id].map(to => ({
    relationType: to === 9 ? 'OTHER' : to > id ? 'SEQUEL' : 'PREQUEL',
    node: { ...media(to), relations: deep && links[to] ? edges(to, false) : { edges: [] } },
  })) });
  let requests = 0, busy = false, left = 30, until = 0;
  const { withSeasons, fetchFranchise, fetchAnimeById, fetchAnimeList } = load('lib/anime/anilist.ts', {
    '@/lib/adaptations': load('lib/adaptations.ts'),
    '@/lib/stable-cache': { stableCache: fn => fn },
    '@/lib/anilist': {
      aniListWaitMs: () => Math.max(0, until - Date.now()),
      assertNotRateLimited: () => { if (Date.now() < until) throw new Error('429'); },
      noteRateLimit: () => { until = Date.now() + 60_000; },
    },
  }, {
    fetch: async (_, { body }) => {
      requests++;
      const { query, variables } = JSON.parse(body);
      const headers = new Headers({ 'x-ratelimit-remaining': String(left) });
      if (busy === 429) return { status: 429, headers };
      if (busy) return { status: 500, headers, json: async () => ({ errors: [{ message: 'busy' }] }) };
      const data = /AnimeMedia/.test(query) ? { Media: { ...media(variables.id), relations: edges(variables.id, false) } }
        : { Page: { media: variables.ids.map(id => ({ ...media(id), ...(/AnimeChain/.test(query) && { relations: edges(id, true) }) })) } };
      return { status: 200, headers, json: async () => ({ data }) };
    },
  });
  const first = await fetchAnimeById(1);
  busy = true;
  assert.deepEqual((await fetchFranchise(first)).map(a => a.id), [2, 9], 'falls back to the direct relations');
  busy = false;
  assert.deepEqual((await fetchFranchise(first)).map(a => a.id), [2, 3, 4, 9], 'every season, then the rest');
  const third = await fetchAnimeById(3);
  requests = 0;
  assert.deepEqual((await fetchFranchise(third)).map(a => a.id), [1, 2, 4]);
  const linked = [{ id: 3, format: 'TV', year: 2003 }, { id: 1, format: 'TV', year: 2001 }];
  assert.deepEqual((await withSeasons(linked)).map(a => a.id), [1, 2, 3, 4], 'complete and deduplicate seasons');
  assert.equal(requests, 0, 'seasons share one lookup');

  // Extra lookups leave a nearly used-up minute alone, and a used-up one fails at once.
  Object.assign(links, { 5: [6], 6: [5] });
  left = 5;
  const fifth = await fetchAnimeById(5);
  requests = 0;
  assert.deepEqual((await fetchFranchise(fifth)).map(a => a.id), [6]);
  assert.equal(requests, 0, 'saves the last requests for pages that need them');
  busy = 429;
  const started = Date.now();
  await assert.rejects(fetchAnimeList({ sort: 'top' }));
  await assert.rejects(fetchAnimeList({ sort: 'newest' }));
  assert.equal(requests, 1, 'asks no more until the limit resets');
  assert.ok(Date.now() - started < 500, 'never waits for the limit');

  // TMDB has one entry for a show that AniList splits into seasons.
  const { buildIdMap } = load('lib/anime/id-map.ts', { '@/lib/stable-cache': { stableCache: fn => fn } });
  const ids = buildIdMap([
    { type: 'TV', anilist_id: 172463, themoviedb_id: { tv: 95479 }, season: { tmdb: 1 }, episode_offset: { tmdb: 47 } },
    { type: 'TV', anilist_id: 145064, themoviedb_id: { tv: 95479 }, season: { tmdb: 2 } },
    { type: 'SPECIAL', anilist_id: 5, themoviedb_id: { tv: 95479 }, season: { tmdb: 0 } },
    { type: 'TV', anilist_id: 113415, imdb_id: ['tt12343534'], themoviedb_id: { tv: 95479 }, season: { tmdb: 1 } },
    { type: 'MOVIE', anilist_id: 131573, themoviedb_id: { movie: [810693, 95479] } },
    { type: 'TV', themoviedb_id: { tv: 1 } }, { type: 'TV', anilist_id: 2 },
  ]);
  assert.deepEqual(ids, { imdb: { 113415: 'tt12343534' }, tv: { 95479: [113415, 3] }, movie: { 810693: [131573, 1], 95479: [131573, 1] }, tmdb: {
    172463: ['tv', 95479], 145064: ['tv', 95479], 5: ['tv', 95479], 113415: ['tv', 95479], 131573: ['movie', 810693] } });

  process.env.TMDB_ACCESS_TOKEN = 'test';
  const answers = { '/discover/tv': { results: [{ id: 95479 }, { id: 404 }, { id: 7 }], total_results: 3 },
    '/tv/95479': { id: 95479, name: 'JJK', poster_path: '/a.jpg', backdrop_path: '/b.jpg', status: 'Returning Series', number_of_episodes: 60, genres: [{ id: 16, name: 'Animation' }, { id: 1, name: 'Action & Adventure' }] } };
  const { tmdbCanList, fetchTmdbList, withBackdrop, fetchTmdbAnime, searchTmdbAnime } = load('lib/anime/tmdb.ts', {
    '@/lib/stable-cache': { stableCache: fn => fn },
    './id-map': { loadIdMap: async () => ({ ...ids, tv: { ...ids.tv, 7: [8, 1] } }) },
  }, { fetch: async url => {
    const body = answers[new URL(url).pathname.slice(2)];
    return { ok: Boolean(body), status: body ? 200 : 500, json: async () => body };
  } });
  answers['/movie/810693'] = { id: 810693, title: 'Test Movie', release_date: '2020-01-01' };
  assert.equal((await fetchTmdbAnime(131573)).title, 'Test Movie');
  assert.equal(await fetchTmdbAnime(145064), null, 'never use a whole series in place of a later season');
  answers['/search/multi'] = { results: [
    { ...answers['/movie/810693'], media_type: 'movie' },
    { id: 95479, media_type: 'tv', name: 'JJK' },
    { id: 999, media_type: 'tv' }, { id: 95479, media_type: 'person' },
  ] };
  assert.deepEqual((await searchTmdbAnime('test', 1, 24)).data.map(item => item.key), ['al:131573', 'al:113415']);
  delete answers['/movie/810693'];
  const { data: [card, ...others] } = await fetchTmdbList({});
  assert.equal(others.length, 0, 'unmatched and failing titles are left out');
  assert.equal(card.key, 'al:113415', 'opens season 1');
  assert.deepEqual([card.status, card.episodes, card.genres], ['FINISHED', null, ['Action', 'Adventure']]);
  const old = { bannerUrl: 'old' };
  const logos = [{ iso_639_1: 'ja', file_path: '/ja.png' }, { iso_639_1: 'en', file_path: '/en.png' }];
  answers['/tv/95479'].images = { logos };
  assert.equal((await withBackdrop({ id: 145064 })).logoUrl, 'https://image.tmdb.org/t/p/w500/en.png');
  logos.pop();
  assert.equal((await withBackdrop({ id: 145064 })).logoUrl, 'https://image.tmdb.org/t/p/w500/ja.png');
  assert.equal((await withBackdrop({ ...old, id: 145064 })).bannerUrl, 'https://image.tmdb.org/t/p/w1280/b.jpg', 'a later season uses its show artwork');
  assert.equal((await withBackdrop({ ...old, id: 131573 })).bannerUrl, 'old', 'a failing TMDB keeps the AniList banner');
  assert.equal((await withBackdrop({ ...old, id: 999 })).bannerUrl, 'old');
  assert.ok(tmdbCanList({ sort: 'top', format: 'MOVIE' }));
  for (const o of [{ genres: ['Mecha'] }, { format: 'OVA' }, { sort: 'newest' }, { season: 'FALL' }, { status: 'RELEASING' }]) assert.ok(!tmdbCanList(o));
  // Upscaling picks a preset the device can play.
  const { planUpscale, pickTier, lowerTier } = load('lib/anime/upscale.ts');
  const hd = { width: 1280, height: 720 }, full = { width: 1920, height: 1080 };
  assert.deepEqual(planUpscale(full, 0, 1964), { target: 2160, from: 1080, passes: 1, output: { width: 3840, height: 2160 } });
  assert.equal(planUpscale(full, 0, 1080).target, 1440);
  assert.equal(planUpscale(hd, 1440, 0).passes, 1);
  assert.equal(planUpscale(hd, 2160, 0).passes, 2);
  assert.deepEqual(planUpscale({ width: 1920, height: 1036 }, 2160, 0).output, { width: 3840, height: 2072 }, 'keeps the shape of films');
  assert.equal(planUpscale({ width: 3840, height: 2160 }, 2160, 0), null, 'nothing to add');
  assert.deepEqual([0.5, 2, 8, 14, 60].map(ms => pickTier(full, 1, ms)), ['ultra', 'high', 'balanced', 'light', null]);
  assert.equal(pickTier(full, 1, 2, 'balanced'), 'balanced', 'stays under a learned limit');
  assert.equal(lowerTier('ultra'), 'high');
  assert.equal(lowerTier('light'), null);
  console.log('Anime checks passed: ending times, watched marks, franchises, rate limit, upscaling');
})().catch(error => { console.error(error); process.exitCode = 1; });
