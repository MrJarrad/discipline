// The 1.113.0 items: one assertion per encoded rule at the file that owns it.
// Run: node --test hooks/scripts/session12-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readLoaded } from "./skill-text.mjs"; // a SKILL.md path reads as the loaded skill: body + linked references

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);

test("one-shot-defect-rounds: doer-rules keeps the production-build and real-GPU checks, now after the yes (link-first-look-rounds)", () => {
  const d = read("doer-rules.md");
  assert.match(d, /one-shot-defect-rounds-2026-10-07/);
  assert.match(d, /production build or the deployed preview, never only the dev server/);
  assert.match(d, /\*\*Pixel proof at rest\*\* at his framing/);
  assert.match(d, /never a new review round, review still trails the yes/);
  assert.match(d, /real GPU via a Mac job only for visual 3D/);
});

test("one-shot-defect-rounds: the thread confirms the link opens, reads evidence after the yes; unverified is sent back", () => {
  const p = read("skills/present-for-review/SKILL.md");
  assert.match(p, /The thread confirms the link opens hydrated with no error before sending it/);
  assert.match(p, /sent back, not relayed/);
});

test("one-shot-defect-rounds: top-tier trial on judgment-heavy look threads, defect rounds tracked", () => {
  const m = read("skills/model-routing/SKILL.md");
  assert.match(m, /Top-tier trial on judgment-heavy look threads and hard diagnosis/);
  assert.match(m, /tracks defect rounds and usage per\s+(job|thread)/);
});

test("queue wakes item 3: a new ask re-checks the open row's readiness", () => {
  assert.match(read("skills/routing/references/OPERATOR-REPLIES.md"), /When a new ask changes an open row, re-check that row's readiness in the same turn/);
});

test("queue wakes item 4: the Bash gate blocks pkill/killall and doer-rules says so", () => {
  assert.match(read("hooks/bin/agent-dispatch-gate.mjs"), /checkBashKillByName\(input\.tool_input\)/);
  assert.match(read("doer-rules.md"), /blocks a `pkill`\/`killall` command/);
});
