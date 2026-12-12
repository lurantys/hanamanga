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
  console.log('AniList rate-limit tests passed');
})().catch((error) => { console.error(error); process.exit(1); });
