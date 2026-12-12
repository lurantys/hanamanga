/* eslint-disable @typescript-eslint/no-require-imports -- Compile the AniList client against a fake fetch. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(file) {
  const filename = path.resolve(__dirname, '..', file);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = module.paths;
  mod.require = (id) => id.startsWith('./') ? load(path.join(path.dirname(file), id) + '.ts') : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  return mod.exports;
}

const media = { id: 7, title: { romaji: 'Title', english: 'Title' }, coverImage: {}, genres: [], tags: [], staff: { edges: [] } };
const ok = () => new Response(JSON.stringify({ data: { Media: media } }), { status: 200 });
const limited = (retryAfter) => new Response('{}', { status: 429, headers: { 'retry-after': String(retryAfter) } });
const timeout = (ms, label) => Promise.race([
  label,
  new Promise((_, reject) => setTimeout(() => reject(new Error('hung: ' + ms + 'ms')), ms)),
]);

(async () => {
  const anilist = load('lib/anilist.ts');

  // A short 429 is retried once and resolves; it used to await itself forever.
  let calls = 0;
  global.fetch = async () => (++calls === 1 ? limited(1) : ok());
  const manga = await timeout(4000, anilist.fetchAniListById('7'));
  assert.equal(manga.title, 'Title');
  assert.equal(calls, 2);

  // A long 429 fails fast and blocks later requests without hitting AniList.
  anilist.resetAniListRateLimit();
  calls = 0;
  global.fetch = async () => { calls++; return limited(60); };
  const started = Date.now();
  await assert.rejects(timeout(4000, anilist.fetchAniListById('8')), (e) => e.status === 429);
  await assert.rejects(timeout(4000, anilist.fetchAniListById('9')), (e) => e.status === 429);
  assert.equal(calls, 1);
  assert.ok(Date.now() - started < 1000, 'rate-limited lookups should fail fast');

  anilist.resetAniListRateLimit();
  global.fetch = async () => ok();
  assert.equal((await anilist.fetchAniListById('10')).title, 'Title');
  // Near the limit, reader (low-priority) calls are refused locally and the
  // remaining quota is kept for manga pages.
  anilist.resetAniListRateLimit();
  calls = 0;
  global.fetch = async () => { calls++; return new Response(JSON.stringify({ data: { Media: media } }), { status: 200, headers: { 'x-ratelimit-remaining': '12' } }); };
  await anilist.fetchAniListById('20');
  await assert.rejects(anilist.withLowAniListPriority(() => anilist.fetchAniListById('21')), (e) => e.status === 429);
  assert.equal(calls, 1);
  assert.equal((await anilist.fetchAniListById('22')).title, 'Title');
  assert.equal(calls, 2);
  global.fetch = async () => { calls++; return new Response(JSON.stringify({ data: { Media: media } }), { status: 200, headers: { 'x-ratelimit-remaining': '25' } }); };
  anilist.resetAniListRateLimit();
  await anilist.fetchAniListById('23');
  assert.equal((await anilist.withLowAniListPriority(() => anilist.fetchAniListById('24'))).title, 'Title');

  // Saved catalog copies survive a restart and come back under the same id.
  const os = require('node:os');
  process.env.HANA_SNAPSHOT_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hana-snap-'));
  const snapshot = load('lib/manga-snapshot.ts');
  snapshot.saveMangaSnapshot('al:7', { id: 'al:7', title: 'Saved' });
  for (let i = 0; i < 50 && !(await snapshot.readMangaSnapshot('al:7')); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal((await snapshot.readMangaSnapshot('al:7')).title, 'Saved');
  assert.equal(await snapshot.readMangaSnapshot('al:404'), null);
  assert.equal((await snapshot.readMangaSnapshot('al%3A7')).title, 'Saved');
  const reloaded = load('lib/manga-snapshot.ts');
  assert.equal((await reloaded.readMangaSnapshot('al:7')).title, 'Saved');
  fs.rmSync(process.env.HANA_SNAPSHOT_DIR, { recursive: true, force: true });

  // The catalog fallback runs inside ISR renders and unstable_cache, where
  // reading cookies crashes the page with a 500.
  const catalogSource = fs.readFileSync(path.resolve(__dirname, '..', 'lib/catalog.ts'), 'utf8');
  assert.doesNotMatch(catalogSource, /supabase\/server|cookies\(/);

  console.log('AniList rate-limit tests passed: 429 retry, fail-fast window, reader quota reserve, saved catalog copies');
})().catch((error) => { console.error(error); process.exit(1); });
