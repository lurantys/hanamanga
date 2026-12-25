/* eslint-disable @typescript-eslint/no-require-imports -- Compile server modules with isolated provider doubles. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(file, mocks) {
  const filename = path.resolve(__dirname, '..', file);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = module.paths;
  mod.require = (id) => id in mocks ? mocks[id] : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  return mod.exports;
}
const { pageLoadOrder } = load('lib/page-load-order.ts', {});
assert.deepEqual(pageLoadOrder(6, 15), [6, 7, 5, 8, 4, 9, 3, 10, 2]);
assert.deepEqual(pageLoadOrder(6, 15, 2), [6, 7, 8, 5, 9, 4, 10, 3, 11, 2]);
assert.deepEqual(pageLoadOrder(0, 15), [0, 1, 2, 3, 4]);
assert.deepEqual(pageLoadOrder(14, 15, 2), [14, 13, 12, 11, 10]);
const cache = { unstable_cache: (fn) => fn };
const stableCacheMock = { stableCache: (fn) => fn };
const chapter = { id: 'native-1', label: 'Chapter 1', number: 1, url: 'https://provider/chapter-1' };
const deadline = load('lib/deadline.ts', {});
function scenario({ cachedAtsu = false, weeb = true, legacy = false, atsu = false, atsuDown = false, atsuWorks = false, chapterId, hint, weebDown = false, katanaDown = false } = {}) {
  let matches = 0, atsuCalls = 0, legacyRef, atsuRead;
  const mocks = {
    'next/cache': cache,
    '@/lib/stable-cache': stableCacheMock,
    'next/navigation': { notFound: () => { throw new Error('not found'); }, redirect: () => { throw new Error('redirect'); } },
    '@/lib/source': { parseMangaId: () => ({ source: 'al', ref: '1' }) },
    '@/lib/catalog': { fetchCatalogMangaWithFallback: async () => ({ id: 'al:1', title: 'Title' }), isNotFoundError: () => false },
    '@/lib/deadline': deadline,
    '@/lib/atsu': {
      buildAtsuReader: async ({ chapterId: id }) => {
        if (!atsuWorks) throw new Error('provider outage');
        atsuRead = id;
        return { chapterLabel: 'Chapter 1', chapterNumber: 1, chapters: [], pages: [{ id: 'p', image: '/api/atsu-image?u=p' }], prevHref: null, nextHref: null };
      },
      primaryScanlator: () => ({ id: 'group-b', name: 'B' }),
    },
    '@/lib/mangadex': {
      fetchChapterById: async (id) => {
        assert.equal(id, '0515654a-5f31-4dc1-a4d3-14c9130a0b31');
        return { id, chapter: '1' };
      },
      fetchChapterReader: async (id) => {
        assert.equal(id, 'md-chapter', 'MangaDex must receive its own chapter ID');
        return { pages: ['page.jpg'], baseUrl: 'https://md', hash: 'hash' };
      },
      chapterPageUrl: () => 'https://md/page.jpg',
    },
    '@/lib/read': {
      getAtsuMatch: async () => {
        // The un-nested lookup is served from the data cache; the nested one is live.
        if (cachedAtsu && atsuCalls++ === 0) return { match: {}, chapters: [{ id: 'saved-atsu-id', number: 1 }] };
        if (atsuDown) throw new Error('provider outage');
        return atsu ? { match: { manga: { id: 'atsu-manga', scanlators: [] } }, chapters: [
          { id: 'atsu-chapter', number: 1, pageCount: 20, scanlationMangaId: 'group-a' },
          { id: 'atsu-chapter-b', number: 1, pageCount: 20, scanlationMangaId: 'group-b' },
        ] } : null;
      },
      getWeebLookup: async () => ({ manga: weeb ? {} : null, chapters: weeb ? [chapter] : [] }),
      getKatanaLookup: async () => ({ manga: {}, chapters: [chapter] }),
      mdRefForManga: async () => { matches++; return 'md-uuid'; },
      getMdFeed: async () => ({ data: [{ id: 'md-chapter', chapter: '1' }] }),
    },
    '@/lib/weebcentral': {
      fetchWeebPages: async () => { if (weebDown) throw new Error('outage'); return ['https://provider/page.jpg']; },
      resolveWeebLegacyChapter: async (_chapters, ref) => { legacyRef = ref; return chapter; },
    },
    '@/lib/mangakatana': {
      fetchKatanaPages: async () => { if (katanaDown) throw new Error('outage'); return ['https://provider/page.jpg']; },
      resolveLegacyChapter: async (_chapters, ref) => { legacyRef = ref; return chapter; },
    },
  };
  const id = chapterId ?? (atsu || atsuDown ? 'atsu-chapter' : legacy ? 'old-uuid' : chapter.id);
  return { run: () => load('lib/reader-data.ts', mocks).buildReaderProps('al:1', id, hint), counts: () => ({ matches, legacyRef, atsuRead }) };
}
(async () => {
  const titleMatching = load('lib/title.ts', {});
  const ttlCache = load('lib/ttl-cache.ts', {});
  {
    const realNow = Date.now;
    let now = 1_000;
    Date.now = () => now;
    try {
      const store = new ttlCache.TtlCache(2);
      store.set('a', { expires: now + 60_000 });
      store.set('b', { expires: now + 60_000 });
      store.set('c', { expires: now + 60_000 });
      assert.equal(store.size, 2, 'the cache never grows past its limit');
      assert.equal(store.get('a'), undefined, 'the oldest entry is evicted first');
      now += 61_000;
      assert.equal(store.get('b'), undefined, 'expired entries are not served');
      store.set('d', { expires: now + 60_000 });
      assert.equal(store.size, 1, 'expired entries are freed, not kept forever');
    } finally {
      Date.now = realNow;
    }
  }
  assert.equal(titleMatching.sameTitle(['One Piece'], ['One Piece Episode Ace']), false);
  assert.equal(titleMatching.sameTitle(['Demon Slayer: Kimetsu no Yaiba', 'Kimetsu no Yaiba'], ['Kimetsu no Yaiba']), true);
  assert.equal(titleMatching.sameTitle(['Kimetsu no Yaiba'], ['Kimetsu no Yaiba: Tomioka Giyuu Gaiden']), false);
  const originalFetch = global.fetch;
  try {
    let calls = 0;
    global.fetch = async () => {
      calls++;
      if (calls === 1) return new Response('');
      return new Response(`<link rel="canonical" href="https://mangakatana.com/manga/kimetsu-no-yaiba.16355" />
        <h1 class="heading">Kimetsu no Yaiba</h1>
        <div class="alt_name">Demon Slayer: Kimetsu no Yaiba ; 鬼滅の刃</div>
        <h3 class="title"><a href="https://mangakatana.com/manga/gaiden.22558">Kimetsu no Yaiba: Tomioka Giyuu Gaiden</a></h3>
        <div class="chapters"><table><tr><a href="https://mangakatana.com/manga/kimetsu-no-yaiba.16355/c1">Chapter 1: Cruelty</a><div class="update_time">2020-01-01</div></tr></table>`);
    };
    const katana = load('lib/mangakatana.ts', { './title': titleMatching, './mangadex': {}, './ttl-cache': ttlCache });
    const manga = await katana.findKatanaManga('Demon Slayer: Kimetsu no Yaiba');
    assert.equal(manga.id, 16355, 'redirected searches must use the series itself, never related manga');
    const chapters = await katana.fetchKatanaChapters(manga);
    assert.equal(chapters[0].label, 'Chapter 1: Cruelty');
    assert.equal(calls, 2, 'retry empty responses and reuse the redirected series response');
    global.fetch = async () => new Response('<h3 class="title"><a href="https://mangakatana.com/manga/one-piece.49">One Piece</a></h3>');
    const unrelatedPage = load('lib/mangakatana.ts', { './title': titleMatching, './mangadex': {}, './ttl-cache': ttlCache });
    assert.deepEqual(await unrelatedPage.searchKatanaManga('One Piece'), [], 'recommendations are not search results');
  } finally {
    global.fetch = originalFetch;
  }
  for (const options of [
    { atsu: true },
    { atsu: true, weebDown: true },
    { atsuDown: true, hint: 1 },
    { atsuDown: true, hint: 1, weebDown: true },
  ]) {
    const fallback = scenario(options);
    const data = await fallback.run();
    assert.equal(data.currentChapterId, 'native-1');
    assert.equal(data.pages.length, 1);
    assert.equal(fallback.counts().matches, 0, 'known chapter numbers should not need legacy ID lookup');
  }
  const mdFallback = await scenario({ atsu: true, weebDown: true, katanaDown: true }).run();
  assert.equal(mdFallback.currentChapterId, 'md-chapter');
  assert.equal(mdFallback.pages[0].image, 'https://md/page.jpg');
  await assert.rejects(scenario({ atsuDown: true, hint: 999 }).run(), /providers are unavailable/,
    'never substitute a different chapter when the requested number is absent');
  for (const weeb of [true, false]) {
    const native = scenario({ weeb });
    const data = await native.run();
    assert.equal(data.pages[0].image, 'https://provider/page.jpg');
    assert.equal(native.counts().matches, 0, 'native chapters must not wait for MangaDex matching');
    const legacy = scenario({ weeb, legacy: true });
    await legacy.run();
    assert.equal(legacy.counts().matches, 1);
    assert.equal(legacy.counts().legacyRef, 'md-uuid', 'legacy resolution requires the MangaDex ref, not the catalog ID');
  }
  // Saved links from a provider the title no longer uses must still open on Atsu.
  for (const chapterId of ['c1', '0515654a-5f31-4dc1-a4d3-14c9130a0b31', 'gone-atsu-id']) {
    const moved = scenario({ atsu: true, atsuWorks: true, chapterId, hint: chapterId === 'gone-atsu-id' ? 1 : undefined });
    const data = await moved.run();
    assert.equal(data.source, 'atsu', `${chapterId} should resolve on Atsu by chapter number`);
    assert.equal(moved.counts().atsuRead, 'atsu-chapter-b', 'prefer the main scanlation group');
    assert.equal(data.currentChapterId, 'atsu-chapter-b');
  }
  const saved = scenario({ cachedAtsu: true, atsuDown: true, chapterId: 'saved-atsu-id' });
  assert.equal((await saved.run()).currentChapterId, 'native-1',
    'a saved Atsu link without a number must open elsewhere while Atsu is blocked');
  assert.equal(saved.counts().matches, 0);
  const never = new Promise(() => {});
  assert.equal(await deadline.withDeadline(never, 20, 'stuck').catch((error) => error.name), 'DeadlineError',
    'a provider call that never settles must not hang the page');
  let resolved;
  const preload = load('app/api/preload-chapter/route.ts', {
    'next/server': { NextResponse: { json: (body) => body } },
    '@/lib/reader-data': { buildReaderProps: async (mangaId, chapterId) => {
      resolved = [mangaId, chapterId];
      return { pages: [{ image: '/api/atsu-image?path=actual-provider' }] };
    } },
  });
  const result = await preload.GET(new Request('http://localhost/api/preload-chapter?mangaId=mangadex:123&chapterId=atsu-chapter'));
  assert.deepEqual(resolved, ['mangadex:123', 'atsu-chapter']);
  assert.deepEqual(result.pages, ['/api/atsu-image?path=actual-provider']);
  {
    // Atsu page URLs end in the file's extension so Cloudflare caches them;
    // the `?u=` form is never cached at the edge.
    const atsu = load('lib/atsu.ts', { './title': titleMatching, './ttl-cache': ttlCache });
    const url = atsu.atsuPageUrl({ image: '/static/pages/kKMfx/q2tjHu2U/0.webp' });
    assert.equal(url, '/api/atsu-image/static/pages/kKMfx/q2tjHu2U/0.webp');
    const cover = load('lib/cover-proxy.ts', { './atsu': atsu });
    assert.equal(cover.upstreamCoverUrl(url), 'https://cdn.atsu.moe/static/pages/kKMfx/q2tjHu2U/0.webp');
    assert.equal(cover.upstreamCoverUrl(`${url}?retry=1`), 'https://cdn.atsu.moe/static/pages/kKMfx/q2tjHu2U/0.webp');
    assert.equal(cover.coverDisplayUrl(url), url, 'path-form Atsu URLs stay proxied');
    const route = load('lib/atsu-image-route.ts', {
      'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
      '@/lib/atsu': { ATSU_ENABLED: true, ATSU_CDN: 'https://cdn', atsuUpstreamFetch: async () => { throw new Error('must not fetch'); } },
    });
    for (const bad of ['/static/pages/../../secret', '/etc/passwd', '']) {
      assert.equal((await route.serveAtsuImage(new Request('http://localhost/'), bad)).status, 400, `reject ${bad}`);
    }
  }
  console.log('Reader loading checks passed: native lookup latency, legacy IDs, cross-provider preloading, cacheable Atsu image URLs');
})().catch((error) => { console.error(error); process.exitCode = 1; });
