// Run: node --test hooks/scripts/inset-check.test.mjs (DISC-516)
// The behavioural proof for the inset check: a fixture carrying Jarrad's two Tally catches of 14 Dec 2026 (a select
// chevron against the trigger's border, buttons and a count touching the journey canvas's edge) plus a listbox whose
// options touch its edge, which only the open state shows; and beside them what must pass (a header band, a bleed
// image, a segmented tab list, a badge, screen-reader text, a scroller, joined buttons, a clean select).
// The browser cases skip where Playwright cannot be resolved; the judging cases always run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { insetFindings } from "./lib/inset-lib.mjs";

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
  assert.match(sel.detail, /sits 1px from the right edge.*least is 8px \(2 steps of 4px from --spacing\); give it 12px \(3 steps\), as its left side has/);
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
    'Last 7 days open: div#lb-flush @listbox "Today Last 7 days Last 30 da" left in Last 7 days',
    'at rest: button#flush "Last 7 days" right',
    'at rest: div#journey "Journey canvas" bottom',
    'at rest: div#journey "Journey canvas" left',
  ]);
  assert.deepEqual(opened, ["desktop: Last 7 days"]);
  assert.match(findings.find((f) => f.key.startsWith("button#flush")).detail, /give it 12px/);
});

browserTest("a clean page exits 0", { timeout: 60000 }, () => {
  const html = "data:text/html," + encodeURIComponent('<style>:root{--spacing:.25rem}button{display:inline-flex;gap:8px;align-items:center;height:36px;padding:0 12px;border:1px solid #ccc;border-radius:8px;background:#fff}</style><button>Last 7 days <svg width="16" height="16"></svg></button>');
  const r = spawnSync(process.execPath, [join(dir, "inset-check.mjs"), "--url", html, "--viewport", "desktop"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
