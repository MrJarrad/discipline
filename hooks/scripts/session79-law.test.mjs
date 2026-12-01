// s79 parent lessons 2-3 and 4-5, backlog DISC-293, DISC-294, DISC-295, one assertion per encoded rule.
// Run: node --test hooks/scripts/session79-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readLoaded } from "./skill-text.mjs"; // a SKILL.md path reads as the loaded skill: body + linked references

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readLoaded(root, p).replace(/\s+/g, " ");
const has = (p, s) => assert.ok(flat(p).includes(s), `${p} lacks: ${s}`);
const HARD = "skills/routing/references/HARD-RULES.md";

test("DISC-293: the verdict's first line is a markdown heading, never bold text, naming Review and the head sha", () => {
  has("skills/merge-review/SKILL.md", "The heading is markdown `##`, never bold text. DON'T: `**Reviewer — round 1 …** head 773a711` (the gate refused it, s79)");
  has("skills/dispatch-brief/SKILL.md", "Its first line is the heading `## Review — round N of 2, tier X, head <40-hex>`, never bold (s79, s83)");
});
test("DISC-294: a wake-event turn that changed nothing sends the thread nothing", () => {
  has(HARD, "A wake-event turn (a GitHub bot edit, a green check suite) is a return only when it made an edit, a push, a commit or a GitHub write, or says `next: parent`");
  has(HARD, "DON'T: post \"no change\" per event while waiting on the operator");
});
test("DISC-296: the merge gate also trusts the authenticated gh user, not only the repo owner and get_me", () => {
  has("hooks/bin/merge-review-gate.mjs", "const me = reads.me.length ? reads.me : ghLogin();");
  has("hooks/bin/merge-review-gate.mjs", "gh unavailable -> the owner alone");
});
