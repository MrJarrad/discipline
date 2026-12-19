// Run: node --test hooks/scripts/live-walk.test.mjs (DISC-471)
// The behavioural proof for the walk before a preview link: a fixture page served as a base and as a preview
// that carries the five defects Jarrad found in the week to 11 Dec 2026 on links that had passed the old,
// prose walk. Every one must be found without being told where to look, and the clean preview must give none.
// The browser cases skip where Playwright cannot be resolved; the judging cases always run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { decodePng } from "./lib/png-lib.mjs";
import { fakeVault } from "./lib/fixtures/preview-vault.mjs";
import { readRoutes } from "./lib/preview-routes.mjs";

// Loaded dynamically so a tree without the walk reports each check red, not one load error.
const lw = await import("./live-walk.mjs").catch(() => ({}));
const need = (n) => lw[n] ?? (() => { throw new Error(`live-walk.mjs does not export ${n}`); });

const dir = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = readFileSync(join(dir, "lib", "fixtures", "live-walk-fixture.html"), "utf8");
const DEFECT_CSS = {
  "cursor-missing": "",
  "footer-gone-on-desktop": "@media (min-width: 1024px) { footer { display: none; } }",
  "board-dom-off-centre": '[data-name="board"] { left: calc(50% - 40px + 14px); }',
  "header-under-content": "main { position: relative; z-index: 3; background: #fff; }",
  "card-text-flush": ".card { padding: 16px 16px 16px 0; }",
  "reveal-on-view": "footer a:hover { background: #ddd; }",
};
const page = (defects) => TEMPLATE
  .replace("/*DEFECTS*/[]", JSON.stringify(defects))
  .replace("/*CSS*/", (defects.includes("cursor-missing") ? "" : ".card { cursor: pointer; }\n") + (defects.includes("overlay-close-no-pointer") ? "" : '.close, [data-name="glossary"], [data-name="glossary-ground"] { cursor: pointer; }\n') + defects.map((d) => DEFECT_CSS[d] ?? "").join("\n"));
const serve = (defects) => new Promise((resolve) => {
  const s = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(page(defects)); });
  s.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() }));
});
const ALL = ["cursor-missing", "header-stays-hidden", "footer-gone-on-desktop", "board-dom-off-centre", "board-off-centre", "bandit-ignores-state"];

let playwright = null;
try { playwright = createRequire(join(process.cwd(), "x"))("playwright"); } catch {}
const browserTest = playwright ? test : test.skip;

browserTest("the walk finds all five of his catches on a preview that carries them", { timeout: 1200000 }, async () => {
  const base = await serve([]), prev = await serve(ALL);
  try {
    const f = await need("walk")({ url: prev.url, base: base.url, states: ["time-circuits=on,off"] });
    const has = (kind, viewport, keyPart, state) => f.some((x) => x.kind === kind && (!viewport || x.viewport === viewport) && x.key.includes(keyPart) && (!state || x.state === state));
    const show = JSON.stringify(f.map((x) => `${x.kind} ${x.viewport} ${x.state} ${x.stop} ${x.key}`), null, 1);
    // Read view: a tappable element without a pointer cursor ("should it be a pointer cursor though").
    assert.ok(has("cursor", "desktop", "{read-view}"), `cursor miss not found: ${show}`);
    // The header vanished after the hover-band removal: hidden on the way down, never back.
    assert.ok(has("vanished", "desktop", "header"), `vanished header not found on desktop: ${show}`);
    assert.ok(has("vanished", "mobile", "header"), `vanished header not found on mobile: ${show}`);
    // Hidden on the way down and never back: at the top after scrolling, not at load.
    assert.ok(f.some((x) => x.kind === "vanished" && x.key.startsWith("header") && x.stop.includes("back at the top") && !x.stop.startsWith("load")), `header that never comes back not found at the top: ${show}`);
    // The footer fix checked on the wrong viewport: only desktop loses it, and the walk runs both.
    assert.ok(has("vanished", "desktop", "footer"), `desktop footer loss not found: ${show}`);
    assert.ok(!has("vanished", "mobile", "footer"), `mobile footer reported though it is fine: ${show}`);
    // The board no longer lands in the middle: as an element, and as drawn pixels on a canvas.
    // In both states: with Time Circuits off the bandit also grows main, and a grown container must not hide a move inside it.
    assert.ok(has("moved", "desktop", "{board}", "time-circuits=on"), `DOM landing shift not found (on): ${show}`);
    assert.ok(has("moved", "desktop", "{board}", "time-circuits=off"), `DOM landing shift inside a grown container not found (off): ${show}`);
    assert.ok(has("drawn", "desktop", "canvas"), `canvas landing shift not found: ${show}`);
    // The bandit enters with Time Circuits off: a state combination, not the default state.
    assert.ok(has("appeared", null, "{bandit}", "time-circuits=off"), `bandit in the off state not found: ${show}`);
    assert.ok(!has("appeared", null, "{bandit}", "time-circuits=on"), `bandit reported in the on state, where it belongs: ${show}`);
  } finally { base.close(); prev.close(); }
});

// The 14 Dec catches, on a preview whose glossary overlay carries them (DISC-471 reopened): the old walk never
// opened an overlay, so a close without a pointer and every flash, snap or leftover on the way in and out went
// to Jarrad unseen. Each must be found by opening the overlay with a real click or tap, without being told where.
const OVERLAY = ["overlay-close-no-pointer", "overlay-blur-snaps", "overlay-flash", "overlay-lingers"];
browserTest("the walk opens each overlay and finds a close without a pointer, a flash, a snap and a leftover", { timeout: 600000 }, async () => {
  const base = await serve([]), prev = await serve(OVERLAY);
  try {
    const f = await need("walk")({ url: prev.url, base: base.url });
    const show = JSON.stringify(f.map((x) => `${x.kind} ${x.viewport} ${x.state} ${x.stop} ${x.key} :: ${x.detail}`), null, 1);
    const has = (kind, viewport, test) => f.some((x) => x.kind === kind && (!viewport || x.viewport === viewport) && test(x));
    // "close should always be with a pointer cursor": the close inside the open overlay, read while hovered.
    assert.ok(has("cursor", "desktop", (x) => /close/i.test(x.key) && /glossary term/.test(x.stop)), `close without a pointer not found inside the open overlay: ${show}`);
    // The Glossary's own close: its whole panel closes on a click, so the panel must show a pointer too.
    assert.ok(has("cursor", "desktop", (x) => /^Glossary in glossary term/.test(x.key)), `panel that closes on a click without a pointer not found: ${show}`);
    // ...and so must the full-screen ground around it, which is too big to list as a control: read where the pointer rests.
    assert.ok(has("cursor", "desktop", (x) => /pressing the open overlay here/.test(x.detail)), `full-screen ground that closes on a click without a pointer not found: ${show}`);
    // Flashes entering and leaving: a frame darker or lighter than both where it started and where it lands.
    for (const vp of ["desktop", "mobile"]) {
      assert.ok(has("flash", vp, (x) => /opening/.test(x.stop)), `flash on opening not found on ${vp}: ${show}`);
      assert.ok(has("flash", vp, (x) => /closing/.test(x.stop)), `flash on closing not found on ${vp}: ${show}`);
    }
    // Blurs out somewhat, then snaps to the finished blur.
    assert.ok(has("snap", "desktop", (x) => /opening/.test(x.stop)), `blur snap on opening not found: ${show}`);
    assert.ok(!has("snap", null, (x) => /closing/.test(x.stop)), `snap reported on closing, which eases straight back: ${show}`);
    // The glow still lit once the overlay has gone.
    assert.ok(has("lingers", "desktop", (x) => /closing/.test(x.stop)), `glow left behind after closing not found: ${show}`);
  } finally { base.close(); prev.close(); }
});

// Alone, with no flash around it: the gallery cards' blur that eases out part way and snaps to the end.
browserTest("a blur that eases part way and then snaps is found on its own, and only there", { timeout: 360000 }, async () => {
  const base = await serve([]), prev = await serve(["overlay-blur-snaps"]);
  try {
    const f = await need("walk")({ url: prev.url, base: base.url, only: "desktop" });
    assert.deepEqual(f.map((x) => `${x.kind} ${x.stop}`), ["snap opening glossary term"], JSON.stringify(f));
  } finally { base.close(); prev.close(); }
});

// Hover only (the gallery cards, 11 Dec): no click opens anything, so only a walk that films the pointer coming
// over the card and leaving it sees the blur snap. The clean tiles on the base, and leaving, give nothing.
browserTest("the walk films the pointer coming over a gallery tile and leaving, and finds a hover blur that snaps", { timeout: 360000 }, async () => {
  const base = await serve([]), prev = await serve(["hover-blur-snaps"]);
  try {
    const f = await need("walk")({ url: prev.url, base: base.url, only: "desktop" });
    assert.deepEqual(f.map((x) => `${x.kind} ${x.stop}`), ["snap hovering div.tile"], JSON.stringify(f));
  } finally { base.close(); prev.close(); }
});

// What has a hover: a :hover rule that paints (not one that only sets the cursor) or an enter handler; the outermost
// of a nest, one per kind, biggest first.
browserTest("hover targets: one per kind, outermost, from :hover rules that paint and from enter handlers", { timeout: 60000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    await p.addInitScript(need("installInPage"));
    // A navigation, not setContent: the walk's script is installed as a page loads.
    await p.route("http://hover.test/", (r) => r.fulfill({ contentType: "text/html", body: `<style>.card { width: 300px; height: 200px; } .card:hover img { filter: blur(4px); } .link:hover { cursor: pointer; }
      .chip { width: 80px; height: 40px; } .tiny { width: 4px; height: 4px; }</style>
      <div class="card"><img alt="" width="300" height="200"></div><div class="card"><img alt="" width="300" height="200"></div>
      <a class="link" href="#">only a cursor</a><div class="chip"></div><div class="tiny"></div>
      <script>document.querySelector(".chip").addEventListener("pointerenter", () => {}); document.querySelector(".tiny").addEventListener("mouseenter", () => {});</script>` }));
    await p.goto("http://hover.test/");
    const got = await p.evaluate(() => window.__liveWalk.hover.targets().map((el) => el.className));
    assert.deepEqual(got, ["card", "chip"]);
    // Review round 2, amber B: an app root React listens on for every mouseover, and a page-sized wrapper with a
    // :hover rule, must not hide the cards inside them; a nested `&:hover` rule counts as the rule it stands for.
    await p.route("http://hover.test/app", (r) => r.fulfill({ contentType: "text/html", body: `<style>.wrap:hover { outline: 1px solid; } .card { width: 300px; height: 200px; } .card:hover img { filter: blur(4px); }
      .pill { width: 120px; height: 40px; &:hover { transform: scale(1.05); } }</style>
      <div id="root" style="min-height: 100vh"><div class="wrap" style="min-height: 100vh"><div class="card"><img alt="" width="300" height="200"></div><div class="pill"></div></div></div>
      <script>const root = document.getElementById("root"); root.__reactContainer$x = {}; root.addEventListener("mouseover", () => {});</script>` }));
    await p.goto("http://hover.test/app");
    assert.deepEqual(await p.evaluate(() => window.__liveWalk.hover.targets().map((el) => el.className)), ["card", "pill"]);
  } finally { await browser.close(); }
});

// Review round 2, amber C: a hover that takes the page elsewhere is said, and the overlays are still walked at home.
browserTest("a hover that takes the page elsewhere is reported unwalked, and the walk goes on at home", { timeout: 360000 }, async () => {
  const base = await serve([]), prev = await serve(["hover-navigates"]);
  try {
    const f = await need("walk")({ url: prev.url, base: base.url, only: "desktop" });
    assert.deepEqual(f.map((x) => `${x.kind} ${x.stop}`), ["unwalked hover 1"], JSON.stringify(f.map((x) => `${x.kind} ${x.stop} ${x.detail}`)));
    assert.match(f[0].detail, /took the page to .*\/other/);
  } finally { base.close(); prev.close(); }
});

// DISC-552: a hover kind past the most the walk films a page is named, never dropped unsaid.
browserTest("a hover kind past the most the walk films a page is reported unwalked by name (DISC-552)", { timeout: 900000 }, async () => {
  const kinds = Array.from({ length: 13 }, (_, i) => i + 1);
  const css = kinds.map((k) => `.k${k} { width: ${300 - k * 10}px; height: 60px; margin: 4px; background: #eee; } .k${k}:hover { background: #333; }`).join("\n");
  const body = `<!doctype html><style>body { margin: 0; display: flex; flex-wrap: wrap; } ${css}</style>${kinds.map((k) => `<div class="k${k}"></div>`).join("")}`;
  const s = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(body); });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${s.address().port}/`;
  try {
    const f = await need("walk")({ url, base: url, only: "desktop" });
    const left = f.filter((x) => x.kind === "unwalked");
    assert.deepEqual(left.map((x) => x.key), ["div.k13 hover"], `the smallest of 13 hover kinds was not named as left out: ${JSON.stringify(f.map((x) => `${x.kind} ${x.key} ${x.detail}`))}`);
    assert.match(left[0].detail, /films at most 12 hover kinds/);
  } finally { s.close(); }
});

// Review round 1 of #409, notes 4 and amber 1: the overlay path names one past the most too, in reading order.
browserTest("an overlay kind past the most the walk films a page is reported unwalked, in reading order (DISC-552)", { timeout: 900000 }, async () => {
  const n = Array.from({ length: 9 }, (_, i) => i + 1);
  const body = `<!doctype html><style>body { margin: 0; } button { display: block; margin: 4px; width: 160px; height: 36px; cursor: pointer; } .p { position: fixed; right: 20px; top: 20px; width: 300px; height: 200px; background: #fff; border: 1px solid #000; }</style>
    ${n.map((k) => `<button class="o${k}" aria-expanded="false" aria-controls="p${k}">Menu ${k}</button><div class="p" id="p${k}" hidden><button class="close" aria-label="Close" style="cursor:pointer">x</button></div>`).join("")}
    <script>for (const b of document.querySelectorAll("[aria-controls]")) { const p = document.getElementById(b.getAttribute("aria-controls")); const set = (o) => { p.hidden = !o; b.setAttribute("aria-expanded", String(o)); }; b.onclick = () => set(p.hidden); p.querySelector(".close").onclick = () => set(false); }</script>`;
  const s = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(body); });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${s.address().port}/`;
  try {
    const f = await need("walk")({ url, base: url, only: "desktop" });
    const left = f.filter((x) => x.kind === "unwalked");
    assert.deepEqual(left.map((x) => x.key), ["Menu 9 overlay"], `the last of 9 overlay kinds was not named as left out: ${JSON.stringify(f.map((x) => `${x.kind} ${x.key} ${x.detail}`))}`);
    assert.match(left[0].detail, /films at most 8 overlay kinds a page, in reading order/);
  } finally { s.close(); }
});

// Its own preview, so the header that never comes back above cannot stand in for it (review round 2, amber A).
browserTest("stacking: a header another layer paints over is found from the first frame", { timeout: 360000 }, async () => {
  const base = await serve([]), prev = await serve(["header-under-content"]);
  try {
    const f = await need("walk")({ url: prev.url, base: base.url, only: "desktop" });
    assert.ok(f.some((x) => x.kind === "vanished" && x.key.startsWith("header") && /covered/.test(x.detail) && x.stop.startsWith("load")), JSON.stringify(f));
  } finally { base.close(); prev.close(); }
});

// 14 Dec 2026: a cloud browser paints the portfolio's desktop at about one frame a second, and each walk of one
// build then flagged a different flash or snap. Films step the page's own time, so a machine twenty times slower
// films the same frames: the same verdicts as at full speed, run after run.
browserTest("films step the page's own time: at a twentieth of the speed, every run gives the full-speed verdict", { timeout: 1500000 }, async () => {
  const base = await serve([]), prev = await serve(["hover-blur-snaps"]);
  try {
    for (let run = 0; run < 2; run++) {
      const f = await need("walk")({ url: prev.url, base: base.url, only: "desktop", throttle: 20 });
      assert.deepEqual(f.map((x) => `${x.kind} ${x.stop}`), ["snap hovering div.tile"], `run ${run + 1}: ${JSON.stringify(f.map((x) => `${x.kind} ${x.stop} ${x.detail}`))}`);
    }
  } finally { base.close(); prev.close(); }
});

// DISC-532: between films the page runs on the machine's clock (a scroll into view, the hand's approach), so a
// film began wherever the machine had got the page to: the portfolio's Profile hover opened on thumbnails part way
// through their reveal, and its "leaving" lingers read 54 cells on one walk and 43 on the next. A film starts from
// the page at rest in its own time, so a reveal the scroll set going is over before it, at any machine speed.
browserTest("a film starts from the page at rest: a reveal its scroll set going is over first, at full speed and at a fifth", { timeout: 1500000 }, async () => {
  const base = await serve(["reveal-on-view"]), prev = await serve(["reveal-on-view"]);
  try {
    for (const throttle of [0, 5]) {
      const f = await need("walk")({ url: prev.url, base: base.url, only: "desktop", throttle });
      assert.deepEqual(f.map((x) => `${x.kind} ${x.stop}`), [], `throttle ${throttle}: ${JSON.stringify(f.map((x) => `${x.kind} ${x.stop} ${x.detail}`))}`);
    }
  } finally { base.close(); prev.close(); }
});

browserTest("inset: text the preview sets against a card's border is found at load; the base's own is listed, not held (DISC-516)", { timeout: 600000 }, async () => {
  const base = await serve([]), prev = await serve(["card-text-flush"]), both = await serve(["card-text-flush"]);
  try {
    const f = await need("walk")({ url: prev.url, base: base.url, only: "desktop" });
    const hit = f.find((x) => x.kind === "inset" && x.stop.startsWith("load") && /left edge of div\.card/.test(x.detail));
    assert.ok(hit && /touches/.test(hit.detail) && !hit.onBase, `flush card text not found: ${JSON.stringify(f.map((x) => `${x.kind} ${x.key} ${x.detail}`))}`);
    assert.equal(need("judge")(f).unaccounted.some((x) => x.kind === "inset"), true);
    const g = await need("walk")({ url: prev.url, base: both.url, only: "desktop" });
    const on = g.filter((x) => x.kind === "inset");
    assert.ok(on.length && on.every((x) => x.onBase), `inset the base has too was held: ${JSON.stringify(on)}`);
  } finally { base.close(); prev.close(); both.close(); }
});

// Review round 1 of #395 (DISC-530): the page's clock, held, must not hang, drop or leak what the page asked for.
browserTest("the held clock: a 0 ms timer chain ends, a throwing frame spares the rest, nothing runs on the machine's time", { timeout: 60000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage();
    await p.addInitScript(need("installTimeHold"));
    await p.route("http://hold.test/", (r) => r.fulfill({ contentType: "text/html", body: "<p>hold</p>" }));
    await p.goto("http://hold.test/");
    const r = await p.evaluate(() => {
      const T = window.__liveWalkTime, out = {};
      T.hold();
      const t0 = performance.now();
      let early = null; // asked for while held: runs only at a step
      requestAnimationFrame((ts) => { early = ts; });
      let n = 0; const chain = () => { if (++n < 1e6) setTimeout(chain, 0); }; setTimeout(chain, 0);
      let ran = 0; requestAnimationFrame(() => { throw new Error("page bug"); }); requestAnimationFrame(() => { ran++; });
      const date0 = new Date().getTime(); const now0 = Date.now();
      T.step(32);
      out.chain = n; out.early = early - t0; out.ran = ran; out.dateMoved = new Date().getTime() - date0; out.nowMoved = Date.now() - now0;
      // a frame asked for while held and cancelled after release never runs
      let cancelled = 0; const id = requestAnimationFrame(() => { cancelled++; });
      T.release(); cancelAnimationFrame(id);
      return new Promise((res) => setTimeout(() => res({ ...out, cancelled }), 100));
    });
    assert.ok(r.chain > 0 && r.chain <= 9, `a 0 ms chain is clamped to 4 ms steps within 32 ms: ${r.chain}`);
    assert.equal(r.early, 32, "a frame asked for while held runs at the step's time");
    assert.equal(r.ran, 1, "a throwing frame does not stop the next");
    assert.equal(r.dateMoved, 32); assert.equal(r.nowMoved, 32);
    assert.equal(r.cancelled, 0, "a held frame cancelled after release does not run");
  } finally { await browser.close(); }
});

// DISC-532: the portfolio reads its pictures in a worker (download, decode, smaller copies, then the answer). The
// walk's wait before each picture waited for the download only, so a hover's picture reached the page at a
// different step on each walk (128 ms into the film on one, 750 ms on the next). The wait now covers the page's
// workers too: an answer the worker takes machine time over is in before the page's time moves on.
browserTest("the wait before each picture covers the page's workers: an answer is in before the page's time moves", { timeout: 90000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage();
    await p.addInitScript(need("installTimeHold"));
    p.on("worker", (w) => { w.evaluate(need("installInWorker")).catch(() => {}); });
    p.__inflight = new Map();
    // The worker answers after 300 ms of the machine's time, as a decode on a busy machine does.
    await p.route("http://work.test/", (r) => r.fulfill({ contentType: "text/html", body: `<p>work</p><script>
      const w = new Worker(URL.createObjectURL(new Blob(["onmessage = async (e) => { if (e.data === 'hang') return new Promise(() => {}); await new Promise((r) => setTimeout(r, 300)); postMessage(e.data); };"])));
      w.onmessage = (e) => { window.answered = e.data; };
      window.ask = () => w.postMessage("picture");
      window.hang = () => w.postMessage("hang");
    </script>` }));
    await p.goto("http://work.test/");
    await new Promise((r) => setTimeout(r, 300)); // the worker started and was told how to count
    const t0 = await p.evaluate(() => { window.__liveWalkTime.hold(); window.ask(); return performance.now(); });
    await need("quiet")(p);
    const r = await p.evaluate(() => ({ answered: window.answered ?? null, t: performance.now() }));
    await p.evaluate(() => window.__liveWalkTime.release());
    assert.equal(r.answered, "picture", "the worker's answer was not waited for");
    assert.equal(r.t, t0, "the page's time moved while the walk waited");
    // Review round 1 of #397, amber 1: a message the worker never finishes holds the walk once, for FILM.netMs at
    // most, as a request left hanging does; after that it holds nothing.
    await p.evaluate(() => window.hang());
    const once = Date.now(); await need("quiet")(p); const first = Date.now() - once;
    const again = Date.now(); await need("quiet")(p); const second = Date.now() - again;
    assert.ok(first <= need("FILM").netMs + 1500, `held ${first} ms for a message never finished`);
    assert.ok(second < 1500, `a message older than FILM.netMs still held the walk ${second} ms`);
  } finally { await browser.close(); }
});

// DISC-534: bundled workers add their message listener at the top of their script (the older portfolio build's
// geometry and print-sheet workers do), before a worker could be asked to count; a listener object (handleEvent) and
// a module worker's imports were missed too. The walk's own wiring (watchWorkers) counts each from its first line.
browserTest("the wait before each picture covers a worker that listens from its first line, a listener object and a module worker", { timeout: 90000 }, async () => {
  const slow = "await new Promise((r) => setTimeout(r, 300)); postMessage(e.data);";
  const files = {
    "/top.js": `"use strict";\nself.addEventListener("message", async (e) => { ${slow} });`,
    "/object.js": `self.addEventListener("message", { async handleEvent(e) { ${slow} } });`,
    "/module.js": `import { reply } from "./dep.js";\naddEventListener("message", (e) => reply(e));`,
    "/dep.js": `export const reply = async (e) => { ${slow} };`,
  };
  const page = `<p>work</p><script>
    window.answers = {};
    const ws = { top: new Worker("/top.js"), object: new Worker("/object.js"), module: new Worker("/module.js", { type: "module" }) };
    for (const [k, w] of Object.entries(ws)) w.onmessage = (e) => { window.answers[k] = e.data; };
    ws.top.postMessage("early"); // posted before the worker's script has run
    window.ask = () => { window.answers = {}; for (const w of Object.values(ws)) w.postMessage("picture"); };
  </script>`;
  // The worker scripts come 500 ms after the page has loaded, so the walk is still waiting to be told of them.
  const server = createServer(async (q, r) => { const js = files[q.url]; if (js) await new Promise((w) => setTimeout(w, 500)); r.writeHead(200, { "content-type": js ? "text/javascript" : "text/html" }); r.end(js ?? page); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage();
    await p.addInitScript(need("installTimeHold"));
    p.__inflight = new Map();
    await need("watchWorkers")(p);
    await p.goto(`http://127.0.0.1:${server.address().port}/`);
    const early = await p.evaluate(() => { window.__liveWalkTime.hold(); return performance.now(); });
    await need("quiet")(p);
    assert.equal(await p.evaluate(() => window.answers.top ?? null), "early", "a message posted before the worker's script ran was not waited for");
    const t0 = await p.evaluate(() => { window.ask(); return performance.now(); });
    await need("quiet")(p);
    const r = await p.evaluate(() => ({ answers: window.answers, t: performance.now() }));
    await p.evaluate(() => window.__liveWalkTime.release());
    assert.deepEqual(r.answers, { top: "picture", object: "picture", module: "picture" }, "a worker's answer was not waited for");
    assert.equal(r.t, t0, "the page's time moved while the walk waited");
    assert.equal(t0, early);
    // Review of #397 at 6132d79, amber 3, and at ebb9caa, amber 1: workers are counted per document. A hash change
    // or pushState keeps the document (no wait for workers already told of); a navigation starts the count again
    // (a new document's worker is waited for, as the first was).
    await p.evaluate(() => { location.hash = "moved"; history.pushState({}, "", "/moved"); });
    const same = Date.now(); await need("quiet")(p);
    assert.ok(Date.now() - same < 1500, `a hash change or pushState held the walk ${Date.now() - same} ms`);
    await p.goto(`http://127.0.0.1:${server.address().port}/`);
    await p.evaluate(() => window.__liveWalkTime.hold());
    await need("quiet")(p);
    assert.equal(await p.evaluate(() => window.answers.top ?? null), "early", "after a navigation, a new worker's answer was not waited for");
    await p.evaluate(() => window.__liveWalkTime.release());
  } finally { await browser.close(); server.close(); }
});

// Review of #397 at 6132d79, amber 1: under a strict script-src that allows blob workers, the walk's wrapper
// (importScripts of the page's blob) broke the page's own workers. The wrapper holds the page's script itself.
browserTest("a blob worker still runs, and is counted, under a strict Content-Security-Policy", { timeout: 90000 }, async () => {
  const page = `<p>csp</p><script>
    window.answers = {};
    const src = "addEventListener('message', async (e) => { await new Promise((r) => setTimeout(r, 300)); postMessage(e.data); });";
    const ws = { classic: new Worker(URL.createObjectURL(new Blob([src]))), module: new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })), { type: "module" }) };
    for (const [k, w] of Object.entries(ws)) { w.onmessage = (e) => { window.answers[k] = e.data; }; w.onerror = () => { window.answers[k] = "error"; }; }
    window.ask = () => { for (const w of Object.values(ws)) w.postMessage("picture"); };
  </script>`;
  const server = createServer((q, r) => { r.writeHead(200, { "content-type": "text/html", "content-security-policy": "script-src 'self' 'unsafe-inline'; worker-src blob:" }); r.end(page); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage();
    await p.addInitScript(need("installTimeHold"));
    p.__inflight = new Map();
    await need("watchWorkers")(p);
    await p.goto(`http://127.0.0.1:${server.address().port}/`);
    await new Promise((r) => setTimeout(r, 300));
    const t0 = await p.evaluate(() => { window.__liveWalkTime.hold(); window.ask(); return performance.now(); });
    await need("quiet")(p);
    const r = await p.evaluate(() => ({ answers: window.answers, t: performance.now() }));
    await p.evaluate(() => window.__liveWalkTime.release());
    assert.deepEqual(r.answers, { classic: "picture", module: "picture" }, "a blob worker broke or its answer was not waited for");
    assert.equal(r.t, t0);
  } finally { await browser.close(); server.close(); }
});

test("a worker script gets the count after a leading use strict, and a module imports it first", () => {
  const hook = need("hookWorkerScript");
  assert.equal(hook(`"use strict";\nf();`, "function x() {}"), `"use strict";\n(function x() {})();\n\nf();`);
  assert.equal(hook(`f();`, "function x() {}"), `(function x() {})();\nf();`);
  assert.match(hook(`import "./a.js";`, "function x() {}", { module: true }), /^import "data:text\/javascript;base64,[^"]+";\nimport "\.\/a\.js";$/);
  assert.equal(hook(`import "./a.js";`, "function x() {}", { module: true, csp: "script-src 'self'" }), `(function x() {})();\nimport "./a.js";`);
});

// DISC-532, the third cause: a hover on an older portfolio build blurs the page once a picture it decodes off the page
// is ready, and that landed one picture earlier on one walk than the next. The page's own work on the machine's
// clock (decodes, bitmaps, fonts, response reads) is waited for too; a film does not end while a timer of the page's
// is still due.
browserTest("the wait before each picture covers the page's own decodes; a film is not over while a timer is due", { timeout: 90000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage();
    await p.addInitScript(need("installTimeHold"));
    p.__inflight = new Map();
    await p.route("http://decode.test/", (r) => r.fulfill({ contentType: "text/html", body: "<p>decode</p>" }));
    await p.goto("http://decode.test/");
    // A large noisy picture, made in the page (no request to wait for), decoded off the page while time is held.
    await p.evaluate(async () => {
      const c = document.createElement("canvas"); c.width = c.height = 3000;
      const g = c.getContext("2d"), d = g.createImageData(3000, 3000);
      for (let i = 0; i < d.data.length; i++) d.data[i] = (i * 2654435761) >>> 24;
      g.putImageData(d, 0, 0);
      window.src = URL.createObjectURL(await new Promise((r) => c.toBlob(r, "image/png")));
    });
    const t0 = await p.evaluate(() => { window.__liveWalkTime.hold(); const i = new Image(); i.src = window.src; i.decode().then(() => { window.decoded = true; }); return performance.now(); });
    await need("quiet")(p);
    const r = await p.evaluate(() => ({ decoded: window.decoded ?? false, t: performance.now(), due: window.__liveWalkTime.scheduled(1000) }));
    assert.equal(r.decoded, true, "the picture's decode was not waited for");
    assert.equal(r.t, t0, "the page's time moved while the walk waited");
    assert.equal(r.due, 0);
    const due = await p.evaluate(() => { setTimeout(() => {}, 600); return [window.__liveWalkTime.scheduled(500), window.__liveWalkTime.scheduled(700)]; });
    assert.deepEqual(due, [0, 1], "a timer counts as coming only within the window asked about");
    await p.evaluate(() => window.__liveWalkTime.release());
  } finally { await browser.close(); }
});

// Review round 2 of #397, amber 1: a hover whose change waits on a CSS transition-delay was not filmed (the film
// ended at 416 ms with nothing seen); the same wait on a timer was. A transition still in its delay is coming.
browserTest("a film runs on through a hover's CSS transition-delay and sees the change land", { timeout: 90000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await p.addInitScript(need("installTimeHold"));
    p.__inflight = new Map();
    await p.route("http://delay.test/", (r) => r.fulfill({ contentType: "text/html", body: "<style>body{margin:0}#b{margin:200px;width:400px;height:200px;background:#fff;transition:background 0s .5s}#b:hover{background:#000}</style><div id=b></div>" }));
    await p.goto("http://delay.test/");
    await p.mouse.move(5, 5);
    const film = await need("filmInput")(p, () => p.mouse.move(400, 300, { steps: 2 }));
    const last = film.frames.at(-1).t - film.idle.at(-1).t;
    assert.ok(last > 500, `the film ended at ${last} ms, before the delayed change began`);
    assert.notDeepEqual(film.end, film.start, "the delayed change was not filmed");
  } finally { await browser.close(); }
});

// DISC-535 (review round 2 of #397, amber 2): on a page with a steady beat (a clock re-arming a one-second timer,
// a frame loop that runs for ever) the settle before every film ran its full 8 s. The settle leaves the beat out; a
// film still waits on it, since a frame loop or a poll can carry what the input set going (review of #397 at
// 6132d79, red 1: a fade a frame loop starts 500 ms after the pointer came, and a poll's answer, went unfilmed).
browserTest("a page's steady beat does not hold the settle, and a film still sees a change the beat brings late", { timeout: 120000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await p.addInitScript(need("installTimeHold"));
    p.__inflight = new Map();
    await p.route("http://beat.test/", (r) => r.fulfill({ contentType: "text/html", body: `<style>body{margin:0}#b,#c{margin:100px;width:300px;height:150px;background:#fff}</style><div id=b></div><div id=c></div><script>
      (function tick() { window.ticks = (window.ticks ?? 0) + 1; setTimeout(tick, 1000); })();
      let since = null; b.onpointerenter = () => { since = performance.now(); };
      (function loop() { if (since != null && performance.now() - since > 500) b.style.background = "#000"; requestAnimationFrame(loop); })();
      let asked = null; c.onpointerenter = () => { asked = performance.now(); };
      (function poll() { if (asked != null && performance.now() - asked > 600) c.style.background = "#000"; setTimeout(poll, 100); })();
    </script>` }));
    await p.goto("http://beat.test/");
    await p.mouse.move(790, 590);
    await p.waitForTimeout(3500); // the clock, the loop and the poll have each beaten a few times
    const t = Date.now();
    await need("holdTime")(p);
    try { assert.equal(await need("settleHeld")(p), true); } finally { await need("releaseTime")(p); }
    const settle = Date.now() - t;
    assert.ok(settle < 4000, `the settle took ${settle} ms on a page whose only motion is its beat`);
    for (const [name, [x, y]] of Object.entries({ "frame loop": [250, 175], poll: [250, 425] })) {
      const film = await need("filmInput")(p, () => p.mouse.move(x, y, { steps: 2 }));
      assert.notDeepEqual(film.end, film.start, `the ${name}'s late change was not filmed`);
      await p.mouse.move(790, 590);
    }
  } finally { await browser.close(); }
});

// Review of #401, red 1: a hover that restores the page late (here 2.8 s after the pointer leaves) is a lingers finding,
// whatever the page's own motion; the still film after the hover never excuses it.
browserTest("a hover that restores the page late still lingers", { timeout: 180000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await p.addInitScript(need("installTimeHold"));
    await p.addInitScript(need("installInPage"));
    p.__inflight = new Map();
    await p.route("http://late.test/", (r) => r.fulfill({ contentType: "text/html", body: `<style>body{margin:0;font:16px sans-serif}a{display:inline-block;margin:40px;padding:20px;color:#000;cursor:pointer}a:hover{color:#c00}#b{width:800px;height:300px;background:#fff}</style>
      <a id=l href="#here">A link</a><div id=b></div><script>
      l.addEventListener("mouseenter", () => { b.style.background = "#c00"; });
      l.addEventListener("mouseleave", () => setTimeout(() => { b.style.background = "#fff"; }, 2800));
    </script>` }));
    await p.goto("http://late.test/");
    await p.waitForTimeout(500);
    const f = await need("walkHovers")(p, { width: 800, height: 600 }, { viewport: "desktop", state: "default" });
    assert.ok(f.some((x) => x.kind === "lingers"), f.map((x) => `${x.kind} ${x.stop}`).join("; ") || "no findings");
  } finally { await browser.close(); }
});

// DISC-536: a video plays on the machine's clock between films, so each walk met the older portfolio build's yardsale
// card video at another frame (under the Profile hover's blur, a snap on different cells every walk). Held time
// starts from its first frame. The video: half a second each of red, blue, lime and yellow, looping.
const FOUR_COLOURS = "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAQ8EU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEeTbuMU6uEHFO7a1OsggOk7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAwV0GNTGF2ZjYwLjE2LjEwMESJiECfQAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYiZNLSiK2b2npyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhA7msoDgibCBILqBIJqBAhJUw2f8c3OgY8CAZ8iaRaOHRU5DT0RFUkSHjUxhdmY2MC4xNi4xMDBzc9ZjwItjxYiZNLSiK2b2nmfIoUWjh0VOQ09ERVJEh5RMYXZjNjAuMzEuMTAyIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDIuMDAwMDAwMDAwAB9DtnVB/+eBAKO+gQAAgBADAJ0BKiAAIAAARwiFhYiFhIgCAgJ1qgP4A/oCCFkMvQD+/W7z/+OZNzDE/45t//FhPA4oyP/xUQCjvoEA+oAQAwCdASogACAAAEcIhYWIhYSIAgICdaoD+AP6AghZDL0A/v1u8//jmTcwxP+Obf/xYTwOKMj/8VEAo72BAfSA0AIAnQEqIAAgAABHCIWFiIWEiAICAnWqA/gCCCEIPQD+/00S//xYV/FhX8WFf/FhX/z8zu3F/OYAo72BAu6A0AIAnQEqIAAgAABHCIWFiIWEiAICAnWqA/gCCCEIPQD+/00S//xYV/FhX8WFf/FhX/z8zu3F/OYAo76BA+iAEAMAnQEqIAAgAABHCIWFiIWEiAICAnWqA/gD+gIIWQy9AP7xcg//JB68nn5/5IR//Znm3/yZf/ZbAKO+gQTigBADAJ0BKiAAIAAARwiFhYiFhIgCAgJ1qgP4A/oCCFkMvQD+8XIP/yQevJ5+f+SEf/2Z5t/8mX/2WwCjvYEF3IDQAgCdASogACAAAEcIhYWIhYSIAgICdaoD+AIIIQg9AP7/E0t//F8X8XxfxfF/8Xxf/PTNeYP8LACjvYEG1oDQAgCdASogACAAAEcIhYWIhYSIAgICdaoD+AIIIQg9AP7/E0t//F8X8XxfxfF/8Xxf/PTNeYP8LAAcU7trQJK7j7OBALeK94EB8YIBn/CBA7uPs4H6t4r3gQHxggGf8IFDu5CzggH0t4r3gQHxggGf8IGDu5CzggLut4r3gQHxggGf8IHCu5GzggPot4v3gQHxggGf8IIBAbuRs4IE4reL94EB8YIBn/CCAUG7kbOCBdy3i/eBAfGCAZ/wggGBu5GzggbWt4v3gQHxggGf8IIBwA==";
browserTest("held time starts every playing video from its first frame, however long the page ran", { timeout: 120000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const seen = [];
    for (const ran of [700, 1300]) {
      const p = await browser.newPage({ viewport: { width: 200, height: 200 } });
      await p.addInitScript(need("installTimeHold"));
      await p.route("http://video.test/v.webm", (r) => r.fulfill({ contentType: "video/webm", body: Buffer.from(FOUR_COLOURS, "base64") }));
      await p.route("http://video.test/", (r) => r.fulfill({ contentType: "text/html", body: `<style>body{margin:0}video{width:200px;height:200px;object-fit:fill}</style><video src="/v.webm" muted autoplay loop></video>` }));
      await p.goto("http://video.test/");
      await p.waitForFunction(() => document.querySelector("video").currentTime > 0.1);
      await p.waitForTimeout(ran);
      await need("holdTime")(p);
      const png = decodePng(await p.screenshot());
      const i = (100 * png.width + 100) * 4;
      seen.push([png.data[i] > 128, png.data[i + 1] > 128, png.data[i + 2] > 128].map(Number).join(""));
      await need("releaseTime")(p);
      await p.close();
    }
    assert.deepEqual(seen, ["100", "100"], "both start at the first frame, red");
    // A stream cannot be put back to its start: the hold leaves it where it stands, at once (review of #401, amber 1).
    const p = await browser.newPage({ viewport: { width: 200, height: 200 } });
    await p.addInitScript(need("installTimeHold"));
    await p.route("http://stream.test/", (r) => r.fulfill({ contentType: "text/html", body: `<canvas width=8 height=8></canvas><video muted autoplay></video><script>
      const c = document.querySelector("canvas"), x = c.getContext("2d"); let n = 0;
      setInterval(() => { x.fillStyle = n++ % 2 ? "red" : "blue"; x.fillRect(0, 0, 8, 8); }, 50);
      document.querySelector("video").srcObject = c.captureStream(20);</script>` }));
    await p.goto("http://stream.test/");
    await p.waitForFunction(() => document.querySelector("video").currentTime > 0.2);
    const t0 = Date.now();
    await need("holdTime")(p);
    assert.ok(Date.now() - t0 < 1500, `the hold waited ${Date.now() - t0} ms on a stream it cannot seek`);
    await need("releaseTime")(p);
  } finally { await browser.close(); }
});

// DISC-539: a page's steady poll beat on the machine's clock between holds, so held time met it at another phase on
// every walk (the older portfolio build's 250 ms interval fell due 7, 41 or 241 ms into a film), and one walk in three
// filmed a card's fade a beat early. Held time starts the pulse on a fresh beat: the poll's change lands at the same
// moment of the film however long the page ran first.
browserTest("a steady poll's change lands at the same moment of a film, however long the page ran first", { timeout: 120000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    // An interval, and a timer that re-arms itself with the same wait (review of #403, amber 2).
    for (const pulse of ["setInterval(poll, 250)", "(function again() { poll(); setTimeout(again, 250); })()"]) {
    const seen = [];
    for (const ran of [1000, 1125]) {
      const p = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await p.addInitScript(need("installTimeHold"));
      p.__inflight = new Map();
      await p.route("http://poll.test/", (r) => r.fulfill({ contentType: "text/html", body: `<style>body{margin:0}#b{margin:200px;width:400px;height:200px;background:#fff}</style><div id=b></div><script>
        let asked = false; b.onpointerenter = () => { asked = true; };
        function poll() { if (asked) b.style.background = "#000"; }
        ${pulse};</script>` }));
      await p.goto("http://poll.test/");
      await p.mouse.move(5, 5);
      await p.waitForTimeout(ran);
      const film = await need("filmInput")(p, () => p.mouse.move(400, 300, { steps: 2 }));
      const k = film.frames.findIndex((f) => JSON.stringify(f.cells) !== JSON.stringify(film.start));
      assert.ok(k >= 0, "the poll's change was not filmed");
      seen.push(film.frames[k].t - film.idle.at(-1).t);
      await p.close();
    }
    assert.equal(seen[0], seen[1], `${pulse}: the change landed ${seen[0]} ms into one film and ${seen[1]} ms into the other`);
    }
  } finally { await browser.close(); }
});

// DISC-539: the browser hands a page its transition events only at its next rendering update, on the machine's clock.
// The older portfolio build fades its card's blurred backdrop in from transitionrun, so the fade ran unheld until the
// next step caught it: the first picture showed it 0, 16 or 32 ms along, a different one each walk. A fade a handler
// starts from transitionrun starts at the held moment of the input: 32 ms into a 320 ms linear fade, one tenth. Here the
// transition that sends the event changes nothing on screen (white on white), as the build's custom-property one does:
// the event waited for whatever rendering update came next, and the fade began a step late on every walk.
browserTest("an animation the page starts from a transition event starts at the held moment of its cause", { timeout: 120000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const seen = [];
    for (let k = 0; k < 4; k++) {
      const p = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await p.addInitScript(need("installTimeHold"));
      p.__inflight = new Map();
      await p.route("http://run.test/", (r) => r.fulfill({ contentType: "text/html", body: `<style>body{margin:0}#b{margin:200px;width:400px;height:200px;background:#fff;opacity:.5;transition:opacity 100ms linear}#b:hover{opacity:1}</style>
        <div id=b></div><div id=c style="position:fixed;top:450px;left:200px;width:400px;height:100px;background:#000"></div><script>
        b.addEventListener("transitionrun", () => { c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: "linear" }); });</script>` }));
      await p.goto("http://run.test/");
      await p.mouse.move(5, 5);
      await p.waitForTimeout(200 + 37 * k);
      const film = await need("filmInput")(p, () => p.mouse.move(400, 300, { steps: 2 }));
      seen.push(film.frames.slice(0, 3).map((f) => { const im = decodePng(Buffer.from(f.png, "base64")); return im.data[(500 * im.width + 400) * 4]; }));
      await p.close();
    }
    // White under black at opacity 0.1, 0.2, 0.3 (32, 64 and 96 ms of a 320 ms fade).
    for (const s of seen) assert.ok(s.every((v, i) => Math.abs(v - 255 * (1 - 0.1 * (i + 1))) <= 3), `the fade read ${JSON.stringify(seen)} in the first three pictures`);
  } finally { await browser.close(); }
});

// DISC-547: a person's pointer move is not instant. On the older portfolio build the move off a card took 180 to 240 ms
// of the machine's clock, and the card's leave transitions (its backdrop's blur, tint and opacity) ran unheld all that
// while; the walk wound them back to their start afterwards, but on some walks one had already ended, its transitionend
// had cleared the page's blurred still, and the first picture of the film showed a different page. Time held means
// the browser's own animation clock stands still too, so a transition an input starts starts held, however long the
// input takes: 32 ms into a 200 ms fade at the first picture, and its end not yet reached.
browserTest("a transition an input starts is held from its start, however long the input takes", { timeout: 120000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await p.addInitScript(need("installTimeHold"));
    p.__inflight = new Map();
    await p.route("http://slow-move.test/", (r) => r.fulfill({ contentType: "text/html", body: `<style>body{margin:0}#b{margin:200px;width:400px;height:200px;background:#fff;transition:background-color 200ms linear}#b:hover{background:#000}</style>
      <div id=b></div><script>b.addEventListener("transitionend", () => { window.ended = (window.ended ?? 0) + 1; });</script>` }));
    await p.goto("http://slow-move.test/");
    await p.mouse.move(5, 5);
    // Over the box, then 400 ms more of the machine's clock before the input is done: twice the transition.
    const film = await need("filmInput")(p, async () => { await p.mouse.move(400, 300, { steps: 2 }); await p.waitForTimeout(400); });
    const first = decodePng(Buffer.from(film.frames[0].png, "base64"));
    const v = first.data[(300 * first.width + 400) * 4];
    assert.ok(Math.abs(v - 255 * (1 - 32 / 200)) <= 4, `the first picture read ${v}: the fade had run on during the input (32 ms in reads ${Math.round(255 * (1 - 32 / 200))})`);
    assert.equal(film.frames.findIndex((f) => decodePng(Buffer.from(f.png, "base64")).data[(300 * first.width + 400) * 4] <= 3), Math.ceil(200 / 32) - 1, "the fade did not land at its end in held time");
  } finally { await browser.close(); }
});

// Review of #407, amber 1: the browser's animation clock stands still in every frame, so an iframe's animations must be
// stepped with the page's, or a fade inside one films as nothing moving.
browserTest("an iframe's animation is stepped with the page's time", { timeout: 120000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await p.addInitScript(need("installTimeHold"));
    p.__inflight = new Map();
    await p.route("http://frame.test/", (r) => r.fulfill({ contentType: "text/html", body: `<style>body{margin:0}iframe{position:absolute;left:200px;top:200px;width:400px;height:200px;border:0}</style>
      <div id=b style="position:absolute;left:0;top:0;width:800px;height:150px"></div><iframe src="http://frame.test/inner"></iframe>
      <script>b.onpointerenter = () => frames[0].document.getElementById("d").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: "linear", fill: "forwards" });</script>` }));
    await p.route("http://frame.test/inner", (r) => r.fulfill({ contentType: "text/html", body: "<style>body{margin:0;background:#fff}#d{width:400px;height:200px;background:#000;opacity:0}</style><div id=d></div>" }));
    await p.goto("http://frame.test/");
    await p.mouse.move(400, 590);
    const film = await need("filmInput")(p, () => p.mouse.move(400, 75, { steps: 2 }));
    const at = (f) => { const im = decodePng(Buffer.from(f.png, "base64")); return im.data[(300 * im.width + 400) * 4]; };
    // Black over white at opacity 0.1, 0.2, 0.3: 32, 64 and 96 ms of a 320 ms fade.
    const read = film.frames.slice(0, 3).map(at);
    assert.ok(read.every((v, i) => Math.abs(v - 255 * (1 - 0.1 * (i + 1))) <= 4), `the iframe's fade read ${JSON.stringify(read)} in the first three pictures`);
    assert.ok(at(film.frames.at(-1)) <= 3, "the iframe's fade never landed");
  } finally { await browser.close(); }
});

// Review of #403, amber 1: a pulse slower than one film (a carousel turning every 3 s) must still turn over a walk of
// short films: its held time carries across the gaps between them, so it is never pushed back a whole beat each hold.
// DISC-551: a load ran on the machine's clock until the load stop held it, so the stop met the page at 4 to 18 s of its
// own time on the older portfolio build, whatever the machine made of it, and read its hoverboard absent, unsized or
// fading in. Loaded in held time, a page reads the same at its load stop however long its pictures take to arrive,
// and a timer it set going at load has fired by the stop, as a film's start waits for one.
const servePage = (body, { slowMs = 0 } = {}) => new Promise((resolve) => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const s = createServer((req, res) => {
    if (req.url.startsWith("/pic.png")) { setTimeout(() => { res.writeHead(200, { "content-type": "image/png" }); res.end(png); }, slowMs); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(body);
  });
  s.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() }));
});
const lateBox = (id, top) => `const b=document.createElement("div");b.id="${id}";b.style.cssText="position:absolute;left:100px;top:${top}px;width:200px;height:100px;background:#000";document.body.append(b);`;
const loadPage = ({ timed }) => `<!doctype html><style>body{margin:0;height:900px}</style><img src="/pic.png" width=40 height=40 alt="">
  <script>(function frame() { if (performance.now() > 2500) { ${lateBox("late", 100)} } else requestAnimationFrame(frame); })();
  ${timed ? `addEventListener("load", () => setTimeout(() => { ${lateBox("timed", 300)} }, 4000));` : ""}</script>`;
browserTest("a load stop reads the page at the same moment of its time, however slowly its pictures arrive (DISC-551)", { timeout: 600000 }, async () => {
  const base = await servePage(loadPage({ timed: false })), prev = await servePage(loadPage({ timed: false }), { slowMs: 3000 });
  try {
    const f = (await need("walk")({ url: prev.url, base: base.url, only: "desktop" })).filter((x) => x.stop.startsWith("load"));
    assert.deepEqual(f.map((x) => `${x.kind} ${x.key}`), [], `the same page loaded slowly read differently at its load stop: ${JSON.stringify(f.map((x) => `${x.kind} ${x.key} ${x.detail}`))}`);
  } finally { base.close(); prev.close(); }
});
browserTest("a load stop waits for a timer the page set going at load (DISC-551)", { timeout: 600000 }, async () => {
  const base = await servePage(loadPage({ timed: false })), prev = await servePage(loadPage({ timed: true }));
  try {
    const f = (await need("walk")({ url: prev.url, base: base.url, only: "desktop" })).filter((x) => x.stop.startsWith("load"));
    assert.ok(f.some((x) => x.kind === "appeared" && /timed/.test(x.key)), `the box a 4 s timer adds after load was not read at the load stop: ${JSON.stringify(f.map((x) => `${x.kind} ${x.key}`))}`);
  } finally { base.close(); prev.close(); }
});

// Review round 1 of #408, red 1: every document starts held, so one the walk did not load itself (a hover in the pass
// over every control that goes to another page) must get its time back, or the next wait on its timers never ends.
browserTest("a hover outside a film that goes to another page leaves that page's time running, and the walk ends (DISC-551)", { timeout: 300000 }, async () => {
  const s = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(req.url.startsWith("/other") ? "<!doctype html><p>elsewhere</p><script>setTimeout(() => document.body.append('later'), 200)</script>" : '<!doctype html><style>body{margin:0}button{margin:100px;width:200px;height:60px;cursor:pointer}</style><button onmouseenter="location.href=\'/other\'">go</button>');
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${s.address().port}/`;
  try {
    const walked = need("walk")({ url, base: url, only: "desktop" });
    const late = new Promise((_, no) => setTimeout(() => no(new Error("the walk had not ended after 120 s: the page it was sent to was left held")), 120000));
    await Promise.race([walked, late]);
  } finally { s.close(); }
});

browserTest("a slow pulse still beats over a walk of short films", { timeout: 120000 }, async () => {
  const browser = await playwright.chromium.launch((await import("./lib/browser-launch.mjs")).chromiumLaunchOptions());
  try {
    const p = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await p.addInitScript(need("installTimeHold"));
    p.__inflight = new Map();
    await p.route("http://slow.test/", (r) => r.fulfill({ contentType: "text/html", body: `<div id=b style="width:200px;height:100px"></div><script>
      window.ticks = 0; setInterval(() => { window.ticks++; }, 3000);</script>` }));
    await p.goto("http://slow.test/");
    let held = 0;
    for (let k = 0; k < 8; k++) {
      const film = await need("filmInput")(p, null);
      held += film.frames.at(-1).t;
      await p.waitForTimeout(100);
    }
    const ticks = await p.evaluate(() => window.ticks);
    assert.ok(held >= 6000, `the films held only ${held} ms of the page's time`);
    assert.ok(ticks >= Math.floor(held / 3000), `a 3 s pulse beat ${ticks} times over ${held} ms of filmed time`);
  } finally { await browser.close(); }
});

browserTest("a preview identical to its base gives no findings", { timeout: 1200000 }, async () => {
  const base = await serve([]), prev = await serve([]);
  try {
    const f = await need("walk")({ url: prev.url, base: base.url, states: ["time-circuits=on,off"] });
    assert.deepEqual(f.map((x) => `${x.kind} ${x.viewport} ${x.stop} ${x.key}`), []);
  } finally { base.close(); prev.close(); }
});

test("an inset the base has too is excused only when the preview is no tighter (DISC-517)", () => {
  const f = (gap) => ({ kind: "inset", viewport: "desktop", state: "default", key: "div.canvas bottom", detail: "x", measured: { gap } });
  const [same, tighter] = need("markOnBase")([f(3), { ...f(0), key: "div.canvas bottom" }], [f(3)]);
  assert.equal(same.onBase, true);
  assert.ok(!tighter.onBase && /tighter/.test(tighter.detail));
});

test("states multiply into every combination; none means the default state", () => {
  const combos = need("stateCombos");
  assert.deepEqual(combos([]), [{}]);
  assert.deepEqual(combos(["time-circuits=on,off", "mode=holding,default"]).map(need("stateLabel")),
    ["time-circuits=on&mode=holding", "time-circuits=on&mode=default", "time-circuits=off&mode=holding", "time-circuits=off&mode=default"]);
  assert.throws(() => combos(["time-circuits"]), /name=value/);
});

test("both sides load the preview's path and query, in the state", () => {
  const u = need("sideUrl")("https://preview-x-jhd-preview-staging.jh-229.workers.dev/projects/yardsale?a=1", "https://preview.jarrad.design", { "time-circuits": "off" });
  assert.equal(u, "https://preview.jarrad.design/projects/yardsale?a=1&time-circuits=off");
  assert.equal(need("sideUrl")("https://p.example/projects/x", "https://old.example/projects/y", {}), "https://old.example/projects/y");
});

test("a branch preview is compared with its project's main preview unless a base is named; main's preview is the base, never walked (DISC-545: from the brief)", () => {
  const routes = readRoutes(fakeVault());
  const P = "https://preview-glow-jhd-preview-staging.jh-229.workers.dev/x";
  assert.equal(need("defaultBase")(P, routes), "https://preview.jarrad.design");
  assert.equal(need("defaultBase")("https://example.com", routes), null);
  assert.equal(need("walkRequired")(P, routes), true);
  assert.equal(need("walkRequired")("https://preview.jarrad.design/projects/yardsale", routes), false);
  assert.equal(need("walkRequired")(P, []), false); // no brief joins it: nothing to walk it against
});

const row = (key, o = {}) => ({ key, parent: null, shown: true, inView: true, pinned: false, control: false, canvas: false, cursor: "auto", x: 0, y: 0, w: 100, h: 20, vx: 0, vy: 0, ...o });
const ctx = { viewport: "desktop", state: "default", stop: "load" };

test("children of a vanished element fold into it; elements that shift together are one finding", () => {
  const base = { rows: [row("header"), row("a\"Work\"", { parent: "header" }), row("main"), row("h1", { parent: "main", y: 100 }), row("p1", { parent: "main", y: 200 })] };
  const prev = { rows: [row("header", { shown: false }), row("a\"Work\"", { parent: "header", shown: false }), row("main", { y: 20 }), row("h1", { parent: "main", y: 120 }), row("p1", { parent: "main", y: 220 })] };
  const f = need("diffFindings")(base, prev, ctx);
  assert.deepEqual(f.map((x) => x.kind), ["vanished", "moved"]);
  assert.equal(f[0].key, "header");
  assert.match(f[1].detail, /3 elements, first main/);
});

test("a resized container is its own finding and never hides a move inside it (review round 1, red 1)", () => {
  const base = { rows: [row("main", { h: 2000 }), row("div{board}", { parent: "main", x: 680, y: 120 })] };
  const prev = { rows: [row("main", { h: 2040 }), row("div{board}", { parent: "main", x: 694, y: 120 })] };
  assert.deepEqual(need("diffFindings")(base, prev, ctx).map((x) => `${x.kind} ${x.key}`), ["resized main", "moved div{board} right~8"]);
});

test("a shift within the sub-pixel allowance is not a finding", () => {
  assert.deepEqual(need("diffFindings")({ rows: [row("x")] }, { rows: [row("x", { x: 3, y: -3 })] }, ctx), []);
});

test("cursor: a shown control without a pointer is a finding on desktop, never on a touch viewport", () => {
  const snap = { overflowX: 0, rows: [row("div{read-view}", { control: true }), row("a\"ok\"", { control: true, cursor: "pointer" }), row("button~hidden", { control: true, shown: false })] };
  assert.deepEqual(need("invariantFindings")(snap, { ...ctx, touch: false }).map((x) => x.key), ["div{read-view}"]);
  const drag = { overflowX: 0, rows: [row("div{carousel}", { control: true, cursor: "grab" }), row("a{gallery}", { control: true, cursor: 'url("label.svg") 8 8, auto' })] };
  assert.deepEqual(need("invariantFindings")(drag, { ...ctx, touch: false }), []);
  assert.deepEqual(need("invariantFindings")(snap, { ...ctx, touch: true }), []);
  assert.equal(need("invariantFindings")({ overflowX: 40, rows: [] }, { ...ctx, touch: true })[0].kind, "overflow");
});

test("ids are stable across runs, and only ids marked intended are accounted for", () => {
  const f = [{ kind: "moved", ...ctx, key: "div{board}", detail: "x" }, { kind: "vanished", ...ctx, key: "footer", detail: "y" }];
  const id = need("findingId")(f[0]);
  assert.equal(id, need("findingId")({ ...f[0], detail: "other words" }));
  // A re-walk that measures the same shift a pixel differently returns the same id (review round 1, amber 1).
  const at = (dx) => need("diffFindings")({ rows: [row("div{board}", { x: 0 })] }, { rows: [row("div{board}", { x: dx })] }, ctx)[0];
  assert.equal(need("findingId")(at(14)), need("findingId")(at(15)));
  // ...but a move the other way, or of another size, is a new finding an earlier "intended" cannot cover (round 2, amber B).
  assert.notEqual(need("findingId")(at(14)), need("findingId")(at(-14)));
  assert.notEqual(need("findingId")(at(14)), need("findingId")(at(40)));
  const j = need("judge")(f, [id, "deadbeef"]);
  assert.deepEqual(j.unaccounted.map((x) => x.key), ["footer"]);
  assert.deepEqual(j.unknownIntended, ["deadbeef"]);
  // A kind past the most the walk films was never filmed: marking it intended does not account for it (DISC-552).
  const left = { kind: "unwalked", notFilmed: true, ...ctx, key: "div.k13 hover", detail: "not filmed" };
  assert.deepEqual(need("judge")([left], [need("findingId")(left)]).unaccounted.map((x) => x.key), ["div.k13 hover"]);
});

test("the send gate passes only a walk of the served commit with nothing unaccounted", () => {
  const v = need("verifyRecord"), C = "a".repeat(40), D = "b".repeat(40);
  const rec = (o) => ({ url: "https://preview-x-jhd-preview-staging.jh-229.workers.dev/", base: "https://preview.jarrad.design", ...o });
  assert.equal(v(null, { commit: C }).ok, false);
  assert.match(v(rec({ commit: D, unaccounted: 0 }), { commit: C }).reason, /walk it again/);
  assert.match(v(rec({ commit: C, unaccounted: 2, report: "r.md" }), { commit: C }).reason, /2 finding/);
  assert.equal(v(rec({ commit: C, unaccounted: 0, findings: 1 }), { commit: C }).ok, true);
  assert.equal(v(rec({ commit: C, unaccounted: 0 }), null).ok, false);
  // A walk against itself shows nothing, so it never passes (review round 1, amber 3).
  assert.match(v(rec({ commit: C, unaccounted: 0, base: "https://preview-x-jhd-preview-staging.jh-229.workers.dev/" }), { commit: C }).reason, /itself/);
});

// DISC-561: a kind the walk never filmed is said as that, everywhere the agent reads, and never as "mark it intended".
test("a kind the walk did not film is told apart: raise the limit, never --intended (DISC-561)", () => {
  const ctx2 = { viewport: "desktop", state: "default" };
  const left = { kind: "unwalked", notFilmed: true, ...ctx2, stop: "hover div.k13", key: "div.k13 hover", detail: "not filmed" };
  const moved = { kind: "moved", ...ctx2, stop: "load", key: "footer", detail: "down" };
  const id = need("findingId")(left);
  const res = need("judge")([left, moved], [id]);
  const text = need("leftText")(res, [id]).join("\n");
  assert.match(text, /--intended \w+ names a kind the walk did not film/);
  assert.match(text, /1 finding\(s\) to fix, or to pass to --intended[^\n]*\n  \w+ +moved/);
  assert.match(text, /1 hover or overlay kind\(s\) past the most the walk films a page: raise MAX_HOVER_FILMS or MAX_OVERLAYS[^\n]*\n  \w+ +unwalked/);
  assert.equal(need("reportMark")(res.findings[0], [id]), "not filmed ");
  assert.equal(need("reportMark")(res.findings[1], [res.findings[1].id]), "intended ");
  const C = "a".repeat(40);
  const r = need("verifyRecord")({ url: "https://preview-x-jhd-preview-staging.jh-229.workers.dev/", base: "https://preview.jarrad.design", commit: C, unaccounted: 2, notFilmed: 1, report: "r.md" }, { commit: C });
  assert.match(r.reason, /left 1 finding\(s\) neither fixed nor marked intended and 1 hover or overlay kind\(s\) it did not film, held until MAX_HOVER_FILMS or MAX_OVERLAYS.*--intended does not clear/);
  const only = need("verifyRecord")({ url: "https://preview-x-jhd-preview-staging.jh-229.workers.dev/", base: "https://preview.jarrad.design", commit: C, unaccounted: 1, notFilmed: 1, report: "r.md" }, { commit: C });
  assert.doesNotMatch(only.reason, /marked intended/);
});

test("the record lives where every session of a cloud project reads it", () => {
  const rd = need("recordDir");
  assert.equal(rd({ LIVE_WALK_DIR: "/x" }), "/x");
  assert.equal(rd({}, (p) => p === "/mnt/project-files/"), "/mnt/project-files/live-walk");
  assert.match(rd({}, () => false), /\.claude\/live-walk$/);
});

test("canvas cells that move on their own are left out; a steady shift is reported", () => {
  const img = (fill) => { const w = 160, h = 100, data = Buffer.alloc(w * h * 4, 255); fill(data, w); return { width: w, height: h, data }; };
  const block = (x0) => (d, w) => { for (let y = 40; y < 60; y++) for (let x = x0; x < x0 + 30; x++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; } };
  const base = { scrollY: 0, rows: [row("canvas", { canvas: true, w: 160, h: 100 })], frames: [img(block(60)), img(block(60))] };
  const prev = { scrollY: 0, rows: [row("canvas", { canvas: true, w: 160, h: 100 })], frames: [img(block(80)), img(block(80))] };
  assert.equal(need("drawnFindings")(base, prev, ctx).length, 1);
  const idle = { ...base, frames: [img(block(60)), img(block(80))] }; // the same cells move on their own on the base
  assert.equal(need("drawnFindings")(idle, prev, ctx).length, 0);
});

test("the same problem seen at several stops is one finding naming them, with one id", () => {
  const f = need("foldStops")([
    { kind: "vanished", viewport: "desktop", state: "default", stop: "load", key: "header", detail: "x", touch: false },
    { kind: "vanished", viewport: "desktop", state: "default", stop: "back at the top", key: "header", detail: "x", touch: false },
    { kind: "vanished", viewport: "mobile", state: "default", stop: "load", key: "header", detail: "x", touch: true },
  ]);
  assert.deepEqual(f.map((x) => `${x.viewport} ${x.stop}`), ["desktop load, back at the top", "mobile load"]);
  assert.equal(need("findingId")(f[0]), need("findingId")({ ...f[0], stop: "load" }));
  assert.equal("touch" in f[0], false);
});

test("a stop is read once the page has stopped moving: two reads that agree to the pixel", () => {
  const same = need("sameLayout");
  const snap = (y, extra = {}) => ({ scrollY: 6717, rows: [row("footer", { y: 7400 }), row('a"Instagram"', { y, ...extra })] });
  assert.equal(same(snap(7480), snap(7480)), true);
  assert.equal(same(snap(7480), snap(7472)), false, "a link still gliding 8 px");
  assert.equal(same(snap(7480), snap(7480, { shown: false })), false);
  assert.equal(same(snap(7480), { ...snap(7480), scrollY: 6700 }), false, "the page itself still scrolling");
});

/* ---- overlay films: judged from cells, no browser ---- */
// A one-cell grid keeps each case readable: cells are [red, green, blue, contrast].
const G1 = { cols: 1, rows: 1, live: 10, flash: 40, flashMs: 250, flashCells: 1, snapMin: 12, snapRatio: 3, snapCells: 1, linger: 14 };
const cell = (rgb, k = 20) => Float32Array.from([rgb, rgb, rgb, k]);
const film = (start, end, values, every = 16) => ({ start, end, frames: values.map((v, i) => ({ t: i * every, cells: v })) });
const ctxF = { viewport: "desktop", state: "default", stop: "opening x", key: "x opening" };

test("a stepped film ends once nothing but the live cells has moved for the quiet stretch", () => {
  const rest = need("atRest"), g = { ...G1, quietMs: 96 };
  const at = (vals) => vals.map((v, i) => ({ t: i * 32, cells: cell(v) }));
  assert.equal(rest(at([200, 150, 100, 100, 100, 100]), new Set(), g), true);
  assert.equal(rest(at([200, 150, 100, 100, 100]), new Set(), g), false, "still moving 96 ms ago");
  assert.equal(rest(at([200, 150, 100, 120, 100, 140]), new Set([0]), g), true, "a live cell (video) never holds a film open");
  // DISC-532: the walk's own quiet stretch (300 ms) is not a whole number of 32 ms steps; a film still ends.
  const g300 = { ...G1, quietMs: 300 };
  assert.equal(rest(at([200, 150, ...Array(11).fill(100)]), new Set(), g300), true, "at rest for 320 ms of 32 ms steps");
  assert.equal(rest(at([200, 150, ...Array(9).fill(100)]), new Set(), g300), false, "only 256 ms at rest");
});

test("flash: a frame outside where the change started and landed; a fade between the two is not one", () => {
  const ff = need("filmFindings");
  const fade = [200, 180, 160, 140, 120, 100].map((v) => cell(v));
  assert.deepEqual(ff(film(cell(220), cell(100), fade), ctxF, G1), []);
  const dark = [200, 20, 160, 140, 120, 100].map((v) => cell(v));
  assert.deepEqual(ff(film(cell(220), cell(100), dark), ctxF, G1).map((f) => f.kind), ["flash"]);
});

test("snap: easing then the rest in one frame is a snap; a steady ease, a dropped frame or a flicker is not", () => {
  const ff = need("filmFindings");
  const kinds = (vals, every) => ff(film(cell(255, 40), cell(255, 10), vals.map((k) => cell(255, k)), every), ctxF, G1).map((f) => f.kind);
  assert.deepEqual(kinds([40, 38, 36, 34, 12, 10, 10]), ["snap"], "eased 6 of 30, then jumped 22 in one frame");
  assert.deepEqual(kinds([40, 35, 30, 25, 20, 15, 10]), [], "a steady ease");
  // the same steady ease with one frame lost: twice the time, twice the change, the same speed
  const ff2 = ff({ start: cell(255, 40), end: cell(255, 10), frames: [[0, 40], [16, 35], [32, 30], [64, 20], [80, 15], [96, 10]].map(([t, k]) => ({ t, cells: cell(255, k) })) }, ctxF, G1);
  assert.deepEqual(ff2, [], "a dropped frame is not a snap");
  assert.deepEqual(kinds([40, 38, 41, 37, 12, 10]), [], "a reversal before the jump is a flicker, not easing");
  assert.deepEqual(kinds([40, 40, 40, 12, 10, 10]), [], "a cut with no easing before it is not a snap");
});

// Review round 1, red 1: the house's circ in-out and the steep ease-ins speed up smoothly to the end, which is not
// a snap at any frame rate a cloud browser films at. Same cells, the same change, only the curve differs.
const bezier = (x1, y1, x2, y2) => (x) => {
  let lo = 0, hi = 1;
  for (let n = 0; n < 50; n++) { const t = (lo + hi) / 2, bx = 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3; if (bx < x) lo = t; else hi = t; }
  const t = (lo + hi) / 2;
  return 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
};
const CURVES = {
  "house circ in-out (.85,0,.15,1)": bezier(0.85, 0, 0.15, 1), "in-out (.77,0,.175,1)": bezier(0.77, 0, 0.175, 1),
  "emphasized accelerate (.3,0,.8,.15)": bezier(0.3, 0, 0.8, 0.15), "ease-in cubic": (t) => t ** 3, "ease-in quart": (t) => t ** 4,
  "ease-in quint": (t) => t ** 5, "ease-out cubic": (t) => 1 - (1 - t) ** 3,
};
test("snap: a smooth curve that speeds up hard to the end is not a snap, at 60, 30 or 15 fps; a snap still is at each", () => {
  const ff = need("filmFindings");
  const run = (fn, ms, fps) => {
    const dt = 1000 / fps, n = Math.round(ms / dt), frames = [];
    for (let i = 1; i <= n + 1; i++) frames.push({ t: i * dt, cells: cell(200, 60 - 50 * fn(Math.min(1, i / n))) });
    return ff({ start: cell(200, 60), end: cell(200, 10), frames }, ctxF, G1).map((f) => f.kind);
  };
  const wrong = [];
  for (const [name, fn] of Object.entries(CURVES)) for (const ms of [200, 320, 500]) for (const fps of [60, 30, 15]) if (run(fn, ms, fps).length) wrong.push(`${name} ${ms}ms ${fps}fps`);
  // An expo ease-in covers the last 75% of its change in its last 10% of time: at 60 fps that is still a curve, at
  // 30 fps and below it lands in one frame, which is what a snap looks like (and the motion skill bars ease-in on UI).
  for (const ms of [200, 320, 500]) if (run((t) => (t === 0 ? 0 : 2 ** (10 * t - 10)), ms, 60).length) wrong.push(`ease-in expo ${ms}ms 60fps`);
  assert.deepEqual(wrong, [], "smooth curves read as snaps");
  // The fixture's defect: eases at 0.7 of the pace to three quarters of the time, then the rest in one frame.
  const snaps = (t) => (t < 0.75 ? t * 0.7 : 1);
  for (const fps of [60, 30]) assert.deepEqual(run(snaps, 320, fps), ["snap"], `snap missed at ${fps} fps`);
  // Review round 2, amber A: a curve that was speeding up, cut part way and jumped to its end, is a snap too.
  const cut = (fn, at) => (t) => (t < at ? fn(t) : 1);
  assert.deepEqual(run(cut(CURVES["house circ in-out (.85,0,.15,1)"], 0.5), 320, 60), ["snap"], "house curve cut at its midpoint missed at 60 fps");
  assert.deepEqual(run(cut((t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), 0.5), 320, 30), ["snap"], "in-out cubic cut at its midpoint missed at 30 fps");
  assert.deepEqual(run(cut((t) => t ** 3, 0.7), 200, 30), ["snap"], "ease-in cubic cut at 70% missed at 30 fps");
});

test("cells that move on their own are left out of flashes, snaps and leftovers", () => {
  const live = need("liveCells")([cell(100), cell(160)], G1);
  assert.deepEqual([...live], [0]);
  const dark = [200, 20, 160, 100].map((v) => cell(v));
  assert.deepEqual(need("filmFindings")({ ...film(cell(220), cell(100), dark), live }, ctxF, G1), []);
  assert.deepEqual(need("lingerFindings")(cell(100), cell(160), live, ctxF, G1), []);
});

test("lingers: closed again, a cell that paints differently from before it opened is a finding", () => {
  const lf = need("lingerFindings");
  assert.deepEqual(lf(cell(100), cell(108), new Set(), ctxF, G1), [], "within the allowance");
  assert.deepEqual(lf(cell(100), cell(160), new Set(), ctxF, G1).map((f) => f.kind), ["lingers"]);
});

test("cell contrast reads blur depth, not the sub-pixel softening at a blur's first or last frame", () => {
  const cf = need("cellFeatures");
  // stripes 4 px wide: deep contrast; the same stripes with a 1 px soft edge keep it; a flat grey has none
  const img = (fn) => { const w = 64, h = 64, data = Buffer.alloc(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = fn(x); data.set([v, v, v, 255], (y * w + x) * 4); } return { width: w, height: h, data }; };
  const sharp = cf(img((x) => (Math.floor(x / 8) % 2 ? 255 : 0)), G1)[3];
  const soft = cf(img((x) => { const p = x % 16; return p === 0 || p === 8 ? 128 : Math.floor(x / 8) % 2 ? 255 : 0; }), G1)[3];
  const flat = cf(img(() => 128), G1)[3];
  assert.ok(sharp > 100 && Math.abs(sharp - soft) < sharp * 0.2 && flat < 0.01, `sharp ${sharp} soft ${soft} flat ${flat}`);
});

test("an overlay's flash the base shows too is listed but does not hold the link; a cursor never is", () => {
  const f = (kind, key, viewport = "desktop") => ({ kind, key, viewport, state: "default", stop: "x", detail: "" });
  const marked = need("markOnBase")([f("flash", "Read opening"), f("snap", "Read opening"), f("cursor", "Close in Read"), f("flash", "Read opening", "mobile")], [f("flash", "Read opening"), f("cursor", "Close in Read")]);
  assert.deepEqual(marked.map((x) => `${x.kind} ${x.viewport} ${!!x.onBase}`), ["flash desktop true", "snap desktop false", "cursor desktop false", "flash mobile false"]);
  const j = need("judge")(marked);
  assert.deepEqual(j.unaccounted.map((x) => `${x.kind} ${x.viewport}`), ["snap desktop", "cursor desktop", "flash mobile"]);
});

// Review round 1, amber 1: the base's small flash must not excuse a far bigger one on the same overlay.
test("a flash the base shows too excuses only one about as big; a worse one holds the link", () => {
  const f = (cells) => ({ kind: "flash", key: "Read opening", viewport: "desktop", state: "default", stop: "x", detail: "d", cells });
  const mark = (p, b) => need("markOnBase")([f(p)], [f(b)])[0];
  assert.equal(mark(3, 2).onBase, true, "within frame-timing slack");
  const worse = mark(200, 2);
  assert.equal(!!worse.onBase, false);
  assert.match(worse.detail, /base shows it too, but over 2 cells/);
});

// DISC-563: a preview now and then answers a static file with a 5xx the page did not cause (PF-1919). A side that saw one is
// walked once more and the second walk stands; a clean first walk is never repeated; files that fail twice are still said.
test("a side that saw a host 5xx is walked once more, and only once", async () => {
  const again = need("walkAgainOnServerErrors");
  const said = [];
  let calls = 0;
  const flaky = await again(async () => (++calls === 1 ? { serverErrors: ["500 /_next/static/a.js", "500 /b.webp"], stops: [] } : { serverErrors: [], stops: ["second"] }), (m) => said.push(m));
  assert.equal(calls, 2);
  assert.deepEqual(flaky.stops, ["second"]);
  assert.equal(flaky.retried, 2, "the first walk's count is kept, apart from the page's defects");
  assert.match(said[0], /2 file\(s\) with a 5xx/);
  calls = 0;
  const clean = await again(async () => (calls++, { serverErrors: [], stops: [] }), () => {});
  assert.equal(calls, 1, "a clean walk is not repeated");
  assert.equal(clean.retried, undefined);
  calls = 0;
  const stuck = await again(async () => (calls++, { serverErrors: ["500 /x.js"], stops: [] }), () => {});
  assert.equal(calls, 2, "never a third walk");
  assert.deepEqual(stuck.serverErrors, ["500 /x.js"], "files that fail twice stay on the result for the caller to report");
});
