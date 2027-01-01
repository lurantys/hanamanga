/* eslint-disable @typescript-eslint/no-require-imports -- Run the TypeScript modules against an in-memory account. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const compiled = new Map();
/** Loads a module and what it imports with its own globals, so one process can be several browsers. */
function loader(mocks, globals = {}) {
  const loaded = new Map();
  const load = (file) => {
    if (loaded.has(file)) return loaded.get(file);
    if (!compiled.has(file)) compiled.set(file, ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    }).outputText);
    const exports = {};
    loaded.set(file, exports);
    const requireFrom = (id) => {
      if (mocks[id]) return mocks[id];
      if (!/^(\.|@\/)/.test(id)) return require(id);
      const target = id.startsWith('@/') ? id.slice(2) : path.posix.join(path.posix.dirname(file), id);
      return load(fs.existsSync(`${target}.ts`) ? `${target}.ts` : `${target}.tsx`);
    };
    new Function('exports', 'require', ...Object.keys(globals), compiled.get(file))(exports, requireFrom, ...Object.values(globals));
    return exports;
  };
  return load;
}

/* ---------- a small Supabase ---------- */
const UNIQUE = {
  hana_anime_history: ['user_id', 'anime_id', 'episode'],
  hana_anime_library: ['user_id', 'anime_id'], hana_anime_progress: ['user_id', 'anime_id'],
  hana_anime_watched: ['user_id', 'anime_id', 'episode'], hana_anime_settings: ['user_id'],
};
const db = Object.fromEntries([...Object.keys(UNIQUE), 'hana_oauth'].map((name) => [name, []]));
const channels = new Set();
let ids = 0, requests = 0, offline = false;
const announce = (table, eventType, row, old = {}) => {
  // As in production: a deleted row is announced to everyone, by id only.
  for (const channel of channels) for (const [name, fn] of channel.listeners) if (name === table) setTimeout(() => fn({ eventType, new: structuredClone(row), old }), 5);
};
function client() {
  return {
    from(table) {
      const filters = [];
      let action = 'select', payload, range = [0, 999], order = [];
      const run = () => {
        requests++;
        if (offline) return { data: null, error: { message: 'offline' } };
        const match = (row) => filters.every((f) => f(row));
        if (action === 'upsert') {
          const seen = new Set();
          for (const value of [payload].flat().map((v) => structuredClone(v))) {
            const key = JSON.stringify(UNIQUE[table].map((c) => value[c]));
            assert.ok(!seen.has(key), 'a batch may not touch a row twice');
            seen.add(key);
            const existing = db[table].find((row) => JSON.stringify(UNIQUE[table].map((c) => row[c])) === key);
            if (existing) { Object.assign(existing, value); announce(table, 'UPDATE', existing); }
            else { const row = { id: `row-${++ids}`, provider_state: {}, ...value }; db[table].push(row); announce(table, 'INSERT', row); }
          }
          return { error: null };
        }
        if (action === 'update') { for (const row of db[table].filter(match)) { Object.assign(row, structuredClone(payload)); announce(table, 'UPDATE', row); } return { error: null }; }
        if (action === 'delete') {
          const gone = db[table].filter(match);
          db[table] = db[table].filter((row) => !gone.includes(row));
          for (const row of gone) announce(table, 'DELETE', {}, { id: row.id });
          return { error: null };
        }
        const rows = db[table].filter(match).sort((a, b) => { for (const c of order) if (a[c] !== b[c]) return a[c] < b[c] ? -1 : 1; return 0; });
        return { data: structuredClone(rows.slice(range[0], range[1] + 1)), error: null };
      };
      const query = {
        select: () => query, order: (c) => (order.push(c), query), range: (...r) => (range = r, query),
        eq: (c, v) => (filters.push((r) => r[c] === v), query), gte: (c, v) => (filters.push((r) => r[c] >= v), query),
        in: (c, v) => (filters.push((r) => v.includes(r[c])), query),
        upsert: (v) => (action = 'upsert', payload = v, query), update: (v) => (action = 'update', payload = v, query),
        delete: () => (action = 'delete', query),
        then: (resolve, reject) => new Promise((done) => setTimeout(done, 1)).then(run).then(resolve, reject),
      };
      return query;
    },
    channel() {
      const channel = { listeners: [], on: (_, { table }, fn) => (channel.listeners.push([table, fn]), channel), subscribe: () => (channels.add(channel), channel) };
      return channel;
    },
    removeChannel: async (channel) => { channels.delete(channel); },
  };
}

function browser(store = new Map()) {
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible', cookie: 'hana-anime=1' });
  const localStorage = {
    getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
    key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; },
  };
  const load = loader({ '../supabase/client': { createClient: client } }, { window: new EventTarget(), document, localStorage });
  let sent = 0;
  return {
    store, document, storage: load('lib/anime/storage.ts'), sync: load('lib/anime/sync.ts'), prefs: load('lib/anime/player-prefs.ts'),
    async signIn(user) { this.sync.startAnimeSync(user, () => sent++); await this.sync.pullAnime(); },
    sent: () => sent,
  };
}
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const show = (id, extra = {}) => ({ key: `al:${id}`, id, idMal: id + 1000, title: `Show ${id}`, genres: ['Action'], status: 'FINISHED', episodes: 12, format: 'TV', ...extra });
const mine = (table, user) => db[table].filter((row) => row.user_id === user);
const titles = (b) => b.storage.getLibrary().map((a) => a.key);

async function accounts() {
  const guest = browser();
  guest.prefs.setPrefs({ historyPaused: true });
  guest.storage.savePosition(show(7), { episode: 1, seconds: 60, duration: 120 });
  guest.storage.completeEpisode(show(7), 1, 2);
  assert.equal(guest.storage.getHistory().length, 0);
  assert.equal(guest.storage.getProgress('al:7').episode, 2);
  guest.prefs.setPrefs({ historyPaused: false });
  guest.storage.completeEpisode(show(7), 2, 3);
  assert.deepEqual(guest.storage.getHistory().map(e => e.episode), [2]);
  guest.storage.removeHistory();
  assert.equal(guest.storage.getHistory().length, 0);
  assert.equal(guest.storage.getProgress('al:7').episode, 3);

  // Lists from before accounts: no dates, no status, newest first.
  const phone = browser(new Map([
    ['hana-anime:library', JSON.stringify([show(2), show(1)])],
    ['hana-anime:progress', JSON.stringify([{ animeKey: 'al:2', title: 'Show 2', episode: 3, fraction: 0.123456, seconds: 170, updatedAt: 5 }])],
    ['hana-anime:watched', JSON.stringify({ 'al:2': { 1: { f: 1, s: 0 }, 2: { f: 1, s: 1300 }, 3: { f: 0.123456, s: 170 }, 4: { f: 0, s: 0 } } })],
    ['hana-anime:finished', JSON.stringify({ 'al:1': 9 })],
  ]));
  phone.storage.savePosition(show(2), { episode: 3, seconds: 170, duration: 1400 });
  await phone.signIn('ann');
  assert.deepEqual(titles(phone), ['al:2', 'al:1'], 'existing lists move into the account');
  assert.equal(phone.store.has('hana-anime:library'), false);
  assert.deepEqual(mine('hana_anime_library', 'ann').map((r) => [r.anime_id, r.library_status]).sort(), [['al:1', 'finished'], ['al:2', 'watching']]);
  assert.equal(mine('hana_anime_watched', 'ann').length, 3, 'an unwatched mark is not stored');

  const laptop = browser();
  await laptop.signIn('ann');
  assert.deepEqual(titles(laptop), ['al:2', 'al:1']);
  assert.equal(laptop.storage.getProgress('al:2').seconds, 170);
  assert.equal(laptop.storage.getHistory().find(e => e.animeKey === 'al:2').seconds, 170);
  assert.equal(laptop.storage.isFinished('al:1'), true);
  assert.equal(laptop.storage.isWatched(laptop.storage.getWatched('al:2'), 2), true);

  // Nothing changed, so nothing is written: neither echoes nor a second pass.
  await wait(1100);
  const writes = JSON.stringify(db);
  const before = requests;
  await phone.sync.pushAnime(); await laptop.sync.pushAnime();
  assert.equal(requests, before, 'in step means no requests');
  assert.equal(JSON.stringify(db), writes);

  // Live: a movie saved and finished on the phone, a title removed on the laptop.
  const movie = show(3, { format: 'MOVIE', episodes: 1 });
  phone.storage.addToLibrary(movie);
  phone.storage.savePosition(movie, { episode: 1, seconds: 6000, duration: 6200 });
  phone.storage.completeEpisode(movie, 1, null);
  await phone.sync.pushAnime();
  laptop.storage.removeFromLibrary('al:1');
  await laptop.sync.pushAnime();
  await wait(700);
  assert.equal(laptop.storage.getWatchStatus('al:3'), 'finished');
  const movies = laptop.storage.getHistory().filter(e => e.animeKey === 'al:3');
  assert.equal(movies.length, 1);
  assert.equal(movies[0].fraction, 1);
  laptop.storage.removeHistory(movies[0]);
  await laptop.sync.pushAnime();
  await wait(700);
  assert.ok(!phone.storage.getHistory().some(e => e.animeKey === 'al:3'));
  assert.equal(phone.storage.isFinished('al:3'), true);
  assert.deepEqual(titles(phone).sort(), ['al:2', 'al:3'], 'removals reach the other device');
  assert.equal(phone.storage.isFinished('al:1'), false);
  assert.ok(phone.sent() > 0, 'AniList and MAL are told about it');

  // Clearing Continue Watching and marks, and unmarking an episode.
  phone.storage.clearProgress('al:2');
  phone.storage.setEpisodesWatched('al:2', [2], false);
  await phone.sync.pushAnime();
  await wait(700);
  assert.equal(laptop.storage.getProgress('al:2'), null);
  assert.equal(laptop.storage.isWatched(laptop.storage.getWatched('al:2'), 2), false);

  // Closed on both sides, then both change: the removal sticks and the later position wins.
  await laptop.sync.stopAnimeSync();
  phone.storage.removeFromLibrary('al:3');
  const two = show(2);
  phone.storage.savePosition(two, { episode: 5, seconds: 100, duration: 1000 });
  await phone.sync.pushAnime();
  await wait(5);
  laptop.storage.savePosition(two, { episode: 6, seconds: 200, duration: 1000 });
  await laptop.signIn('ann');
  await phone.sync.pullAnime();
  assert.deepEqual([titles(laptop), titles(phone)], [['al:2'], ['al:2']], 'a removed title does not come back');
  assert.deepEqual([phone, laptop].map((b) => b.storage.getProgress('al:2').episode), [6, 6]);
  assert.deepEqual(phone.storage.getWatched('al:2')[5], { f: 0.1, s: 100 });
  for (const b of [phone, laptop]) assert.deepEqual([5, 6].map((n) => b.storage.getWatched('al:2')[n].s), [100, 200]);

  // Offline changes are kept and sent later.
  offline = true;
  const warn = console.warn; console.warn = () => {};
  phone.storage.addToLibrary(show(4));
  await phone.sync.pullAnime();
  console.warn = warn; offline = false;
  assert.deepEqual(titles(phone), ['al:4', 'al:2']);
  await phone.sync.pullAnime();
  assert.ok(mine('hana_anime_library', 'ann').some((r) => r.anime_id === 'al:4'));

  // More rows than one request returns.
  phone.storage.setEpisodesWatched('al:4', Array.from({ length: 1500 }, (_, i) => i + 1), true);
  await phone.sync.pushAnime();
  await laptop.sync.pullAnime();
  assert.equal(Object.keys(laptop.storage.getWatched('al:4')).length, 1500);

  // Player settings follow the account; volume stays on the device.
  const { audioLanguage, preferredAudio, preferredTrack } = phone.prefs;
  assert.equal(audioLanguage('eng', 'English Dub'), audioLanguage('en-US', 'English'));
  assert.equal(audioLanguage(undefined, 'Japanese (Original)'), 'ja');
  phone.prefs.setPrefs({ speed: 1.5, volume: 0.2, track: 'dub', source: 'provider/2',
    audioLanguage: { lang: 'en', name: 'English Dub' }, subtitles: { sub: 'english', dub: 'off' } });
  await phone.sync.pushAnime();
  await laptop.sync.pullAnime();
  assert.equal(laptop.prefs.getPrefs().speed, 1.5);
  assert.equal(laptop.prefs.getPrefs().volume, 1);
  const savedPrefs = laptop.prefs.getPrefs();
  assert.equal(savedPrefs.source, 'provider/2');
  assert.equal(savedPrefs.audioLanguage.name, 'English Dub');
  assert.equal(savedPrefs.subtitles.dub, 'off');
  assert.equal(preferredTrack([{ id: 'ssub' }], savedPrefs.track).id, 'ssub');
  assert.equal(preferredAudio(savedPrefs), 'en');
  assert.equal(preferredTrack([{ id: 'ssub' }, { id: 'dub' }], laptop.prefs.getPrefs().track).id, 'dub');
  assert.equal(preferredTrack([{ id: 'dub' }, { id: 'sub' }], 'ssub').id, 'sub');

  // Hidden pages stop listening and catch up when shown again.
  laptop.document.visibilityState = 'hidden';
  laptop.document.dispatchEvent(new Event('visibilitychange'));
  phone.storage.addToLibrary(show(5));
  await phone.sync.pushAnime();
  laptop.document.visibilityState = 'visible';
  laptop.document.dispatchEvent(new Event('visibilitychange'));
  await laptop.sync.pushAnime();
  assert.ok(titles(laptop).includes('al:5'));

  // The player saves every few seconds without being asked to sync.
  const tablet = browser();
  await tablet.signIn('ann');
  await wait(1000);
  tablet.storage.savePosition(show(5), { episode: 1, seconds: 50, duration: 1000 });
  await wait(1500);
  assert.equal(laptop.storage.getProgress('al:5')?.seconds, 50, 'changes are sent by themselves');
  await tablet.sync.forgetAnimeAccount('ann');
  await phone.sync.pullAnime();

  // Signing out empties this browser and leaves the account alone.
  const saved = mine('hana_anime_library', 'ann').length;
  await phone.sync.pushAnime();
  await phone.sync.forgetAnimeAccount('ann');
  assert.deepEqual(titles(phone), []);
  assert.equal([...phone.store.keys()].some((k) => k.endsWith(':ann')), false);
  await wait(900);
  assert.equal(mine('hana_anime_library', 'ann').length, saved);

  // Signed-out lists made after that, and other accounts, stay separate.
  phone.storage.addToLibrary(show(8));
  await phone.signIn('bob');
  assert.deepEqual(titles(phone), []);
  assert.equal(mine('hana_anime_library', 'bob').length, 0);
  await phone.sync.stopAnimeSync();
  phone.storage.setAnimeAccount(null);
  assert.deepEqual(titles(phone), ['al:8']);
  await laptop.sync.forgetAnimeAccount('ann');
}

async function providers() {
  const lists = { anilist: new Map(), mal: new Map() };
  const saves = [];
  const media = (id) => ({ id, idMal: id + 1000, title: { english: `Show ${id}` }, episodes: 12, format: 'TV', genres: [], status: 'FINISHED' });
  let down = false, malOn = false;
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const fetch = async (url, init = {}) => {
    if (down) return reply({}, 500);
    if (String(url).includes('anilist')) {
      const { query, variables } = JSON.parse(init.body);
      if (query.includes('SaveMediaListEntry')) {
        const old = lists.anilist.get(variables.mediaId);
        lists.anilist.set(variables.mediaId, { status: variables.status, progress: variables.progress ?? old?.progress ?? 0 });
        saves.push(['anilist', variables.mediaId, variables.status, variables.progress]);
        return reply({ data: { SaveMediaListEntry: { id: 1 } } });
      }
      if (query.includes('MediaListCollection')) return reply({ data: { MediaListCollection: { lists: [{ entries: [...lists.anilist].map(([id, e]) => ({ ...e, media: media(id) })) }] } } });
      return reply({ data: { Page: { media: variables.ids.map((id) => media(query.includes('idMal_in') ? id - 1000 : id)) } } });
    }
    if (init.method === 'PATCH') {
      const id = Number(/anime\/(\d+)/.exec(url)[1]);
      const progress = init.body.get('num_watched_episodes');
      lists.mal.set(id, { status: init.body.get('status'), progress: progress === null ? lists.mal.get(id)?.progress ?? 0 : Number(progress) });
      saves.push(['mal', id, init.body.get('status')]);
      return reply({});
    }
    return reply({ data: [...lists.mal].map(([id, e]) => ({ node: { id }, list_status: { status: e.status, num_episodes_watched: e.progress } })), paging: {} });
  };
  const load = loader({
    '@/lib/supabase/server': { createClient: async () => client() },
    '@/lib/anilist': { aniListWaitMs: () => 0, assertNotRateLimited() {}, noteRateLimit() {}, fetchAniListViewerId: async () => 1 },
    '@/lib/provider-sync': { getMalAccessToken: async () => 'token', malEnabled: () => malOn },
    '@/lib/stable-cache': { stableCache: (fn) => fn },
  }, { fetch, console: { ...console, error() {} } });
  const { syncAnimeProviders, combineResults } = load('lib/anime/provider-sync.ts');

  const row = (id) => mine('hana_anime_library', 'cat').find((r) => r.anime_id === `al:${id}`);
  const save = (id, library_status) => client().from('hana_anime_library').upsert({ user_id: 'cat', anime_id: `al:${id}`, anime: show(id), added_at: 1, library_status });
  const watch = (id, episode) => client().from('hana_anime_watched').upsert({ user_id: 'cat', anime_id: `al:${id}`, episode, fraction: 1, seconds: 0 });
  db.hana_oauth.push({ user_id: 'cat', provider: 'anilist', access_token: 't' });

  await save(1, 'watching'); await watch(1, 1); await watch(1, 4);
  await save(2, 'to_watch');
  lists.anilist.set(2, { status: 'COMPLETED', progress: 12 });
  lists.anilist.set(3, { status: 'CURRENT', progress: 5 });
  lists.anilist.set(4, { status: 'PAUSED', progress: 2 });
  lists.anilist.set(5, { status: 'DROPPED', progress: 1 });
  const [first] = await syncAnimeProviders('cat');
  assert.equal(first.error, undefined);
  assert.deepEqual([1, 2, 3, 4].map((id) => row(id).library_status), ['watching', 'finished', 'watching', 'watching']);
  assert.equal(row(5), undefined, 'dropped titles are not imported');
  assert.deepEqual(saves, [['anilist', 1, 'CURRENT', 4]], 'only what AniList is missing, and paused stays paused');

  saves.length = 0;
  const snapshot = JSON.stringify(db.hana_anime_library);
  await syncAnimeProviders('cat');
  assert.deepEqual(saves, []);
  assert.equal(JSON.stringify(db.hana_anime_library), snapshot, 'nothing new writes nothing');

  // Changed here, changed there, removed there.
  await save(3, 'finished');
  lists.anilist.set(1, { status: 'COMPLETED', progress: 12 });
  lists.anilist.delete(4);
  await syncAnimeProviders('cat');
  assert.deepEqual(saves, [['anilist', 3, 'COMPLETED', 12]]);
  assert.equal(row(1).library_status, 'finished');
  assert.equal(row(4), undefined);

  // MAL connected later: gets the list, adds its own, and AniList learns of those next time.
  saves.length = 0;
  db.hana_oauth.push({ user_id: 'cat', provider: 'mal', access_token: 't' });
  lists.mal.set(1006, { status: 'on_hold', progress: 3 });
  assert.deepEqual((await syncAnimeProviders('cat')).map((r) => r.provider), ['anilist'], 'MAL is skipped while it is off');
  assert.deepEqual(saves, []);
  malOn = true;
  await syncAnimeProviders('cat');
  assert.deepEqual(saves.map(([, id, status]) => [id, status]).sort(), [[1001, 'completed'], [1002, 'completed'], [1003, 'completed']]);
  assert.equal(row(6).library_status, 'watching');
  assert.equal(lists.mal.get(1006).status, 'on_hold');

  // A provider that is down must not look like an empty list.
  down = true;
  const count = mine('hana_anime_library', 'cat').length;
  const failed = await syncAnimeProviders('cat');
  assert.ok(failed.every((r) => r.error));
  assert.equal(mine('hana_anime_library', 'cat').length, count);
  const manga = failed.map((r) => ({ ...r, error: undefined, pulled: 2 }));
  assert.match(combineResults(manga, failed)[0].error, /^anime: /);
  assert.equal(combineResults(manga, [])[0].pulled, 2);
}

(async () => {
  await accounts();
  await providers();
  console.log('Anime account checks passed: two devices, removals, offline, sign-out, AniList and MAL');
  process.exit(0); // pending debounce timers
})().catch((error) => { console.error(error); process.exit(1); });
