// The 1.115.0 items. Run: node --test hooks/scripts/session15-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readLoaded } from "./skill-text.mjs"; // a SKILL.md path reads as the loaded skill: body + linked references

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);

test("s15 item 2: operator-rules checkpoint stages named paths, never git add -A", () => {
  const t = read("operator-rules.md");
  assert.doesNotMatch(t, /git add -A/);
  assert.match(t, /git add <named paths>/);
});

test("s15: manifests match and CHANGED entries 1.115.0 through 1.117.0 exist", () => {
  const v = JSON.parse(read(".claude-plugin/plugin.json")).version;
  assert.equal(JSON.parse(read(".claude-plugin/marketplace.json")).plugins?.[0]?.version ?? v, v);
  assert.match(read("CHANGED.txt"), /^1\.117\.0 — /m);
  assert.match(read("CHANGED.txt"), /^1\.116\.0 — /m);
  assert.match(read("CHANGED.txt"), /^1\.115\.0 — /m);
});

test("s15 1.117.0: CHANGED entry for lists-never-stale", () => {
  assert.match(read("CHANGED.txt"), /^1\.117\.0 — .*lists-never-stale/m);
});

test("lists-never-stale: the thread never relays an unchecked status (output style + routing)", () => {
  assert.match(read("skills/routing/references/OPERATOR-REPLIES.md"), /never relayed unchecked/);
  assert.match(read("skills/routing/references/OPERATOR-REPLIES.md"), /list-drift-check\.mjs/);
  assert.match(read("skills/routing/SKILL.md"), /Never relay a backlog or queue status unchecked.*list-drift-check\.mjs/);
});

test("s15 1.120.0: CHANGED entry for no-paid-github, and rules name the gate-run tail", () => {
  assert.match(read("CHANGED.txt"), /^1\.120\.0 — .*no-paid-github/m);
  assert.match(read("doer-rules.md"), /<!-- gate-run-tail -->/);
  assert.match(read("skills/routing/SKILL.md"), /No GitHub Actions on private repos: the full suite\/build runs once per PR, tail on the PR/);
  assert.doesNotMatch(read("skills/routing/SKILL.md"), /PR CI read/);
});
