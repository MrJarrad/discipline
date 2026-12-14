// Run: node --test skills/capture-website/scripts/capture-states.test.mjs (DISC-516)
// A capture opens every kind of control and records its states: on the inset fixture (a select whose listbox
// options touch its edge, a tab list, buttons), the select is opened and its open panel's insets are measured, the
// tab list records another tab selected, and every control has rest, hover and keyboard focus. Empty is listed
// unobserved. The browser case skips where Playwright cannot be resolved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { paintDelta, parseArgs, kindsIn, markKindsIn, drawnDelta } from "./capture-states.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, "..", "..", "..", "hooks", "scripts", "lib", "fixtures", "inset-fixture.html")).href;
let playwright = null;
try { playwright = createRequire(join(process.cwd(), "x"))("playwright"); } catch {}
const browserTest = playwright ? test : test.skip;

test("paint changes name only what changed", () => {
  assert.deepEqual(paintDelta({ color: "a", backgroundColor: "b" }, { color: "a", backgroundColor: "c" }), { backgroundColor: ["b", "c"] });
});

test("arguments: url, out, viewport, profile", () => {
  const o = parseArgs(["https://x", "/tmp/o", "--viewport", "desktop", "--profile", "/tmp/p", "--headed"]);
  assert.equal(o.url, "https://x"); assert.equal(o.out, "/tmp/o"); assert.equal(o.only, "desktop"); assert.equal(o.profile, "/tmp/p"); assert.equal(o.headed, true);
});

browserTest("opens the select, measures the open listbox, picks another tab, and records every control's states", { timeout: 120000 }, async () => {
  const out = mkdtempSync(join(tmpdir(), "capture-states-"));
  const { captureStates } = await import("./capture-states.mjs");
  const doc = await captureStates({ url: FIXTURE, out, only: "desktop" });
  assert.ok(existsSync(join(out, "states.json")));
  assert.deepEqual(JSON.parse(readFileSync(join(out, "states.json"), "utf8")).url, FIXTURE);
  assert.deepEqual(kindsIn(doc), ["button", "select", "tabs"]);
  const v = doc.viewports[0];
  const select = v.controls.find((c) => c.kind === "select");
  assert.equal(select.states.open.role, "listbox");
  assert.deepEqual(select.states.open.items, ["Today", "Last 7 days", "Last 30 days"]);
  assert.ok(select.states.open.insets.some((d) => /"Today" touches the left edge of div#lb-flush/.test(d)), JSON.stringify(select.states.open));
  assert.ok(existsSync(join(out, select.states.open.shot)));
  assert.ok(select.states.itemHover?.shot);
  const tabs = v.controls.find((c) => c.kind === "tabs");
  assert.ok(tabs.states.selected?.shot, JSON.stringify(tabs));
  for (const c of v.controls) for (const s of ["rest", "hover", "focus"]) assert.ok(c.states[s]?.shot, `${c.kind} ${c.label} has no ${s}`);
  assert.ok(v.controls.every((c) => c.states.focus.focusVisible === true), "keyboard focus did not show :focus-visible");
  assert.ok(v.pageInsets.some((d) => /an icon sits 1px from the right edge of button#flush/.test(d)));
  assert.ok(v.unobserved.some((u) => u.state === "empty"));
  // The native selects are walked too, their options read (Tally's are native).
  assert.ok(v.controls.some((c) => c.kind === "select" && c.states.open?.native && c.states.open.items.length), JSON.stringify(v.controls.map((c) => [c.kind, Object.keys(c.states)])));
  // The journey's nodes are data marks: hovering one shows its tooltip, picking one draws the path the rest state lacks.
  const node = v.marks.find((m) => m.kind === "circle in a chart");
  assert.equal(node?.states.hover?.showed?.text, "40% dropoff", JSON.stringify(v.marks));
  assert.ok(node.states.picked.drew.added >= 1, JSON.stringify(node.states.picked));
  assert.ok(existsSync(join(out, node.states.picked.around)));
  assert.deepEqual(markKindsIn(doc), ["circle in a chart", "node"]);
  // Umami's journey nodes are HTML boxes: named as nodes, not by their tag; a pick restyles them.
  const hnode = v.marks.find((m) => m.kind === "node");
  assert.ok(hnode.states.picked.drew.restyled >= 1, JSON.stringify(hnode.states.picked));
  // The third circle and the third box repeat a walked kind: counted, never dropped without trace.
  assert.ok(v.unobserved.some((u) => u.state === "2 more data marks"), JSON.stringify(v.unobserved));
});

test("a pick's change is counted: added, removed and restyled elements (DISC-516)", () => {
  assert.deepEqual(drawnDelta({ a: "x", b: "y", c: "z" }, { a: "x", b: "y2", d: "w" }), { added: 1, removed: 1, restyled: 1 });
  assert.equal(drawnDelta(null, {}), null);
});
