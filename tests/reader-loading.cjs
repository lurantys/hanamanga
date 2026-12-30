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
assert.deepEqual(pageLoadOrder(6, 30, 1, 6, 2), [6, 7, 5, 8, 4, 9, 10, 11, 12], 'webtoon looks further ahead than behind');
const stableCacheMock = { stableCache: (fn) => fn };
const deadline = load('lib/deadline.ts', {});
const kakalotList = {
  source: 'kakalot', kakalotSlug: 'the-devil-butler', scanlators: [], chapters: [
    { id: 'kk-chapter-1', number: 1, title: 'Chapter 1' },
    { id: 'kk-chapter-2', number: 2, title: 'Chapter 2' },
  ],
};
function scenario({ atsuDown = false, atsuWorks = false, mangaId = 'al:1', chapterId = 'atsu-chapter', hint, kakalot = false } = {}) {
  let atsuRead;
  const reader = load('lib/reader-data.ts', {
    '@/lib/stable-cache': stableCacheMock,
    'next/navigation': { notFound: () => { throw new Error('not found'); } },
    '@/lib/catalog': {
      fetchCatalogMangaWithFallback: async () => ({ id: mangaId, title: 'AniList title', coverUrl: 'AniList cover' }),
      isNotFoundError: () => false,
    },
    '@/lib/deadline': deadline,
    '@/lib/atsu': {
      buildAtsuReader: async ({ chapterId: id }) => {
        if (!atsuWorks) throw new Error('provider outage');
        atsuRead = id;
        return { chapterLabel: 'Chapter 1', chapters: [], pages: [{ id: 'p', image: '/api/atsu-image?u=p' }] };
      },
      primaryScanlator: () => ({ id: 'group-b' }),
    },
    '@/lib/weebcentral': { fetchWeebPages: async url => {
      const expected = chapterId === 'c2' ? '01J76XZ98RP72RJHAFQX6QV1TB' : '01J76XZ98RP72RJHAFQX6QV1TA';
      assert.equal(url, 'https://weebcentral.com/chapters/' + expected);
      return ['https://example.org/1.png'];
    } },
    '@/lib/mangakakalot': {
      KAKALOT_ID: /^kk-(chapter-[a-z0-9-]+)$/i,
      fetchKakalotPages: async (slug, chapter) => {
        assert.equal(slug, 'the-devil-butler');
        return [`https://img-r1.2xstorage.com/${slug}/${chapter}/0.webp`];
      },
    },
    '@/lib/read': {
      getProviderChapters: async (_, source) => {
        assert.equal(source, 'weebcentral', 'only a saved WeebCentral link needs its own list here');
        return { source: 'weebcentral', scanlators: [], chapters: [{ id: '01J76XZ98RP72RJHAFQX6QV1TB', number: 2 }] };
      },
      getChapterSource: async (_, alternate) => {
        if ((atsuDown || alternate) && kakalot) return kakalotList;
        if (atsuDown || alternate) return {
          source: 'weebcentral', scanlators: [], chapters: [
            { id: '01J76XZ98RP72RJHAFQX6QV1TA', number: 1, title: 'Day 1' },
            { id: '01J76XZ98RP72RJHAFQX6QV1TB', number: 2, title: 'Day 2' },
          ],
        };
        return { source: 'atsu', atsuId: 'atsu-manga', scanlators: [], chapters: [
          { id: 'atsu-chapter', number: 1, pageCount: 20, scanlationMangaId: 'group-a' },
          { id: 'atsu-chapter-b', number: 1, pageCount: 20, scanlationMangaId: 'group-b' },
        ] };
      },
    },
  });
  return { run: () => reader.buildReaderProps(mangaId, chapterId, hint), counts: () => ({ atsuRead }) };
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
  const savedChapter = await scenario({ mangaId: 'atsu:re441', chapterId: 'c2', hint: 2, atsuDown: true }).run();
  assert.equal(savedChapter.mangaId, 'atsu:re441');
  assert.equal(savedChapter.chapterLabel, 'Day 2');
  assert.equal(savedChapter.chapterNumber, 2);
  {
    const jobs = [];
    let calls = 0;
    const feed = load('app/api/feed/route.ts', {
      'next/server': { NextResponse: Response, after: fn => jobs.push(fn) },
      '@/lib/read': {
        recentChapters: id => id === 'atsu:re441' ? [{ id: 'c2', number: 2, createdAt: Date.now() }] : undefined,
        getChapterSource: async () => { calls++; throw Object.assign(new Error('busy'), { status: 429 }); },
      },
    });
    const ids = ['atsu:re441', ...Array.from({ length: 29 }, (_, i) => 'al:' + i)];
    const result = await feed.GET(new Request('https://hana.test/api/feed?ids=' + ids.join(',')));
    assert.equal((await result.json()).data['atsu:re441'][0].chapter, '2');
    assert.equal(calls, 0, 'the library does not compete with the reader on initial load');
    await jobs[0]();
    assert.equal(calls, 1, 'stop background work on rate limiting');
  }
  for (const options of [{ atsuDown: true, hint: 1 }, {}]) {
    const fallback = await scenario(options).run();
    assert.equal(fallback.source, 'weebcentral');
    assert.equal(fallback.currentChapterId, '01J76XZ98RP72RJHAFQX6QV1TA');
    assert.equal(fallback.nextHref, '/read/al:1/01J76XZ98RP72RJHAFQX6QV1TB?chapter=2');
    assert.equal(fallback.mangaCoverUrl, 'AniList cover');
    assert.equal(fallback.pages[0].image, '/api/chapter-image/01J76XZ98RP72RJHAFQX6QV1TA/0');
  }
  await assert.rejects(scenario({ atsuDown: true }).run(), /unavailable/);
  await assert.rejects(scenario({ chapterId: 'unknown', hint: 999 }).run(), /unavailable/);
  {
    const id = '01J76XZ98RP72RJHAFQX6QV1TA';
    const handler = load('app/api/chapter-image/[chapterId]/[page]/route.ts', {
      '@/lib/weebcentral': { fetchWeebPages: async () => [
        'https://official.lowee.us/example.jpg',
        'https://official.lowee.us.example.org/wrong.jpg',
        'https://hot.planeptune.us/manga/Chainsaw-Man/0080-003.png',
        'https://hot.planeptune.us.example.org/wrong.png',
      ] },
    });
    const serve = (page, chapterId = id) => handler.GET(new Request('https://hana.test'), {
      params: Promise.resolve({ chapterId, page }),
    });
    let calls = 0;
    try {
      global.fetch = async (url, init) => {
        calls++;
        assert.equal(url.href, calls === 1 ? 'https://official.lowee.us/example.jpg' : 'https://hot.planeptune.us/manga/Chainsaw-Man/0080-003.png');
        assert.equal(init.redirect, 'error');
        return new Response('ok', { headers: { 'Content-Type': 'image/jpeg' } });
      };
      assert.equal((await serve('-1')).status, 400);
      assert.equal((await serve('0', '../bad')).status, 400);
      assert.equal((await serve('1')).status, 502);
      assert.equal((await serve('4')).status, 404);
      assert.equal((await serve('3')).status, 502);
      assert.equal(await (await serve('0')).text(), 'ok');
      assert.equal(await (await serve('2')).text(), 'ok');
      assert.equal(calls, 2);
      global.fetch = async () => new Response('<html>');
      assert.equal((await serve('0')).status, 502);

      const { mangaKakalotUrl } = load('lib/mangakakalot.ts', { './title': titleMatching, './ttl-cache': ttlCache });
      global.fetch = async url => url.includes('/search?')
        ? new Response('<a href="/manga/hirayasumi" title="Hirayasumi">')
        : Response.json({ data: {
          chapters: [{ chapter_num: 1, chapter_slug: 'chapter-1' }],
          pagination: { has_more: false },
        } });
      assert.equal(await mangaKakalotUrl('Hirayasumi', 1), 'https://www.mangagoku.com/manga/hirayasumi/chapter-1');
      assert.equal(await mangaKakalotUrl('Hirayasumi', 2), 'https://www.mangagoku.com/manga/hirayasumi');
    } finally {
      global.fetch = originalFetch;
    }
  }
  const exact = await scenario({ atsuWorks: true }).run();
  assert.equal(exact.mangaTitle, 'AniList title');
  assert.equal(exact.mangaCoverUrl, 'AniList cover');
  assert.equal(exact.currentChapterId, 'atsu-chapter');
  // Saved links from a provider the title no longer uses must still open on Atsu.
  for (const chapterId of ['c1', '0515654a-5f31-4dc1-a4d3-14c9130a0b31', 'gone-atsu-id']) {
    const moved = scenario({ atsuWorks: true, chapterId, hint: chapterId === 'c1' ? undefined : 1 });
    const data = await moved.run();
    assert.equal(data.source, 'atsu', `${chapterId} should resolve on Atsu by chapter number`);
    assert.equal(moved.counts().atsuRead, 'atsu-chapter-b', 'prefer the main scanlation group');
    assert.equal(data.currentChapterId, 'atsu-chapter-b');
  }
  {
    const saved = { id: 'atsu:re441', title: 'Hirayasumi', links: { al: '132288' }, coverUrl: '/api/atsu-image/broken' };
    const al = { id: 'al:132288', title: 'Hirayasumi', coverUrl: 'AniList cover', bannerUrl: 'AniList banner' };
    const catalog = load('lib/catalog.ts', {
      react: { cache: fn => fn }, '@/lib/stable-cache': stableCacheMock,
      './deadline': deadline, './title': titleMatching, './source': load('lib/source.ts', {}),
      './manga-snapshot': { readMangaSnapshot: async () => saved, saveMangaSnapshot() {} },
      './anilist': { fetchAniListById: async ref => { assert.equal(ref, '132288'); return al; } },
    });
    assert.deepEqual(await catalog.fetchCatalogManga(saved.id), { ...al, id: saved.id });
  }
  {
    // Kakalot chapters load through its own image route.
    const latest = await scenario({ kakalot: true, atsuDown: true, chapterId: 'kk-chapter-2' }).run();
    assert.equal(latest.source, 'kakalot');
    assert.equal(latest.prevHref, '/read/al:1/kk-chapter-1?chapter=1');
    assert.deepEqual(latest.pages.map((page) => page.image), ['/api/kakalot-image/the-devil-butler/chapter-2/0.webp']);
    // A WeebCentral link saved before Kakalot pulled ahead opens the same chapter there.
    const moved = await scenario({ kakalot: true, chapterId: '01J76XZ98RP72RJHAFQX6QV1TB' }).run();
    assert.equal(moved.currentChapterId, 'kk-chapter-2');
  }
  {
    // The more caught-up of WeebCentral and Kakalot is used; ties keep WeebCentral.
    const lists = { weeb: null, kakalot: null };
    const read = load('lib/read.ts', {
      react: { cache: (fn) => fn }, '@/lib/stable-cache': stableCacheMock, './deadline': deadline,
      './home-row': {}, './ttl-cache': ttlCache, './source': load('lib/source.ts', {}), './anilist': {},
      './atsu': {},
      './catalog': { aniListRef: async () => '1', fetchCatalogMangaWithFallback: async () => ({ title: 'The Devil Butler' }) },
      './weebcentral': { getWeebLookupData: async () => ({ chapters: lists.weeb }) },
      './mangakakalot': {
        findKakalotSlug: async () => 'the-devil-butler',
        fetchKakalotChapters: async () => lists.kakalot,
      },
    });
    const rows = (...numbers) => numbers.map((number) => ({ id: `id-${number}`, label: `Chapter ${number}`, number, slug: `chapter-${number}` }));
    lists.weeb = rows(1, 936); lists.kakalot = rows(1, 954);
    assert.equal((await read.getChapterSource('al:1', true)).source, 'kakalot');
    lists.weeb = rows(1, 954);
    assert.equal((await read.getChapterSource('al:1', true)).source, 'weebcentral');
    lists.weeb = []; lists.kakalot = rows(3);
    const only = await read.getChapterSource('al:1', true);
    assert.equal(only.source, 'kakalot');
    assert.equal(only.kakalotSlug, 'the-devil-butler');
  }
  {
    const kakalot = load('lib/mangakakalot.ts', { './title': titleMatching, './ttl-cache': ttlCache });
    const urls = [];
    try {
      global.fetch = async (url, init) => {
        urls.push([String(url), init?.headers?.Referer]);
        return new Response(`<img src="https://img-r1.2xstorage.com/the-devil-butler/954/0.webp"/>
          <img src="https://img-r1.2xstorage.com/the-devil-butler/954/1.webp"/>
          <img src="https://img-r1.2xstorage.com/other-series/1/0.webp"/>
          <img src="https://cdn.example.org/the-devil-butler/954/ad.webp"/>`);
      };
      assert.deepEqual(await kakalot.fetchKakalotPages('the-devil-butler', 'chapter-954'), [
        'https://img-r1.2xstorage.com/the-devil-butler/954/0.webp',
        'https://img-r1.2xstorage.com/the-devil-butler/954/1.webp',
      ], 'only this series\' pages on the image CDN');
      assert.deepEqual(await kakalot.fetchKakalotPages('../x', 'chapter-1'), []);
      await Promise.all([1, 2, 3].map(() => kakalot.fetchKakalotPages('the-devil-butler', 'chapter-954')));
      assert.equal(urls.length, 1, 'page lists are fetched once, then reused');
    } finally {
      global.fetch = originalFetch;
    }
    const handler = load('app/api/kakalot-image/[slug]/[chapter]/[page]/route.ts', {
      '@/lib/mangakakalot': {
        fetchKakalotPages: async () => ['https://img-r1.2xstorage.com/the-devil-butler/954/0.webp'],
        fetchKakalotImage: async (url) => {
          assert.equal(url, 'https://img-r1.2xstorage.com/the-devil-butler/954/0.webp');
          return new Response('img', { headers: { 'Content-Type': 'image/webp' } });
        },
      },
    });
    const serve = (slug, chapter, page) => handler.GET(new Request('https://hana.test'), {
      params: Promise.resolve({ slug, chapter, page }),
    });
    assert.equal((await serve('the-devil-butler', 'chapter-954', '-1')).status, 400);
    assert.equal((await serve('..', 'chapter-954', '0')).status, 400);
    assert.equal((await serve('the-devil-butler', 'secret', '0')).status, 400);
    assert.equal((await serve('the-devil-butler', 'chapter-954', '1')).status, 404);
    assert.equal(await (await serve('the-devil-butler', 'chapter-954', '0')).text(), 'img');
    const edge = await serve('the-devil-butler', 'chapter-954', '0.webp');
    assert.equal(await edge.text(), 'img', 'the edge-cacheable .webp form serves the same page');
    assert.match(edge.headers.get('Cache-Control'), /s-maxage=2592000/);
    assert.equal((await serve('the-devil-butler', 'chapter-954', '0.png')).status, 400);
    assert.throws(() => kakalot.fetchKakalotImage('https://evil.example.org/x.webp', AbortSignal.timeout(10)),
      /Unexpected/, 'only the Kakalot CDN is fetched');
  }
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
    for (const path of ['posters/a.webp', '/posters/a.webp', 'static/posters/a.webp', '/static/posters/a.webp']) {
      assert.equal(atsu.atsuPosterUrl(path), '/api/atsu-image/static/posters/a.webp');
    }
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
  {
    const oldFetch = global.fetch;
    const oldEnabled = process.env.HANA_ATSU;
    try {
      process.env.HANA_ATSU = '1';
      const atsu = load('lib/atsu.ts', { './title': titleMatching, './ttl-cache': ttlCache });
      let calls = 0;
      global.fetch = async () => {
        calls++;
        return new Response('blocked', { status: 403 });
      };
      await assert.rejects(atsu.searchAtsu('Hirayasumi'), /403/);
      await assert.rejects(atsu.listAtsuManga(), /temporarily unavailable/);
      assert.equal(calls, 1);
      const art = load('lib/manga-art.ts', {});
      const route = load('app/api/manga-art/route.ts', { '@/lib/manga-art': art });
      const request = (path) => new Request('https://hana.local/api/manga-art?path=' + encodeURIComponent(path));
      const path = '/file/anilistcdn/media/manga/cover/medium/bx132288-YnkpDO1wNHNM.png';
      for (const bad of ['https://example.org', path + '/../secret', path + '?redirect=1']) {
        assert.equal((await route.GET(request(bad))).status, 400);
      }
      assert.equal(calls, 1);
      global.fetch = async (url, options) => {
        assert.equal(url, 'https://s4.anilist.co' + path);
        assert.equal(options.redirect, 'error');
        return new Response('image', { headers: { 'Content-Type': 'image/png' } });
      };
      assert.equal(await (await route.GET(request(path))).text(), 'image');
      global.fetch = async () => new Response('<html>');
      assert.equal((await route.GET(request(path))).status, 502);
    } finally {
      global.fetch = oldFetch;
      if (oldEnabled === undefined) delete process.env.HANA_ATSU;
      else process.env.HANA_ATSU = oldEnabled;
    }
  }
  console.log('Reader loading checks passed: AniList metadata, Atsu and WeebCentral chapters, legacy IDs, preloading, cacheable Atsu image URLs');
})().catch((error) => { console.error(error); process.exitCode = 1; });
