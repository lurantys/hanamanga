#!/usr/bin/env node
// Reader loading benchmark: drives real Chrome through the reader and reports
// how fast pages appear, how often the visible page is blank or dimmed
// ("flash"), and how long scrolling sits on unloaded pages ("stuck").
//
// Usage:
//   node scripts/bench-reader.mjs [baseUrl] [mangaId] [chapterId] [runs]
// Each run uses a fresh browser profile (cold browser cache), so the numbers
// include the network and the image proxy, as a first-time visitor sees them.

import { chromium } from "playwright-core";

const [
  baseUrl = "https://www.hanamanga.online",
  mangaId = "al:86310",
  chapterId = "q2tjHu2U",
  runsArg = "3",
] = process.argv.slice(2);
const base = baseUrl.replace(/\/$/, "");
const runs = Math.max(1, Number(runsArg) || 3);
// BENCH_THROTTLE=4g emulates a typical phone connection (10 Mbps, 100 ms RTT).
const throttle = process.env.BENCH_THROTTLE === "4g"
  ? { offline: false, latency: 100, downloadThroughput: (10e6 / 8), uploadThroughput: (3e6 / 8) }
  : null;
const readerUrl = `${base}/read/${mangaId}/${chapterId}`;
const executablePath =
  process.env.CHROME_PATH ||
  (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "/usr/bin/google-chrome");

// Collects paint/LCP/CLS/long tasks, and samples every animation frame how
// much of the viewport is covered by reader pages that are not shown yet.
const collector = () => {
  const m = (window.__bench = { lcp: 0, cls: 0, longTasks: 0, longTaskMs: 0, frames: [] });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) m.lcp = e.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) m.cls += e.value;
  }).observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      m.longTasks += 1;
      m.longTaskMs += e.duration;
    }
  }).observe({ type: "longtask", buffered: true });

  // Effective opacity of an element: its own and every ancestor's.
  const opacityOf = (el) => {
    let value = 1;
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      value *= Number(getComputedStyle(node).opacity);
    }
    return value;
  };
  m.sampling = false;
  const sample = () => {
    if (m.sampling) {
      const vh = window.innerHeight;
      let pageArea = 0;
      let blankArea = 0;
      let dimArea = 0;
      for (const img of document.querySelectorAll('img[alt*="Page "]')) {
        const r = img.getBoundingClientRect();
        const top = Math.max(0, r.top);
        const bottom = Math.min(vh, r.bottom);
        // Unloaded pages may be 0-sized; use the placeholder wrapper instead.
        const box = r.height > 0 ? r : img.parentElement.getBoundingClientRect();
        const visible = Math.max(0, Math.min(vh, box.bottom) - Math.max(0, box.top));
        if (visible <= 0) continue;
        const shown = img.complete && img.naturalWidth > 0;
        const opacity = shown ? opacityOf(img) : 0;
        pageArea += visible;
        if (!shown || opacity < 0.05) {
          blankArea += visible;
          (m.blankPages ??= new Set()).add(`${img.alt.replace(/.*Page /, "p")}${img.getAttribute("src") ? "" : "(no src)"}${img.complete ? "" : "(loading)"}`);
        }
        else if (opacity < 0.95) dimArea += visible;
        void top;
        void bottom;
      }
      m.frames.push({
        t: performance.now(),
        y: Math.round(window.scrollY),
        area: Math.round(pageArea),
        blank: pageArea ? blankArea / pageArea : 1,
        dim: pageArea ? dimArea / pageArea : 0,
      });
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
};

function setMode(value) {
  const key = "hana:reader-settings";
  const current = JSON.parse(localStorage.getItem(key) || "{}");
  if (current.mode !== value) {
    localStorage.setItem(key, JSON.stringify({ ...current, mode: value }));
  }
}

const stats = (values) => {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return { median: NaN, p95: NaN, max: NaN };
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return { median: at(0.5), p95: at(0.95), max: sorted[sorted.length - 1] };
};
const ms = (v) => (Number.isFinite(v) ? `${Math.round(v)} ms` : "n/a");
const pct = (v) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : "n/a");

async function newPage(browser, { mobile, mode }) {
  const context = await browser.newContext(
    mobile
      ? {
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          deviceScaleFactor: 3,
          userAgent:
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
        }
      : {
          viewport: { width: 1440, height: 900 },
          // Some page CDNs reject the default "HeadlessChrome" user agent.
          userAgent:
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        },
  );
  await context.addInitScript(setMode, mode);
  await context.addInitScript(collector);
  const page = await context.newPage();
  if (throttle) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.emulateNetworkConditions", throttle);
  }
  const imageTimings = [];
  page.on("requestfinished", async (req) => {
    if (req.resourceType() !== "image" || !/atsu-image|\.(webp|jpe?g|png)/.test(req.url())) return;
    const t = req.timing();
    if (t.responseEnd > 0) imageTimings.push({ ttfb: t.responseStart - t.requestStart, total: t.responseEnd });
  });
  return { context, page, imageTimings };
}

async function firstPageShown(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const check = () => {
          const img = document.querySelector('img[alt$="Page 1"]');
          if (img && img.complete && img.naturalWidth > 0) {
            let o = 1;
            for (let n = img; n && n.nodeType === 1; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
            if (o > 0.95) return resolve(performance.now());
          }
          requestAnimationFrame(check);
        };
        check();
        setTimeout(() => resolve(NaN), 30_000);
      }),
  );
}

async function webtoonRun(browser) {
  const { context, page, imageTimings } = await newPage(browser, { mobile: true, mode: "webtoon" });
  await page.goto(readerUrl, { waitUntil: "commit", timeout: 60_000 });
  const shownAt = await firstPageShown(page);
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType("navigation")[0];
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    return { ttfb: n.responseStart, fcp: fcp?.startTime ?? NaN };
  });
  await page.waitForTimeout(1500);
  const lcp = await page.evaluate(() => window.__bench.lcp);

  // Read like a fast human: ~1800 px/s flicks with short pauses, 25 s total.
  await page.evaluate(() => { window.__bench.frames = []; window.__bench.cls = 0; window.__bench.sampling = true; });
  const scrollStart = Date.now();
  while (Date.now() - scrollStart < 25_000) {
    for (let i = 0; i < 10; i++) {
      await page.mouse.wheel(0, 180);
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(400);
    const atEnd = await page.evaluate(
      () => window.scrollY + innerHeight >= document.documentElement.scrollHeight - 50,
    );
    if (atEnd) break;
  }
  const scroll = await page.evaluate(() => {
    const b = window.__bench;
    b.sampling = false;
    const f = b.frames;
    let stuckMs = 0;
    const episodes = [];
    for (let i = 1; i < f.length; i++) {
      if (f[i].blank <= 0.3) continue;
      const dt = f[i].t - f[i - 1].t;
      stuckMs += dt;
      const last = episodes[episodes.length - 1];
      if (last && f[i - 1].blank > 0.3) last.ms += dt;
      else episodes.push({ at: Math.round(f[i].t - f[0].t), y: f[i].y, ms: dt });
    }
    const duration = f.length > 1 ? f[f.length - 1].t - f[0].t : 0;
    // Stutter: frames that took over 50 ms (3+ dropped frames at 60 Hz).
    let hitches = 0;
    let maxFrameGap = 0;
    for (let i = 1; i < f.length; i++) {
      const dt = f[i].t - f[i - 1].t;
      if (dt > 50) hitches++;
      maxFrameGap = Math.max(maxFrameGap, dt);
    }
    return {
      duration,
      blankFrames: f.filter((x) => x.blank > 0.05).length / Math.max(1, f.length),
      stuckMs,
      hitches,
      maxFrameGap,
      episodes: episodes.map((e) => ({ ...e, ms: Math.round(e.ms) })),
      blankPages: [...(b.blankPages ?? [])],
      around: episodes.length ? f.filter((x) => Math.abs(x.t - f[0].t - episodes[0].at) < 300).map((x) => `${Math.round(x.t - f[0].t)}:${x.y}:${x.area}`) : [],
      cls: b.cls,
      longTasks: b.longTasks,
      longTaskMs: b.longTaskMs,
      pagesSeen: document.querySelectorAll('img[alt*="Page "]').length,
      progress: window.scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight),
    };
  });
  const cls = await page.evaluate(() => window.__bench.cls);

  // Chapter-to-chapter: the bottom "Next" link, timed to the new first page.
  let nextChapterMs = NaN;
  const next = page.locator("nav a", { hasText: "Next" }).last();
  if (await next.count()) {
    const before = page.url();
    const t0 = await page.evaluate(() => performance.now());
    await next.click();
    await page.waitForURL((url) => url.toString() !== before, { timeout: 30_000 }).catch(() => {});
    await page.waitForFunction(
      (old) => {
        const img = document.querySelector('img[alt$="Page 1"]');
        return location.href !== old && img && img.complete && img.naturalWidth > 0 && img.getBoundingClientRect().top < innerHeight;
      },
      before,
      { timeout: 30_000, polling: "raf" },
    ).catch(() => {});
    nextChapterMs = (await page.evaluate(() => performance.now())) - t0;
  }
  await context.close();
  return { ...nav, shownAt, lcp, cls, scroll, nextChapterMs, images: imageTimings };
}

async function pagedRun(browser) {
  const { context, page } = await newPage(browser, { mobile: false, mode: "paged" });
  await page.goto(readerUrl, { waitUntil: "commit", timeout: 60_000 });
  const shownAt = await firstPageShown(page);
  // Give the reader the reading time a person would before the first flip.
  await page.waitForTimeout(2500);
  const flips = [];
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => { window.__bench.frames = []; window.__bench.sampling = true; });
    const t0 = await page.evaluate(() => performance.now());
    await page.keyboard.press("ArrowRight");
    const shown = await page.evaluate(
      (index) =>
        new Promise((resolve) => {
          const check = () => {
            const img = document.querySelector(`img[alt$="Page ${index}"]`);
            if (img && img.complete && img.naturalWidth > 0) {
              let o = 1;
              for (let n = img; n && n.nodeType === 1; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
              if (o > 0.95) return resolve(performance.now());
            }
            requestAnimationFrame(check);
          };
          check();
          setTimeout(() => resolve(NaN), 15_000);
        }),
      i + 2,
    );
    // Read the page for a realistic ~1.2 s before turning again.
    await page.waitForTimeout(1200);
    const flash = await page.evaluate(() => {
      const b = window.__bench;
      b.sampling = false;
      const f = b.frames;
      let blankMs = 0;
      let dimMs = 0;
      for (let k = 1; k < f.length; k++) {
        const dt = f[k].t - f[k - 1].t;
        if (f[k].blank > 0.05) blankMs += dt;
        else if (f[k].dim > 0.05) dimMs += dt;
      }
      return { blankMs, dimMs };
    });
    flips.push({ shownMs: shown - t0, ...flash });
  }
  await context.close();
  return { shownAt, flips };
}

const browser = await chromium.launch({ executablePath, headless: true });
const webtoon = [];
const paged = [];
console.log(`Benchmarking ${readerUrl} (${runs} cold runs per mode${throttle ? ", 4G throttle" : ""})…`);
for (let i = 0; i < runs; i++) {
  webtoon.push(await webtoonRun(browser));
  paged.push(await pagedRun(browser));
  process.stdout.write(`  run ${i + 1}/${runs} done\n`);
}
await browser.close();

const imgs = webtoon.flatMap((r) => r.images);
const flips = paged.flatMap((r) => r.flips);
const report = {
  "Webtoon (mobile, cold)": {
    "HTML TTFB": ms(stats(webtoon.map((r) => r.ttfb)).median),
    "First contentful paint": ms(stats(webtoon.map((r) => r.fcp)).median),
    "First manga page visible": ms(stats(webtoon.map((r) => r.shownAt)).median),
    "Largest contentful paint": ms(stats(webtoon.map((r) => r.lcp)).median),
    "Image TTFB median / p95": `${ms(stats(imgs.map((i) => i.ttfb)).median)} / ${ms(stats(imgs.map((i) => i.ttfb)).p95)}`,
    "Image load median / p95": `${ms(stats(imgs.map((i) => i.total)).median)} / ${ms(stats(imgs.map((i) => i.total)).p95)}`,
    "Scroll frames with blank page": pct(stats(webtoon.map((r) => r.scroll.blankFrames)).median),
    "Scroll time stuck on blank (>30%)": ms(stats(webtoon.map((r) => r.scroll.stuckMs)).median),
    "Scroll hitches (>50 ms frames)": `${stats(webtoon.map((r) => r.scroll.hitches)).median} (worst ${ms(stats(webtoon.map((r) => r.scroll.maxFrameGap)).max)})`,
    "Layout shift (CLS)": stats(webtoon.map((r) => r.cls)).median.toFixed(3),
    "Long tasks while scrolling": `${stats(webtoon.map((r) => r.scroll.longTasks)).median} (${ms(stats(webtoon.map((r) => r.scroll.longTaskMs)).median)})`,
    "Next chapter → first page visible": ms(stats(webtoon.map((r) => r.nextChapterMs)).median),
  },
  "Paged (desktop, cold)": {
    "First manga page visible": ms(stats(paged.map((r) => r.shownAt)).median),
    "Page flip → fully shown median / p95": `${ms(stats(flips.map((f) => f.shownMs)).median)} / ${ms(stats(flips.map((f) => f.shownMs)).p95)}`,
    "Blank time per flip median / p95": `${ms(stats(flips.map((f) => f.blankMs)).median)} / ${ms(stats(flips.map((f) => f.blankMs)).p95)}`,
    "Dimmed (fading) time per flip median": ms(stats(flips.map((f) => f.dimMs)).median),
  },
};
for (const [section, rows] of Object.entries(report)) {
  console.log(`\n${section}`);
  for (const [k, v] of Object.entries(rows)) console.log(`  ${k.padEnd(40)} ${v}`);
}
if (process.env.BENCH_JSON) {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(process.env.BENCH_JSON, JSON.stringify({ webtoon, paged, report }, null, 2));
}
