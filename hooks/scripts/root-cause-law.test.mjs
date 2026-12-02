// 2026-11-28: fix the root cause, never patch the symptom (ruling 2026-11-28-root-cause-not-patch), with its tie-break.
// Run: node --test hooks/scripts/root-cause-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readFileSync(join(root, p), "utf8").replace(/\s+/g, " ");

test("doer-rules: a symptom patch is not a fix, a bigger fix goes up as a recommendation, a stopgap is never offered", () => {
  const d = flat("doer-rules.md");
  const rule = d.slice(d.indexOf("**Fix the cause, never patch the symptom.**"));
  assert.ok(d.includes("**Fix the cause, never patch the symptom.**"));
  for (const s of [
    "A special case, override, retry or hard-coded value that hides the failure is no fix",
    "rebuild until it works",
    "A stopgap or interim version is a patch**: never built or offered; build the best version first time",
    "A real fix larger than the ask goes up as one recommendation with its cost, never paired with a stopgap",
  ]) assert.ok(rule.includes(s), s);
});

test("doer-rules tie-break: a fix that conflicts with a ruling raises one decision card, neither patched silently nor stalled", () => {
  const d = flat("doer-rules.md");
  const rule = d.slice(d.indexOf("**Fix the cause, never patch the symptom.**"));
  for (const s of [
    "conflicts with an existing ruling or decision is neither patched silently nor stalled",
    "return the conflict, the proper fix and your recommendation",
    "for the thread to raise as one decision card; never address the operator",
  ]) assert.ok(rule.includes(s), s);
});

test("reviewer Structure check: a symptom-hiding change, stopgap or interim version is red, even labelled temporary", () => {
  const r = flat("skills/merge-review/SKILL.md");
  assert.ok(r.includes("A change that hides the symptom, or is a stopgap or interim version, is red; labelling it temporary does not clear it (`doer-rules.md` § Work from the goal)."));
  assert.ok(r.indexOf("A change that hides the symptom") > r.indexOf("### Structure check"));
  for (const a of ["skills/merge-review/SKILL.md", "skills/design-craft/references/DESIGN-JOB.md", "skills/quality/references/BUILD-JOB.md"])
    assert.ok(flat(a).includes("`doer-rules.md`"), a);
});
