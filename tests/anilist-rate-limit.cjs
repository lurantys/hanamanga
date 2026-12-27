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
  const trending = { data: [{ id: 'al:7', title: 'Saved' }], total: 1, limit: 18, offset: 0 };
  await load('lib/home-row.ts').homeRow('trending', async () => trending);
  const { homeRow } = load('lib/home-row.ts');
  const unavailable = async () => { throw new Error('429'); };
  assert.deepEqual(await homeRow('trending', unavailable), trending);
  assert.deepEqual(await homeRow('trending', async () => ({ data: [] })), trending);
  await assert.rejects(homeRow('KR', unavailable), /429/);
  fs.rmSync(process.env.HANA_SNAPSHOT_DIR, { recursive: true, force: true });

  // The catalog fallback runs inside ISR renders and unstable_cache, where
  // reading cookies crashes the page with a 500.
  const catalogSource = fs.readFileSync(path.resolve(__dirname, '..', 'lib/catalog.ts'), 'utf8');
  assert.doesNotMatch(catalogSource, /supabase\/server|cookies\(/);

  // Cache keys must not depend on the (minified, per-build) function source.
  {
    const filename = path.resolve(__dirname, '..', 'lib/stable-cache.ts');
    const mod = new Module(filename, module);
    mod.filename = filename;
    const seen = [];
    mod.require = (id) => id === 'next/cache'
      ? { unstable_cache: (cb, keyParts) => { seen.push(`${cb.toString()}|${keyParts}`); return cb; } }
      : require(id);
    mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, filename);
    const buildA = mod.exports.stableCache(async function E(t) { return t; }, ['catalog-manga-v2']);
    mod.exports.stableCache(async function Q(x) { return x; }, ['catalog-manga-v2']);
    assert.equal(seen[0], seen[1]);
    assert.equal(await buildA(5), 5);
  }

  console.log('AniList rate-limit tests passed: 429 retry, fail-fast window, saved catalog copies, deploy-stable cache keys');
})().catch((error) => { console.error(error); process.exit(1); });
