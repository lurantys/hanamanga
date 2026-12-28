/* eslint-disable @typescript-eslint/no-require-imports -- Load the proxy with an isolated auth client. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { NextRequest } = require('next/server');

function load(file, mocks = {}) {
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

let authCalls = 0;
const accountStatus = load('lib/account-status.ts');
const access = load('lib/anime/access.ts');
const { proxy, config } = load('proxy.ts', {
  '@/lib/bots': load('lib/bots.ts'),
  '@/lib/account-status': accountStatus,
  '@/lib/anime/access': access,
  '@supabase/ssr': { createServerClient: () => {
    authCalls++;
    return { auth: { getUser: async () => ({ data: { user: null } }) } };
  } },
});
const readerMatcher = new RegExp(`^(?:${config.matcher.find((m) => m.source === '/read/:path*').has[0].value})$`);

(async () => {
  for (const userAgent of ['meta-externalagent/1.1', 'META-EXTERNALAGENT/1.1', 'facebookexternalhit/1.1', 'Googlebot', 'bingbot', 'Twitterbot', 'Discordbot', 'WhatsApp', 'iframely']) {
    assert.equal(readerMatcher.test(userAgent), true, `${userAgent} must reach the crawler gate`);
    const response = await proxy(new NextRequest('https://hana.example/read/al:123/chapter-1?tracking=1', {
      headers: { 'user-agent': userAgent },
    }));
    assert.equal(response.status, 307);
    assert.equal(response.headers.get('location'), ['meta-externalagent/1.1', 'META-EXTERNALAGENT/1.1', 'Googlebot', 'bingbot'].includes(userAgent)
      ? 'https://hana.example/manga/al:123'
      : 'https://hana.example/share?path=%2Fread%2Fal%3A123%2Fchapter-1%3Ftracking%3D1');
  }
  for (const userAgent of ['Mozilla/5.0 Chrome/140.0 Safari/537.36', 'Mozilla/5.0 iPhone AppleWebKit/605.1.15 Safari/604.1']) {
    assert.equal(readerMatcher.test(userAgent), false, 'normal browsers must skip reader middleware');
    const response = await proxy(new NextRequest('https://hana.example/read/al:123/chapter-1', {
      headers: { 'user-agent': userAgent },
    }));
    assert.equal(response.headers.get('location'), null);
  }
  assert.equal(authCalls, 0, 'reader requests must never call Supabase auth');
  accountStatus.ACCOUNT_MAINTENANCE = true;
  const maintenance = await proxy(new NextRequest('https://hana.example/account'));
  assert.equal(authCalls, 0, 'account maintenance must bypass Supabase auth');
  assert.equal(maintenance.headers.get('location'), null, 'maintenance page must be reachable directly');
  accountStatus.ACCOUNT_MAINTENANCE = false;
  const account = await proxy(new NextRequest('https://hana.example/account'));
  assert.equal(authCalls, 1);
  assert.equal(account.headers.get('location'), 'https://hana.example/login?next=%2Faccount');

  // The anime side: off in production by default, then behind the invite code.
  process.env.NODE_ENV = 'production';
  delete process.env.ANIME_ACCESS_CODE;
  delete process.env.ANIME_OPEN;
  const visit = (path, cookie = '') => proxy(new NextRequest(`https://hana.example${path}`, { headers: { cookie } }));
  assert.equal((await visit('/anime')).status, 404);
  assert.equal((await visit('/watch/al:1')).status, 404);
  assert.equal((await visit('/api/anime/stream?id=al:1')).status, 404);
  process.env.ANIME_ACCESS_CODE = 'short';
  assert.equal((await visit('/anime')).status, 404, 'a guessable code keeps anime off');
  process.env.ANIME_ACCESS_CODE = 'a-long-enough-code';
  assert.equal((await visit('/watch/al:1?episode=2')).headers.get('location'), 'https://hana.example/anime/unlock?next=%2Fwatch%2Fal%3A1%3Fepisode%3D2');
  assert.equal((await visit('/api/anime/stream?id=al:1')).status, 401);
  assert.equal((await visit('/anime', `${access.ACCESS_COOKIE}=forged`)).status, 307);
  assert.equal((await visit('/anime', `${access.ACCESS_COOKIE}=${access.accessPass()}`)).status, 200);
  // A new code signs devices out, unless their old pass is kept. The old code itself stops working.
  const oldPass = access.accessPass();
  process.env.ANIME_ACCESS_CODE = 'another-long-code';
  assert.equal((await visit('/anime', `${access.ACCESS_COOKIE}=${oldPass}`)).status, 307);
  process.env.ANIME_KEPT_PASSES = `other, ${oldPass}`;
  assert.equal((await visit('/anime', `${access.ACCESS_COOKIE}=${oldPass}`)).status, 200);
  assert.equal((await visit('/anime', `${access.ACCESS_COOKIE}=${access.accessPass()}`)).status, 200);
  assert.equal((await visit('/anime', `${access.ACCESS_COOKIE}=forged`)).status, 307);
  assert.equal((await visit('/anime', `${access.ACCESS_COOKIE}=`)).status, 307);
  assert.equal(access.isCodeValid('a-long-enough-code'), false);
  delete process.env.ANIME_KEPT_PASSES;
  process.env.ANIME_ACCESS_CODE = 'a-long-enough-code';
  const shared = await proxy(new NextRequest('https://hana.example/watch/al:1?episode=2', { headers: { 'user-agent': 'Discordbot/2.0' } }));
  assert.equal(shared.headers.get('location'), 'https://hana.example/share?path=%2Fwatch%2Fal%3A1%3Fepisode%3D2', 'previews get the card, not the invite page');
  const bannedApi = await proxy(new NextRequest('https://hana.example/api/anime/stream?id=al:1', { headers: { 'user-agent': 'Discordbot/2.0' } }));
  assert.equal(bannedApi.status, 401, 'a preview user agent never opens the anime API');
  const link = new URLSearchParams(access.mediaUrl({ url: 'https://cdn.example/a.ts' }).split('?')[1]);
  assert.equal(access.readMediaUrl(link).url, 'https://cdn.example/a.ts');
  link.set('url', 'http://169.254.169.254/');
  assert.equal(access.readMediaUrl(link), null, 'edited media links are refused');
  console.log('Usage routing checks passed: crawler redirects, human bypass, account maintenance and active auth');
})().catch((error) => { console.error(error); process.exitCode = 1; });
