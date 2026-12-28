/* eslint-disable @typescript-eslint/no-require-imports -- Plain Node test loading TypeScript sources. */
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
  mod.require = (id) => id.startsWith('@/') ? load(`${id.slice(2)}.ts`)
    : id.startsWith('./') ? load(path.join(path.dirname(file), `${id}.ts`)) : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  return mod.exports;
}

const { shareTarget, isAnimeTarget } = load('lib/share/target.ts');
const { fitTitle, textWidth } = load('lib/share/fit.ts');
const kind = (link) => { const t = shareTarget(link); return t.kind === 'fixed' ? t.fallback : t.kind; };

for (const [link, expected] of Object.entries({
  '/': 'home', '/browse': 'browse', '/browse?genres=Action': 'genre', '/browse?genres=Buy+now': 'browse',
  '/search': 'search', '/search?q=Berserk': 'results', '/search?author=Eiichirou+Oda': 'author', '/library': 'library',
  '/manga/al:132288': 'manga', '/manga/al%3A132288/characters': 'characters', '/read/al:132288': 'reader',
  '/read/atsu:re441/c2?chapter=2': 'chapter', '/anime': 'anime', '/anime/browse': 'anime-browse',
  '/anime/browse?genres=Fantasy': 'anime-genre', '/anime/search': 'anime-search', '/anime/search?q=Death+Note': 'anime-results',
  '/anime/library': 'watchlist', '/anime/al:154587': 'series', '/watch/al:154587': 'watch',
  '/watch/al:154587?episode=1': 'episode', '/anime/unlock?next=/anime': 'unlock', '/about': 'about', '/account': 'account',
  '/login': 'login', '/manga/<script>': 'home', '/%E0%A4%A': 'home', '//evil.example/x': 'home',
})) assert.equal(kind(link), expected, link);

assert.equal(shareTarget('/read/atsu:re441/c2').number, 2, 'old chapter links carry their number in the id');
assert.equal(shareTarget('/read/al:1/X?chapter=12.5').number, 12.5);
assert.equal(isAnimeTarget(shareTarget('/x/../watch/al:1')), true, 'an odd path must not dodge the anime switch');
assert.equal(isAnimeTarget(shareTarget('/manga/al:1')), false);

for (const card of ['home', 'browse', 'search', 'library', 'about', 'account', 'login', 'anime', 'anime-browse', 'anime-search', 'watchlist', 'unlock']) {
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'social', `${card}.jpg`)), `${card}.jpg is missing`);
}

for (const title of ['A', 'Hirayasumi', 'W'.repeat(60), '転生したらスライムだった件 '.repeat(8), 'My Next Life as a Villainess: All Routes Lead to Doom! '.repeat(4)]) {
  const { size, lines } = fitTitle(title, 535);
  assert.ok(lines.length >= 1 && lines.length <= 4);
  for (const line of lines) assert.ok(textWidth(line) * size <= 535.01, `"${line}" runs into the picture`);
}
const { watchTitle } = load('lib/anime/types.ts');
assert.equal(watchTitle({ title: 'Frieren', format: 'TV' }, 5), 'Frieren, Episode 5');
assert.equal(watchTitle({ title: 'Your Name.', format: 'MOVIE' }, 1), 'Your Name.', 'a movie has no episode number');
assert.equal(watchTitle({ title: 'Parts', format: 'MOVIE', episodes: 3 }, 2), 'Parts, Episode 2', 'a movie in parts keeps its numbers');
const { ANIME_PAGES, animeMetadata } = load('lib/anime/metadata.ts');
for (const [title] of Object.values(ANIME_PAGES)) assert.match(title, /^Hana \| | \| Hana$/);
assert.equal(animeMetadata('/watch/al:1', 'A | Hana').robots.index, false, 'anime pages stay out of search engines');

console.log('Share card checks passed: link types, anime titles, anime switch, fixed images, headline fitting');
