/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the Worker in an isolated runtime. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const code = ts.transpileModule(fs.readFileSync('workers/atsu-image-proxy.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const imagePath = '/static/pages/series/chapter/page.avif';
const requestUrl = `https://proxy.example/?u=${encodeURIComponent(imagePath)}`;
const image = () => new Response('image bytes', {
  headers: { 'Content-Type': 'image/avif', 'Content-Length': '11' },
});

function runtime(responses) {
  const entries = new Map();
  const calls = [];
  const pending = [];
  const context = {
    exports: {}, URL, Request, Response, Headers, AbortSignal,
    caches: { default: {
      match: async (key) => entries.get(key.url)?.clone(),
      put: async (key, response) => { entries.set(key.url, response.clone()); },
    } },
    fetch: async (url) => {
      calls.push(url);
      assert.ok(responses.length, 'unexpected upstream request');
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next;
    },
  };
  vm.runInNewContext(code, context);
  return {
    calls, entries,
    async get(url = requestUrl, method = 'GET', env = {}) {
      const response = await context.exports.default.fetch(new Request(url, { method }), env, {
        waitUntil: (promise) => pending.push(promise),
      });
      await Promise.all(pending);
      return response;
    },
  };
}

(async () => {
  const blocked = runtime([new Response('blocked', { status: 403 }), image()]);
  const first = await blocked.get();
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('X-Image-Source'), 'origin');
  assert.equal(first.headers.get('X-Image-Cache'), 'MISS');
  assert.equal(blocked.calls[1], `https://hanamanga.online/api/atsu-image?u=${encodeURIComponent(imagePath)}`);
  assert.equal(await first.text(), 'image bytes');
  const repeat = await blocked.get(`${requestUrl}&retry=1`);
  assert.equal(repeat.headers.get('X-Image-Cache'), 'HIT');
  assert.equal(await repeat.text(), 'image bytes');
  assert.equal(blocked.calls.length, 2, 'cache hits and retry query parameters must not consume Vercel requests');

  const custom = runtime([new Response('blocked', { status: 403 }), image()]);
  const customResponse = await custom.get(requestUrl, 'GET', { IMAGE_ORIGIN: 'https://new-host.example/api/atsu-image/' });
  assert.equal(customResponse.status, 200);
  assert.equal(custom.calls[1], `https://new-host.example/api/atsu-image?u=${encodeURIComponent(imagePath)}`);

  const direct = runtime([image()]);
  assert.equal((await direct.get()).headers.get('X-Image-Source'), 'atsu');
  assert.equal(direct.calls.length, 1, 'a healthy CDN must bypass Vercel');

  const unreachable = runtime([new Error('timeout'), image()]);
  assert.equal((await unreachable.get()).status, 200);
  assert.equal(unreachable.calls.length, 2);

  const missing = runtime([new Response('missing', { status: 404 })]);
  assert.equal((await missing.get()).status, 404);
  assert.equal(missing.calls.length, 1, 'missing files must not consume a fallback request');
  assert.equal(missing.entries.size, 0);

  for (const fallback of [
    new Response('unavailable', { status: 502 }),
    new Response('<html>blocked</html>', { headers: { 'Content-Type': 'text/html' } }),
    new Error('fallback timeout'),
  ]) {
    const failed = runtime([new Response('blocked', { status: 403 }), fallback]);
    const response = await failed.get();
    assert.equal(response.status, 502);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(failed.entries.size, 0, 'errors and HTML must never enter the image cache');
  }

  const oversized = runtime([new Response('large', {
    headers: { 'Content-Type': 'image/avif', 'Content-Length': String(16 * 1024 * 1024) },
  })]);
  assert.equal((await oversized.get()).status, 413);
  assert.equal(oversized.entries.size, 0);

  const invalid = runtime([]);
  for (const path of ['', '/static/pages/../secret', 'https://other.example/file', '/private/file']) {
    assert.equal((await invalid.get(`https://proxy.example/?u=${encodeURIComponent(path)}`)).status, 400);
  }
  assert.equal((await invalid.get(requestUrl, 'POST')).status, 405);
  assert.equal(invalid.calls.length, 0);
  console.log('Atsu image proxy checks passed: fallback, cache reuse, validation and failure handling');
})().catch((error) => { console.error(error); process.exitCode = 1; });
