/* eslint-disable @typescript-eslint/no-require-imports -- Run the TypeScript route with stub providers. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(file, mocks = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function('exports', 'require', code)(exports, id => mocks[id] ?? require(id));
  return exports;
}

(async () => {
  const al = { id: 'al:1', coverUrl: 'https://s4.anilist.co/1.jpg' };
  const second = { ...al, id: 'al:2' };
  const md = { id: 'fallback', coverUrl: 'https://uploads.mangadex.org/cover.jpg' };
  let available = false;
  const pools = new Map();
  const { GET } = load('app/api/recommend/route.ts', {
    '@/lib/stable-cache': { stableCache: fn => async (...args) => {
      const key = JSON.stringify(args);
      if (!pools.has(key)) pools.set(key, await fn(...args));
      return pools.get(key);
    } },
    '@/lib/anilist': { fetchAniListList: async () => {
      if (!available) throw new Error('429');
      return { data: [al, { id: 'al:3', coverUrl: null }] };
    } },
    '@/lib/mangadex': {
      getTagId: async () => 'tag',
      fetchMangaList: async () => ({ data: [md] }),
      toCardManga: item => item,
    },
  });
  const url = 'https://example.org/api/recommend?tags=Action:1';
  const fallback = await GET(new Request(url));
  assert.match(fallback.headers.get('cache-control'), /no-store/);
  assert.equal(fallback.status, 502);
  assert.deepEqual((await fallback.json()).data, []);
  assert.equal(pools.size, 0);
  available = true;
  assert.deepEqual((await (await GET(new Request(url))).json()).data, [al]);
  assert.equal(pools.size, 2);
  for (const cards of pools.values()) assert.deepEqual(cards, [al]);

  const { fetchRecommendations, clearFetchJsonCache } = load('lib/api-fetch.ts');
  let calls = 0;
  let cards = [md, al];
  global.fetch = async (_, options) => {
    assert.equal(options.cache, 'no-store');
    calls++;
    return Response.json({ data: cards });
  };
  const read = () => fetchRecommendations(url);
  const mixed = await read();
  mixed.coverResult(md.id, true);
  mixed.coverResult(al.id, true);
  cards = [al, second];
  const broken = await read();
  assert.equal(calls, 2);
  broken.coverResult(al.id, false);
  broken.coverResult(second.id, true);
  const partial = await read();
  assert.equal(calls, 3);
  partial.coverResult(al.id, true);
  const healthy = await read();
  assert.equal(calls, 4);
  healthy.coverResult(al.id, true);
  healthy.coverResult(second.id, true);
  const hit = await read();
  assert.equal(calls, 4);
  hit.coverResult(second.id, false);
  const pending = await read();
  assert.equal(calls, 5);
  clearFetchJsonCache();
  pending.coverResult(al.id, true);
  pending.coverResult(second.id, true);
  await Promise.all([read(), read()]);
  assert.equal(calls, 6);
  console.log('Recommendation cache checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
