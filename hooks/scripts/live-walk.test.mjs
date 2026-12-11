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
};
const page = (defects) => TEMPLATE
  .replace("/*DEFECTS*/[]", JSON.stringify(defects))
  .replace("/*CSS*/", (defects.includes("cursor-missing") ? "" : ".card { cursor: pointer; }\n") + defects.map((d) => DEFECT_CSS[d] ?? "").join("\n"));
const serve = (defects) => new Promise((resolve) => {
  const s = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(page(defects)); });
  s.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() }));
});
const ALL = ["cursor-missing", "header-stays-hidden", "footer-gone-on-desktop", "board-dom-off-centre", "board-off-centre", "bandit-ignores-state"];

let playwright = null;
try { playwright = createRequire(join(process.cwd(), "x"))("playwright"); } catch {}
const browserTest = playwright ? test : test.skip;

browserTest("the walk finds all five of his catches on a preview that carries them", { timeout: 240000 }, async () => {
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

// Its own preview, so the header that never comes back above cannot stand in for it (review round 2, amber A).
browserTest("stacking: a header another layer paints over is found from the first frame", { timeout: 120000 }, async () => {
  const base = await serve([]), prev = await serve(["header-under-content"]);
  try {
    const f = await need("walk")({ url: prev.url, base: base.url, only: "desktop" });
    assert.ok(f.some((x) => x.kind === "vanished" && x.key.startsWith("header") && /covered/.test(x.detail) && x.stop.startsWith("load")), JSON.stringify(f));
  } finally { base.close(); prev.close(); }
});

browserTest("a preview identical to its base gives no findings", { timeout: 240000 }, async () => {
  const base = await serve([]), prev = await serve([]);
  try {
    const f = await need("walk")({ url: prev.url, base: base.url, states: ["time-circuits=on,off"] });
    assert.deepEqual(f.map((x) => `${x.kind} ${x.viewport} ${x.stop} ${x.key}`), []);
  } finally { base.close(); prev.close(); }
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

test("a branch preview is compared with main's preview unless a base is named; main's preview is the base, never walked", () => {
  assert.equal(need("defaultBase")("https://preview-glow-jhd-preview-staging.jh-229.workers.dev/x"), "https://preview.jarrad.design");
  assert.equal(need("defaultBase")("https://example.com"), null);
  assert.equal(need("walkRequired")("https://preview-glow-jhd-preview-staging.jh-229.workers.dev/x"), true);
  assert.equal(need("walkRequired")("https://preview.jarrad.design/projects/yardsale"), false);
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
