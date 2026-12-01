// 2026-11-29 (DISC-418): "Work from the goal" is one principle with one home in doer-rules.md, merged with the root-cause rule.
// Run: node --test hooks/scripts/work-from-the-goal-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readFileSync(join(root, p), "utf8").replace(/\s+/g, " ");
const entry = () => {
  const d = flat("doer-rules.md");
  const i = d.indexOf("- **Work from the goal**");
  assert.ok(i >= 0, "doer-rules.md has the Work from the goal entry");
  return d.slice(i, d.indexOf(" - **A `SendMessage`", i));
};

test("doer-rules: one entry holds the five points and the root-cause rule with its tie-break", () => {
  const e = entry();
  for (const s of [
    "for every role and any kind of work, never only workflow or tooling",
    "**Start from the goal, not the literal ask.** Restate the outcome wanted before choosing a route",
    "**Never stop at the first blocker.** Before recommending a fallback, list at least three routes, including native ones not yet tried, then run the cheapest test on the best one",
    "**A \"no\" comes with what would make it a yes**, and whether that is worth doing",
    "**Propose the next step toward the goal after every result**, without waiting to be asked",
    "**Look sideways.** Does the fix serve other projects, or clash with an earlier decision? Solve it once",
    "never break other work or leave an experience broken",
    "**Fix the cause, never patch the symptom.**",
    "return the conflict, the proper fix, the patch and your recommendation",
  ]) assert.ok(e.includes(s), s);
});

test("no second copy: the root-cause rule and the five points each appear once across the plugin", () => {
  const d = flat("doer-rules.md");
  assert.equal(d.split("Fix the cause, never patch the symptom").length, 2);
  assert.equal(d.split("Never stop at the first blocker").length, 2);
  assert.ok(!d.includes("Two standing footnotes"));
});

test("pointers: routing 25/26, quality and the reviewer point at the section, never restate it", () => {
  const h = flat("skills/routing/references/HARD-RULES.md");
  assert.ok(h.slice(h.indexOf("25. **Goal-led"), h.indexOf("26. **")).includes("Both apply `doer-rules.md` § Work from the goal."));
  assert.ok(flat("skills/quality/SKILL.md").includes("Judge it against the goal behind the ask, not only the ask (`doer-rules.md` § Work from the goal)"));
  const r = flat("skills/merge-review/SKILL.md");
  assert.ok(r.includes("(`doer-rules.md` § Work from the goal)"));
  assert.ok(!r.includes("rather than fixing the cause"));
  for (const f of ["skills/routing/references/HARD-RULES.md", "skills/quality/SKILL.md", "skills/merge-review/SKILL.md"])
    assert.ok(!flat(f).includes("at least three routes"), f);
});

test("HARD-RULES 26(d): every coordinator sweep lists every thread state in every project; no JHD-only wording", () => {
  const h = flat("skills/routing/references/HARD-RULES.md");
  const rule = h.slice(h.indexOf("26. **Drive the goal"));
  for (const x of [
    "Every coordinator sweep or wake, in every project with threads, lists every thread's state (working, blocked, review_ready, done but unresolved, failed) as it reads comments and asks",
    // 1.223.0 (ruling 2026-12-01-threads-resolve-unless-working-or-waiting): "a finished thread with nothing owed is resolved; the rest go to the operator as one card" became the stricter open-only-while-working-or-waiting rule.
    "the coordinator resolves every other one that turn, never asking",
    "A stalled thread is acted on",
    "one waiting on him goes to him as one card (`OPERATOR-REPLIES.md` § Communication forms)",
    "The hourly idle check acts, never only nudges",
  ]) assert.ok(rule.includes(x), x);
  assert.ok(!rule.includes("JHD"), "26 is not JHD-only");
});

test("cloud-dispatch names the two footnotes' content and where they live", () => {
  const c = flat("skills/cloud-dispatch/SKILL.md");
  assert.ok(c.includes("don't break other work; don't leave an experience broken) live in `doer-rules.md` § Work from the goal"));
});
