// 2026-11-29: a goal thread drives itself: parallel hypotheses, no Mac stall, agreed steps start, the idle check acts.
// Run: node --test hooks/scripts/drive-goals-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readFileSync(join(root, p), "utf8").replace(/\s+/g, " ");

test("HARD-RULES 26: parallel hypotheses, Mac waits never stall, agreed steps start, the idle check acts", () => {
  const r = flat("skills/routing/references/HARD-RULES.md");
  const rule = r.slice(r.indexOf("26. **Drive the goal"));
  for (const s of [
    "up to 3 at once inside rule 15's cap, each its own lane",
    "one Mac job measures every arm (A, B, C) in one run and checkpoints each arm to disk",
    "a time cap reports partial data and never none",
    "build every cloud-doable step",
    "An agreed next step (a plan, a card answer) has a lane or thread the turn it is agreed",
    "an agreed step with no owner is a defect",
    "The hourly idle check acts, never only nudges",
    "splits a stalled serial run into parallel smaller jobs and re-queues them",
    "starts the next backlog step of a goal with no running thread",
  ]) assert.ok(rule.includes(s), s);
});

test("routing names rule 26 beside rule 25", () => {
  const s = flat("skills/routing/SKILL.md");
  assert.ok(s.includes("(HARD-RULES 25)"));
  assert.ok(s.includes("(HARD-RULES 26)"));
});
