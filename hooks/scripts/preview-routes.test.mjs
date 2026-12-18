// Run: node --test hooks/scripts/preview-routes.test.mjs (DISC-544)
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeVault } from "./lib/fixtures/preview-vault.mjs";
import { frontmatter, readRoutes, routeForRepo, onRoute, prPreview, prRefs, previewHeld, routesVault, declarationProblem } from "./lib/preview-routes.mjs";


test("reads each brief's route; a brief without preview: is left out", () => {
  const routes = readRoutes(fakeVault());
  assert.deepEqual(routes.map((r) => r.project).sort(), ["canvas", "discipline", "portfolio", "squish", "tally"]);
  assert.equal(routeForRepo(routes, "mrjarrad", "TALLY").preview, "artifact");
  assert.equal(routeForRepo(routes, "MrJarrad", "handoff-css").project, "discipline");
  assert.equal(routeForRepo(routes, "MrJarrad", "jhd-vault"), null);
  assert.deepEqual(frontmatter("---\nrepos: [\"A/b\", C/d]\n---").repos, ["A/b", "C/d"]);
});

test("host globs match host and path at a segment end", () => {
  const hosts = ["preview-*-jhd-preview-staging.jh-229.workers.dev", "claude.ai/artifact"];
  assert.ok(onRoute("https://preview-glow-jhd-preview-staging.jh-229.workers.dev/about", hosts));
  assert.ok(onRoute("https://claude.ai/artifact/RW48CotFym3PyEWaQyiKtx", hosts));
  assert.ok(!onRoute("https://claude.ai/code/session", hosts));
  assert.ok(!onRoute("https://preview-a.b-jhd-preview-staging.jh-229.workers.dev.evil.com/", hosts));
});

test("a PR's Preview: line: a link, a build he runs, or none with its reason; scope lines and a bare none are not one", () => {
  assert.deepEqual(prPreview("Summary\nPreview: [Open](https://claude.ai/artifact/X1)\n"), { kind: "url", urls: ["https://claude.ai/artifact/X1"] });
  assert.equal(prPreview("**Preview:** none, Worker-only: the API answers the same").kind, "none");
  assert.equal(prPreview("Preview: none"), null);
  assert.equal(prPreview("Preview scope: src/app/**"), null);
  assert.equal(prPreview("- Preview: Squish 2.4 (build 311) relaunched on the Mac").kind, "text");
  assert.equal(prPreview(""), null);
});

test("finds PR references by URL, owner/repo#n and a known repo's repo#n only", () => {
  const routes = readRoutes(fakeVault());
  const refs = prRefs({ text: "Can I merge [PR 19](https://github.com/MrJarrad/tally/pull/19)? Also MrJarrad/jhd-portfolio#780, tally#20, foo#3 and #4" }, routes);
  assert.deepEqual(refs.map((r) => `${r.owner}/${r.repo}#${r.number}`), ["MrJarrad/tally#19", "MrJarrad/jhd-portfolio#780", "MrJarrad/tally#20"]);
});

test("the Tally ask (18 Dec): an open PR with no preview is held; with its preview carried it goes", () => {
  const routes = readRoutes(fakeVault());
  const ask = { text: "Can I merge [PR 19](https://github.com/MrJarrad/tally/pull/19) and deploy it? Reply \"go\" and I will." };
  const pr = (body, extra = {}) => () => ({ state: "open", draft: false, body, ...extra });
  assert.match(previewHeld(ask, routes, pr("Every dashboard piece on Pro.")), /declares no preview: put `Preview: <link>`.*tally-brief/);
  const withLink = pr("Preview: https://claude.ai/artifact/AbC");
  assert.match(previewHeld(ask, routes, withLink), /carry that link/);
  assert.equal(previewHeld({ text: `${ask.text} [Open preview](https://claude.ai/artifact/AbC/)` }, routes, withLink), null);
  assert.equal(previewHeld(ask, routes, pr("Preview: none, the Worker's retry only: no screen or response changes")), null);
});

test("merged, closed or draft PRs, other projects' kinds and unknown repos pass", () => {
  const routes = readRoutes(fakeVault());
  const say = (t) => ({ text: t });
  assert.equal(previewHeld(say("Merged tally#19."), routes, () => ({ state: "closed", draft: false, body: "" })), null);
  assert.equal(previewHeld(say("Opened tally#21 as a draft."), routes, () => ({ state: "open", draft: true, body: "" })), null);
  assert.equal(previewHeld(say("discipline#402 is ready"), routes, () => { throw new Error("never read"); }), null);
  assert.equal(previewHeld(say("MrJarrad/jhd-vault#2821 merged"), routes, () => { throw new Error("never read"); }), null);
  assert.equal(previewHeld(say("Can I merge squish#5?"), routes, () => ({ state: "open", draft: false, body: "Preview: build 311 relaunched" })), null);
  assert.match(previewHeld(say("Can I merge squish#5?"), routes, () => ({ state: "open", draft: false, body: "" })), /declares no preview/);
});

test("GitHub unreadable (a coordinator has no GitHub access): never held at send; the merge gate reads it", () => {
  const routes = readRoutes(fakeVault());
  const fail = () => { throw new Error("gh: HTTP 403"); };
  for (const text of ["Done: tally#19 merged and deployed.", "canvas#3 merged", "go on MrJarrad/jhd-portfolio#780?"])
    assert.equal(previewHeld({ text }, routes, fail), null, text);
});

test("review round 1: a placeholder or an off-route link is no preview, at send and at merge", () => {
  const routes = readRoutes(fakeVault());
  const tally = routeForRepo(routes, "MrJarrad", "tally"), squish = routeForRepo(routes, "MrJarrad", "squish"), canvas = routeForRepo(routes, "MrJarrad", "canvas");
  const ask = { text: "Can I merge [PR 19](https://github.com/MrJarrad/tally/pull/19) and deploy it?" };
  const open = (body) => () => ({ state: "open", draft: false, body });
  assert.match(previewHeld(ask, routes, open("Preview: pending, after deploy")), /declares no preview link on tally's preview hosts/);
  assert.match(previewHeld(ask, routes, open("Preview: https://github.com/MrJarrad/tally/pull/19")), /no preview link on tally's preview hosts/);
  assert.match(declarationProblem(tally, "Preview: pending"), /preview hosts/);
  assert.equal(declarationProblem(tally, "Preview: https://claude.ai/artifact/X"), null);
  for (const v of ["pending", "TBD", "not yet", "TBA", "awaiting build", "will relaunch after merge", "?", "pending build 311"])
    assert.match(declarationProblem(squish, `Preview: ${v}`), /names no build he can run/, v);
  assert.equal(declarationProblem(tally, "Preview: none, the docs link https://example.com/x only: no screen changes"), null, "review round 2: a none reason may carry a link");
  assert.equal(declarationProblem(squish, "Preview: Squish build 311, to relaunch on the Mac"), null, "laptop-time ask: the planned build");
  assert.equal(previewHeld({ text: "Can I relaunch Squish on your Mac to try squish#5?" }, routes, open("Preview: build 311, to relaunch")), null);
  assert.match(declarationProblem(canvas, "Preview: https://claude.ai/artifact/X"), /no preview route yet \(CV-9\)/);
  assert.equal(declarationProblem(canvas, "Preview: none, the README only: nothing anyone sees changes"), null);
});

test("the vault: a thread's clone first, else the coordinator's mirror", () => {
  assert.equal(routesVault({ resolve: () => ({ root: "/v" }) }), "/v");
  assert.equal(routesVault({ resolve: () => null, exists: () => true, mirror: "/m", env: {} }), "/m");
  assert.equal(routesVault({ resolve: () => null, exists: () => false, env: {} }), null);
  assert.equal(routesVault({ resolve: () => null, exists: () => true, env: { DISCIPLINE_VAULT_ROOT: "none" } }), null, "an explicit root is final");
});
