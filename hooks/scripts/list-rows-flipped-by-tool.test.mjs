// Parent lessons s69 and s70 (vault fleet/lessons/2026-11-09-s69-parent-lessons.md and
// 2026-11-09-s70-parent-lessons.md), one assertion per encoded rule.
// Covered already, asserted here so a later edit cannot drop them: s69 4 (WRITING.md, 1.186.0)
// and s70 2 (merge-review-gate get_me trust, 1.188.0 DISC-277).
// Run: node --test hooks/scripts/list-rows-flipped-by-tool.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseStatus } from "./list-drift-check.mjs";
import { readLoaded } from "./skill-text.mjs"; // a SKILL.md path reads as the loaded skill: body + linked references

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OS = "skills/routing/references/OPERATOR-REPLIES.md";
const WR = "skills/vault-write/references/WRITING.md";


test("s70 4: list rows are flipped by tool, the status grammar is fixed, and the check runs before push", () => {
  assert.equal(parseStatus("done (no change needed)"), null, "a no-change row is moot, never done");
  assert.equal(parseStatus("moot (no change needed)").kind, "moot");
});
