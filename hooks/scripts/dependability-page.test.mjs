// DISC-468: the usage page shows each project id under its newest current name, so a thread begun before a rename
// (JHD became Portfolio) that resolves late never brings the old name back. Loads the page's own DP block and checks the cases.
// Run: node --test hooks/scripts/dependability-page.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../../meta/dependability-page.html", import.meta.url), "utf8");
const src = html.slice(html.indexOf("window.DP = (() => {"), html.indexOf("})();", html.indexOf("window.DP = (() => {")) + 5);
// named() uses only d3.ascending; the other d3 calls run at load time, so they get inert stand-ins.
const d3 = { ascending: (a, b) => (a < b ? -1 : a > b ? 1 : 0), descending: (a, b) => (a < b ? 1 : a > b ? -1 : 0), utcFormat: () => () => "", utcDay: { floor: (d) => d, offset: (d) => d }, format: () => String };
const sandbox = { window: {}, d3 };
vm.runInNewContext(src, sandbox);
const { named } = sandbox.window.DP;
const row = (project, at, projectId = "chan_p") => ({ project, projectId, at, date: at.slice(0, 10) });
const names = (rows) => named(rows).map((r) => r.project);

test("a thread begun as JHD that resolves after the Portfolio threads is shown as Portfolio", () => {
  assert.deepEqual(names([row("Portfolio", "2026-12-01T10:00Z"), row("JHD", "2026-12-02T10:00Z")]), ["Portfolio", "Portfolio"]);
});
test("old-name-only rows keep the old name, because no current name exists to show", () => {
  assert.deepEqual(names([row("JHD", "2026-11-20T10:00Z"), row("JHD", "2026-11-21T10:00Z")]), ["JHD", "JHD"]);
});
test("rows from before ids were logged keep their own name, and other ids are left alone", () => {
  const rows = [{ project: "JHD", at: "2026-11-01T10:00Z", date: "2026-11-01" }, row("Canvas", "2026-12-01T10:00Z", "chan_c")];
  assert.deepEqual(names(rows), ["JHD", "Canvas"]);
});
