// Run: node --test hooks/scripts/inset-check.test.mjs (DISC-517)
// The behavioural proof for the inset check: a fixture carrying Jarrad's two Tally catches of 14 Dec 2026 (a select
// chevron against the trigger's border, buttons and a count touching the journey canvas's edge) plus a listbox whose
// options touch its edge, which only the open state shows; and beside them what must pass (a header band, a bleed
// image, a segmented tab list, a badge, screen-reader text in the Tailwind v4 form inside an icon button, a scroller,
// joined buttons, a clean select, a select whose arrow is drawn 12px in). Review round 1 of #385 found the first
// version blind to native selects, which Tally uses, and fooled by v4 sr-only text: both are rows here now.
// The browser cases skip where Playwright cannot be resolved; the judging cases always run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { insetFindings, inkColumns } from "./lib/inset-lib.mjs";

const dir = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(dir, "lib", "fixtures", "inset-fixture.html")).href;
let playwright = null;
try { playwright = createRequire(join(process.cwd(), "x"))("playwright"); } catch {}
const browserTest = playwright ? test : test.skip;

test("one finding per box and side, the closest item named, with the inset to give it", () => {
  const raw = { unit: 4, unitFrom: "--spacing", gaps: [
    { box: "button#s", side: "right", item: "an icon", kind: "icon", gap: 1, min: 8, opposite: 12, boxRect: {} },
    { box: "div#c", side: "bottom", item: '"3 steps"', kind: "text", gap: 3, min: 2, opposite: 180, boxRect: {} },
    { box: "div#c", side: "bottom", item: "button", kind: "box", gap: 0, min: 2, opposite: 180, boxRect: {} },
  ] };
  const f = insetFindings(raw, { viewport: "desktop" });
  assert.equal(f.length, 2);
  const sel = f.find((x) => x.key === "button#s right");
  assert.match(sel.detail, /sits 1px from the right edge.*least is 8px \(2 steps of 4px from --spacing\); give it 12px \(3 steps\), to match its left side \(12px\)/);
  const can = f.find((x) => x.key === "div#c bottom");
  assert.match(can.detail, /^button touches the bottom edge of div#c \(and 1 more on that side\).*give it 8px \(2 steps\)$/);
  assert.equal(can.viewport, "desktop");
  assert.equal(can.kind, "inset");
});

browserTest("finds the flush chevron, the touching canvas buttons and count, and the flush listbox only when open; passes the rest", { timeout: 120000 }, () => {
  const r = spawnSync(process.execPath, [join(dir, "inset-check.mjs"), "--url", FIXTURE, "--viewport", "desktop", "--json"], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stderr);
  const { findings, opened } = JSON.parse(r.stdout);
  const keys = findings.map((f) => `${f.state}: ${f.key}`).sort();
  assert.deepEqual(keys, [
    "Last 7 days open: div#lb-flush @listbox left in Last 7 days",
    "at rest: button#flush right",
    "at rest: div#journey [Journey canvas] bottom",
    "at rest: div#journey [Journey canvas] left", "at rest: div#journey [Journey canvas] right",
    "at rest: div#zoomcanvas top",
    "at rest: select#bgchev right",
    "at rest: select#native right",
  ]);
  // Tally's own select (a native select, the browser's arrow) and a background-image chevron, read in pixels.
  assert.match(findings.find((f) => f.key === "select#native right").detail, /the select's arrow sits [0-4]px from the right edge/);
  // Padding cannot move a native arrow or a background chevron: the advice names what does (review round 2).
  assert.match(findings.find((f) => f.key === "select#native right").detail, /; padding cannot move the browser's own arrow \(it stays about 3px in\): set appearance: none and draw the chevron as an icon, \d+px/);
  assert.match(findings.find((f) => f.key === "select#bgchev right").detail, /padding cannot move a background chevron: set its background-position, \d+px/);
  // A box 2px from its container is under one step, with no slack for boxes.
  assert.match(findings.find((f) => f.key === "div#zoomcanvas top").detail, /button "Zoom in" sits 2px from the top edge/);
  assert.deepEqual(opened, ["desktop: Last 7 days"]);
  assert.match(findings.find((f) => f.key.startsWith("button#flush")).detail, /give it 12px/);
});

browserTest("a clean page exits 0", { timeout: 60000 }, () => {
  const html = "data:text/html," + encodeURIComponent('<style>:root{--spacing:.25rem}button{display:inline-flex;gap:8px;align-items:center;height:36px;padding:0 12px;border:1px solid #ccc;border-radius:8px;background:#fff}</style><button>Last 7 days <svg width="16" height="16"></svg></button>');
  const r = spawnSync(process.execPath, [join(dir, "inset-check.mjs"), "--url", html, "--viewport", "desktop"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

browserTest("content under a display:contents wrapper, a zero-size anchor or a clip-path reveal is still judged; sr-only text is not", { timeout: 60000 }, () => {
  const card = (id, inner) => `<div id="${id}" class="card">${inner}</div>`;
  const html = "data:text/html," + encodeURIComponent(`<style>:root{--spacing:4px}.card{width:220px;height:60px;border:1px solid #ccc;margin:12px;padding:0}</style>
    <div id="a" style="display:contents">${card("ca", "Flush text")}</div>
    <a id="b" href="#" style="display:block;width:0;height:0">${card("cb", "Flush text")}</a>
    <div id="c" style="clip-path:inset(0)">${card("cc", "Flush text")}</div>
    <div class="card" style="padding:12px"><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">Hidden label</span>Inset text</div>`);
  const r = spawnSync(process.execPath, [join(dir, "inset-check.mjs"), "--url", html, "--viewport", "desktop", "--json"], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stderr);
  const lefts = JSON.parse(r.stdout).findings.filter((f) => f.key.endsWith(" left"));
  assert.equal(lefts.length, 3, JSON.stringify(lefts));
  assert.ok(lefts.every((f) => /"Flush text" touches the left edge/.test(f.detail)), JSON.stringify(lefts));
});

test("a rounded coloured border is not ink; content inside it is (DISC-517)", () => {
  // A 40 x 20 white crop taken inside a select's red border of radius 10 (only the corners' curve reaches in), one dark column of text at x 12.
  const w = 40, h = 20, r = 10, data = new Uint8Array(w * h * 4).fill(255);
  const put = (x, y, c) => { const i = (y * w + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; };
  for (let y = 0; y < h; y++) {
    const d = Math.max(0, r - Math.min(y + 0.5, h - y - 0.5));
    const edge = d > 0 ? Math.floor(r - Math.sqrt(r * r - d * d)) : 0;
    if (edge > 0) { put(edge, y, [220, 30, 30]); put(w - 1 - edge, y, [220, 30, 30]); } // the crop is inside the border: only its curve reaches in
  }
  assert.ok(inkColumns({ width: w, height: h, data }, 64, 0), "unmasked, the corner's curve reads as ink (the shadcn error state)");
  assert.equal(inkColumns({ width: w, height: h, data }, 64, r), null, "masked, the border alone is no content");
  for (let y = 6; y < 14; y++) put(12, y, [20, 20, 20]);
  assert.deepEqual(inkColumns({ width: w, height: h, data }, 64, r), { first: 12, last: 12 });
});
