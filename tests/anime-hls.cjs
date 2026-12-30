/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http2 = require("node:http2");
const ts = require("typescript");

function load(file, mocks) {
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("exports", "require", code)(exports, id => mocks[id] ?? require(id));
  return exports;
}

(async () => {
  process.env.HANA_HLS_REUSE = "1";
  const server = http2.createServer();
  const sessions = [];
  server.on("stream", (stream, headers) => {
    stream.on("error", () => {});
    const path = headers[":path"];
    if (path === "/redirect") {
      stream.respond({ ":status": 302, location: "/segment" });
      return stream.end();
    }
    if (path === "/slow") {
      stream.respond();
      return stream.write("waiting");
    }
    if (path === "/range") {
      assert.equal(headers.range, "bytes=0-2");
      stream.respond({ ":status": 206, "content-range": "bytes 0-2/7" });
      return stream.end("seg");
    }
    stream.end("segment");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const transport = load("lib/anime/http2-request.ts", {
      "node:dns/promises": { lookup: async () => [{ address: "203.0.113.1" }] },
      "node:http2": { default: { connect(_origin, options) {
        const session = http2.connect("http://127.0.0.1:" + server.address().port, options);
        sessions.push(session);
        return session;
      } } },
    });
    const { GET } = load("app/api/anime/hls/route.ts", {
      "@/lib/anime/http2-request": transport,
      "@/lib/anime/access": { readMediaUrl: sp => ({ url: sp.get("url") }) },
    });
    const get = (path, opts) => GET(new Request("https://hana.test/?url=https://cdn.test" + path, opts));
    for (let i = 0; i < 10; i++) assert.equal(await (await get("/segment")).text(), "segment");
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].localSettings.initialWindowSize, 2 * 1024 * 1024);
    assert.ok(sessions[0].state.localWindowSize > 1024 * 1024);
    const range = await get("/range", { headers: { range: "bytes=0-2" } });
    assert.equal(range.status, 206);
    assert.equal(range.headers.get("content-range"), "bytes 0-2/7");
    assert.equal(await range.text(), "seg");
    const controller = new AbortController();
    const slow = await get("/slow", { signal: controller.signal });
    const pending = slow.text();
    const other = get("/segment");
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(await (await other).text(), "segment");
    const stale = sessions.at(-1);
    stale.request = () => { throw new Error("stale socket"); };
    assert.equal(await (await get("/segment")).text(), "segment");
    assert.ok(stale.destroyed);
    assert.equal(await (await get("/redirect")).text(), "segment");
    await assert.rejects(transport.http2Get("https://127.0.0.1/"), /Blocked address/);
    const count = sessions.length;
    process.env.HANA_HLS_REUSE = "0";
    for (let i = 0; i < 2; i++) assert.equal(await (await get("/segment")).text(), "segment");
    assert.equal(sessions.length, count + 2);
    assert.equal(sessions.at(-1).localSettings.initialWindowSize, 65535);
    const original = global.fetch;
    try {
      transport.http2Get = async () => { throw new Error("HTTP/2 unavailable"); };
      global.fetch = async () => new Response("fallback");
      assert.equal(await (await get("/segment")).text(), "fallback");
    } finally { global.fetch = original; }
    console.log("HLS checks passed: 10 segments on one session, ranges, abort isolation, stale retry, redirects, host checks");
  } finally {
    for (const session of sessions) session.destroy();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
