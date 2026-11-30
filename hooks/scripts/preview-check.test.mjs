// Run: node --test hooks/scripts/preview-check.test.mjs (DISC-428)
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { judgePreview, EXIT, stampedSlug, recordPass, readLedger } from "./preview-check.mjs";

const HEAD = "a".repeat(40), OLD = "b".repeat(40);
const served = (commit, branch = "preview/x") => ({ commit, branch, builtAt: "2026-11-30T12:00:00Z" });
const headIs = (sha) => () => ({ ok: true, sha });
const behind = (n) => () => ({ ok: true, behind: n });

test("serves the branch head with main inside: exit 0", () => {
  assert.equal(judgePreview({ served: served(HEAD), branchHead: headIs(HEAD), compare: behind(0) }).code, EXIT.OK);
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
});

test("stamped hosts: portfolio previews and preview.jarrad.design only", () => {
  assert.equal(stampedSlug("https://preview-glow-rebuild-jhd-preview-staging.jh-229.workers.dev/projects/yardsale?x=1"), "MrJarrad/jhd-portfolio");
  assert.equal(stampedSlug("https://preview.jarrad.design/"), "MrJarrad/jhd-portfolio");
  assert.equal(stampedSlug("https://jarrad.design/"), null);
  assert.equal(stampedSlug("https://preview-x-jhd-hoverboard-preview.jh-229.workers.dev/"), null);
  assert.equal(stampedSlug("not a url"), null);
});

test("a pass is recorded per origin", () => {
  const path = join(mkdtempSync(join(tmpdir(), "pc-")), "ledger.json");
  recordPass("https://a.example", HEAD, 1000, path);
  assert.deepEqual(readLedger(path)["https://a.example"], { commit: HEAD, at: 1000 });
});
