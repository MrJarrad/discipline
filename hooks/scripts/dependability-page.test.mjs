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
const { named, norm, catalog } = sandbox.window.DP;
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

// DISC-491: skills merged in 1.254.0 count under their new home, so an old row's load is never shown as a separate unused skill.
test("a row naming a merged skill is read as its new home, in loads, judged misses and other-plugin twins", () => {
  const r = norm({ skills: [{ skill: "qa-acceptance", loaded: true }, { skill: "merge-review", loaded: true }], judged: { missed: [{ skill: "vault-recall" }], extra: [{ skill: "shape-stress" }] }, otherSkills: [{ skill: "product-management:write-spec", twin: "discover-scope" }] });
  assert.deepEqual(r.skills.map((s) => s.skill), ["quality", "merge-review"]);
  assert.deepEqual(r.judged.missed.map((m) => m.skill), ["vault-write"]);
  assert.deepEqual(r.judged.extra.map((m) => m.skill), ["shape"]);
  assert.equal(r.otherSkills[0].twin, "shape");
});
test("a retired skill with no home keeps its name", () => {
  assert.equal(norm({ skills: [{ skill: "banana", loaded: true }] }).skills[0].skill, "banana");
});
test("a skill list from before the merge shows each merged skill once, under its new home", () => {
  const c = catalog([{ plugin: { version: "1.253.0" }, catalog: { skills: ["discover-scope", "shape-stress", "qa-acceptance", "quality", "banana"], hooks: [] } }]);
  assert.deepEqual(JSON.parse(JSON.stringify(c.skills)), ["shape", "quality", "banana"]);
});
test("a row that missed both halves of a merged pair counts one miss for the new home", () => {
  assert.deepEqual(norm({ judged: { missed: [{ skill: "discover-scope" }, { skill: "shape-stress" }] } }).judged.missed.map((m) => m.skill), ["shape"]);
});

// Skill categories: the skills table groups rows under the catalog's categories, in its order, retired names last.
test("skill rows group under the catalog's categories in order, a skill no category names goes last, and no categories means one group", () => {
  const { grouped } = sandbox.window.DP;
  const rows = [{ skill: "merge-review" }, { skill: "shape" }, { skill: "banana" }, { skill: "grilling" }];
  const cats = [{ name: "Plan", skills: ["shape", "grilling"], gaps: [] }, { name: "Research", skills: ["research-synthesis"], gaps: ["x"] }, { name: "Review and ship", skills: ["merge-review"] }];
  const g = JSON.parse(JSON.stringify(grouped(rows, cats)));
  assert.deepEqual(g.map((x) => [x.name, x.rows.map((r) => r.skill)]), [["Plan", ["shape", "grilling"]], ["Research", []], ["Review and ship", ["merge-review"]], ["Not in this version", ["banana"]]]);
  assert.deepEqual(g[1].gaps, ["x"]);
  assert.deepEqual(JSON.parse(JSON.stringify(grouped(rows, undefined))).map((x) => [x.name, x.rows.length]), [["", 4]]);
});
test("the catalog carries the newest version's categories", () => {
  const c = catalog([{ plugin: { version: "1.254.0" }, catalog: { skills: ["a"] } }, { plugin: { version: "1.255.0" }, catalog: { skills: ["a"], categories: [{ name: "Plan", skills: ["a"] }] } }]);
  assert.deepEqual(JSON.parse(JSON.stringify(c.categories.map((x) => x.name))), ["Plan"]);
  const lost = catalog([{ plugin: { version: "1.255.0" }, at: "2026-12-12T09:00Z", catalog: { skills: ["a"], categories: [{ name: "Plan", skills: ["a"] }] } }, { plugin: { version: "1.255.0" }, at: "2026-12-12T10:00Z", catalog: { skills: ["a"] } }]);
  assert.equal(lost.categories.length, 1, "a newest row that lost its categories does not ungroup the page");
});
