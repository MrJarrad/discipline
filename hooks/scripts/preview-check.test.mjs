// Run: node --test hooks/scripts/preview-check.test.mjs (DISC-429)
import { test } from "node:test";
import assert from "node:assert/strict";
import { judgePreview, EXIT, stampedSlug, scopeGlobs, globRe, outOfScope, previewPr } from "./preview-check.mjs";

const HEAD = "a".repeat(40), OLD = "b".repeat(40);
const served = (commit, branch = "preview/x") => ({ commit, branch, builtAt: "2026-11-30T12:00:00Z" });
const headIs = (sha) => () => ({ ok: true, sha });
const behind = (n, files = ["src/lib/x.ts"]) => () => ({ ok: true, behind: n, files });
const pr = (over = {}) => ({ number: 7, state: "open", head: { ref: "claude/x", sha: HEAD }, body: "Preview scope: src/lib/x.ts", ...over });
const pulls = (...prs) => () => ({ ok: true, prs: prs.length ? prs : [pr()] });

test("serves the branch head with main inside: exit 0", () => {
  assert.equal(judgePreview({ served: served(HEAD), branchHead: headIs(HEAD), compare: behind(0), pullsFor: pulls() }).code, EXIT.OK);
});

test("serves an older commit than the branch head (build not landed, or an old link): exit 1, names both", () => {
  const r = judgePreview({ served: served(OLD), branchHead: headIs(HEAD), compare: behind(0) });
  assert.equal(r.code, EXIT.NOT_HEAD);
  assert.match(r.message, /bbbbbbb/);
  assert.match(r.message, /aaaaaaa/);
});

test("the branch lacks commits already on main: exit 2, says to merge main", () => {
  const r = judgePreview({ served: served(HEAD), branchHead: headIs(HEAD), compare: behind(1) });
  assert.equal(r.code, EXIT.BEHIND_BASE);
  assert.match(r.message, /lacks 1 commit.*Merge main/);
});

test("main itself (preview.jarrad.design) needs no compare", () => {
  const r = judgePreview({ served: served(HEAD, "main"), branchHead: headIs(HEAD), compare: () => assert.fail("no compare for main") });
  assert.equal(r.code, EXIT.OK);
});

test("no build stamp, or GitHub unreadable: exit 3, never a pass", () => {
  assert.equal(judgePreview({ served: null, branchHead: headIs(HEAD), compare: behind(0) }).code, EXIT.UNREADABLE);
  assert.equal(judgePreview({ served: served(HEAD), branchHead: () => ({ ok: false, error: "403" }), compare: behind(0) }).code, EXIT.UNREADABLE);
  assert.equal(judgePreview({ served: served(HEAD), branchHead: headIs(HEAD), compare: () => ({ ok: false, error: "404" }) }).code, EXIT.UNREADABLE);
  assert.equal(judgePreview({ served: served(HEAD), branchHead: headIs(HEAD), compare: behind(0), pullsFor: () => ({ ok: false, error: "403" }) }).code, EXIT.UNREADABLE);
});

// DISC-460: fresh and main inside is not enough; the branch must change only what its PR says it is for.
test("Time Circuits case: fresh, main inside, but the branch carries leftover trials: exit 4, lists them", () => {
  const files = ["src/lib/time-circuits-light.ts", "src/lib/bttf-glow.ts", "src/components/render-later.tsx", "src/components/media.tsx", "src/lib/smooth-scroll.ts"];
  const r = judgePreview({ served: served(HEAD), branchHead: headIs(HEAD), compare: behind(0, files), pullsFor: pulls(pr({ body: "Rebuild.\n\nPreview scope: src/lib/time-circuits-*.ts, src/lib/bttf-glow.ts" })) });
  assert.equal(r.code, EXIT.OUT_OF_SCOPE);
  assert.match(r.message, /3 file\(s\) outside PR #7/);
  assert.match(r.message, /render-later\.tsx, src\/components\/media\.tsx, src\/lib\/smooth-scroll\.ts/);
});

test("every changed file inside the scope: exit 0, and the pass names the scope to tell him", () => {
  const r = judgePreview({ served: served(HEAD), branchHead: headIs(HEAD), compare: behind(0, ["src/lib/time-circuits-light.ts"]), pullsFor: pulls(pr({ body: "Preview scope: `src/lib/time-circuits-*.ts`" })) });
  assert.equal(r.code, EXIT.OK);
  assert.match(r.message, /only in PR #7's Preview scope \(src\/lib\/time-circuits-\*\.ts\)/);
});

test("no Preview scope line on the PR: exit 4, says how to declare one", () => {
  const r = judgePreview({ served: served(HEAD), branchHead: headIs(HEAD), compare: behind(0), pullsFor: pulls(pr({ body: "Some change." })) });
  assert.equal(r.code, EXIT.OUT_OF_SCOPE);
  assert.match(r.message, /no "Preview scope:" line/);
});

test("an older trial branch's commit that open PRs merely contain: no PR stands for it, exit 4", () => {
  const prs = [pr({ number: 777, head: { ref: "claude/a", sha: OLD } }), pr({ number: 778, head: { ref: "claude/b", sha: OLD } })];
  const r = judgePreview({ served: served(HEAD, "preview/light-v2-16"), branchHead: headIs(HEAD), compare: behind(0), pullsFor: pulls(...prs) });
  assert.equal(r.code, EXIT.OUT_OF_SCOPE);
  assert.match(r.message, /not the head of any open PR/);
});

test("the PR is found by its head branch, else by its head commit; closed PRs never count", () => {
  const s = served(HEAD, "preview/x-3");
  assert.equal(previewPr([pr({ number: 1, head: { ref: "preview/x-3", sha: OLD } }), pr({ number: 2 })], s).number, 1);
  assert.equal(previewPr([pr({ number: 2 })], s).number, 2);
  assert.equal(previewPr([pr({ number: 3, state: "closed" })], s), null);
});

test("a branch too large to list whole cannot pass", () => {
  const files = Array.from({ length: 300 }, (_, i) => `f${i}.ts`);
  assert.equal(judgePreview({ served: served(HEAD), branchHead: headIs(HEAD), compare: behind(0, files), pullsFor: pulls(pr({ body: "Preview scope: rebuild/**" })) }).code, EXIT.OUT_OF_SCOPE);
});

test("a scope glob that starts with a wildcard covers anything: exit 4", () => {
  for (const body of ["Preview scope: **", "Preview scope: src/lib/x.ts, *.ts"]) {
    const r = judgePreview({ served: served(HEAD), branchHead: headIs(HEAD), compare: behind(0), pullsFor: pulls(pr({ body })) });
    assert.equal(r.code, EXIT.OUT_OF_SCOPE);
    assert.match(r.message, /starts with a wildcard/);
  }
});

test("scope lines and globs", () => {
  assert.deepEqual(scopeGlobs("x\nPreview scope: `src/lib/a-*.ts`, rebuild/**\n- **Preview scope:** b.css\nnot preview scope: c"), ["src/lib/a-*.ts", "rebuild/**", "b.css"]);
  assert.ok(globRe("rebuild/**").test("rebuild/motion/nav.ts"));
  assert.ok(globRe("src/**/*.css").test("src/styles/a.css"));
  assert.ok(globRe("src/**/*.css").test("src/a.css"));
  assert.ok(!globRe("src/lib/*.ts").test("src/lib/deep/a.ts"));
  assert.ok(!globRe("src/lib/a.ts").test("src/lib/aXts"));
  assert.deepEqual(outOfScope(["a.ts", "b/c.ts"], ["b/**"]), ["a.ts"]);
  assert.deepEqual(scopeGlobs("Preview scope: `src/a.ts`, rebuild/** (the glow), src/b.ts."), ["src/a.ts", "rebuild/**", "src/b.ts"]);
});

test("stamped hosts: portfolio previews and preview.jarrad.design only", () => {
  assert.equal(stampedSlug("https://preview-glow-rebuild-jhd-preview-staging.jh-229.workers.dev/projects/yardsale?x=1"), "MrJarrad/jhd-portfolio");
  assert.equal(stampedSlug("https://preview.jarrad.design/"), "MrJarrad/jhd-portfolio");
  assert.equal(stampedSlug("https://jarrad.design/"), null);
  assert.equal(stampedSlug("https://preview-x-jhd-hoverboard-preview.jh-229.workers.dev/"), null);
  assert.equal(stampedSlug("not a url"), null);
});

