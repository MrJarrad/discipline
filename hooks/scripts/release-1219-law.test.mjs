// 1.219.0, 1.220.0 and 1.223.0: the 30 Nov rulings (vault-only merge, Status Boards, Capture Figma, automation threads resolve themselves) and 1 Dec (every thread resolves unless working or waiting).
// One assertion per encoded rule. Run: node --test hooks/scripts/release-1219-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readFileSync(join(root, p), "utf8").replace(/\s+/g, " ");
const has = (p, s) => assert.ok(flat(p).includes(s), `${p} lacks: ${s}`);
const HARD = "skills/routing/references/HARD-RULES.md";

test("vault-only PRs merge on an independent reviewer's yes; releases and product code keep his typed go (HARD-RULES 6)", () => {
  has(HARD, "6. **The fleet merges and ships; vault-only PRs merge on a reviewer's yes, plugin releases and product code on his typed go**");
  has(HARD, "**No operator go on a vault-only PR**: a reviewer who is not the builder says `merge: yes`, then it merges");
  has(HARD, "a PR mixing vault with product or plugin files is not vault-only");
  has("skills/routing/references/BATON.md", "| Build landed, **vault-only** | **Review** by a reviewer who is not the builder; merge on `merge: yes`, no operator go");
  has("skills/routing/references/BATON.md", "a discipline plugin release, which waits for his typed go");
  has("hooks/bin/merge-review-gate.mjs", "2026-11-30-vault-only-changes-merge-on-independent-review");
});

test("Status Boards replace Status docs; goals are board rows seeded from the brief, never invented", () => {
  has(HARD, "**Status Boards replace Status docs** (ruling `2026-11-30-status-boards-replace-status-docs`)");
  has(HARD, "Goals are rows in its `goals` collection, seeded from the brief; none written shows \"needs a goal\"");
  /* 1.222.0 (DISC-426) replaced "the doc scripts bind only while the vault still names a project's doc": they bind on boards too */
  has(HARD, "The scripts bind on boards too: `status-layout.mjs --board-json` prints the writes (`status-board`).");
  has("skills/status-board/SKILL.md", "## Keeping a board current (DISC-426)");
  has("skills/status-board/SKILL.md", "Seed `goals` from the brief's Goals");
  has("skills/status-board/SKILL.md", "never an invented goal");
  has("output-styles/discipline.md", "the result goes to the Status Board.");
});

test("Capture Figma belongs to the Discipline project; Capture is Capture.app only", () => {
  has("skills/wrap/references/SECTIONS.md", "Capture Figma belongs to the Discipline project and Capture is Capture.app only");
  has("skills/vault-recall/SKILL.md", "capture-figma is the Discipline project's since 30 Nov 2026");
});

test("the numbered rule count does not rise (Discipline goal 1)", () => {
  const n = readFileSync(join(root, HARD), "utf8").split("\n").filter((l) => /^[0-9]+\. /.test(l)).length;
  assert.equal(n, 26);
});

test("1.220.0: automation threads resolve themselves on a clean finish (HARD-RULES 26(d))", () => {
  has(HARD, "**Automation threads** (a scheduled task's run: mirror refresh, board comments, Mac jobs) resolve themselves on a clean finish, silently; only a failure or an ask for him keeps one open");
  has("skills/status-board/references/comment-task-prompt.md", "Finished cleanly (including step 2's nothing to answer): resolve this thread.");
  has("skills/cloud-dispatch/references/MAC-JOBS.md", "**A Mac job's thread resolves itself on a clean finish**");
});

test("1.223.0: a thread stays open only while working or waiting; the coordinator resolves the rest without asking (HARD-RULES 26(d))", () => {
  has(HARD, "**A thread stays open only while working or waiting on something** (his answer or look, a review, a merge, a scheduled wake); the coordinator resolves every other one that turn, never asking");
  has(HARD, "a leftover draft PR nobody drives holds nothing open");
});
